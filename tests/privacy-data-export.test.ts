import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rmdir, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPrivacyExport, decryptPrivacyExport, encryptPrivacyExport, isPrivacyExportCliEnabled, resolvePrivacyExportAdministrator, validatePrivacyExportRequest, writeEncryptedPrivacyExport } from "../lib/privacy-data-export.ts";

const eligible = {
  requestType: "export",
  status: "in_progress",
  identityVerificationStatus: "verified",
  requesterUserId: "synthetic-user-001",
};

test("only an open, verified, linked export request is eligible", () => {
  assert.deepEqual(validatePrivacyExportRequest(eligible), { allowed: true, targetUserId: "synthetic-user-001" });
  assert.equal(validatePrivacyExportRequest(null).allowed, false);
  assert.equal(validatePrivacyExportRequest({ ...eligible, requestType: "deletion" }).code, "request_type_mismatch");
  assert.equal(validatePrivacyExportRequest({ ...eligible, identityVerificationStatus: "pending" }).code, "request_not_verified_or_unlinked");
  assert.equal(validatePrivacyExportRequest({ ...eligible, requesterUserId: null }).code, "request_not_verified_or_unlinked");
  assert.equal(validatePrivacyExportRequest({ ...eligible, status: "completed" }).code, "request_closed");
  assert.equal(validatePrivacyExportRequest({ ...eligible, status: "partially_completed" }).code, "request_closed");
});

test("export CLI gate requires explicit opt-in and refuses any enabled deletion gate", () => {
  const env = {
    PRIVACY_REQUESTS_ENABLED: "true",
    PRIVACY_DATA_EXPORT_CLI_ENABLED: "true",
    SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "false",
    PRIVACY_DELETION_WORKFLOW_ENABLED: "false",
    PRIVACY_MANUAL_DELETION_CLI_ENABLED: "false",
    PRIVACY_DELETION_EXECUTION_ENABLED: "false",
  };
  assert.equal(isPrivacyExportCliEnabled(env), true);
  assert.equal(isPrivacyExportCliEnabled({ ...env, PRIVACY_DATA_EXPORT_CLI_ENABLED: "false" }), false);
  for (const gate of ["SELF_SERVICE_ACCOUNT_DELETION_ENABLED", "PRIVACY_DELETION_WORKFLOW_ENABLED", "PRIVACY_MANUAL_DELETION_CLI_ENABLED", "PRIVACY_DELETION_EXECUTION_ENABLED"] as const) {
    assert.equal(isPrivacyExportCliEnabled({ ...env, [gate]: "true" }), false, `${gate} must block export CLI`);
  }
});

test("export CLI resolves one local administrator and rejects zero, multiple, or conflicting IDs", () => {
  assert.equal(resolvePrivacyExportAdministrator("synthetic-admin-id"), "synthetic-admin-id");
  assert.throws(() => resolvePrivacyExportAdministrator(undefined), /privacy_export_admin_allowlist_unavailable/);
  assert.throws(() => resolvePrivacyExportAdministrator(""), /privacy_export_requires_exactly_one_admin/);
  assert.throws(() => resolvePrivacyExportAdministrator("admin-one,admin-two"), /privacy_export_requires_exactly_one_admin/);
  assert.throws(() => resolvePrivacyExportAdministrator("admin-one,"), /privacy_export_requires_exactly_one_admin/);
  assert.throws(() => resolvePrivacyExportAdministrator("admin-one", "different-admin"), /administrator_not_authorized/);
});

test("export projection excludes credential and third-party fields", () => {
  const exported = buildPrivacyExport({
    generatedAt: "2026-11-28T00:00:00.000Z",
    requestReference: "SYNTH-EXPORT-1",
    profile: { name: "Synthetic User", email: "synthetic@example.invalid", image: null, createdAt: "x", updatedAt: "y", passwordHash: "SENTINEL_PASSWORD" },
    authProviders: [{ provider: "google", type: "oauth", access_token: "SENTINEL_ACCESS", refresh_token: "SENTINEL_REFRESH", providerAccountId: "SENTINEL_PROVIDER_ID" }],
    posts: [{ id: "post-synthetic", content: "Synthetic post", status: "published", access_token: "SENTINEL_POST_TOKEN", otherUserEmail: "third-party@example.invalid" }],
    appreciations: [{ postId: "post-synthetic", createdAt: "x", otherUserEmail: "third-party@example.invalid" }],
    bookmarks: [{ postId: "post-synthetic", createdAt: "x", ownerEmail: "third-party@example.invalid" }],
    submittedReports: [{ publicReference: "REPORT-SYNTH-1", reason: "spam", createdAt: "x", explanation: "SENTINEL_PRIVATE_EXPLANATION", anonymousReporterHash: "SENTINEL_HASH" }],
    moderationActions: [{ action: "warned", reasonCode: "synthetic", previousStatus: null, newStatus: "warned", createdAt: "x", note: "SENTINEL_INTERNAL_NOTE", metadata: { secret: "SENTINEL_METADATA" } }],
    accountRestrictions: [{ restrictionType: "suspended", active: true, startsAt: "x", expiresAt: "y", reasonCode: "synthetic", imposedByUserId: "SENTINEL_ADMIN_ID" }],
    privacyRequests: [{ reference: "SYNTH-EXPORT-1", requestType: "export", status: "in_progress", receivedAt: "x", verifiedAt: "y", resolvedAt: null, events: [{ action: "request_logged", reasonCode: "synthetic", createdAt: "x", note: "SENTINEL_EVENT_NOTE", actorUserId: "SENTINEL_ACTOR_ID" }] }],
  });
  const serialized = JSON.stringify(exported);
  for (const sentinel of ["SENTINEL_PASSWORD", "SENTINEL_ACCESS", "SENTINEL_REFRESH", "SENTINEL_PROVIDER_ID", "SENTINEL_POST_TOKEN", "SENTINEL_PRIVATE_EXPLANATION", "SENTINEL_HASH", "SENTINEL_INTERNAL_NOTE", "SENTINEL_METADATA", "SENTINEL_ADMIN_ID", "SENTINEL_EVENT_NOTE", "SENTINEL_ACTOR_ID", "third-party@example.invalid"]) {
    assert.equal(serialized.includes(sentinel), false, `${sentinel} must be excluded`);
  }
  assert.equal(exported.profile.email, "synthetic@example.invalid");
  assert.equal(exported.community.posts.length, 1);
  assert.deepEqual(exported.authentication.linkedProviders, [{ provider: "google", type: "oauth" }]);
});

test("encrypted export round-trips synthetic JSON and never writes plaintext into the envelope", () => {
  const passphrase = Buffer.from("synthetic-only-passphrase-from-test-fixture-001", "utf8");
  const payload = { marker: "synthetic fixture", email: "synthetic@example.invalid" };
  const encrypted = encryptPrivacyExport(payload, passphrase);
  assert.equal(encrypted.includes(Buffer.from("synthetic@example.invalid")), false);
  assert.deepEqual(decryptPrivacyExport(encrypted, passphrase), payload);
  assert.throws(() => encryptPrivacyExport(payload, Buffer.from("too-short")), /passphrase_too_short/);
  passphrase.fill(0);
});

test("encrypted export rejects modified ciphertext and incorrect passphrase", () => {
  const passphrase = Buffer.from("synthetic-only-passphrase-from-test-fixture-002", "utf8");
  const encrypted = encryptPrivacyExport({ marker: "synthetic tamper fixture" }, passphrase);
  const envelope = JSON.parse(encrypted.toString("utf8")) as { ciphertext: string };
  const first = envelope.ciphertext[0];
  envelope.ciphertext = `${first === "A" ? "B" : "A"}${envelope.ciphertext.slice(1)}`;
  assert.throws(() => decryptPrivacyExport(Buffer.from(JSON.stringify(envelope)), passphrase));
  assert.throws(() => decryptPrivacyExport(encryptPrivacyExport({ marker: "synthetic wrong key fixture" }, passphrase), Buffer.from("wrong-passphrase-that-is-long-enough-001")));
  passphrase.fill(0);
});

test("synthetic export file is created with owner-only permissions and can be removed", async () => {
  const parent = await mkdtemp(join(tmpdir(), "werks-export-test-root-"));
  const passphrase = Buffer.from("synthetic-only-passphrase-from-test-fixture-003", "utf8");
  let file: { directory: string; outputPath: string } | undefined;
  try {
    file = await writeEncryptedPrivacyExport({ marker: "synthetic file fixture" }, passphrase, parent);
    const permissions = (await stat(file.outputPath)).mode & 0o777;
    assert.equal(permissions, 0o600);
    const encrypted = await readFile(file.outputPath);
    assert.equal(encrypted.includes(Buffer.from("synthetic file fixture")), false);
    assert.deepEqual(decryptPrivacyExport(encrypted, passphrase), { marker: "synthetic file fixture" });
  } finally {
    passphrase.fill(0);
    if (file) {
      await unlink(file.outputPath);
      await rmdir(file.directory);
    }
    await rmdir(parent);
  }
});
