import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import * as schema from "../db/schema.ts";
import { privacyAdminAuthEvents, privacyDeletionGrants, privacyDeletionOperations, privacyRequests, users } from "../db/schema.ts";
import { assertDeletionOperationClaim, type DeletionOperationSnapshot } from "../lib/privacy-deletion-operation-claim.ts";
import { continueDeletionStages, toClaimedDeletionStageState } from "../lib/privacy-deletion-executor.ts";
import { consumeDeletionGrant } from "../lib/privacy-deletion-grants.ts";
import { withDeletionOperationLock } from "../lib/privacy-deletion-operation-lock.ts";
import { hashOneTimeGrant } from "../lib/privacy-totp.ts";

const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const targetId = `synthetic-delete-uat-${randomUUID()}`;
const enabled = process.env.WERKS_RUN_DEV_DB_FIXTURE_TEST === "true";

test("synthetic Neon fixtures verify grant expiry, single use, operation locking, and interrupted recovery", { skip: !enabled }, async () => {
  const pooledUrl = new URL(process.env.DATABASE_URL ?? "");
  const directUrl = new URL(process.env.DIRECT_URL ?? "");
  assert.equal(pooledUrl.hostname, pooledHost, "refusing fixture test: pooled endpoint is not werks-c3-dev");
  assert.equal(directUrl.hostname, directHost, "refusing fixture test: direct endpoint is not werks-c3-dev");
  assert.equal(pooledUrl.pathname, "/neondb");
  assert.equal(directUrl.pathname, "/neondb");
  assert.equal(process.env.PRIVACY_REQUESTS_ENABLED, "true");
  for (const key of ["SELF_SERVICE_ACCOUNT_DELETION_ENABLED", "PRIVACY_DELETION_WORKFLOW_ENABLED", "PRIVACY_MANUAL_DELETION_CLI_ENABLED", "PRIVACY_DELETION_EXECUTION_ENABLED", "PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED"]) {
    assert.notEqual(process.env[key], "true", `${key} must remain disabled during this fixture test`);
  }

  const { client, db } = getDatabase();
  const concurrentSql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 10, idle_timeout: 5, ssl: "require" });
  const concurrentDb = drizzle(concurrentSql, { schema });
  const requestId = randomUUID();
  const operationId = randomUUID();
  const reference = `WERKS-LOCK-UAT-${randomUUID()}`;
  const digest = "a".repeat(64);
  const allowlistedIds = (process.env.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  assert.equal(allowlistedIds.length, 1, "fixture requires exactly one configured development administrator");
  const adminId = allowlistedIds[0];
  let fixtureCreated = false;

  try {
    const [database] = await client`SELECT current_database() AS name`;
    assert.equal(database.name, "neondb");
    await db.insert(users).values({ id: targetId, name: "Synthetic deletion execution fixture" });
    fixtureCreated = true;
    const [accountsExist] = await client`
      SELECT
        EXISTS(SELECT 1 FROM users WHERE id = ${targetId}) AS target_exists,
        EXISTS(SELECT 1 FROM users WHERE id = ${adminId}) AS admin_exists`;
    assert.ok(accountsExist.target_exists && accountsExist.admin_exists && !allowlistedIds.includes(targetId), "fixture target/admin preflight failed");

    const [clock] = await client`SELECT now() AS now`;
    const now = new Date(clock.now);
    const expected: DeletionOperationSnapshot = {
      id: operationId, requestId, targetUserId: targetId, adminUserId: adminId,
      status: "waiting", manifestDigest: digest, waitUntil: new Date(now.getTime() - 1_000),
    };

    await db.insert(privacyRequests).values({
      id: requestId, reference, requestType: "deletion", status: "in_progress",
      identityVerificationStatus: "verified", requesterUserId: targetId,
    });
    await db.insert(privacyDeletionOperations).values({
      id: operationId, requestId, targetUserId: targetId, adminUserId: adminId,
      status: "waiting", manifestDigest: digest, waitUntil: expected.waitUntil,
    });
    const expiredHash = hashOneTimeGrant(`synthetic-expired-${randomUUID()}`);
    await db.insert(privacyDeletionGrants).values({
      operationId, requestId, targetUserId: targetId, adminUserId: adminId, operation: "account_deletion",
      manifestDigest: digest, tokenHash: expiredHash, createdAt: new Date(now.getTime() - 400_000), expiresAt: new Date(now.getTime() - 100_000),
    });
    assert.equal(await consumeDeletionGrant(db, expiredHash), false, "expired grants must not be consumed");

    const singleUseHash = hashOneTimeGrant(`synthetic-single-use-${randomUUID()}`);
    await db.insert(privacyDeletionGrants).values({
      operationId, requestId, targetUserId: targetId, adminUserId: adminId, operation: "account_deletion",
      manifestDigest: digest, tokenHash: singleUseHash, createdAt: now, expiresAt: new Date(now.getTime() + 300_000),
    });
    const results = await Promise.all([
      consumeDeletionGrant(db, singleUseHash),
      consumeDeletionGrant(concurrentDb, singleUseHash),
    ]);
    assert.deepEqual(results.sort(), [false, true], "simultaneous use of one grant must have exactly one winner");

    const firstGrantHash = hashOneTimeGrant(`synthetic-execution-one-${randomUUID()}`);
    const secondGrantHash = hashOneTimeGrant(`synthetic-execution-two-${randomUUID()}`);
    await db.insert(privacyDeletionGrants).values({
      operationId, requestId, targetUserId: targetId, adminUserId: adminId, operation: "account_deletion",
      manifestDigest: digest, tokenHash: secondGrantHash, createdAt: now, expiresAt: new Date(now.getTime() + 300_000),
    });
    let enteredStages = 0;
    let revokeStageRuns = 0;
    let storageStageRuns = 0;
    let firstStageEntered!: () => void;
    const stageEntered = new Promise<void>((resolve) => { firstStageEntered = resolve; });
    let releaseStage!: () => void;
    const stageBarrier = new Promise<void>((resolve) => { releaseStage = resolve; });
    const firstExecution = withDeletionOperationLock(process.env.DIRECT_URL!, operationId, async (assertHeld) => {
      await assertHeld();
      await db.transaction(async (tx) => {
        const [current] = await tx.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).for("update").limit(1);
        assertDeletionOperationClaim(current, expected, now);
        await tx.insert(privacyDeletionGrants).values({
          operationId, requestId, targetUserId: targetId, adminUserId: adminId, operation: "account_deletion",
          manifestDigest: digest, tokenHash: firstGrantHash, createdAt: now, expiresAt: new Date(now.getTime() + 300_000),
        });
        assert.equal(await consumeDeletionGrant(tx, firstGrantHash), true);
        await tx.update(privacyDeletionOperations).set({ status: "processing", processingStartedAt: now, updatedAt: now }).where(eq(privacyDeletionOperations.id, operationId));
      });
      const claimedStageState = toClaimedDeletionStageState({
        status: "waiting", manifestDigest: digest, googleRevokedAt: null, storageCompletedAt: null,
      });
      const syntheticStages: string[] = [];
      const stageResult = await continueDeletionStages(claimedStageState, {
        currentManifestDigest: async () => digest,
        revokeGoogleCredential: async () => { syntheticStages.push("oauth"); return { status: "provider_confirmed", httpStatus: 200, errorCode: null }; },
        recordGoogleRevocationResult: async () => {},
        markGoogleRevoked: async () => { syntheticStages.push("oauth_checkpoint"); },
        removeStorageObjects: async () => { syntheticStages.push("storage"); },
        markStorageCompleted: async () => { syntheticStages.push("storage_checkpoint"); },
        finalizeDatabaseDeletion: async () => { syntheticStages.push("finalize_mock"); },
        markBlocked: async () => assert.fail("synthetic stage chain should complete"),
      });
      assert.deepEqual(stageResult, { completed: true }, "a committed claim must enter external stages as processing");
      assert.deepEqual(syntheticStages, ["oauth", "oauth_checkpoint", "storage", "storage_checkpoint", "finalize_mock"]);
      revokeStageRuns += 1;
      await db.update(privacyDeletionOperations).set({ googleRevokedAt: now }).where(eq(privacyDeletionOperations.id, operationId));
      enteredStages += 1;
      firstStageEntered();
      await stageBarrier;
      await assertHeld();
      throw new Error("synthetic_interruption_after_checkpoint");
    });

    await stageEntered;
    let secondCallbackReached = false;
    const secondExecution = withDeletionOperationLock(process.env.DIRECT_URL!, operationId, async () => {
      secondCallbackReached = true;
      assert.equal(await consumeDeletionGrant(concurrentDb, secondGrantHash), true);
    });
    await assert.rejects(secondExecution, /deletion_execution_already_active/u);
    assert.equal(secondCallbackReached, false, "a separate grant must not bypass the operation lock");
    assert.equal(enteredStages, 1, "external processing stages must have only one concurrent owner");
    releaseStage();
    await assert.rejects(firstExecution, /synthetic_interruption_after_checkpoint/u);

    // The previous runner has released its session lock; processing state is now resumable.
    const resumedHash = hashOneTimeGrant(`synthetic-recovery-${randomUUID()}`);
    await withDeletionOperationLock(process.env.DIRECT_URL!, operationId, async (assertHeld) => {
      await assertHeld();
      await db.transaction(async (tx) => {
        const [current] = await tx.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).for("update").limit(1);
        assertDeletionOperationClaim(current, expected, new Date());
        await tx.insert(privacyDeletionGrants).values({
          operationId, requestId, targetUserId: targetId, adminUserId: adminId, operation: "account_deletion",
          manifestDigest: digest, tokenHash: resumedHash, createdAt: now, expiresAt: new Date(now.getTime() + 300_000),
        });
        assert.equal(await consumeDeletionGrant(tx, resumedHash), true);
      });
      const [current] = await db.select().from(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId)).limit(1);
      if (!current.googleRevokedAt) {
        revokeStageRuns += 1;
        await db.update(privacyDeletionOperations).set({ googleRevokedAt: now }).where(eq(privacyDeletionOperations.id, operationId));
      }
      if (!current.storageCompletedAt) {
        storageStageRuns += 1;
        await db.update(privacyDeletionOperations).set({ storageCompletedAt: now }).where(eq(privacyDeletionOperations.id, operationId));
      }
      await assertHeld();
    });
    assert.equal(revokeStageRuns, 1, "completed OAuth checkpoint must not be repeated on resume");
    assert.equal(storageStageRuns, 1, "pending storage checkpoint should run once");

    const [grantCounts] = await client`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE consumed_at IS NOT NULL)::int AS consumed,
        count(*) FILTER (WHERE token_hash = ${secondGrantHash})::int AS second_attempt_grants,
        count(*) FILTER (WHERE token_hash = ${secondGrantHash} AND consumed_at IS NULL)::int AS second_attempt_unconsumed
      FROM privacy_deletion_grants WHERE operation_id = ${operationId}`;
    assert.equal(grantCounts.total, 5);
    assert.equal(grantCounts.consumed, 3);
    assert.equal(grantCounts.second_attempt_grants, 1, "the competing execution has its own distinct pre-existing grant");
    assert.equal(grantCounts.second_attempt_unconsumed, 1, "the distinct grant cannot bypass the operation lock");

    await assert.rejects(withDeletionOperationLock(process.env.DIRECT_URL!, operationId, async () => {
      throw new Error("synthetic_lock_release_check");
    }), /synthetic_lock_release_check/u);
    await withDeletionOperationLock(process.env.DIRECT_URL!, operationId, async (assertHeld) => assertHeld());
  } finally {
    if (fixtureCreated) {
      await db.delete(privacyAdminAuthEvents).where(eq(privacyAdminAuthEvents.operationId, operationId));
      await db.delete(privacyDeletionOperations).where(eq(privacyDeletionOperations.id, operationId));
      await db.delete(privacyRequests).where(eq(privacyRequests.id, requestId));
      await db.delete(users).where(eq(users.id, targetId));
      const [remaining] = await client`SELECT
        (SELECT count(*)::int FROM privacy_deletion_operations WHERE id = ${operationId}) AS operations,
        (SELECT count(*)::int FROM privacy_deletion_grants WHERE operation_id = ${operationId}) AS grants,
        (SELECT count(*)::int FROM privacy_requests WHERE id = ${requestId}) AS requests,
        (SELECT count(*)::int FROM users WHERE id = ${targetId}) AS users`;
      assert.deepEqual(remaining, { operations: 0, grants: 0, requests: 0, users: 0 }, "synthetic fixture cleanup must be complete");
    }
    await concurrentSql.end({ timeout: 2 });
    await client.end({ timeout: 2 });
  }
});
