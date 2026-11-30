import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { continueDeletionStages, toClaimedDeletionStageState, type DeletionStageDependencies, type DeletionStageState } from "../lib/privacy-deletion-executor.ts";
import { DELETION_ACCESS_BLOCKING_STATUSES, isDeletionAccessBlocked } from "../lib/privacy-deletion-policy.ts";
import type { OAuthRevocationResult } from "../lib/privacy-oauth-revocation.ts";

const digest = "a".repeat(64);
function state(overrides: Partial<DeletionStageState> = {}): DeletionStageState {
  return { status: "processing", manifestDigest: digest, googleRevokedAt: null, storageCompletedAt: null, ...overrides };
}

function dependencies(overrides: Partial<DeletionStageDependencies> = {}) {
  const calls: string[] = [];
  let failureCode: string | null = null;
  let requestStatus = "in_progress";
  let operationStatus = "processing";
  let finalizerRuns = 0;
  const deps: DeletionStageDependencies = {
    currentManifestDigest: async () => digest,
    revokeGoogleCredential: async () => { calls.push("oauth-revoke"); return providerConfirmed; },
    recordGoogleRevocationResult: async () => {},
    markGoogleRevoked: async () => { calls.push("oauth-checkpoint"); },
    removeStorageObjects: async () => { calls.push("storage-delete"); },
    markStorageCompleted: async () => { calls.push("storage-checkpoint"); },
    finalizeDatabaseDeletion: async () => {
      calls.push("db-finalize");
      finalizerRuns += 1;
      requestStatus = "completed";
      operationStatus = "completed";
    },
    markBlocked: async (code) => { failureCode = code; operationStatus = "blocked"; },
    ...overrides,
  };
  return {
    deps, calls,
    get failureCode() { return failureCode; },
    get requestStatus() { return requestStatus; },
    get operationStatus() { return operationStatus; },
    get finalizerRuns() { return finalizerRuns; },
    setRequestStatus(value: string) { requestStatus = value; },
    setOperationStatus(value: string) { operationStatus = value; },
  };
}

const providerConfirmed: OAuthRevocationResult = { status: "provider_confirmed", httpStatus: 200, errorCode: null };

test("OAuth revocation failure blocks progress and leaves request incomplete", async () => {
  const fixture = dependencies({ revokeGoogleCredential: async () => ({ status: "network_failure", httpStatus: null, errorCode: null }) });
  const result = await continueDeletionStages(state(), fixture.deps);
  assert.deepEqual(result, { completed: false, failureCode: "oauth_network_failure" });
  assert.equal(fixture.failureCode, "oauth_network_failure");
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(fixture.finalizerRuns, 0);
  assert.deepEqual(fixture.calls, []);
});

test("storage deletion failure preserves the completed OAuth checkpoint and prevents finalization", async () => {
  const fixture = dependencies({
    removeStorageObjects: async () => { fixture.calls.push("storage-delete-failed"); throw new Error("storage_delete_failed"); },
  });
  const result = await continueDeletionStages(state(), fixture.deps);
  assert.deepEqual(result, { completed: false, failureCode: "storage_delete_failed" });
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(fixture.finalizerRuns, 0);
  assert.deepEqual(fixture.calls, ["oauth-revoke", "oauth-checkpoint", "storage-delete-failed"]);
});

test("database checkpoint transaction failure blocks and never marks the request complete", async () => {
  const fixture = dependencies({ markGoogleRevoked: async () => { throw new Error("database_failure"); } });
  const result = await continueDeletionStages(state(), fixture.deps);
  assert.deepEqual(result, { completed: false, failureCode: "database_failure" });
  assert.equal(fixture.operationStatus, "blocked");
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(fixture.finalizerRuns, 0);
  assert.deepEqual(fixture.calls, ["oauth-revoke"]);
});

test("failure to persist the blocked status leaves processing access protection in place", async () => {
  const fixture = dependencies({
    markGoogleRevoked: async () => { throw new Error("database_failure"); },
    markBlocked: async () => { throw new Error("blocked_status_write_failed"); },
  });
  await assert.rejects(continueDeletionStages(state(), fixture.deps), /blocked_status_write_failed/u);
  assert.equal(fixture.operationStatus, "processing", "the failed status transaction must not pretend it committed");
  assert.equal(isDeletionAccessBlocked(fixture.operationStatus, true), true);
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(fixture.finalizerRuns, 0);
});

test("a successful provider action with a failed checkpoint retries idempotently", async () => {
  const appliedProviderEffects = new Set<string>();
  let checkpointAttempts = 0;
  let finalizerRuns = 0;
  const fixture = dependencies({
    revokeGoogleCredential: async () => { appliedProviderEffects.add("oauth-revocation"); return providerConfirmed; },
    recordGoogleRevocationResult: async () => {},
    markGoogleRevoked: async () => {
      checkpointAttempts += 1;
      if (checkpointAttempts === 1) throw new Error("database_failure");
    },
    finalizeDatabaseDeletion: async () => { finalizerRuns += 1; },
  });
  const interrupted = state();
  const first = await continueDeletionStages(interrupted, fixture.deps);
  assert.deepEqual(first, { completed: false, failureCode: "database_failure" });
  assert.equal(appliedProviderEffects.size, 1);
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(finalizerRuns, 0);

  const resumedState = state({ status: "blocked" });
  const resumed = await continueDeletionStages(resumedState, fixture.deps);
  assert.deepEqual(resumed, { completed: true });
  assert.equal(appliedProviderEffects.size, 1, "provider mock treats repeated revocation as the same effect");
  assert.equal(checkpointAttempts, 2);
  assert.equal(finalizerRuns, 1);
});

test("interruption recovery retries idempotent storage, but completes the request only after all checkpoints", async () => {
  const deletedObjectKeys = new Set<string>();
  let storageCheckpointAttempts = 0;
  let requestStatus = "in_progress";
  let operationStatus = "blocked";
  let finalizerRuns = 0;
  const resume = state({ status: "blocked", googleRevokedAt: new Date("2026-11-27T00:00:00Z"), storageCompletedAt: null });
  const deps: DeletionStageDependencies = {
    currentManifestDigest: async () => digest,
    revokeGoogleCredential: async () => assert.fail("OAuth checkpoint must prevent duplicate revocation"),
    recordGoogleRevocationResult: async () => {},
    markGoogleRevoked: async () => assert.fail("OAuth checkpoint is already durable"),
    removeStorageObjects: async () => { deletedObjectKeys.add("synthetic-object-key"); },
    markStorageCompleted: async () => {
      storageCheckpointAttempts += 1;
      if (storageCheckpointAttempts === 1) throw new Error("database_failure");
    },
    finalizeDatabaseDeletion: async () => {
      finalizerRuns += 1;
      requestStatus = "completed";
      operationStatus = "completed";
    },
    markBlocked: async () => { operationStatus = "blocked"; },
  };

  const first = await continueDeletionStages(resume, deps);
  assert.deepEqual(first, { completed: false, failureCode: "database_failure" });
  assert.equal(requestStatus, "in_progress");
  assert.equal(finalizerRuns, 0);
  const retry = await continueDeletionStages(state({ status: "blocked", googleRevokedAt: resume.googleRevokedAt }), deps);
  assert.deepEqual(retry, { completed: true });
  assert.equal(deletedObjectKeys.size, 1, "repeated provider delete does not create a second destructive effect");
  assert.equal(finalizerRuns, 1);
  assert.equal(requestStatus, "completed");
  assert.equal(operationStatus, "completed");
});

test("completed operations cannot be resumed for a duplicate destructive action", async () => {
  const fixture = dependencies();
  await assert.rejects(continueDeletionStages(state({ status: "completed" }), fixture.deps), /not resumable/u);
  assert.equal(fixture.finalizerRuns, 0);
  assert.deepEqual(fixture.calls, []);
});

test("a freshly claimed waiting operation enters the stage runner as processing", async () => {
  const scheduled = state({ status: "waiting" });
  const claimed = toClaimedDeletionStageState(scheduled);
  assert.equal(scheduled.status, "waiting", "the persisted pre-claim snapshot is not mutated");
  assert.equal(claimed.status, "processing");

  const fixture = dependencies();
  const result = await continueDeletionStages(claimed, fixture.deps);
  assert.deepEqual(result, { completed: true });
  assert.deepEqual(fixture.calls, ["oauth-revoke", "oauth-checkpoint", "storage-delete", "storage-checkpoint", "db-finalize"]);
});

test("request completion is deferred until the final database transaction succeeds", async () => {
  const fixture = dependencies({
    finalizeDatabaseDeletion: async () => { throw new Error("database_failure"); },
  });
  const result = await continueDeletionStages(state({
    googleRevokedAt: new Date(), storageCompletedAt: new Date(),
  }), fixture.deps);
  assert.deepEqual(result, { completed: false, failureCode: "database_failure" });
  assert.equal(fixture.requestStatus, "in_progress");
  assert.equal(fixture.finalizerRuns, 0);
  assert.equal(fixture.operationStatus, "blocked");
});

test("processing and blocked deletion operations deny account access when the workflow gate is enabled", () => {
  assert.deepEqual(DELETION_ACCESS_BLOCKING_STATUSES, ["processing", "blocked"]);
  assert.equal(isDeletionAccessBlocked("processing", true), true);
  assert.equal(isDeletionAccessBlocked("blocked", true), true);
  assert.equal(isDeletionAccessBlocked("processing", false), false);
  assert.equal(isDeletionAccessBlocked("waiting", true), false);
  assert.equal(isDeletionAccessBlocked("completed", true), false);

  const access = readFileSync(new URL("../lib/community-account-access.ts", import.meta.url), "utf8");
  const auth = readFileSync(new URL("../auth.ts", import.meta.url), "utf8");
  assert.match(access, /if \(!isPrivacyDeletionWorkflowEnabled\(\)\) return false/u);
  assert.match(access, /isDeletionAccessBlocked\(operation\.status, true\)/u);
  assert.match(access, /COMMUNITY_ACCOUNT_DELETION_PENDING/u);
  assert.match(auth, /if \(await isCommunityAccountDeletionLocked\(user\.id\)\) return false/u);
  assert.match(auth, /if \(await isCommunityAccountDeletionLocked\(userId\)\) return null/u);
});
