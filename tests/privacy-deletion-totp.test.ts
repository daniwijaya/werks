import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createRecoveryCodes, decryptTotpSecret, encryptTotpSecret, hashOneTimeGrant, hashRecoveryCode, totpForStep, verifyTotp } from "../lib/privacy-totp.ts";
import { deletionConfirmationPhrase, deletionGrantBinding, isDeletionCliEnabled, isDeletionWaitComplete, isPrivacyAdminAllowed, isTotpEnrollmentEnabled, PRIVACY_DELETION_GRANT_TTL_MS, PRIVACY_DELETION_WAIT_MS } from "../lib/privacy-deletion-policy.ts";
import { continueDeletionStages } from "../lib/privacy-deletion-executor.ts";
import type { OAuthRevocationResult } from "../lib/privacy-oauth-revocation.ts";
import { isAuthenticatorLocked, TOTP_FAILURE_WINDOW_MS, TOTP_LOCKOUT_MS, TOTP_MAX_FAILURES } from "../lib/privacy-admin-authenticator.ts";

test("TOTP lockout policy uses five failures and a controlled 15-minute window", () => {
  const now = new Date("2026-11-27T00:00:00.000Z");
  const lockUntil = new Date(now.getTime() + TOTP_LOCKOUT_MS);
  assert.equal(TOTP_MAX_FAILURES, 5);
  assert.equal(TOTP_FAILURE_WINDOW_MS, 15 * 60_000);
  assert.equal(isAuthenticatorLocked(lockUntil, now), true);
  assert.equal(isAuthenticatorLocked(lockUntil, new Date(lockUntil.getTime() - 1)), true);
  assert.equal(isAuthenticatorLocked(lockUntil, lockUntil), false);
});

test("RFC 6238 six-digit TOTP generation and replay checks follow the 30-second step", () => {
  const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const generated = totpForStep(rfcSecret, 1);
  assert.equal(generated, "287082");
  assert.equal(verifyTotp(rfcSecret, generated, 59_000, null), 1);
  assert.equal(verifyTotp(rfcSecret, generated, 59_000, 1), null, "an accepted counter cannot be replayed");
  assert.equal(verifyTotp(rfcSecret, "00000", 59_000), null);
});

test("TOTP secret encryption authenticates ciphertext and supports a 256-bit OS-key-store key", () => {
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const key = randomBytes(32);
  const encrypted = encryptTotpSecret(secret, key);
  assert.equal(decryptTotpSecret(encrypted.ciphertext, encrypted.nonce, key), secret);
  const tampered = `${encrypted.ciphertext.slice(0, -1)}${encrypted.ciphertext.endsWith("A") ? "B" : "A"}`;
  assert.throws(() => decryptTotpSecret(tampered, encrypted.nonce, key));
  assert.throws(() => encryptTotpSecret(secret, randomBytes(16)));
});

test("recovery codes are high-entropy one-time values and persistence helpers expose hashes only", () => {
  const codes = createRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  const hash = hashRecoveryCode(codes[0]);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, codes[0]);
  assert.equal(hashOneTimeGrant("opaque-one-use-token").length, 64);
});

test("24-hour delay and five-minute grants can be tested with a controlled clock", () => {
  const createdAt = 1_800_000_000_000;
  const waitUntil = new Date(createdAt + PRIVACY_DELETION_WAIT_MS);
  assert.equal(isDeletionWaitComplete(waitUntil, createdAt + PRIVACY_DELETION_WAIT_MS - 1), false);
  assert.equal(isDeletionWaitComplete(waitUntil, createdAt + PRIVACY_DELETION_WAIT_MS), true);
  assert.equal(PRIVACY_DELETION_GRANT_TTL_MS, 5 * 60_000);
  assert.equal(isDeletionWaitComplete("invalid-date", createdAt), false);
});

test("one-time grant binding includes request, target, operation, admin, and exact manifest digest", () => {
  const input = { requestId: "request-1", targetUserId: "target-1", operationId: "operation-1", adminUserId: "admin-1", manifestDigest: "a".repeat(64) };
  const binding = deletionGrantBinding(input);
  assert.notEqual(binding, deletionGrantBinding({ ...input, targetUserId: "target-2" }));
  assert.notEqual(binding, deletionGrantBinding({ ...input, manifestDigest: "b".repeat(64) }));
  assert.equal(deletionConfirmationPhrase("WRK-REF", input.targetUserId), "DELETE WRK-REF target-1");
  assert.throws(() => deletionGrantBinding({ ...input, manifestDigest: "short" }));
});

test("CLI deletion is fail-closed unless both workflow gates are deliberately enabled", () => {
  assert.equal(isDeletionCliEnabled({ PRIVACY_REQUESTS_ENABLED: "true", PRIVACY_DELETION_WORKFLOW_ENABLED: "true", PRIVACY_MANUAL_DELETION_CLI_ENABLED: "true", SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "false" }), true);
  assert.equal(isDeletionCliEnabled({ PRIVACY_REQUESTS_ENABLED: "false", PRIVACY_DELETION_WORKFLOW_ENABLED: "true", PRIVACY_MANUAL_DELETION_CLI_ENABLED: "true" }), false);
  assert.equal(isDeletionCliEnabled({ PRIVACY_REQUESTS_ENABLED: "true", PRIVACY_DELETION_WORKFLOW_ENABLED: "false", PRIVACY_MANUAL_DELETION_CLI_ENABLED: "true" }), false);
  assert.equal(isDeletionCliEnabled({ PRIVACY_REQUESTS_ENABLED: "true", PRIVACY_DELETION_WORKFLOW_ENABLED: "true", PRIVACY_MANUAL_DELETION_CLI_ENABLED: "true", SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "true" }), false);
});

test("privacy operator allowlist rejects non-admins and removed admins", () => {
  const allowlist = " admin-fixture , second-fixture ";
  assert.equal(isPrivacyAdminAllowed("admin-fixture", allowlist), true);
  assert.equal(isPrivacyAdminAllowed("ordinary-fixture", allowlist), false);
  assert.equal(isPrivacyAdminAllowed("second-fixture", "admin-fixture"), false, "removing an admin takes effect immediately");
  assert.equal(isPrivacyAdminAllowed("admin-fixture", undefined), false);
  assert.equal(isPrivacyAdminAllowed("admin-fixture", " , "), false);
});

test("TOTP enrollment has an isolated gate and does not enable deletion scheduling or execution", () => {
  const env = {
    PRIVACY_REQUESTS_ENABLED: "true",
    PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED: "true",
    PRIVACY_DELETION_WORKFLOW_ENABLED: "false",
    PRIVACY_MANUAL_DELETION_CLI_ENABLED: "false",
    PRIVACY_DELETION_EXECUTION_ENABLED: "false",
    SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "false",
  };
  assert.equal(isTotpEnrollmentEnabled(env), true);
  assert.equal(isDeletionCliEnabled(env), false);
  assert.equal(isTotpEnrollmentEnabled({ ...env, PRIVACY_REQUESTS_ENABLED: "false" }), false);
  assert.equal(isTotpEnrollmentEnabled({ ...env, SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "true" }), false);
});

test("operator CLI pins the dev database, requires hidden input, and never accepts OTP in argv", () => {
  const cli = readFileSync(new URL("../scripts/privacy-deletion-cli.ts", import.meta.url), "utf8");
  const grants = readFileSync(new URL("../lib/privacy-deletion-grants.ts", import.meta.url), "utf8");
  assert.match(cli, /ep-weathered-violet-bibak9sd\.c-5\.ap-southeast-1\.aws\.neon\.tech/);
  assert.match(cli, /ep-weathered-violet-bibak9sd-pooler\.c-5\.ap-southeast-1\.aws\.neon\.tech/);
  assert.match(cli, /PRIVACY_DELETION_EXECUTION_ENABLED !== "true"/);
  assert.match(cli, /function hiddenPrompt/);
  assert.match(cli, /Authenticator code \(input hidden\)/);
  assert.match(cli, /One-time recovery code \(input hidden\)/);
  assert.doesNotMatch(cli, /process\.argv[^\n]*(?:otp|totp|recovery|code)/i);
  assert.match(cli, /console\.error\("Operation failed\. Sensitive diagnostic details are intentionally not logged/);
  assert.match(cli, /consumeDeletionGrant/);
  assert.match(grants, /privacyDeletionGrants\.tokenHash/);
  assert.match(grants, /privacyDeletionGrants\.consumedAt/);
  assert.match(grants, /privacyDeletionGrants\.expiresAt/);
  assert.match(cli, /status: "blocked"/);
});

test("schema migration is additive and uses hashes, single-use grants, and resumable checkpoints", () => {
  const migration = readFileSync(new URL("../drizzle/0019_same_madelyne_pryor.sql", import.meta.url), "utf8");
  const auditMigration = readFileSync(new URL("../drizzle/0020_sour_sphinx.sql", import.meta.url), "utf8");
  assert.match(migration, /CREATE TABLE "privacy_admin_authenticators"/);
  assert.match(migration, /CREATE TABLE "privacy_admin_recovery_codes"/);
  assert.match(migration, /CREATE TABLE "privacy_deletion_operations"/);
  assert.match(migration, /CREATE TABLE "privacy_deletion_grants"/);
  assert.match(migration, /"last_accepted_step" bigint/);
  assert.match(migration, /"manifest_digest" char\(64\)/);
  assert.match(migration, /"token_hash" char\(64\)/);
  assert.match(migration, /"google_revoked_at"/);
  assert.match(migration, /"storage_completed_at"/);
  assert.match(migration, /WHERE "privacy_deletion_operations"\."status" IN \('waiting', 'processing', 'blocked'\)/);
  assert.doesNotMatch(migration, /\b(DROP TABLE|TRUNCATE|DELETE FROM|UPDATE\s+"?users|ALTER TABLE.+DROP)\b/i);
  assert.match(auditMigration, /CREATE TABLE "privacy_admin_auth_events"/);
  assert.match(auditMigration, /authenticator_recovery_used/);
  assert.doesNotMatch(auditMigration, /\b(DROP TABLE|TRUNCATE|DELETE FROM|UPDATE\s+"?users|ALTER TABLE.+DROP)\b/i);
});

test("mocked deletion stages stay blocked on provider/storage errors and resume idempotently", async () => {
  const calls: string[] = [];
  let blocked = "";
  const state = { status: "processing", manifestDigest: "a".repeat(64), googleRevokedAt: null as Date | null, storageCompletedAt: null as Date | null };
  const confirmed: OAuthRevocationResult = { status: "provider_confirmed", httpStatus: 200, errorCode: null };
  const base = {
    currentManifestDigest: async () => state.manifestDigest,
    revokeGoogleCredential: async () => { calls.push("google"); return confirmed; },
    recordGoogleRevocationResult: async () => {},
    markGoogleRevoked: async () => { calls.push("google-checkpoint"); },
    removeStorageObjects: async () => { calls.push("storage"); },
    markStorageCompleted: async () => { calls.push("storage-checkpoint"); },
    finalizeDatabaseDeletion: async () => { calls.push("finalize"); },
    markBlocked: async (code: string) => { blocked = code; },
  };
  const failed = await continueDeletionStages(state, { ...base, revokeGoogleCredential: async () => { calls.push("google-invalid"); return { status: "invalid_token", httpStatus: 400, errorCode: "invalid_token" }; } });
  assert.deepEqual(failed, { completed: false, failureCode: "oauth_invalid_token" });
  assert.equal(blocked, "oauth_invalid_token");
  assert.deepEqual(calls, ["google-invalid"]);
  calls.length = 0;

  const freshState = { ...state, status: "processing", googleRevokedAt: null, googleRevocationStatus: null };
  const storageFailure = await continueDeletionStages(freshState, { ...base, removeStorageObjects: async () => { calls.push("storage-attempt"); throw new Error("storage_unavailable"); } });
  assert.deepEqual(storageFailure, { completed: false, failureCode: "storage_unavailable" });
  assert.deepEqual(calls, ["google", "google-checkpoint", "storage-attempt"]);
  assert.ok(freshState.googleRevokedAt, "durable checkpoint allows skipping successful OAuth revocation on resume");

  calls.length = 0;
  const resumed = await continueDeletionStages({ ...freshState, status: "blocked" }, base);
  assert.deepEqual(resumed, { completed: true });
  assert.deepEqual(calls, ["storage", "storage-checkpoint", "finalize"]);
});

test("manifest drift or unknown errors never mark deletion complete", async () => {
  let finalized = false;
  let blocked = "";
  const result = await continueDeletionStages({ status: "processing", manifestDigest: "a".repeat(64), googleRevokedAt: null, storageCompletedAt: null }, {
    currentManifestDigest: async () => "b".repeat(64),
    revokeGoogleCredential: async () => assert.fail("must not revoke when manifest drifted"),
    recordGoogleRevocationResult: async () => {},
    markGoogleRevoked: async () => {}, removeStorageObjects: async () => {}, markStorageCompleted: async () => {},
    finalizeDatabaseDeletion: async () => { finalized = true; }, markBlocked: async (code) => { blocked = code; },
  });
  assert.deepEqual(result, { completed: false, failureCode: "manifest_changed" });
  assert.equal(blocked, "manifest_changed");
  assert.equal(finalized, false);
});
