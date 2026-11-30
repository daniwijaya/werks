import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rmdir, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import dotenv from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import {
  accounts, communityAccountRestrictions, communityModerationEvents, communityPostAppreciations,
  communityPostBookmarks, communityPostReports, communityPosts, privacyAdminAuthEvents,
  privacyAdminAuthenticators, privacyDeletionOperations, privacyRequestEvents, privacyRequests, users,
} from "../db/schema.ts";
import { collectPrivacyExport, appendPrivacyExportAudit } from "../lib/privacy-data-export-store.ts";
import { decryptPrivacyExport, writeEncryptedPrivacyExport, isPrivacyExportCliEnabled } from "../lib/privacy-data-export.ts";
import { isPrivacyAdminAllowed } from "../lib/privacy-deletion-policy.ts";
import { consumeTotpStep, isAuthenticatorLocked, recordTotpFailure } from "../lib/privacy-admin-authenticator.ts";
import { createTotpSecret, decryptTotpSecret, encryptTotpSecret, totpForStep, verifyTotp } from "../lib/privacy-totp.ts";
import { collectDeletionManifest } from "../lib/privacy-deletion-manifest.ts";

dotenv.config({ path: [".env.local", ".env"] });

const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const scheduledOperationId = "9442478c-e2f3-47a1-ace6-1518bf94ffd2";
const requiredDisabledFlags = [
  "PRIVACY_DATA_EXPORT_CLI_ENABLED", "SELF_SERVICE_ACCOUNT_DELETION_ENABLED",
  "PRIVACY_DELETION_WORKFLOW_ENABLED", "PRIVACY_MANUAL_DELETION_CLI_ENABLED",
  "PRIVACY_DELETION_EXECUTION_ENABLED", "PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED",
];

function assertSafeEnvironment() {
  assert.equal(process.env.PRIVACY_REQUESTS_ENABLED, "true", "Privacy Requests must remain enabled");
  for (const flag of requiredDisabledFlags) assert.notEqual(process.env[flag], "true", `${flag} must remain disabled`);
  const direct = new URL(process.env.DIRECT_URL ?? "invalid:");
  const pooled = new URL(process.env.DATABASE_URL ?? "invalid:");
  assert.equal(direct.hostname, directHost, "DIRECT_URL is not the pinned development endpoint");
  assert.equal(pooled.hostname, pooledHost, "DATABASE_URL is not the pinned pooled development endpoint");
  assert.equal(direct.pathname, "/neondb");
  assert.equal(pooled.pathname, "/neondb");
  assert.ok(["postgres:", "postgresql:"].includes(direct.protocol));
  assert.ok(["postgres:", "postgresql:"].includes(pooled.protocol));
  assert.equal(isPrivacyExportCliEnabled(process.env), false, "The operator export CLI gate must stay disabled during fixture tests");
}

async function readScheduledOperation(db: ReturnType<typeof getDatabase>["db"]) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    const [identity] = await tx.select({ database: sql<string>`current_database()` }).from(users).limit(1);
    assert.equal(identity?.database, "neondb", "Connected database name mismatch");
    const [operation] = await tx.select({
      id: privacyDeletionOperations.id, requestId: privacyDeletionOperations.requestId,
      targetUserId: privacyDeletionOperations.targetUserId, operation: privacyDeletionOperations.operation,
      status: privacyDeletionOperations.status, manifestDigest: privacyDeletionOperations.manifestDigest,
      waitUntil: privacyDeletionOperations.waitUntil, createdAt: privacyDeletionOperations.createdAt,
      updatedAt: privacyDeletionOperations.updatedAt,
    }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, scheduledOperationId)).limit(1);
    assert.ok(operation, "The previously scheduled deletion operation is missing");
    assert.equal(operation.operation, "account_deletion");
    assert.equal(operation.status, "waiting");
    assert.ok(operation.targetUserId);
    const manifest = await collectDeletionManifest(tx, operation.requestId, operation.targetUserId);
    assert.equal(manifest.manifestDigest, operation.manifestDigest, "The scheduled deletion manifest no longer matches current records");
    return {
      id: operation.id, requestId: operation.requestId, targetUserId: operation.targetUserId,
      operation: operation.operation, status: operation.status, manifestDigest: operation.manifestDigest,
      waitUntil: operation.waitUntil.toISOString(), createdAt: operation.createdAt.toISOString(),
      updatedAt: operation.updatedAt.toISOString(), identityRecordCount: manifest.identityRecordCount,
    };
  });
}

async function verifyConfiguredAdministrator(db: ReturnType<typeof getDatabase>["db"]) {
  const allowlist = (process.env.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  assert.ok(allowlist.length > 0, "No administrator is configured in the allowlist");
  const existing = await db.select({ id: users.id }).from(users).where(inArray(users.id, allowlist));
  assert.equal(existing.length, allowlist.length, "An allowlisted administrator account is missing");
  const active = await db.select({ userId: privacyAdminAuthenticators.userId }).from(privacyAdminAuthenticators).where(and(
    inArray(privacyAdminAuthenticators.userId, allowlist), eq(privacyAdminAuthenticators.status, "active"),
  ));
  assert.ok(active.length > 0, "No allowlisted administrator has an active authenticator enrollment");
  return { allowlistCount: allowlist.length, activeAuthenticatorCount: active.length };
}

async function main() {
  assertSafeEnvironment();
  const { db, client } = getDatabase();
  let temporaryRoot: string | undefined;
  let output: { directory: string; outputPath: string } | undefined;
  const fixture = {
    adminId: `export-uat-admin-${randomUUID()}`,
    ownerId: `export-uat-owner-${randomUUID()}`,
    thirdPartyId: `export-uat-third-${randomUUID()}`,
    requestId: randomUUID(),
    secondaryRequestId: randomUUID(),
    unlinkedRequestId: randomUUID(),
    deletionRequestId: randomUUID(),
    ownPostId: randomUUID(),
    thirdPartyPostId: randomUUID(),
    thirdPartyReportId: randomUUID(),
    syntheticOperationId: randomUUID(),
    emailMarker: `synthetic-${randomUUID()}@example.invalid`,
    postMarker: `synthetic-owned-post-${randomUUID()}`,
    secretMarker: `SYNTHETIC_OAUTH_SECRET_${randomUUID()}`,
    privateThirdPartyMarker: `SYNTHETIC_THIRD_PARTY_PRIVATE_${randomUUID()}`,
  };
  const inserted = { users: false, requests: false, exportFile: false };
  const syntheticKey = Buffer.alloc(32, 0x5a);
  let secret = createTotpSecret();
  const now = new Date();
  const step = Math.floor(now.getTime() / 30_000);
  const code = totpForStep(secret, step);
  const encryptedSecret = encryptTotpSecret(secret, syntheticKey);
  const passphrase = Buffer.from(`synthetic-export-test-${randomUUID()}-not-a-real-secret`, "utf8");
  let scheduledBefore: Awaited<ReturnType<typeof readScheduledOperation>> | undefined;
  let configuredAdministrator: Awaited<ReturnType<typeof verifyConfiguredAdministrator>> | undefined;
  let authChecks = 0;
  let dataChecks = 0;
  let auditChecks = 0;
  let fileChecks = 0;
  let stage = "scheduled_operation_preflight";

  try {
    configuredAdministrator = await verifyConfiguredAdministrator(db);
    scheduledBefore = await readScheduledOperation(db);
    stage = "synthetic_fixture_creation";
    await db.transaction(async (tx) => {
      await tx.insert(users).values([
        { id: fixture.adminId, name: "Synthetic Export Admin", email: `admin-${randomUUID()}@example.invalid` },
        { id: fixture.ownerId, name: "Synthetic Export Owner", email: fixture.emailMarker },
        { id: fixture.thirdPartyId, name: "Synthetic Third Party", email: `third-${randomUUID()}@example.invalid` },
      ]);
      inserted.users = true;
      await tx.insert(privacyAdminAuthenticators).values({
        userId: fixture.adminId, encryptedSecret: encryptedSecret.ciphertext, nonce: encryptedSecret.nonce,
        status: "active", enrolledAt: now, failedAttempts: 0,
      });
      await tx.insert(privacyRequests).values([
        { id: fixture.requestId, reference: `UAT-EXPORT-${randomUUID()}`, requestType: "export", status: "in_progress", identityVerificationStatus: "verified", requesterUserId: fixture.ownerId, verifiedAt: now },
        { id: fixture.secondaryRequestId, reference: `UAT-ACCESS-${randomUUID()}`, requestType: "access", status: "completed", identityVerificationStatus: "verified", requesterUserId: fixture.ownerId, verifiedAt: now },
        { id: fixture.unlinkedRequestId, reference: `UAT-UNLINKED-${randomUUID()}`, requestType: "export", status: "in_progress", identityVerificationStatus: "verified", requesterUserId: null, verifiedAt: now },
        { id: fixture.deletionRequestId, reference: `UAT-DELETION-${randomUUID()}`, requestType: "deletion", status: "in_progress", identityVerificationStatus: "verified", requesterUserId: fixture.ownerId, verifiedAt: now },
      ]);
      inserted.requests = true;
      await tx.insert(privacyRequestEvents).values([
        { requestId: fixture.requestId, action: "synthetic_request_verified", reasonCode: "synthetic_fixture", note: fixture.privateThirdPartyMarker },
        { requestId: fixture.secondaryRequestId, action: "synthetic_access_request", reasonCode: "synthetic_fixture" },
      ]);
      await tx.insert(accounts).values({
        userId: fixture.ownerId, type: "oauth", provider: "google", providerAccountId: randomUUID(),
        refresh_token: `${fixture.secretMarker}_REFRESH`, access_token: `${fixture.secretMarker}_ACCESS`,
        id_token: `${fixture.secretMarker}_ID`, token_type: "Bearer", scope: "openid email profile",
      });
      await tx.insert(communityPosts).values([
        { id: fixture.ownPostId, authorId: fixture.ownerId, content: fixture.postMarker, externalUrl: "https://example.invalid/job", externalLinkText: "Synthetic listing", category: "UI/UX Design", status: "published", moderationStatus: "approved", publishedAt: now },
        { id: fixture.thirdPartyPostId, authorId: fixture.thirdPartyId, content: fixture.privateThirdPartyMarker, status: "published", moderationStatus: "approved", publishedAt: now },
      ]);
      await tx.insert(communityPostAppreciations).values({ postId: fixture.thirdPartyPostId, userId: fixture.ownerId });
      await tx.insert(communityPostBookmarks).values({ postId: fixture.thirdPartyPostId, userId: fixture.ownerId });
      await tx.insert(communityPostReports).values({
        id: fixture.thirdPartyReportId, postId: fixture.thirdPartyPostId, reporterUserId: fixture.ownerId,
        publicReference: `UAT-REPORT-${randomUUID()}`, reason: "other", explanation: fixture.privateThirdPartyMarker,
      });
      await tx.insert(communityModerationEvents).values({
        subjectUserId: fixture.ownerId, actorUserId: fixture.thirdPartyId, actorType: "admin", action: "synthetic_review",
        reasonCode: "synthetic_fixture", note: fixture.privateThirdPartyMarker,
      });
      await tx.insert(communityAccountRestrictions).values({ userId: fixture.ownerId, restrictionType: "suspended", active: false, reasonCode: "synthetic_fixture", expiresAt: new Date(now.getTime() + 60_000) });
    });
    inserted.requests = true;

    // Exercise the database-backed RFC 6238 step-up path using this throwaway authenticator.
    stage = "synthetic_admin_totp_and_audit";
    assert.equal(isPrivacyAdminAllowed(fixture.adminId, fixture.adminId), true);
    assert.equal(isPrivacyAdminAllowed(fixture.ownerId, fixture.adminId), false);
    const [storedAuthenticator] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixture.adminId));
    assert.ok(storedAuthenticator);
    assert.equal(isAuthenticatorLocked(storedAuthenticator.lockedUntil, now), false);
    const decodedSecret = decryptTotpSecret(storedAuthenticator.encryptedSecret, storedAuthenticator.nonce, syntheticKey);
    assert.equal(decodedSecret, secret);
    const matchedStep = verifyTotp(decodedSecret, code, now.getTime(), storedAuthenticator.lastAcceptedStep, 1);
    assert.equal(matchedStep, step);
    assert.equal(await consumeTotpStep(db, fixture.adminId, step, now), true);
    assert.equal(await consumeTotpStep(db, fixture.adminId, step, now), false, "TOTP replay must be rejected");
    assert.equal(verifyTotp(decodedSecret, "not-an-otp", now.getTime(), step, 1), null);
    await recordTotpFailure(db, fixture.adminId, now, "totp_invalid");
    const authEvents = await db.select({ eventType: privacyAdminAuthEvents.eventType, reasonCode: privacyAdminAuthEvents.reasonCode })
      .from(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, fixture.adminId));
    assert.ok(authEvents.some((event) => event.eventType === "authenticator_verification_succeeded"));
    assert.ok(authEvents.some((event) => event.eventType === "authenticator_verification_failed"));
    assert.equal(authEvents.some((event) => event.reasonCode === code || event.reasonCode === secret), false);
    authChecks += 1;

    stage = "verified_export_collection";
    const eligibility = await collectPrivacyExport(db, fixture.requestId);
    assert.equal(eligibility.targetUserId, fixture.ownerId);
    assert.equal(eligibility.requestReference.startsWith("UAT-EXPORT-"), true);
    stage = "ineligible_request_rejection";
    await assert.rejects(() => collectPrivacyExport(db, fixture.unlinkedRequestId), /request_not_verified_or_unlinked/);
    await assert.rejects(() => collectPrivacyExport(db, fixture.deletionRequestId), /request_type_mismatch/);

    stage = "ownership_and_secret_exclusion_assertions";
    const exportJson = JSON.stringify(eligibility.payload);
    stage = "owner_profile_inclusion";
    assert.ok(exportJson.includes(fixture.emailMarker));
    stage = "owner_post_inclusion";
    assert.ok(exportJson.includes(fixture.postMarker));
    stage = "sensitive_and_third_party_text_exclusion";
    assert.equal(exportJson.includes(fixture.secretMarker), false);
    assert.equal(exportJson.includes(fixture.privateThirdPartyMarker), false);
    const payload = eligibility.payload as unknown as { community: { posts: Array<{ id: string }>; appreciationsGiven: Array<{ postId: string }>; bookmarksSaved: Array<{ postId: string }>; reportsSubmitted: Array<{ publicReference: string }> } };
    stage = "owner_post_scope";
    assert.deepEqual(payload.community.posts.map((post) => post.id), [fixture.ownPostId]);
    stage = "owner_interaction_scope";
    assert.deepEqual(payload.community.appreciationsGiven.map((item) => item.postId), [fixture.thirdPartyPostId]);
    assert.deepEqual(payload.community.bookmarksSaved.map((item) => item.postId), [fixture.thirdPartyPostId]);
    stage = "submitted_report_scope";
    assert.equal(payload.community.reportsSubmitted.length, 1);
    stage = "credential_and_internal_field_exclusion";
    assert.ok(!exportJson.includes("providerAccountId"));
    assert.ok(!exportJson.includes("access_token"));
    assert.ok(!exportJson.includes("refresh_token"));
    assert.ok(!exportJson.includes("id_token"));
    assert.equal(/"explanation"\s*:/u.test(exportJson), false);
    assert.ok(!exportJson.includes("actorUserId"));
    dataChecks += 1;

    stage = "active_deletion_operation_exclusion";
    await db.insert(privacyDeletionOperations).values({
      id: fixture.syntheticOperationId, requestId: fixture.deletionRequestId, targetUserId: fixture.ownerId,
      operation: "account_deletion", status: "waiting", manifestDigest: "a".repeat(64),
      waitUntil: new Date(now.getTime() + 86_400_000),
    });
    await assert.rejects(() => collectPrivacyExport(db, fixture.requestId), /active_deletion_operation_export_blocked/);
    await assert.rejects(() => appendPrivacyExportAudit(db, fixture.requestId, fixture.ownerId, fixture.adminId), /active_deletion_operation_export_blocked/);
    await db.delete(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, fixture.syntheticOperationId));

    stage = "encrypted_file_round_trip_and_permissions";
    temporaryRoot = await mkdtemp(join(tmpdir(), "werks-export-uat-"));
    output = await writeEncryptedPrivacyExport(eligibility.payload, passphrase, temporaryRoot);
    inserted.exportFile = true;
    stage = "encrypted_file_permissions";
    const metadata = await stat(output.outputPath);
    assert.equal(metadata.mode & 0o777, 0o600);
    stage = "ciphertext_plaintext_exclusion";
    const ciphertext = await readFile(output.outputPath);
    assert.equal(ciphertext.includes(Buffer.from(fixture.emailMarker)), false);
    assert.equal(ciphertext.includes(Buffer.from(fixture.postMarker)), false);
    stage = "encrypted_payload_decryption";
    const decrypted = decryptPrivacyExport(ciphertext, passphrase);
    assert.equal(JSON.stringify(decrypted), JSON.stringify(eligibility.payload));
    fileChecks += 1;

    stage = "privacy_request_audit_history";
    await appendPrivacyExportAudit(db, fixture.requestId, fixture.ownerId, fixture.adminId);
    const audit = await db.select({ action: privacyRequestEvents.action, reasonCode: privacyRequestEvents.reasonCode, note: privacyRequestEvents.note })
      .from(privacyRequestEvents).where(and(eq(privacyRequestEvents.requestId, fixture.requestId), eq(privacyRequestEvents.action, "data_export_file_created")));
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.reasonCode, "encrypted_local_json");
    assert.equal(audit[0]?.note?.includes(fixture.emailMarker), false);
    const [requestAfterAudit] = await db.select({ status: privacyRequests.status }).from(privacyRequests).where(eq(privacyRequests.id, fixture.requestId));
    assert.equal(requestAfterAudit?.status, "in_progress", "Export generation must not complete the privacy request");
    auditChecks += 1;

    // The fixtures above committed for the duration of the controlled integration run; delete them explicitly.
    stage = "synthetic_fixture_cleanup";
    await db.transaction(async (tx) => {
      await tx.delete(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, fixture.syntheticOperationId));
      await tx.delete(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, fixture.adminId));
      await tx.delete(communityModerationEvents).where(inArray(communityModerationEvents.subjectUserId, [fixture.adminId, fixture.ownerId, fixture.thirdPartyId]));
      await tx.delete(privacyRequests).where(inArray(privacyRequests.id, [fixture.requestId, fixture.secondaryRequestId, fixture.unlinkedRequestId, fixture.deletionRequestId]));
      await tx.delete(users).where(inArray(users.id, [fixture.adminId, fixture.ownerId, fixture.thirdPartyId]));
    });
    inserted.users = false;
    inserted.requests = false;

    const scheduledAfter = await readScheduledOperation(db);
    assert.deepEqual(scheduledAfter, scheduledBefore, "Scheduled deletion operation or manifest changed during export UAT");
    await unlink(output!.outputPath);
    await rmdir(output!.directory);
    output = undefined;
    inserted.exportFile = false;
    await rmdir(temporaryRoot!);
    temporaryRoot = undefined;

    const [fixtureUsers] = await db.select({ count: sql<number>`count(*)::int` }).from(users).where(inArray(users.id, [fixture.adminId, fixture.ownerId, fixture.thirdPartyId]));
    const [fixtureRequests] = await db.select({ count: sql<number>`count(*)::int` }).from(privacyRequests).where(inArray(privacyRequests.id, [fixture.requestId, fixture.secondaryRequestId, fixture.unlinkedRequestId, fixture.deletionRequestId]));
    const [fixtureEvents] = await db.select({ count: sql<number>`count(*)::int` }).from(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, fixture.adminId));
    const [fixturePosts] = await db.select({ count: sql<number>`count(*)::int` }).from(communityPosts).where(inArray(communityPosts.id, [fixture.ownPostId, fixture.thirdPartyPostId]));
    const [fixtureOperations] = await db.select({ count: sql<number>`count(*)::int` }).from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, fixture.syntheticOperationId));
    assert.deepEqual([fixtureUsers?.count, fixtureRequests?.count, fixtureEvents?.count, fixturePosts?.count, fixtureOperations?.count], [0, 0, 0, 0, 0]);

    console.log(JSON.stringify({
      databaseTarget: "werks-c3-dev/neondb (host pinned; pooled connection) verified",
      configuredAdministrator: "allowlisted account and active TOTP enrollment confirmed without reading its secret",
      configuredAdministratorCounts: configuredAdministrator,
      exportCliGateRemainedDisabled: true,
      deletionAndEnrollmentGatesRemainedDisabled: true,
      syntheticAdministratorAllowlistAndTotp: "passed (encrypted fixture secret; success audit, invalid attempt audit, replay rejected)",
      verifiedLinkedExportEligibility: "passed; unlinked and wrong request type rejected",
      exportOwnershipAndFieldAllowlist: "passed; owner records included, third-party content/details, OAuth token markers and internal notes excluded",
      activeDeletionProtection: "passed; synthetic waiting deletion operation blocked collection and audit",
      encryptionDecryptionAndFilePermissions: "passed (AES-GCM round-trip, ciphertext contains no plaintext marker, mode 0600)",
      privacyRequestAudit: "passed; minimized export-created event appended; request remained in progress",
      temporaryFileAndFixtureCleanup: "passed",
      scheduledDeletionOperationUnchanged: "passed (status, timestamps, request/target binding and manifest digest identical)",
      syntheticChecks: { authChecks, dataChecks, fileChecks, auditChecks },
    }));
  } catch (error) {
    if (output) {
      await unlink(output.outputPath).catch(() => undefined);
      await rmdir(output.directory).catch(() => undefined);
    }
    if (temporaryRoot) await rmdir(temporaryRoot).catch(() => undefined);
    if (inserted.users || inserted.requests) {
      await db.transaction(async (tx) => {
        await tx.delete(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, fixture.syntheticOperationId));
        await tx.delete(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, fixture.adminId));
        await tx.delete(communityModerationEvents).where(inArray(communityModerationEvents.subjectUserId, [fixture.adminId, fixture.ownerId, fixture.thirdPartyId]));
        await tx.delete(privacyRequests).where(inArray(privacyRequests.id, [fixture.requestId, fixture.secondaryRequestId, fixture.unlinkedRequestId, fixture.deletionRequestId]));
        await tx.delete(users).where(inArray(users.id, [fixture.adminId, fixture.ownerId, fixture.thirdPartyId]));
      }).catch(() => undefined);
    }
    const databaseCode = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code)
      ? error.code
      : "unavailable";
    console.error(`Privacy export DB UAT failed at ${stage} [database_code:${databaseCode}]. No fixture data, tokens, codes or credentials were logged.`);
    process.exitCode = 1;
  } finally {
    syntheticKey.fill(0);
    passphrase.fill(0);
    secret = "";
    await client.end({ timeout: 2 }).catch(() => undefined);
  }
}

main().catch(() => {
  console.error("Privacy export DB UAT preflight failed [safe_environment_check_failed]. No credentials were logged.");
  process.exitCode = 1;
});
