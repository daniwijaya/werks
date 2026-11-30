import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { buildRetentionPreview, validateRetentionDatabaseTarget, RETENTION_DEV_ENDPOINTS } from "../lib/data-retention-preview.ts";
import { applyRetentionRegister, loadRetentionRegister } from "../lib/retention-register.ts";

const now = new Date("2026-11-29T12:00:00.000Z");
const direct = `postgresql://safe:secret@${RETENTION_DEV_ENDPOINTS.directHost}/neondb?sslmode=require`;
const pooled = `postgresql://safe:secret@${RETENTION_DEV_ENDPOINTS.pooledHost}/neondb?sslmode=require`;

test("database guard accepts only exact werks-c3-dev direct and pooled endpoints", () => {
  assert.equal(validateRetentionDatabaseTarget(direct, pooled), true);
  assert.equal(validateRetentionDatabaseTarget(undefined, pooled), false);
  assert.equal(validateRetentionDatabaseTarget(direct, direct), false);
  assert.equal(validateRetentionDatabaseTarget(direct.replace("/neondb", "/production"), pooled), false);
  assert.equal(validateRetentionDatabaseTarget(direct.replace(RETENTION_DEV_ENDPOINTS.directHost, "production.example"), pooled), false);
  assert.equal(validateRetentionDatabaseTarget("not a URL", pooled), false);
});

test("preview applies inclusive time boundaries and skips future or invalid triggers", () => {
  const result = buildRetentionPreview([
    { id: "boundary", kind: "session", triggerAt: now, holdReasons: [], dependentCounts: {} },
    { id: "future", kind: "session", triggerAt: new Date(now.getTime() + 1), holdReasons: [], dependentCounts: {} },
    { id: "invalid", kind: "session", triggerAt: "invalid", holdReasons: [], dependentCounts: {} },
  ], now);
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.heldCount, 0);
  assert.deepEqual(result.groups[0]?.eligibleTriggerRange, { earliest: now.toISOString(), latest: now.toISOString() });
});

test("preview includes zero-count categories so omitted categories are not mistaken for unscanned", () => {
  const result = buildRetentionPreview([], now, ["expired_sessions", "expired_drafts"]);
  assert.deepEqual(result.groups.map(({ kind, eligibleCount, heldCount }) => ({ kind, eligibleCount, heldCount })), [
    { kind: "expired_drafts", eligibleCount: 0, heldCount: 0 },
    { kind: "expired_sessions", eligibleCount: 0, heldCount: 0 },
  ]);
});

test("active reports, restrictions, privacy requests, deletion operations, and dependencies stay held", () => {
  const result = buildRetentionPreview([
    { id: "safe", kind: "post", triggerAt: "2026-11-01T00:00:00Z", holdReasons: [], dependentCounts: { reports: 0 } },
    { id: "held", kind: "post", triggerAt: "2026-11-02T00:00:00Z", holdReasons: ["active_report", "active_account_restriction", "open_privacy_request", "blocked_or_active_deletion_operation"], dependentCounts: { reports: 1, auditEvents: 2 } },
    { id: "moderation", kind: "post", triggerAt: "2026-11-03T00:00:00Z", holdReasons: ["moderation_case_or_appeal_state_not_reliably_closed"], dependentCounts: { moderationEvents: 1 } },
  ], now);
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.heldCount, 2);
  assert.deepEqual(result.groups[0]?.dependentRecordCounts, { reports: 1, auditEvents: 2, moderationEvents: 1 });
  assert.equal(result.groups[0]?.holdReasonCounts.active_report, 1);
});

test("legal hold register absence and documented holds keep records out of eligible candidates", () => {
  const result = buildRetentionPreview([
    { id: "case-1", kind: "report", triggerAt: now, holdReasons: ["legal_hold_register_not_configured"], dependentCounts: {}, legalHoldReviewRequired: true },
    { id: "case-2", kind: "report", triggerAt: now, holdReasons: ["documented_legal_hold"], dependentCounts: {}, legalHoldReviewRequired: false },
    { id: "clear", kind: "report", triggerAt: now, holdReasons: [], dependentCounts: {}, legalHoldReviewRequired: false },
  ], now);
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.heldCount, 2);
  assert.equal(result.groups[0]?.legalHoldReviewRequiredCount, 1);
  assert.equal(result.groups[0]?.holdReasonCounts.documented_legal_hold, 1);
});

test("candidate identity digest is stable, changes with identity, and is not an identity list", () => {
  const a = { id: "synthetic-1", kind: "session", triggerAt: now, holdReasons: [], dependentCounts: {} };
  const b = { id: "synthetic-2", kind: "session", triggerAt: now, holdReasons: [], dependentCounts: {} };
  const first = buildRetentionPreview([a, b], now).candidateIdentityDigest;
  assert.equal(buildRetentionPreview([b, a], now).candidateIdentityDigest, first);
  assert.notEqual(buildRetentionPreview([a], now).candidateIdentityDigest, first);
  assert.equal(first.includes("synthetic"), false);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test("CLI is structurally read-only and does not emit selected row identities", () => {
  const source = readFileSync(new URL("../scripts/preview-data-retention.ts", import.meta.url), "utf8");
  assert.match(source, /SET TRANSACTION READ ONLY/);
  assert.match(source, /current_database\(\)/);
  assert.match(source, /applyRetentionRegister\(rows, register\)/);
  assert.match(source, /buildRetentionPreview\(heldRows/);
  assert.doesNotMatch(source, /tx\.(?:insert|update|delete)\s*\(/i);
  assert.doesNotMatch(source, /console\.log\([^\n]*(?:row\.id|sessionToken|access_token|refresh_token)/i);
});

test("apply CLI remains opt-in, backup-gated, TOTP-protected, manifest-bound, and development-only", () => {
  const source = readFileSync(new URL("../scripts/preview-data-retention.ts", import.meta.url), "utf8");
  assert.match(source, /process\.argv\[2\] \?\? "--preview"/);
  assert.match(source, /RETENTION_CLEANUP_APPLY_ENABLED !== "true"/);
  assert.match(source, /validateRetentionDatabaseTarget\(process\.env\.DIRECT_URL, process\.env\.DATABASE_URL\)/);
  assert.match(source, /verifyRetentionBackupAttestation/);
  assert.match(source, /consumeTotpStep\(db, adminUserId/);
  assert.match(source, /RETENTION_CONFIRMATION_MISMATCH/);
  assert.match(source, /pg_try_advisory_xact_lock/);
  assert.match(source, /SET TRANSACTION ISOLATION LEVEL SERIALIZABLE/);
  assert.match(source, /FOR UPDATE OF/);
  assert.match(source, /RETENTION_CLEANUP_KINDS/);
  assert.doesNotMatch(source, /DELETE FROM (?:accounts|users|privacy_requests|community_post_reports|community_moderation_events)/i);
});

const fixtureRepoRoot = process.cwd();
const registerFixture = (reviewedAt = now.toISOString(), holds: unknown[] = [], confirmed = true) => ({
  schemaVersion: 1,
  reviewedAt,
  confirmedNoUnlistedHolds: confirmed,
  holds,
});
async function withRegisterFixture<T>(value: unknown, run: (path: string) => Promise<T>) {
  const directory = await mkdtemp(join(tmpdir(), "werks-retention-register-"));
  await chmod(directory, 0o700);
  const path = join(directory, "register.json");
  await writeFile(path, JSON.stringify(value), { mode: 0o600 });
  try { return await run(path); } finally { await rm(directory, { recursive: true, force: true }); }
}

test("secure external empty register is valid only with explicit fresh operator review", async () => {
  await withRegisterFixture(registerFixture(), async (path) => {
    const register = await loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() });
    assert.equal(register.holds.length, 0);
    assert.equal(register.confirmedNoUnlistedHolds, true);
  });
  await withRegisterFixture(registerFixture(now.toISOString(), [], false), async (path) => {
    await assert.rejects(loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_UNREVIEWED_OR_INVALID/);
  });
  await withRegisterFixture(registerFixture(new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000).toISOString()), async (path) => {
    await assert.rejects(loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_REVIEW_STALE/);
  });
});

test("missing, in-repository, and insecure register files fail closed", async () => {
  const missing = join(tmpdir(), `missing-retention-${Date.now()}.json`);
  await assert.rejects(loadRetentionRegister({ path: missing, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }));
  await assert.rejects(loadRetentionRegister({ path: resolve(fixtureRepoRoot, "package.json"), repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_MUST_BE_OUTSIDE_REPOSITORY/);
  await withRegisterFixture(registerFixture(), async (path) => {
    await chmod(path, 0o644);
    await assert.rejects(loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_FILE_PERMISSIONS_INVALID/);
  });
  await withRegisterFixture(registerFixture(), async (path) => {
    const alias = `${path}.link`;
    await symlink(path, alias);
    try {
      await assert.rejects(loadRetentionRegister({ path: alias, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_FILE_PERMISSIONS_INVALID/);
    } finally { await rm(alias, { force: true }); }
  });
});

test("active legal and appeal holds match exact records and account aliases; released holds do not block", async () => {
  const postId = "ca2d7c71-aeae-4b32-9b3e-16233909caef";
  const userId = "7f847c99-1891-4fcb-a43f-f75d342b489f";
  const rows = [
    { id: postId, kind: "removed_posts", holdReasons: [] as string[], relatedReferences: [`post:${postId}`, `account:${userId}`] },
    { id: "unheld", kind: "removed_posts", holdReasons: [] as string[], relatedReferences: [] },
  ];
  const active = {
    reference: `account:${userId}`, category: "appeal", status: "active", createdAt: now.toISOString(), lastReviewedAt: now.toISOString(), resolvedAt: null, resolutionReason: null,
  };
  const released = {
    reference: `post:${postId}`, category: "legal_hold", status: "released", createdAt: now.toISOString(), lastReviewedAt: now.toISOString(), resolvedAt: now.toISOString(), resolutionReason: "legal_hold_released",
  };
  await withRegisterFixture(registerFixture(now.toISOString(), [active, released]), async (path) => {
    const register = await loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() });
    const held = applyRetentionRegister(rows, register);
    assert.deepEqual(held[0]?.holdReasons, ["unresolved_appeal_hold"]);
    assert.deepEqual(held[1]?.holdReasons, []);
    const preview = buildRetentionPreview(held.map((row) => ({ ...row, triggerAt: now, dependentCounts: {} })), now);
    assert.equal(preview.eligibleCount, 1);
    assert.equal(preview.heldCount, 1);
    assert.equal(JSON.stringify(preview).includes(userId), false);
  });
});

test("register rejects free-text personal identifiers and unknown fields", async () => {
  const invalidHold = {
    reference: "account:owner@example.invalid", category: "legal_hold", status: "active", createdAt: now.toISOString(), lastReviewedAt: now.toISOString(), resolvedAt: null, resolutionReason: null,
  };
  await withRegisterFixture(registerFixture(now.toISOString(), [invalidHold]), async (path) => {
    await assert.rejects(loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_INVALID/);
  });
  await withRegisterFixture({ ...registerFixture(), email: "should-not-be-stored" }, async (path) => {
    await assert.rejects(loadRetentionRegister({ path, repoRoot: fixtureRepoRoot, now, uid: process.getuid?.() }), /REGISTER_UNEXPECTED_FIELDS/);
  });
});
