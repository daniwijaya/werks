import dotenv from "dotenv";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { stdin, stdout } from "node:process";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import {
  accounts, communityModerationEvents,
  communityPostAttachments, communityPostAuditEvents, communityPostReports,
  communityPosts, communityUploads, privacyAdminAuthenticators, privacyAdminRecoveryCodes,
  privacyAdminAuthEvents, privacyDeletionGrants, privacyDeletionOperations, privacyRequestEvents, privacyRequests, sessions, users,
} from "../db/schema.ts";
import { collectDeletionManifest } from "../lib/privacy-deletion-manifest.ts";
import { withDeletionOperationLock } from "../lib/privacy-deletion-operation-lock.ts";
import { assertDeletionOperationClaim } from "../lib/privacy-deletion-operation-claim.ts";
import { consumeDeletionGrant } from "../lib/privacy-deletion-grants.ts";
import { continueDeletionStages, toClaimedDeletionStageState } from "../lib/privacy-deletion-executor.ts";
import { createDatabaseDeletionSchedulingStore } from "../lib/privacy-deletion-scheduling-store.ts";
import { consumeTotpStep, isAuthenticatorLocked, recoverAuthenticatorWithCodeHash, recordTotpFailure } from "../lib/privacy-admin-authenticator.ts";
import { deletionConfirmationPhrase, isDeletionCliEnabled, isDeletionWaitComplete, isPrivacyAdminAllowed, isTotpEnrollmentEnabled, PRIVACY_DELETION_GRANT_TTL_MS, PRIVACY_DELETION_WAIT_MS } from "../lib/privacy-deletion-policy.ts";
import { decryptTotpSecret, encryptTotpSecret, createRecoveryCodes, createTotpSecret, hashOneTimeGrant, hashRecoveryCode, verifyTotp } from "../lib/privacy-totp.ts";
import {
  assertSchedulingConfirmation,
  DeletionSchedulingError,
  scheduleDeletionOperation,
} from "../lib/privacy-deletion-scheduling.ts";
import {
  assertManualOAuthReviewEligible,
  classifyOAuthCredential,
  manualOAuthReviewConfirmation,
  requestOAuthRevocation,
} from "../lib/privacy-oauth-revocation.ts";

dotenv.config({ path: [".env.local", ".env"] });

const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const keychainService = "com.werks.account-deletion.totp-key";
const keychainAccount = "werks-account-deletion-key";
const isCommunityAdmin = (userId: string) => isPrivacyAdminAllowed(userId, process.env.COMMUNITY_ADMIN_USER_IDS);

function assertDevelopmentTarget() {
  let direct: URL;
  let pooled: URL;
  try {
    if (!process.env.DIRECT_URL || !process.env.DATABASE_URL) throw new Error();
    direct = new URL(process.env.DIRECT_URL);
    pooled = new URL(process.env.DATABASE_URL);
  } catch { throw new Error("Blocked: both configured database endpoints must match werks-c3-dev."); }
  if (direct.hostname !== directHost || pooled.hostname !== pooledHost || direct.pathname !== "/neondb" || pooled.pathname !== "/neondb") {
    throw new Error("Blocked: local deletion CLI only supports the owner-verified werks-c3-dev database.");
  }
  if (!["postgres:", "postgresql:"].includes(direct.protocol) || !["postgres:", "postgresql:"].includes(pooled.protocol)) {
    throw new Error("Blocked: database endpoints must use PostgreSQL protocols.");
  }
}

function assertCliEnabled() {
  if (!isDeletionCliEnabled()) throw new Error("Blocked: deletion workflow and local CLI flags must both be enabled after separate approval.");
  assertDevelopmentTarget();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Blocked: this command requires an interactive local terminal.");
}

function assertEnrollmentEnabled() {
  if (!isTotpEnrollmentEnabled()) throw new Error("Blocked: local TOTP enrollment is disabled.");
  assertDevelopmentTarget();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Blocked: this command requires an interactive local terminal.");
}

function assertExecutionEnabled() {
  if (process.env.PRIVACY_DELETION_EXECUTION_ENABLED !== "true") throw new Error("Blocked: destructive execution is disabled pending separate approval.");
}

function keychainKey() {
  if (process.platform !== "darwin") throw new Error("Blocked: administrator encryption key must be stored in macOS Keychain.");
  let value: string;
  try {
    value = execFileSync("/usr/bin/security", ["find-generic-password", "-a", keychainAccount, "-s", keychainService, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { throw new Error("Blocked: create the WERKS deletion key in macOS Keychain before enrolling an authenticator."); }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) throw new Error("Blocked: the Keychain item must contain a canonical 32-byte base64 key.");
  return key;
}

async function hiddenPrompt(label: string, echoInput = false) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") throw new Error("Blocked: hidden interactive input is required.");
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise<string>((resolve, reject) => {
    let value = "";
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); reject(new Error("Cancelled.")); return; }
        if (byte === 13 || byte === 10) { cleanup(); stdout.write("\n"); resolve(value); return; }
        if (byte === 127 || byte === 8) {
          value = value.slice(0, -1);
          if (echoInput) stdout.write("\b \b");
        } else if (byte >= 32 && byte <= 126 && value.length < 256) {
          const character = String.fromCharCode(byte);
          value += character;
          if (echoInput) stdout.write(character);
        }
      }
    };
    const cleanup = () => { stdin.off("data", onData); stdin.setRawMode(false); };
    stdin.on("data", onData);
  });
}

async function readTotp(db: ReturnType<typeof getDatabase>["db"], adminUserId: string) {
  const [record] = await db.select().from(privacyAdminAuthenticators).where(and(
    eq(privacyAdminAuthenticators.userId, adminUserId), eq(privacyAdminAuthenticators.status, "active"),
  )).limit(1);
  if (!record) throw new Error("Blocked: this administrator has no active authenticator.");
  const now = new Date();
  if (isAuthenticatorLocked(record.lockedUntil, now)) throw new Error("Blocked: authenticator is temporarily rate limited.");
  const key = keychainKey();
  const secret = decryptTotpSecret(record.encryptedSecret, record.nonce, key);
  const code = await hiddenPrompt("Authenticator code (input hidden): ");
  const step = verifyTotp(secret, code, now.getTime(), record.lastAcceptedStep, 1);
  if (step === null) {
    const matchedStep = verifyTotp(secret, code, now.getTime(), null, 1);
    const reasonCode = matchedStep !== null && record.lastAcceptedStep !== null && matchedStep <= record.lastAcceptedStep
      ? "totp_replay"
      : "totp_invalid";
    await recordTotpFailure(db, adminUserId, now, reasonCode);
    throw new Error("Authenticator verification failed.");
  }
  const consumed = await consumeTotpStep(db, adminUserId, step, now);
  if (!consumed) throw new Error("Authenticator code was already used or the authenticator is locked. Wait and try again.");
  return now;
}

async function enroll(adminUserId: string) {
  assertEnrollmentEnabled();
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: the selected user is not in COMMUNITY_ADMIN_USER_IDS.");
  const { db } = getDatabase();
  const [existing] = await db.select({ status: privacyAdminAuthenticators.status }).from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, adminUserId)).limit(1);
  if (existing?.status === "active") throw new Error("An active authenticator exists. Use the one-time recovery procedure before replacing it.");
  const [admin] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, adminUserId)).limit(1);
  if (!admin) throw new Error("Administrator account was not found.");
  const key = keychainKey();
  const secret = createTotpSecret();
  const encrypted = encryptTotpSecret(secret, key);
  await db.insert(privacyAdminAuthenticators).values({
    userId: adminUserId, encryptedSecret: encrypted.ciphertext, nonce: encrypted.nonce, status: "pending", updatedAt: new Date(),
  }).onConflictDoUpdate({ target: privacyAdminAuthenticators.userId, set: {
    encryptedSecret: encrypted.ciphertext, nonce: encrypted.nonce, status: "pending", lastAcceptedStep: null,
    failedAttempts: 0, lockedUntil: null, enrolledAt: null, revokedAt: null, updatedAt: new Date(),
  } });
  stdout.write("Add this one-time secret manually in Google Authenticator as a time-based code. It will not be written to application logs.\n");
  stdout.write(`Account label: WERKS local admin ${admin.id}\nSecret (shown once): ${secret}\nDigits: 6 | Period: 30 seconds\n`);
  const code = await hiddenPrompt("Enter the current 6-digit code to finish enrollment (input hidden): ");
  const step = verifyTotp(secret, code, Date.now(), null, 1);
  if (step === null) throw new Error("Enrollment confirmation failed; pending secret remains unusable.");
  const now = new Date();
  const recoveryCodes = createRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx.update(privacyAdminAuthenticators).set({ status: "active", enrolledAt: now, lastAcceptedStep: step, lastUsedAt: now, updatedAt: now }).where(eq(privacyAdminAuthenticators.userId, adminUserId));
    await tx.delete(privacyAdminRecoveryCodes).where(eq(privacyAdminRecoveryCodes.userId, adminUserId));
    await tx.insert(privacyAdminRecoveryCodes).values(recoveryCodes.map((recoveryCode) => ({ userId: adminUserId, codeHash: hashRecoveryCode(recoveryCode) })));
    await tx.insert(privacyAdminAuthEvents).values({ actorUserId: adminUserId, eventType: "authenticator_enrollment_completed" });
  });
  stdout.write("Recovery codes (each usable once; store offline now, they cannot be retrieved later):\n");
  for (const recoveryCode of recoveryCodes) stdout.write(`${recoveryCode}\n`);
  stdout.write("Authenticator enrolled.\n");
}

async function recover(adminUserId: string) {
  assertCliEnabled();
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: administrator authorization failed.");
  const { db } = getDatabase();
  const [authenticator] = await db.select({ lockedUntil: privacyAdminAuthenticators.lockedUntil }).from(privacyAdminAuthenticators).where(and(
    eq(privacyAdminAuthenticators.userId, adminUserId), eq(privacyAdminAuthenticators.status, "active"),
  )).limit(1);
  const now = new Date();
  if (!authenticator || (authenticator.lockedUntil && authenticator.lockedUntil > now)) throw new Error("Recovery is unavailable or temporarily rate limited.");
  const supplied = await hiddenPrompt("One-time recovery code (input hidden): ");
  const codeHash = hashRecoveryCode(supplied);
  const recoveryResult = await recoverAuthenticatorWithCodeHash(db, adminUserId, codeHash, now);
  if (recoveryResult !== "recovered") throw new Error("Recovery failed or is unavailable. No authorization was issued.");
  stdout.write("Authenticator revoked. A fresh enrollment is required; recovery codes cannot approve or execute deletion.\n");
}

async function approve(requestId: string, adminUserId: string) {
  assertCliEnabled();
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: administrator authorization failed.");
  const { db } = getDatabase();
  await readTotp(db, adminUserId);
  const [request] = await db.select({
    id: privacyRequests.id, reference: privacyRequests.reference, requestType: privacyRequests.requestType,
    status: privacyRequests.status, identityVerificationStatus: privacyRequests.identityVerificationStatus,
    targetUserId: privacyRequests.requesterUserId,
  }).from(privacyRequests).where(eq(privacyRequests.id, requestId)).limit(1);
  if (!request || request.requestType !== "deletion" || request.identityVerificationStatus !== "verified" || !request.targetUserId
      || ["completed", "partially_completed", "rejected"].includes(request.status)) throw new Error("Deletion request is not eligible.");
  if (isCommunityAdmin(request.targetUserId)) throw new Error("Authorized administrator accounts are protected.");
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, request.targetUserId)).limit(1);
  if (!target) throw new Error("Linked account no longer exists.");
  const manifest = await db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
    return collectDeletionManifest(tx, request.id, request.targetUserId!);
  });
  const phrase = deletionConfirmationPhrase(request.reference, request.targetUserId);
  stdout.write(`Target account ID: ${request.targetUserId}\nAffected identity rows: ${manifest.identityRecordCount}\nManifest digest: ${manifest.manifestDigest}\nWait: 24 hours\n`);
  const confirmation = await hiddenPrompt(`Type ${phrase} to schedule this deletion: `, true);
  assertSchedulingConfirmation(phrase, confirmation);
  const result = await scheduleDeletionOperation(createDatabaseDeletionSchedulingStore(db), {
    requestId: request.id,
    targetUserId: request.targetUserId,
    adminUserId,
    manifestDigest: manifest.manifestDigest,
    waitMs: PRIVACY_DELETION_WAIT_MS,
  });
  stdout.write(`Scheduled operation ${result.operationId}; it cannot execute before ${result.waitUntil.toISOString()}.\n`);
}

/** Verify the enrolled administrator's fresh TOTP without reading or scheduling a deletion request. */
async function verifyAdmin(adminUserId: string) {
  assertCliEnabled();
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: administrator authorization failed.");
  const { db } = getDatabase();
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.id, adminUserId)).limit(1);
  if (!admin) throw new Error("Administrator account was not found.");
  await readTotp(db, adminUserId);
  stdout.write("Administrator TOTP verified. No deletion request or deletion operation was accessed or created.\n");
}

async function execute(operationId: string, adminUserId: string) {
  assertCliEnabled();
  assertExecutionEnabled();
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: administrator authorization failed.");
  if (!process.env.DIRECT_URL) throw new Error("Blocked: direct development database connection is required for execution locking.");
  return withDeletionOperationLock(process.env.DIRECT_URL, operationId, (assertLockHeld) => executeLocked(operationId, adminUserId, assertLockHeld));
}

async function executeLocked(operationId: string, adminUserId: string, assertLockHeld: () => Promise<void>) {
  const { db } = getDatabase();
  const [operation] = await db.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
  if (!operation || !operation.targetUserId || !operation.adminUserId || !operation.requestId) throw new Error("Deletion operation was not found or is incomplete.");
  if (operation.adminUserId !== adminUserId) throw new Error("Only the approving administrator may continue this operation.");
  if (!["waiting", "processing", "blocked"].includes(operation.status)) throw new Error("This operation is not executable.");
  const [{ databaseNow }] = await db.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
  const databaseNowDate = new Date(databaseNow);
  if (!Number.isFinite(databaseNowDate.getTime()) || !isDeletionWaitComplete(operation.waitUntil, databaseNowDate.getTime())) throw new Error("The approved 24-hour waiting period has not elapsed.");
  if (isCommunityAdmin(operation.targetUserId)) throw new Error("Authorized administrator accounts are protected.");
  await readTotp(db, adminUserId);
  const [request] = await db.select({ reference: privacyRequests.reference, requestType: privacyRequests.requestType, status: privacyRequests.status, identityVerificationStatus: privacyRequests.identityVerificationStatus, targetUserId: privacyRequests.requesterUserId }).from(privacyRequests).where(eq(privacyRequests.id, operation.requestId)).limit(1);
  if (!request || request.requestType !== "deletion" || request.status === "completed" || request.status === "partially_completed" || request.identityVerificationStatus !== "verified" || request.targetUserId !== operation.targetUserId) throw new Error("Deletion request no longer matches the approved operation.");
  const [currentManifest, admin] = await Promise.all([
    collectDeletionManifest(db, operation.requestId, operation.targetUserId),
    db.select({ id: users.id }).from(users).where(eq(users.id, adminUserId)).limit(1),
  ]);
  if (!admin[0] || currentManifest.manifestDigest !== operation.manifestDigest) throw new Error("The target or dry-run manifest changed; no deletion was started.");
  const confirmation = await hiddenPrompt(`Type ${deletionConfirmationPhrase(request.reference, operation.targetUserId)} to authorize final execution: `);
  if (confirmation !== deletionConfirmationPhrase(request.reference, operation.targetUserId)) throw new Error("Confirmation did not match; no deletion was started.");
  const grant = randomBytes(32).toString("base64url");
  const [{ databaseNow: grantNow }] = await db.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
  const now = new Date(grantNow);
  if (!Number.isFinite(now.getTime())) throw new Error("Database clock unavailable.");
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${operation.targetUserId}`}, 0))`);
    const [currentOperation] = await tx.select({
      id: privacyDeletionOperations.id,
      requestId: privacyDeletionOperations.requestId,
      targetUserId: privacyDeletionOperations.targetUserId,
      adminUserId: privacyDeletionOperations.adminUserId,
      status: privacyDeletionOperations.status,
      manifestDigest: privacyDeletionOperations.manifestDigest,
      waitUntil: privacyDeletionOperations.waitUntil,
    }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).for("update").limit(1);
    const [{ databaseNow: claimNow }] = await tx.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(privacyDeletionOperations)
      .where(eq(privacyDeletionOperations.id, operationId)).limit(1);
    const claimNowDate = new Date(claimNow);
    if (!Number.isFinite(claimNowDate.getTime())) throw new Error("Database clock unavailable.");
    assertDeletionOperationClaim(currentOperation, operation, claimNowDate);
    const fresh = await collectDeletionManifest(tx, operation.requestId, operation.targetUserId!);
    if (fresh.manifestDigest !== operation.manifestDigest) throw new Error("Manifest changed immediately before execution.");
    await tx.insert(privacyDeletionGrants).values({
      operationId, requestId: operation.requestId, targetUserId: operation.targetUserId, adminUserId,
      operation: "account_deletion", manifestDigest: operation.manifestDigest, tokenHash: hashOneTimeGrant(grant),
      createdAt: now, expiresAt: new Date(now.getTime() + PRIVACY_DELETION_GRANT_TTL_MS),
    });
    if (!await consumeDeletionGrant(tx, hashOneTimeGrant(grant))) throw new Error("One-time authorization grant could not be consumed.");
    await tx.update(privacyDeletionOperations).set({ status: "processing", processingStartedAt: operation.processingStartedAt ?? now, updatedAt: now, failureCode: null }).where(eq(privacyDeletionOperations.id, operationId));
    await tx.insert(privacyAdminAuthEvents).values({ actorUserId: adminUserId, requestId: operation.requestId, operationId, eventType: "deletion_grant_consumed", reasonCode: "single_use_grant" });
  });

  await assertLockHeld();
  const result = await continueDeletionStages(toClaimedDeletionStageState({
    ...operation,
    googleRevocationStatus: operation.googleRevocationStatus,
    googleManualReviewedAt: operation.googleManualReviewedAt,
    googleRevocationUnverifiedAcceptedAt: operation.googleRevocationUnverifiedAcceptedAt,
  }), {
    currentManifestDigest: async () => { await assertLockHeld(); return (await collectDeletionManifest(db, operation.requestId, operation.targetUserId!)).manifestDigest; },
    revokeGoogleCredential: async () => { await assertLockHeld(); const result = await revokeGoogleCredential(db, operation.targetUserId!); await assertLockHeld(); return result; },
    recordGoogleRevocationResult: async (result) => {
      await assertLockHeld();
      const markedAt = new Date();
      await db.update(privacyDeletionOperations).set({
        googleRevocationStatus: result.status,
        googleRevocationHttpStatus: result.httpStatus,
        googleRevocationErrorCode: result.errorCode,
        ...(result.status === "provider_confirmed" ? { googleRevokedAt: markedAt } : {}),
        updatedAt: markedAt,
      }).where(eq(privacyDeletionOperations.id, operationId));
      await assertLockHeld();
    },
    markGoogleRevoked: async () => { await assertLockHeld(); const markedAt = new Date(); await db.update(privacyDeletionOperations).set({ googleRevokedAt: markedAt, googleRevocationStatus: "provider_confirmed", googleRevocationHttpStatus: 200, googleRevocationErrorCode: null, updatedAt: markedAt }).where(eq(privacyDeletionOperations.id, operationId)); },
    removeStorageObjects: async () => { await assertLockHeld(); await removeOwnedObjects(db, operation.targetUserId!); await assertLockHeld(); },
    markStorageCompleted: async () => { await assertLockHeld(); const markedAt = new Date(); await db.update(privacyDeletionOperations).set({ storageCompletedAt: markedAt, updatedAt: markedAt }).where(eq(privacyDeletionOperations.id, operationId)); },
    finalizeDatabaseDeletion: async () => { await assertLockHeld(); await finishDeletion(db, operationId, adminUserId); },
    markBlocked: async (failureCode) => {
      await assertLockHeld();
      const markedAt = new Date();
      await db.transaction(async (tx) => {
        await tx.update(privacyDeletionOperations).set({ status: "blocked", failureCode, updatedAt: markedAt }).where(eq(privacyDeletionOperations.id, operationId));
        await tx.insert(privacyAdminAuthEvents).values({ actorUserId: adminUserId, requestId: operation.requestId, operationId, eventType: "deletion_stage_blocked", reasonCode: failureCode });
      });
    },
  });
  if (!result.completed) throw new Error(`Deletion remains blocked (${result.failureCode}); account access remains restricted. Review before resuming.`);
  stdout.write("Deletion completed and post-deletion checks passed.\n");
}

async function manualGoogleRemovalReview(operationId: string, disposition: "removed" | "unverified") {
  assertCliEnabled();
  if (process.env.PRIVACY_DELETION_EXECUTION_ENABLED === "true") throw new Error("Blocked: disable destructive execution before recording a manual OAuth review.");
  const configuredAdmins = (process.env.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (configuredAdmins.length !== 1) throw new Error("Blocked: exactly one configured administrator is required for this local operator workflow.");
  const adminUserId = configuredAdmins[0];
  if (!isCommunityAdmin(adminUserId)) throw new Error("Blocked: administrator authorization failed.");
  if (!process.env.DIRECT_URL) throw new Error("Blocked: direct development database connection is required for operation locking.");
  await withDeletionOperationLock(process.env.DIRECT_URL, operationId, async (assertLockHeld) => {
    const { db } = getDatabase();
    const [operation] = await db.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
    if (!operation?.targetUserId || !operation.adminUserId || !operation.requestId) throw new Error("Deletion operation was not found or is incomplete.");
    if (operation.adminUserId !== adminUserId) throw new Error("Blocked: only the approving administrator may attest this operation.");
    const [request] = await db.select({
      reference: privacyRequests.reference,
      requestType: privacyRequests.requestType,
      status: privacyRequests.status,
      identityVerificationStatus: privacyRequests.identityVerificationStatus,
      targetUserId: privacyRequests.requesterUserId,
    }).from(privacyRequests).where(eq(privacyRequests.id, operation.requestId)).limit(1);
    const [clock] = await db.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
    const now = new Date(clock?.databaseNow ?? "invalid");
    const manifest = await collectDeletionManifest(db, operation.requestId, operation.targetUserId);
    assertManualOAuthReviewEligible({
      operationStatus: operation.status,
      failureCode: operation.failureCode,
      oauthStatus: operation.googleRevocationStatus,
      providerConfirmedAt: operation.googleRevokedAt,
      manualReviewedAt: operation.googleManualReviewedAt,
      unverifiedAcceptedAt: operation.googleRevocationUnverifiedAcceptedAt,
      manifestMatches: manifest.manifestDigest === operation.manifestDigest,
      waitingPeriodElapsed: Number.isFinite(now.getTime()) && isDeletionWaitComplete(operation.waitUntil, now.getTime()),
      requestVerifiedAndLinked: !!request && request.requestType === "deletion" && request.status !== "completed"
        && request.status !== "partially_completed" && request.status !== "rejected" && request.identityVerificationStatus === "verified"
        && request.targetUserId === operation.targetUserId,
      targetIsAuthorizedAdmin: isCommunityAdmin(operation.targetUserId),
    });
    stdout.write("Manual Google connection review\n");
    stdout.write(`Operation: ${operation.id}\nRequest: ${request!.reference}\nTarget: ${operation.targetUserId}\nManifest digest: ${operation.manifestDigest}\n`);
    if (disposition === "removed") {
      stdout.write("Before continuing, open Google Account > third-party connections for the Google identity linked to this WERKS account. Confirm WERKS access has been removed. Do not save or send screenshots; this tool records only your attestation.\n");
      const evidence = await hiddenPrompt("Type VERIFIED after reviewing the Google Account connections page (input hidden): ");
      if (evidence !== "VERIFIED") throw new Error("Manual Google removal evidence was not confirmed.");
    } else {
      stdout.write("This option does not confirm Google revocation. It permits local WERKS deletion to finish while the provider state stays unverified. Google Sign-In is limited to OIDC identity scopes; the requester must be told how to remove WERKS from Google Account connections.\n");
      const acknowledgement = await hiddenPrompt("Type ACKNOWLEDGE UNVERIFIED PROVIDER STATE to continue (input hidden): ");
      if (acknowledgement !== "ACKNOWLEDGE UNVERIFIED PROVIDER STATE") throw new Error("Unverified-provider resolution was not acknowledged.");
    }
    const confirmationPhrase = manualOAuthReviewConfirmation(operation.id, operation.targetUserId, operation.manifestDigest, disposition === "removed" ? "remove" : "unverified");
    const confirmation = await hiddenPrompt(`Type ${confirmationPhrase} to bind the review (input hidden): `);
    if (confirmation !== confirmationPhrase) throw new Error("Manual OAuth review confirmation did not match.");
    await readTotp(db, adminUserId);
    await assertLockHeld();
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${operation.targetUserId}`}, 0))`);
      const [current] = await tx.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).for("update").limit(1);
      const [requestNow] = await tx.select({
        requestType: privacyRequests.requestType,
        status: privacyRequests.status,
        identityVerificationStatus: privacyRequests.identityVerificationStatus,
        targetUserId: privacyRequests.requesterUserId,
      }).from(privacyRequests).where(eq(privacyRequests.id, operation.requestId)).limit(1);
      const freshManifest = await collectDeletionManifest(tx, operation.requestId, operation.targetUserId!);
      const [dbClock] = await tx.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
      const databaseNow = new Date(dbClock?.databaseNow ?? "invalid");
      assertManualOAuthReviewEligible({
        operationStatus: current?.status ?? "missing",
        failureCode: current?.failureCode ?? null,
        oauthStatus: current?.googleRevocationStatus ?? null,
        providerConfirmedAt: current?.googleRevokedAt ?? null,
        manualReviewedAt: current?.googleManualReviewedAt ?? null,
        unverifiedAcceptedAt: current?.googleRevocationUnverifiedAcceptedAt ?? null,
        manifestMatches: freshManifest.manifestDigest === operation.manifestDigest && current?.manifestDigest === operation.manifestDigest
          && current?.targetUserId === operation.targetUserId && current?.requestId === operation.requestId
          && current?.adminUserId === adminUserId,
        waitingPeriodElapsed: Number.isFinite(databaseNow.getTime()) && isDeletionWaitComplete(current?.waitUntil ?? "invalid", databaseNow.getTime()),
        requestVerifiedAndLinked: !!requestNow && requestNow.requestType === "deletion" && requestNow.status !== "completed"
          && requestNow.status !== "partially_completed" && requestNow.status !== "rejected" && requestNow.identityVerificationStatus === "verified"
          && requestNow.targetUserId === operation.targetUserId,
        targetIsAuthorizedAdmin: isCommunityAdmin(operation.targetUserId!),
      });
      const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, operation.targetUserId!)).limit(1);
      if (!target) throw new Error("Manual review target account no longer exists.");
      const reviewedAt = databaseNow;
      await tx.update(privacyDeletionOperations).set({
        ...(disposition === "removed" ? { googleManualReviewedAt: reviewedAt } : { googleRevocationUnverifiedAcceptedAt: reviewedAt }),
        updatedAt: reviewedAt,
      })
        .where(eq(privacyDeletionOperations.id, operationId));
      await tx.insert(privacyAdminAuthEvents).values({
        actorUserId: adminUserId,
        requestId: operation.requestId,
        operationId,
        eventType: disposition === "removed" ? "deletion_oauth_manual_review_approved" : "deletion_oauth_unverified_exception_approved",
        reasonCode: disposition === "removed" ? "google_connection_removal_attested" : "unverified_local_deletion_accepted",
        createdAt: reviewedAt,
      });
    }, { isolationLevel: "serializable" });
    await assertLockHeld();
    stdout.write(disposition === "removed"
      ? "Manual Google removal review recorded. The operation remains blocked; this command did not execute deletion or resume the operation.\n"
      : "Unverified-provider resolution recorded. Provider revocation is still unverified; the operation remains blocked and this command did not execute deletion. A later separately authorized execution will mark the request partially completed if revocation remains unverified.\n");
  });
}

async function revokeGoogleCredential(db: ReturnType<typeof getDatabase>["db"], targetUserId: string) {
  const [account] = await db.select({ accessToken: accounts.access_token, refreshToken: accounts.refresh_token, expiresAt: accounts.expires_at }).from(accounts).where(and(eq(accounts.userId, targetUserId), eq(accounts.provider, "google"))).limit(1);
  const token = account?.refreshToken || account?.accessToken;
  const credentialResult = classifyOAuthCredential({ token, expiresAt: account?.refreshToken ? null : account?.expiresAt });
  return credentialResult ?? requestOAuthRevocation({ token: token! });
}

async function removeOwnedObjects(db: ReturnType<typeof getDatabase>["db"], targetUserId: string) {
  const posts = await db.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId));
  const postIds = posts.map((row) => row.id);
  const attachments = postIds.length ? await db.select({ objectKey: communityPostAttachments.objectKey }).from(communityPostAttachments).where(inArray(communityPostAttachments.postId, postIds)) : [];
  const uploads = await db.select({ objectKey: communityUploads.objectKey, processedObjectKey: communityUploads.processedObjectKey }).from(communityUploads).where(eq(communityUploads.ownerUserId, targetUserId));
  const objectKeys = new Set([...attachments.map((row) => row.objectKey), ...uploads.flatMap((row) => [row.objectKey, row.processedObjectKey].filter((key): key is string => Boolean(key)))]);
  if (objectKeys.size && (!process.env.R2_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY || !process.env.R2_BUCKET_NAME)) throw new Error("storage_unavailable");
  if (!objectKeys.size) return;
  const client = new S3Client({
    region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! },
  });
  try {
    for (const key of objectKeys) {
      try { await client.send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key })); }
      catch { throw new Error("storage_delete_failed"); }
    }
  } finally { client.destroy(); }
}

async function finishDeletion(db: ReturnType<typeof getDatabase>["db"], operationId: string, adminUserId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`);
    const [operation] = await tx.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).for("update").limit(1);
    if (!operation?.targetUserId || !["processing", "blocked"].includes(operation.status)
      || (!operation.googleRevokedAt && !operation.googleManualReviewedAt && !operation.googleRevocationUnverifiedAcceptedAt)
      || !operation.storageCompletedAt) throw new Error("integrity_check_failed");
    const targetUserId = operation.targetUserId;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${targetUserId}`}, 0))`);
    const [request] = await tx.select({ requestType: privacyRequests.requestType, status: privacyRequests.status, identityVerificationStatus: privacyRequests.identityVerificationStatus, targetUserId: privacyRequests.requesterUserId })
      .from(privacyRequests).where(eq(privacyRequests.id, operation.requestId)).for("update").limit(1);
    if (!request || request.requestType !== "deletion" || request.identityVerificationStatus !== "verified" || request.targetUserId !== targetUserId
      || ["completed", "partially_completed", "rejected"].includes(request.status)) throw new Error("integrity_check_failed");
    const [current] = await tx.select({ id: users.id }).from(users).where(eq(users.id, targetUserId)).for("update").limit(1);
    if (!current) throw new Error("integrity_check_failed");
    const postIds = (await tx.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId)).for("update")).map((post) => post.id);
    const finalManifest = await collectDeletionManifest(tx, operation.requestId, targetUserId);
    if (finalManifest.manifestDigest !== operation.manifestDigest) throw new Error("manifest_changed");
    const ownedRequests = await tx.select({ id: privacyRequests.id }).from(privacyRequests).where(eq(privacyRequests.requesterUserId, targetUserId));
    const ownedRequestIds = ownedRequests.map((row) => row.id);
    const eventCondition = ownedRequestIds.length
      ? or(eq(privacyRequestEvents.actorUserId, targetUserId), inArray(privacyRequestEvents.requestId, ownedRequestIds))
      : eq(privacyRequestEvents.actorUserId, targetUserId);
    await tx.update(privacyRequestEvents).set({ note: null, actorUserId: null }).where(eventCondition);
    await tx.update(privacyRequests).set({ requesterUserId: null, resolutionSummary: null }).where(eq(privacyRequests.requesterUserId, targetUserId));
    await tx.update(privacyRequests).set({ createdByUserId: null }).where(eq(privacyRequests.createdByUserId, targetUserId));
    await tx.update(privacyRequests).set({ updatedByUserId: null }).where(eq(privacyRequests.updatedByUserId, targetUserId));
    await tx.update(communityPostReports).set({ reporterUserId: null, explanation: null }).where(eq(communityPostReports.reporterUserId, targetUserId));
    await tx.update(communityPostAuditEvents).set({ actorUserId: null }).where(eq(communityPostAuditEvents.actorUserId, targetUserId));
    await tx.update(communityModerationEvents).set({ actorUserId: null, subjectUserId: null, note: null, metadata: null }).where(or(
      eq(communityModerationEvents.actorUserId, targetUserId), eq(communityModerationEvents.subjectUserId, targetUserId),
    ));
    if (postIds.length) await tx.update(communityModerationEvents).set({ note: null, metadata: null }).where(inArray(communityModerationEvents.postId, postIds));
    await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
    await tx.delete(users).where(eq(users.id, targetUserId));
    const [remaining] = await tx.select({ id: users.id }).from(users).where(eq(users.id, targetUserId)).limit(1);
    if (remaining) throw new Error("integrity_check_failed");
    const [remainingAccount] = await tx.select({ userId: accounts.userId }).from(accounts).where(eq(accounts.userId, targetUserId)).limit(1);
    const [remainingSession] = await tx.select({ userId: sessions.userId }).from(sessions).where(eq(sessions.userId, targetUserId)).limit(1);
    const [remainingPost] = await tx.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId)).limit(1);
    const [remainingUpload] = await tx.select({ id: communityUploads.id }).from(communityUploads).where(eq(communityUploads.ownerUserId, targetUserId)).limit(1);
    const [remainingReport] = await tx.select({ id: communityPostReports.id }).from(communityPostReports).where(eq(communityPostReports.reporterUserId, targetUserId)).limit(1);
    const [remainingPrivacyLink] = await tx.select({ id: privacyRequests.id }).from(privacyRequests).where(eq(privacyRequests.requesterUserId, targetUserId)).limit(1);
    if (remainingAccount || remainingSession || remainingPost || remainingUpload || remainingReport || remainingPrivacyLink) throw new Error("integrity_check_failed");
    const oauthUnverified = !!operation.googleRevocationUnverifiedAcceptedAt;
    const resolvedAt = new Date();
    await tx.update(privacyRequests).set({
      status: oauthUnverified ? "partially_completed" : "completed",
      identityVerificationStatus: "verified",
      resolvedAt,
      resolutionCode: oauthUnverified ? "manual_deletion_oauth_unverified" : "manual_deletion_completed",
      resolutionSummary: oauthUnverified ? "WERKS account data was deleted. Google OAuth revocation could not be independently confirmed; the requester was advised to remove WERKS from Google Account connections." : null,
      updatedByUserId: null,
      updatedAt: resolvedAt,
    }).where(eq(privacyRequests.id, operation.requestId));
    await tx.insert(privacyRequestEvents).values({ requestId: operation.requestId, actorUserId: adminUserId, action: "manual_account_deletion_completed", reasonCode: oauthUnverified ? "google_revocation_unverified" : "verified_and_postchecked" });
    await tx.update(privacyDeletionOperations).set({ status: "completed", completedAt: new Date(), targetUserId: null, updatedAt: new Date(), failureCode: null }).where(eq(privacyDeletionOperations.id, operationId));
    await tx.insert(privacyAdminAuthEvents).values({ actorUserId: adminUserId, requestId: operation.requestId, operationId, eventType: "deletion_completed", reasonCode: oauthUnverified ? "completed_oauth_unverified" : "verified_and_postchecked" });
  }, { isolationLevel: "serializable" });
}

async function main() {
  const [command, arg1, arg2] = process.argv.slice(2);
  if (command === "help" || !command) {
    stdout.write("WERKS local privacy operator CLI\nCommands: enroll <adminUserId>, recover <adminUserId>, verify-admin <adminUserId>, approve <privacyRequestId> <adminUserId>, execute <operationId> <adminUserId>, review-google-removal <operationId>, accept-unverified-google-revocation <operationId>\nManual removal review requires verified Google Account UI evidence; unverified-provider resolution requires explicit risk acknowledgement. Both require sole-admin authorization, fresh TOTP, and operation/target/manifest-bound confirmation.\n");
    return;
  }
  if (command === "enroll" && arg1) {
    await enroll(arg1);
    return;
  }
  assertDevelopmentTarget();
  if (!isDeletionCliEnabled()) throw new Error("Blocked: workflow and CLI feature flags are disabled.");
  if (command === "recover" && arg1) await recover(arg1);
  else if (command === "verify-admin" && arg1) await verifyAdmin(arg1);
  else if (command === "approve" && arg1 && arg2) await approve(arg1, arg2);
  else if (command === "execute" && arg1 && arg2) await execute(arg1, arg2);
  else if (command === "review-google-removal" && arg1 && !arg2) await manualGoogleRemovalReview(arg1, "removed");
  else if (command === "accept-unverified-google-revocation" && arg1 && !arg2) await manualGoogleRemovalReview(arg1, "unverified");
  else throw new Error("Invalid command arguments. Use 'help'.");
}

main().catch((error: unknown) => {
  if (error instanceof DeletionSchedulingError) {
    console.error(`Operation failed [${error.diagnosticCode}]. No confirmation text or personal data was logged.`);
  } else {
    console.error("Operation failed. Sensitive diagnostic details are intentionally not logged; inspect only sanitized operation status.");
  }
  process.exitCode = 1;
});
