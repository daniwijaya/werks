import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  buildRetentionCleanupManifest,
  assertApprovedRetentionManifest,
  executeRetentionCleanup,
  sanitizedRetentionFailure,
  type RetentionCleanupAudit,
  type RetentionCleanupAuditEvent,
  type RetentionCleanupCandidate,
  type RetentionCleanupStore,
  type RetentionCleanupTx,
} from "../lib/retention-cleanup.ts";
import type { RetentionRegister } from "../lib/retention-register.ts";

const now = new Date("2026-11-30T03:00:00.000Z");
const postId = "db97afcf-82bc-49b2-99ea-167f77f1a739";
const accountId = "8af761b1-53a8-4fb1-8766-b4a375de9cb2";
const zeroDependencies = { reports: 0, moderationEvents: 0, attachments: 0, postAuditEvents: 0, appreciations: 0, bookmarks: 0 };
const emptyRegister: RetentionRegister = { schemaVersion: 1, reviewedAt: now.toISOString(), confirmedNoUnlistedHolds: true, holds: [] };

function sessionFingerprint(token: string) { return createHash("md5").update(token).digest("hex"); }
function syntheticRows(): RetentionCleanupCandidate[] {
  return [
    { id: sessionFingerprint("synthetic-expired-session"), kind: "expired_sessions", triggerAt: now, holdReasons: [], dependentCounts: {}, relatedReferences: [`account:${accountId}`] },
    { id: postId, kind: "expired_drafts", triggerAt: now, holdReasons: [], dependentCounts: { ...zeroDependencies }, relatedReferences: [`post:${postId}`, `account:${accountId}`] },
    { id: sessionFingerprint("synthetic-live-session"), kind: "expired_sessions", triggerAt: new Date(now.getTime() + 1), holdReasons: [], dependentCounts: {}, relatedReferences: [`account:${accountId}`] },
  ];
}

function memoryHarness(options: { lock?: boolean; failDraftDelete?: boolean; failSessionDelete?: boolean; failCompletionAudit?: boolean; addHold?: boolean; changeCandidatesBeforeSelection?: boolean } = {}) {
  let state = { rows: syntheticRows(), unrelated: ["unrelated-account-session", "unrelated-published-post"] };
  const auditEvents: RetentionCleanupAuditEvent[] = [];
  let cleaned = false;
  let transactionLock = false;
  const audit: RetentionCleanupAudit = {
    readEvents: async () => [...auditEvents],
    append: async (event) => {
      if (options.failCompletionAudit && event.event === "completed") throw new Error("synthetic audit write failure");
      auditEvents.push({ ...event });
    },
  };
  const store: RetentionCleanupStore = {
    transaction: async (callback) => {
      const working = structuredClone(state);
      const tx: RetentionCleanupTx = {
        tryAcquireAdvisoryLock: async () => {
          if (options.lock === false || transactionLock) return false;
          transactionLock = true;
          return true;
        },
        databaseNow: async () => new Date(now),
        selectCandidatesForUpdate: async () => {
          const rows = options.changeCandidatesBeforeSelection
            ? working.rows.map((row) => row.kind === "expired_drafts" ? { ...row, id: "4c4927db-4bca-4e34-b00d-0f8b4d02e021" } : row)
            : working.rows;
          return rows.filter((row) => row.kind === "expired_sessions" || row.kind === "expired_drafts").map((row) => ({ ...row, holdReasons: [...row.holdReasons], dependentCounts: { ...row.dependentCounts }, relatedReferences: [...(row.relatedReferences ?? [])] }));
        },
        countTargets: async () => ({ sessions: working.rows.filter((row) => row.kind === "expired_sessions").length, drafts: working.rows.filter((row) => row.kind === "expired_drafts").length }),
        deleteSessions: async (fingerprints) => {
          if (options.failSessionDelete) throw new Error("synthetic session delete failure");
          const before = working.rows.length;
          working.rows = working.rows.filter((row) => row.kind !== "expired_sessions" || !fingerprints.includes(row.id) || new Date(row.triggerAt).getTime() > now.getTime());
          return before - working.rows.length;
        },
        deleteDrafts: async (ids) => {
          if (options.failDraftDelete) throw new Error("synthetic draft delete failure");
          const before = working.rows.length;
          working.rows = working.rows.filter((row) => row.kind !== "expired_drafts" || !ids.includes(row.id));
          return before - working.rows.length;
        },
        countRemaining: async (candidates) => working.rows.filter((row) => candidates.some((candidate) => candidate.kind === row.kind && candidate.id === row.id)).length,
      };
      try {
        const result = await callback(tx);
        state = working;
        cleaned = true;
        return result;
      } finally { transactionLock = false; }
    },
  };
  const loadReviewedRegister = async () => options.addHold
    ? { ...emptyRegister, holds: [{ reference: `account:${accountId}`, category: "legal_hold" as const, status: "active" as const, createdAt: now.toISOString(), lastReviewedAt: now.toISOString(), resolvedAt: null, resolutionReason: null }] }
    : emptyRegister;
  return { audit, auditEvents, store, loadReviewedRegister, state: () => state, didCommit: () => cleaned };
}

test("manifest binds eligible identities to inclusive trigger timestamps without exposing rows", () => {
  const rows = syntheticRows();
  const manifest = buildRetentionCleanupManifest(rows, now);
  assert.equal(manifest.candidateCount, 2);
  assert.equal(manifest.sessionCount, 1);
  assert.equal(manifest.draftCount, 1);
  assert.match(manifest.digest, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(manifest).includes("synthetic-expired-session"), false);
  assert.notEqual(manifest.digest, buildRetentionCleanupManifest(rows.map((row) => row.id === postId ? { ...row, triggerAt: new Date(now.getTime() - 1) } : row), now).digest);
  assert.equal(buildRetentionCleanupManifest([{ ...rows[1]!, dependentCounts: { ...zeroDependencies, attachments: 1 } }], now).candidateCount, 0);
  assert.equal(buildRetentionCleanupManifest([{ ...rows[1]!, holdReasons: ["active_legal_hold"] }], now).candidateCount, 0);
});

test("approved digest and candidate count pins fail closed and accept the exact synthetic scope", () => {
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  assert.equal(manifest.candidateCount, 2);
  assert.doesNotThrow(() => assertApprovedRetentionManifest({ approvedDigest: manifest.digest, approvedCount: "2", actualDigest: manifest.digest, actualCount: 2 }));
  assert.throws(() => assertApprovedRetentionManifest({ approvedDigest: "0".repeat(64), approvedCount: "2", actualDigest: manifest.digest, actualCount: 2 }), /RETENTION_APPROVED_MANIFEST_MISMATCH/);
  assert.throws(() => assertApprovedRetentionManifest({ approvedDigest: manifest.digest, approvedCount: "3", actualDigest: manifest.digest, actualCount: 2 }), /RETENTION_APPROVED_MANIFEST_MISMATCH/);
  for (const value of [undefined, "", "not-a-digest"]) assert.throws(() => assertApprovedRetentionManifest({ approvedDigest: value, approvedCount: "2", actualDigest: manifest.digest, actualCount: 2 }), /RETENTION_APPROVED_MANIFEST_MISMATCH/);
  for (const value of [undefined, "", "NaN", "0", "2.5"]) assert.throws(() => assertApprovedRetentionManifest({ approvedDigest: manifest.digest, approvedCount: value, actualDigest: manifest.digest, actualCount: 2 }), /RETENTION_APPROVED_MANIFEST_MISMATCH/);
});

test("successful cleanup deletes only reviewed expired synthetic session and database-only draft", async () => {
  const harness = memoryHarness();
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  const result = await executeRetentionCleanup({ store: harness.store, audit: harness.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: harness.loadReviewedRegister });
  assert.equal(result.deletedSessions, 1);
  assert.equal(result.deletedDrafts, 1);
  assert.equal(harness.didCommit(), true);
  assert.equal(harness.state().rows.some((row) => row.id === postId), false);
  assert.equal(harness.state().rows.some((row) => row.kind === "expired_sessions"), true, "future session remains");
  assert.deepEqual(harness.state().unrelated, ["unrelated-account-session", "unrelated-published-post"]);
  assert.deepEqual(harness.auditEvents.map((event) => event.event), ["started", "completed"]);
  assert.equal(JSON.stringify(harness.auditEvents).includes(accountId), false);
  assert.equal(JSON.stringify(harness.auditEvents).includes(postId), false);
  assert.equal(JSON.stringify(harness.auditEvents).includes("session"), true, "category is allowed in minimal audit");
});

test("changed manifest and active register hold abort before deletion", async () => {
  const reviewed = buildRetentionCleanupManifest(syntheticRows(), now);
  const changed = memoryHarness();
  await assert.rejects(executeRetentionCleanup({ store: changed.store, audit: changed.audit, expectedDigest: "0".repeat(64), expectedCount: reviewed.candidateCount, loadReviewedRegister: changed.loadReviewedRegister }), /RETENTION_MANIFEST_CHANGED/);
  assert.equal(changed.didCommit(), false);
  assert.equal(changed.state().rows.length, 3);
  assert.equal(changed.auditEvents.length, 0);

  const held = memoryHarness({ addHold: true });
  await assert.rejects(executeRetentionCleanup({ store: held.store, audit: held.audit, expectedDigest: reviewed.digest, expectedCount: reviewed.candidateCount, loadReviewedRegister: held.loadReviewedRegister }), /RETENTION_MANIFEST_CHANGED/);
  assert.equal(held.didCommit(), false);
  assert.equal(held.state().rows.length, 3);
  assert.equal(held.auditEvents.length, 0);

  const changedCandidates = memoryHarness({ changeCandidatesBeforeSelection: true });
  await assert.rejects(executeRetentionCleanup({ store: changedCandidates.store, audit: changedCandidates.audit, expectedDigest: reviewed.digest, expectedCount: reviewed.candidateCount, loadReviewedRegister: changedCandidates.loadReviewedRegister }), /RETENTION_MANIFEST_CHANGED/);
  assert.equal(changedCandidates.didCommit(), false);
  assert.equal(changedCandidates.state().rows.length, 3);
  assert.equal(changedCandidates.auditEvents.length, 0);
});

test("transaction failure rolls back all synthetic deletions and records a sanitized rollback", async () => {
  const harness = memoryHarness({ failDraftDelete: true });
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  await assert.rejects(executeRetentionCleanup({ store: harness.store, audit: harness.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: harness.loadReviewedRegister }), /synthetic draft delete failure/);
  assert.equal(harness.didCommit(), false);
  assert.equal(harness.state().rows.length, 3);
  assert.deepEqual(harness.auditEvents.map((event) => event.event), ["started", "rolled_back"]);
  assert.equal(harness.auditEvents[1]?.reasonCode, "RETENTION_UNEXPECTED_FAILURE");
});

test("completion audit failure marks committed outcome unknown and blocks duplicate apply", async () => {
  const harness = memoryHarness({ failCompletionAudit: true });
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  await assert.rejects(executeRetentionCleanup({ store: harness.store, audit: harness.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: harness.loadReviewedRegister }), /RETENTION_AUDIT_COMPLETION_WRITE_FAILED/);
  assert.equal(harness.didCommit(), true);
  assert.equal(harness.state().rows.length, 1);
  assert.deepEqual(harness.auditEvents.map((event) => event.event), ["started", "outcome_unknown"]);
  assert.equal(harness.auditEvents[1]?.reasonCode, "RETENTION_AUDIT_COMPLETION_WRITE_FAILED");
  await assert.rejects(executeRetentionCleanup({ store: harness.store, audit: harness.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: harness.loadReviewedRegister }), /RETENTION_DUPLICATE_OR_UNRESOLVED_RUN/);
});

test("advisory-lock rejection and completed manifest duplicate are fail-closed", async () => {
  const locked = memoryHarness({ lock: false });
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  await assert.rejects(executeRetentionCleanup({ store: locked.store, audit: locked.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: locked.loadReviewedRegister }), /RETENTION_CONCURRENT_EXECUTION/);
  assert.equal(locked.state().rows.length, 3);

  const completed = memoryHarness();
  await executeRetentionCleanup({ store: completed.store, audit: completed.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: completed.loadReviewedRegister });
  await assert.rejects(executeRetentionCleanup({ store: completed.store, audit: completed.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: completed.loadReviewedRegister }), /RETENTION_DUPLICATE_OR_UNRESOLVED_RUN/);
});

test("two simultaneous apply attempts cannot process the same manifest", async () => {
  const harness = memoryHarness();
  const manifest = buildRetentionCleanupManifest(syntheticRows(), now);
  const run = () => executeRetentionCleanup({ store: harness.store, audit: harness.audit, expectedDigest: manifest.digest, expectedCount: manifest.candidateCount, loadReviewedRegister: harness.loadReviewedRegister });
  const results = await Promise.allSettled([run(), run()]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  const rejection = results.find((result) => result.status === "rejected");
  assert.match(String(rejection?.status === "rejected" ? rejection.reason : ""), /RETENTION_CONCURRENT_EXECUTION/);
  assert.equal(harness.auditEvents.filter((event) => event.event === "started").length, 1);
  assert.equal(harness.auditEvents.filter((event) => event.event === "completed").length, 1);
  assert.equal(harness.state().rows.length, 1);
});

test("draft with unknown dependency fields is not eligible", () => {
  const row = syntheticRows()[1]!;
  assert.equal(buildRetentionCleanupManifest([{ ...row, dependentCounts: {} }], now).candidateCount, 0);
});

test("diagnostic codes retain only allowlisted stage identifiers and SQLSTATE", () => {
  assert.equal(sanitizedRetentionFailure(new Error("RETENTION_MANIFEST_CHANGED")), "RETENTION_MANIFEST_CHANGED");
  assert.equal(sanitizedRetentionFailure({ code: "40001", message: "private database diagnostic" }), "RETENTION_DATABASE_40001");
  assert.equal(sanitizedRetentionFailure(new Error("secret and personal data")), "RETENTION_UNEXPECTED_FAILURE");
});
