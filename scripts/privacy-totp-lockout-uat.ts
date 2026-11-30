import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq } from "drizzle-orm";
import * as schema from "../db/schema.ts";
import { privacyAdminAuthEvents, privacyAdminAuthenticators, privacyAdminRecoveryCodes, users } from "../db/schema.ts";
import { consumeTotpStep, isAuthenticatorLocked, recoverAuthenticatorWithCodeHash, recordTotpFailure, TOTP_FAILURE_WINDOW_MS, TOTP_LOCKOUT_MS, TOTP_MAX_FAILURES } from "../lib/privacy-admin-authenticator.ts";
import { hashRecoveryCode, totpForStep, verifyTotp } from "../lib/privacy-totp.ts";
import { isTotpEnrollmentEnabled } from "../lib/privacy-deletion-policy.ts";

dotenv.config({ path: [".env.local", ".env"] });

const expectedDirectHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const expectedPooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const protectedFlags = [
  "SELF_SERVICE_ACCOUNT_DELETION_ENABLED",
  "PRIVACY_DELETION_WORKFLOW_ENABLED",
  "PRIVACY_MANUAL_DELETION_CLI_ENABLED",
  "PRIVACY_DELETION_EXECUTION_ENABLED",
  "PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED",
];
let currentStage = "startup";
let failureStage: string | null = null;
let failureCheck: string | null = null;
let failureCode: string | null = null;
let failureKind: string | null = null;
let failureSummary: string | null = null;

function assertPreflight() {
  if (!process.env.DIRECT_URL || !process.env.DATABASE_URL) throw new Error("Blocked: both dev database endpoints are required.");
  const direct = new URL(process.env.DIRECT_URL);
  const pooled = new URL(process.env.DATABASE_URL);
  if (direct.hostname !== expectedDirectHost || direct.pathname !== "/neondb" || pooled.hostname !== expectedPooledHost || pooled.pathname !== "/neondb") {
    throw new Error("Blocked: test harness only supports the owner-verified werks-c3-dev endpoints.");
  }
  if (!["postgres:", "postgresql:"].includes(direct.protocol) || !["postgres:", "postgresql:"].includes(pooled.protocol)) {
    throw new Error("Blocked: test harness requires PostgreSQL endpoints.");
  }
  if (protectedFlags.some((flag) => process.env[flag] === "true")) throw new Error("Blocked: a protected deletion or enrollment feature gate is enabled.");
}

function check(condition: unknown, label: string) {
  failureCheck = label;
  if (!condition) throw new Error(`Failed assertion: ${label}`);
  console.log(`PASS: ${label}`);
  failureCheck = null;
}

function safeTypeMismatch(error: unknown) {
  let value: unknown = error;
  for (let depth = 0; depth < 4 && typeof value === "object" && value !== null; depth += 1) {
    const message = "message" in value ? String(value.message) : "";
    const column = message.match(/column "([a-z_]+)" is of type ([a-z ]+) but expression is of type ([a-z ]+)/i);
    if (column) return `column ${column[1]} type mismatch (${column[2]} / ${column[3]})`;
    const cases = message.match(/CASE types ([a-z ]+) and ([a-z ]+) cannot be matched/i);
    if (cases) return `CASE type mismatch (${cases[1]} / ${cases[2]})`;
    value = "cause" in value ? value.cause : null;
  }
  return null;
}

function safeFailureQuery(error: unknown) {
  if (!(error instanceof Error) || !error.message.startsWith("Failed query:")) return null;
  return error.message.split("\n", 1)[0].replace(/^Failed query:\s*/u, "query failed: ").slice(0, 1_500);
}

function safeFailureMessage(error: unknown) {
  let value: unknown = error;
  for (let depth = 0; depth < 5 && typeof value === "object" && value !== null; depth += 1) {
    const message = "message" in value ? String(value.message) : "";
    if (message && !message.startsWith("Failed query:")) {
      let safe = message.split("\n", 1)[0];
      for (const key of ["DIRECT_URL", "DATABASE_URL"]) {
        const secret = process.env[key];
        if (secret) safe = safe.replaceAll(secret, "[redacted]");
      }
      safe = safe.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "[id]").replace(/\b\d{4}-\d\d-\d\dT[^\s]+/g, "[timestamp]");
      return safe.slice(0, 240);
    }
    value = "cause" in value ? value.cause : null;
  }
  return null;
}

function safeSqlState(error: unknown) {
  let value: unknown = error;
  for (let depth = 0; depth < 5 && typeof value === "object" && value !== null; depth += 1) {
    if ("code" in value && /^[0-9A-Z]{5}$/u.test(String(value.code))) return String(value.code);
    value = "cause" in value ? value.cause : null;
  }
  return null;
}

async function main() {
  currentStage = "local fail-closed preflight";
  assertPreflight();
  currentStage = "development database connection";
  const client = postgres(process.env.DIRECT_URL!, { max: 10, connect_timeout: 10, idle_timeout: 5, prepare: false, ssl: "require" });
  const db = drizzle(client, { schema });
  let fixtureId: string | null = null;
  let recoveryFixtureId: string | null = null;
  let fixtureCreated = false;
  let recoveryFixtureCreated = false;
  try {
    currentStage = "database identity verification";
    const [identity] = await client`select current_database() as name`;
    if (identity?.name !== "neondb") throw new Error("Blocked: connected database identity did not match the verified development database.");

    currentStage = "administrator enrollment audit verification";
    const configuredAdmins = (process.env.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
    if (configuredAdmins.length !== 1) throw new Error("Blocked: expected exactly one configured administrator for audit verification.");
    const [enrollmentEvent] = await db.select({ id: privacyAdminAuthEvents.id }).from(privacyAdminAuthEvents).where(and(
      eq(privacyAdminAuthEvents.actorUserId, configuredAdmins[0]),
      eq(privacyAdminAuthEvents.eventType, "authenticator_enrollment_completed"),
    )).limit(1);
    check(Boolean(enrollmentEvent), "administrator enrollment audit event exists");

    currentStage = "synthetic fixture creation";
    fixtureId = `uat-lockout-${randomUUID()}`;
    await db.insert(users).values({ id: fixtureId, name: "Synthetic TOTP lockout UAT fixture" });
    fixtureCreated = true;
    await db.insert(privacyAdminAuthenticators).values({
      userId: fixtureId,
      encryptedSecret: "synthetic-fixture-only",
      nonce: "synthetic-fixture-only",
      status: "active",
      updatedAt: new Date(),
    });

    currentStage = "synthetic recovery fixture creation";
    recoveryFixtureId = `uat-recovery-${randomUUID()}`;
    await db.insert(users).values({ id: recoveryFixtureId, name: "Synthetic TOTP recovery UAT fixture" });
    recoveryFixtureCreated = true;
    await db.insert(privacyAdminAuthenticators).values({
      userId: recoveryFixtureId,
      encryptedSecret: "synthetic-fixture-only",
      nonce: "synthetic-fixture-only",
      status: "active",
      updatedAt: new Date(),
    });
    const recoveryCode = "WERKS-SYNTHETIC-RECOVERY-CODE-ONLY";
    const recoveryCodeHash = hashRecoveryCode(recoveryCode);
    await db.insert(privacyAdminRecoveryCodes).values({ userId: recoveryFixtureId, codeHash: recoveryCodeHash });

    currentStage = "invalid recovery code rejection";
    const invalidRecoveryResult = await recoverAuthenticatorWithCodeHash(db, recoveryFixtureId, hashRecoveryCode("WERKS-SYNTHETIC-INVALID-CODE"), new Date());
    const [afterInvalidRecovery] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, recoveryFixtureId)).limit(1);
    const [unusedRecoveryCode] = await db.select().from(privacyAdminRecoveryCodes).where(eq(privacyAdminRecoveryCodes.userId, recoveryFixtureId)).limit(1);
    check(invalidRecoveryResult === "invalid", "unknown synthetic recovery code is rejected");
    check(afterInvalidRecovery?.status === "active" && afterInvalidRecovery.failedAttempts === 1, "invalid recovery does not revoke the authenticator and increments its limiter");
    check(unusedRecoveryCode?.usedAt === null, "invalid recovery does not consume a valid recovery code");

    currentStage = "single-use recovery and authenticator revocation";
    const recoveryTime = new Date(Date.now() + 1_000);
    check(await recoverAuthenticatorWithCodeHash(db, recoveryFixtureId, recoveryCodeHash, recoveryTime) === "recovered", "valid synthetic recovery code is accepted once");
    const [revokedAuthenticator] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, recoveryFixtureId)).limit(1);
    const [usedRecoveryCode] = await db.select().from(privacyAdminRecoveryCodes).where(eq(privacyAdminRecoveryCodes.userId, recoveryFixtureId)).limit(1);
    check(revokedAuthenticator?.status === "revoked" && revokedAuthenticator.revokedAt?.getTime() === recoveryTime.getTime(), "successful recovery revokes the synthetic authenticator");
    check(usedRecoveryCode?.usedAt?.getTime() === recoveryTime.getTime(), "successful recovery marks the code used");
    const recoveryAuditCount = await client`select count(*)::int as count from privacy_admin_auth_events where actor_user_id = ${recoveryFixtureId} and event_type = 'authenticator_recovery_used'`;
    check(recoveryAuditCount[0]?.count === 1, "successful recovery writes one audit event");

    currentStage = "recovery replay rejection and reenrollment gate";
    check(await recoverAuthenticatorWithCodeHash(db, recoveryFixtureId, recoveryCodeHash, new Date(recoveryTime.getTime() + 1_000)) === "unavailable", "replayed code cannot recover a revoked authenticator");
    const recoveryAuditAfterReplay = await client`select count(*)::int as count from privacy_admin_auth_events where actor_user_id = ${recoveryFixtureId} and event_type = 'authenticator_recovery_used'`;
    check(recoveryAuditAfterReplay[0]?.count === 1, "replay does not create a second successful recovery event");
    check(!isTotpEnrollmentEnabled(process.env), "fresh enrollment remains blocked while its feature gate is disabled");

    currentStage = "five-attempt threshold and active-lock rejection";
    let now = new Date("2026-11-27T00:00:00.000Z");
    const fixtureSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const invalidOtp = ["000000", "999999", "123456"].find((code) => verifyTotp(fixtureSecret, code, now.getTime(), null, 1) === null);
    if (!invalidOtp) throw new Error("Synthetic fixture could not select a known-invalid six-digit OTP.");
    for (let attempt = 1; attempt < TOTP_MAX_FAILURES; attempt += 1) {
      currentStage = `failure update ${attempt}`;
      check(verifyTotp(fixtureSecret, invalidOtp, now.getTime(), null, 1) === null, `synthetic invalid OTP ${attempt} is rejected by TOTP verification`);
      await recordTotpFailure(db, fixtureId, now);
      const [state] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
      check(state?.failedAttempts === attempt && state.lockedUntil === null, `${attempt} synthetic failures counted without premature lockout`);
    }

    currentStage = "failure update 5";
    check(verifyTotp(fixtureSecret, invalidOtp, now.getTime(), null, 1) === null, "fifth synthetic invalid OTP is rejected by TOTP verification");
    await recordTotpFailure(db, fixtureId, now);
    let [state] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    check(state?.failedAttempts === TOTP_MAX_FAILURES, "fifth synthetic failure is counted");
    check(state?.lockedUntil?.getTime() === now.getTime() + TOTP_LOCKOUT_MS, "lockout begins for 15 minutes after the fifth failure");
    check(isAuthenticatorLocked(state!.lockedUntil, now), "locked authenticator rejects verification during lockout");
    check(!(await consumeTotpStep(db, fixtureId, 777, now)), "database refuses successful-step consumption during lockout");

    currentStage = "controlled lockout expiry and successful verification";
    const expiresAt = state!.lockedUntil!;
    check(isAuthenticatorLocked(expiresAt, new Date(expiresAt.getTime() - 1)), "lockout remains active immediately before expiry");
    check(!isAuthenticatorLocked(expiresAt, expiresAt), "lockout expires automatically at its timestamp");
    const validStep = Math.floor(expiresAt.getTime() / 30_000);
    const fixtureCode = totpForStep(fixtureSecret, validStep);
    check(verifyTotp(fixtureSecret, fixtureCode, expiresAt.getTime(), null, 1) === validStep, "synthetic valid TOTP is accepted after lockout expiry");
    check(await consumeTotpStep(db, fixtureId, validStep, expiresAt), "database consumes a fresh TOTP step after lockout expiry");
    check(!(await consumeTotpStep(db, fixtureId, validStep, expiresAt)), "database rejects replay of the consumed TOTP step");
    [state] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    check(state?.failedAttempts === 0 && state.lockedUntil === null && state.lastAcceptedStep === validStep, "successful verification clears lockout state and persists replay counter");

    currentStage = "concurrent failure atomicity";
    await db.update(privacyAdminAuthenticators).set({ failedAttempts: 0, failureWindowStartedAt: null, lockedUntil: null }).where(eq(privacyAdminAuthenticators.userId, fixtureId));
    now = new Date(expiresAt.getTime() + 60_000);
    const concurrentInvalidOtp = ["000000", "999999", "123456"].find((code) => verifyTotp(fixtureSecret, code, now.getTime(), state?.lastAcceptedStep ?? null, 1) === null);
    if (!concurrentInvalidOtp) throw new Error("Synthetic fixture could not select a known-invalid concurrent OTP.");
    check(verifyTotp(fixtureSecret, concurrentInvalidOtp, now.getTime(), state?.lastAcceptedStep ?? null, 1) === null, "synthetic invalid OTP remains rejected before concurrent attempts");
    await Promise.all(Array.from({ length: 10 }, async () => {
      if (verifyTotp(fixtureSecret, concurrentInvalidOtp, now.getTime(), state?.lastAcceptedStep ?? null, 1) !== null) throw new Error("Synthetic OTP unexpectedly verified.");
      return recordTotpFailure(db, fixtureId!, now);
    }));
    [state] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    check(state?.failedAttempts === TOTP_MAX_FAILURES, "concurrent synthetic failures stop counting at the lockout threshold");
    check(isAuthenticatorLocked(state!.lockedUntil, now), "concurrent failures cannot bypass temporary lockout");
    const concurrentLockouts = await client`select count(*)::int as count from privacy_admin_auth_events where actor_user_id = ${fixtureId} and event_type = 'authenticator_lockout_started'`;
    check(concurrentLockouts[0]?.count === 2, "initial and concurrent lockout periods each produce one lockout-started event");
    check(!(await consumeTotpStep(db, fixtureId, validStep + 1, now)), "concurrent valid-step write cannot bypass lockout");

    currentStage = "failure-window reset and audit-schema verification";
    const expiredWindowTime = new Date(now.getTime() + TOTP_FAILURE_WINDOW_MS + 1);
    await recordTotpFailure(db, fixtureId, expiredWindowTime);
    [state] = await db.select().from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    check(state?.failedAttempts === 1 && state.lockedUntil === null, "failure counter resets after the 15-minute failure window expires");

    const [auditConstraint] = await client`select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'privacy_admin_auth_events_type_valid'`;
    check(auditConstraint?.definition?.includes("authenticator_verification_succeeded") === true, "audit constraint allows success events");
    check(auditConstraint?.definition?.includes("authenticator_verification_failed") === true, "audit constraint allows failure events");
    check(auditConstraint?.definition?.includes("authenticator_lockout_started") === true, "audit constraint allows lockout events");

    currentStage = "OTP audit event integrity";
    const fixtureEvents = await client`select event_type, reason_code, count(*)::int as count from privacy_admin_auth_events where actor_user_id = ${fixtureId} group by event_type, reason_code`;
    const eventCount = (type: string, reason: string | null = null) => fixtureEvents.filter((event) => event.event_type === type && (reason === null || event.reason_code === reason)).reduce((sum, event) => sum + event.count, 0);
    check(eventCount("authenticator_verification_succeeded") === 1, "one synthetic OTP success event is recorded");
    check(eventCount("authenticator_verification_failed", "totp_invalid") === TOTP_MAX_FAILURES * 2 + 1, "invalid attempts and the post-expiry reset attempt are audited");
    check(eventCount("authenticator_verification_failed", "totp_replay") === 1, "replayed OTP is recorded as a failed verification");
    check(eventCount("authenticator_lockout_started") === 2, "each lockout period has exactly one start event");

    currentStage = "database audit transaction rollback";
    const beforeRollback = await db.select({ failedAttempts: privacyAdminAuthenticators.failedAttempts }).from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    let auditRejected = false;
    try {
      await db.transaction(async (tx) => {
        await tx.update(privacyAdminAuthenticators).set({ failedAttempts: 4 }).where(eq(privacyAdminAuthenticators.userId, fixtureId!));
        await tx.insert(privacyAdminAuthEvents).values({ actorUserId: fixtureId!, eventType: "synthetic_invalid_event_type" });
      });
    } catch {
      auditRejected = true;
    }
    const afterRollback = await db.select({ failedAttempts: privacyAdminAuthenticators.failedAttempts }).from(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, fixtureId)).limit(1);
    check(auditRejected && afterRollback[0]?.failedAttempts === beforeRollback[0]?.failedAttempts, "audit constraint failure rolls back the paired authenticator update");
  } catch (error) {
    failureStage = currentStage;
    failureCode = safeSqlState(error);
    failureKind = error instanceof Error ? error.name : typeof error;
    failureSummary = safeFailureQuery(error) ?? failureSummary;
    failureSummary = safeFailureMessage(error) ?? failureSummary;
    failureSummary = safeTypeMismatch(error) ?? failureSummary;
    throw error;
  } finally {
    if (fixtureCreated && fixtureId) {
      currentStage = "synthetic fixture cleanup";
      await db.delete(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, fixtureId));
      const [removed] = await db.delete(users).where(eq(users.id, fixtureId)).returning({ id: users.id });
      if (!removed) throw new Error("Synthetic fixture cleanup could not be confirmed.");
      console.log("PASS: synthetic fixture removed");
    }
    if (recoveryFixtureCreated && recoveryFixtureId) {
      currentStage = "synthetic recovery fixture cleanup";
      await db.delete(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.actorUserId, recoveryFixtureId));
      const [removed] = await db.delete(users).where(eq(users.id, recoveryFixtureId)).returning({ id: users.id });
      if (!removed) throw new Error("Synthetic recovery fixture cleanup could not be confirmed.");
      console.log("PASS: synthetic recovery fixture removed");
    }
    await client.end({ timeout: 5 });
  }
}

main().catch(() => {
  console.error(`TOTP lockout UAT harness stopped at: ${failureStage ?? currentStage}${failureCheck ? ` (${failureCheck})` : ""}${failureKind ? ` (${failureKind})` : ""}${failureCode ? ` (database code ${failureCode})` : ""}${failureSummary ? `: ${failureSummary}` : ""}. Sensitive details are suppressed.`);
  process.exitCode = 1;
});
