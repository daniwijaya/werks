import dotenv from "dotenv";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import { privacyAdminAuthEvents, privacyDeletionOperations, privacyRequests, users } from "../db/schema.ts";
import { collectDeletionManifest } from "../lib/privacy-deletion-manifest.ts";
import { createDatabaseDeletionSchedulingStore } from "../lib/privacy-deletion-scheduling-store.ts";
import { DeletionSchedulingError, DELETION_SCHEDULING_DIAGNOSTICS, scheduleDeletionOperation } from "../lib/privacy-deletion-scheduling.ts";
import { PRIVACY_DELETION_WAIT_MS } from "../lib/privacy-deletion-policy.ts";

dotenv.config({ path: [".env.local", ".env"] });

const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const protectedFlags = [
  "SELF_SERVICE_ACCOUNT_DELETION_ENABLED",
  "PRIVACY_DELETION_WORKFLOW_ENABLED",
  "PRIVACY_MANUAL_DELETION_CLI_ENABLED",
  "PRIVACY_DELETION_EXECUTION_ENABLED",
  "PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED",
];
const protectedUserId = "b5949d36-b7cf-40d8-8404-0b19752b748f";
const protectedRequestId = "6179bdc6-65b4-48a2-8dbf-592b294cd61c";

function assertDevConfiguration() {
  let direct: URL;
  let pooled: URL;
  try {
    if (!process.env.DIRECT_URL || !process.env.DATABASE_URL) throw new Error();
    direct = new URL(process.env.DIRECT_URL);
    pooled = new URL(process.env.DATABASE_URL);
  } catch {
    throw new Error("ABORT: development endpoint configuration is unavailable or invalid.");
  }
  const valid = (url: URL, host: string) => ["postgres:", "postgresql:"].includes(url.protocol)
    && url.hostname === host && url.pathname === "/neondb";
  if (!valid(direct, directHost) || !valid(pooled, pooledHost)) {
    throw new Error("ABORT: effective database endpoints do not match werks-c3-dev.");
  }
  if (protectedFlags.some((flag) => process.env[flag] === "true")) {
    throw new Error("ABORT: a protected deletion or enrollment gate is enabled.");
  }
}

function pgCode(error: unknown) {
  if (typeof error !== "object" || error === null) return null;
  if ("code" in error) return String(error.code);
  if ("cause" in error && typeof error.cause === "object" && error.cause !== null && "code" in error.cause) return String(error.cause.code);
  return null;
}

let failureStage = "preflight";
let safeDiagnosticDetails: Record<string, string | boolean> = {};

async function run() {
  if (process.argv[2] !== "--run-synthetic-werks-c3-dev-test") {
    throw new Error("ABORT: explicit synthetic-test switch is required.");
  }
  assertDevConfiguration();
  const { db, client } = getDatabase();
  const syntheticUserIds: string[] = [];
  const syntheticRequestIds: string[] = [];
  const syntheticOperationIds: string[] = [];
  let forcedAuditFailurePgCode: string | null = null;
  let assertionsCompleted = false;
  const setStage = (stage: string) => { failureStage = stage; };
  let protectedBaseline: { digest: string; identityRecordCount: number; requestType: string; status: string; verification: string } | null = null;

  try {
    setStage("database_identity");
    const [identity] = await db.select({ database: sql<string>`current_database()`.as("database_name") }).from(users).limit(1);
    if (identity?.database !== "neondb") throw new Error("ABORT: connected database identity does not match the expected development database.");

    setStage("protected_request_verification");
    const [protectedRequest] = await db.select({
      id: privacyRequests.id,
      requesterUserId: privacyRequests.requesterUserId,
      requestType: privacyRequests.requestType,
      status: privacyRequests.status,
      verification: privacyRequests.identityVerificationStatus,
    }).from(privacyRequests).where(eq(privacyRequests.id, protectedRequestId)).limit(1);
    if (!protectedRequest || protectedRequest.requesterUserId !== protectedUserId
      || protectedRequest.requestType !== "deletion" || protectedRequest.verification !== "verified") {
      throw new Error("ABORT: previously designated request/account binding is not intact.");
    }
    setStage("protected_baseline");
    const protectedManifest = await collectDeletionManifest(db, protectedRequestId, protectedUserId);
    protectedBaseline = {
      digest: protectedManifest.manifestDigest,
      identityRecordCount: protectedManifest.identityRecordCount,
      requestType: protectedRequest.requestType,
      status: protectedRequest.status,
      verification: protectedRequest.verification,
    };
    const [existingOperation] = await db.select({ id: privacyDeletionOperations.id })
      .from(privacyDeletionOperations).where(eq(privacyDeletionOperations.requestId, protectedRequestId)).limit(1);
    if (existingOperation) throw new Error("ABORT: an operation already exists for the protected request.");

    const legacyClockRows = await db.select({ databaseNow: sql<Date>`now()` }).from(users).limit(1);
    const legacyClockProjectionOmitted = !legacyClockRows[0] || !Object.hasOwn(legacyClockRows[0], "databaseNow");
    setStage("database_clock_probe");
    const clockRows = await db.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(users).limit(1);
    const clockValue = clockRows[0]?.databaseNow as unknown;
    safeDiagnosticDetails = {
      clockRowPresent: !!clockRows[0],
      clockProjectionKeyPresent: !!clockRows[0] && Object.hasOwn(clockRows[0], "databaseNow"),
      clockValueType: typeof clockValue,
      clockValueConstructor: typeof clockValue === "object" && clockValue !== null ? clockValue.constructor.name : "none",
    };
    if (typeof clockValue !== "string" || !Number.isFinite(new Date(clockValue).getTime())) throw new Error("ABORT: aliased database clock is not a valid timestamp string.");

    const createFixture = async () => {
      const token = randomUUID();
      const targetUserId = `schedule-fixture-target-${token}`;
      const adminUserId = `schedule-fixture-admin-${token}`;
      syntheticUserIds.push(targetUserId, adminUserId);
      await db.insert(users).values([
        { id: targetUserId, name: "Synthetic scheduling target", email: `${token}.target@scheduling-fixture.invalid` },
        { id: adminUserId, name: "Synthetic scheduling operator", email: `${token}.admin@scheduling-fixture.invalid` },
      ]);
      const [request] = await db.insert(privacyRequests).values({
        reference: `SYNTH-${token}`,
        requestType: "deletion",
        status: "in_progress",
        identityVerificationStatus: "verified",
        requesterUserId: targetUserId,
        verifiedAt: new Date(),
        createdByUserId: adminUserId,
        updatedByUserId: adminUserId,
      }).returning({ id: privacyRequests.id });
      if (!request) throw new Error("Synthetic request fixture was not created.");
      syntheticRequestIds.push(request.id);
      return { token, targetUserId, adminUserId, requestId: request.id };
    };

    setStage("create_success_fixture");
    const successfulFixture = await createFixture();
    setStage("success_manifest");
    const successManifest = await collectDeletionManifest(db, successfulFixture.requestId, successfulFixture.targetUserId);
    setStage("successful_schedule_transaction");
    const success = await scheduleDeletionOperation(createDatabaseDeletionSchedulingStore(db), {
      requestId: successfulFixture.requestId,
      targetUserId: successfulFixture.targetUserId,
      adminUserId: successfulFixture.adminUserId,
      manifestDigest: successManifest.manifestDigest,
      waitMs: PRIVACY_DELETION_WAIT_MS,
    });
    syntheticOperationIds.push(success.operationId);
    assert.ok(success.createdAt instanceof Date);
    assert.equal(success.waitUntil.getTime() - success.createdAt.getTime(), 24 * 60 * 60 * 1000);
    const [{ databaseNow }] = await db.select({ databaseNow: sql<string>`now()`.as("database_now") }).from(users)
      .where(eq(users.id, successfulFixture.targetUserId)).limit(1);
    const databaseNowDate = new Date(databaseNow);
    assert.ok(Number.isFinite(databaseNowDate.getTime()));
    assert.ok(success.waitUntil.getTime() > databaseNowDate.getTime());
    const [storedOperation] = await db.select().from(privacyDeletionOperations)
      .where(eq(privacyDeletionOperations.id, success.operationId)).limit(1);
    assert.ok(storedOperation);
    assert.equal(storedOperation.status, "waiting");
    assert.equal(storedOperation.createdAt.toISOString(), success.createdAt.toISOString());
    assert.equal(storedOperation.waitUntil.toISOString(), success.waitUntil.toISOString());
    const successAudits = await db.select().from(privacyAdminAuthEvents)
      .where(and(eq(privacyAdminAuthEvents.requestId, successfulFixture.requestId), eq(privacyAdminAuthEvents.operationId, success.operationId)));
    assert.equal(successAudits.length, 1);
    assert.equal(successAudits[0]?.eventType, "deletion_waiting_period_started");

    setStage("create_rollback_fixture");
    const rollbackFixture = await createFixture();
    setStage("rollback_manifest");
    const rollbackManifest = await collectDeletionManifest(db, rollbackFixture.requestId, rollbackFixture.targetUserId);
    const failingStore = createDatabaseDeletionSchedulingStore(db, {
      auditEventTypeOverride: "synthetic_invalid_audit_event",
      onAuditInsertError: (code) => { forcedAuditFailurePgCode = code; },
    });
    setStage("audit_failure_rollback_transaction");
    await assert.rejects(scheduleDeletionOperation(failingStore, {
      requestId: rollbackFixture.requestId,
      targetUserId: rollbackFixture.targetUserId,
      adminUserId: rollbackFixture.adminUserId,
      manifestDigest: rollbackManifest.manifestDigest,
      waitMs: PRIVACY_DELETION_WAIT_MS,
    }), (error: unknown) => error instanceof DeletionSchedulingError
      && error.diagnosticCode === DELETION_SCHEDULING_DIAGNOSTICS.auditInsertionFailure);
    const persistedRollbackOperations = await db.select({ id: privacyDeletionOperations.id })
      .from(privacyDeletionOperations).where(eq(privacyDeletionOperations.requestId, rollbackFixture.requestId));
    const persistedRollbackAudits = await db.select({ id: privacyAdminAuthEvents.id })
      .from(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.requestId, rollbackFixture.requestId));
    assert.equal(persistedRollbackOperations.length, 0);
    assert.equal(persistedRollbackAudits.length, 0);

    setStage("protected_integrity_verification");
    const [realOperationAfterTest] = await db.select({ id: privacyDeletionOperations.id })
      .from(privacyDeletionOperations).where(eq(privacyDeletionOperations.requestId, protectedRequestId)).limit(1);
    const [realRequestAfterTest] = await db.select({
      id: privacyRequests.id,
      requesterUserId: privacyRequests.requesterUserId,
      requestType: privacyRequests.requestType,
      status: privacyRequests.status,
      verification: privacyRequests.identityVerificationStatus,
    }).from(privacyRequests).where(eq(privacyRequests.id, protectedRequestId)).limit(1);
    const realManifestAfterTest = await collectDeletionManifest(db, protectedRequestId, protectedUserId);
    assert.equal(realOperationAfterTest, undefined);
    assert.deepEqual({
      digest: realManifestAfterTest.manifestDigest,
      identityRecordCount: realManifestAfterTest.identityRecordCount,
      requestType: realRequestAfterTest?.requestType,
      status: realRequestAfterTest?.status,
      verification: realRequestAfterTest?.verification,
      requesterMatches: realRequestAfterTest?.requesterUserId === protectedUserId,
    }, {
      ...protectedBaseline,
      requesterMatches: true,
    });

    assertionsCompleted = true;
    console.log(JSON.stringify({
      result: "PASS",
      databaseTarget: "werks-c3-dev/neondb",
      protectedGates: "all disabled",
      syntheticSuccessfulScheduling: "passed",
      reproducedLegacyProjection: legacyClockProjectionOmitted
        ? "clock field absent from the returned row; PostgreSQL code: none"
        : `clock field returned as ${typeof legacyClockRows[0]?.databaseNow}; raw SQL timestamp is not Date-decoded`,
      databaseClockAlias: "returns timestamp",
      waitingPeriod: "exactly 24 hours from database transaction clock",
      waitingAudit: "exactly one matching event persisted",
      auditFailureRollback: "passed; no operation or audit persisted",
      sanitizedPostgresAuditFailureCode: forcedAuditFailurePgCode,
      protectedRequestAndAccountIntegrity: "unchanged",
    }));
  } finally {
    if (assertionsCompleted) setStage("fixture_cleanup");
    if (syntheticRequestIds.length || syntheticUserIds.length) {
      await db.transaction(async (tx) => {
        if (syntheticRequestIds.length) {
          await tx.delete(privacyAdminAuthEvents).where(inArray(privacyAdminAuthEvents.requestId, syntheticRequestIds));
          await tx.delete(privacyDeletionOperations).where(inArray(privacyDeletionOperations.requestId, syntheticRequestIds));
          await tx.delete(privacyRequests).where(inArray(privacyRequests.id, syntheticRequestIds));
        }
        if (syntheticOperationIds.length) {
          await tx.delete(privacyAdminAuthEvents).where(inArray(privacyAdminAuthEvents.operationId, syntheticOperationIds));
          await tx.delete(privacyDeletionOperations).where(inArray(privacyDeletionOperations.id, syntheticOperationIds));
        }
        if (syntheticUserIds.length) await tx.delete(users).where(inArray(users.id, syntheticUserIds));
      });
      const [requestResidual] = syntheticRequestIds.length ? await db.select({ id: privacyRequests.id })
        .from(privacyRequests).where(inArray(privacyRequests.id, syntheticRequestIds)).limit(1) : [undefined];
      const [userResidual] = syntheticUserIds.length ? await db.select({ id: users.id })
        .from(users).where(inArray(users.id, syntheticUserIds)).limit(1) : [undefined];
      if (requestResidual || userResidual) throw new Error("Synthetic fixture cleanup verification failed.");
    }
    await client.end({ timeout: 2 });
  }
}

run().catch((error: unknown) => {
  const diagnostic = error instanceof DeletionSchedulingError ? error.diagnosticCode : "SYNTHETIC_DATABASE_TEST_FAILED";
  const code = pgCode(error);
  const errorKind = error instanceof assert.AssertionError ? "ASSERTION_FAILED" : error instanceof Error ? "RUNTIME_ERROR" : "UNKNOWN_ERROR";
  console.error(JSON.stringify({ result: "FAIL", diagnostic, stage: failureStage, errorKind, sanitizedPostgresCode: code, details: safeDiagnosticDetails }));
  process.exitCode = 1;
});
