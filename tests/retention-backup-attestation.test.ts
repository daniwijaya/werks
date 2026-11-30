import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyRetentionBackupAttestation } from "../lib/retention-backup-attestation.ts";

const now = new Date("2026-11-30T03:00:00.000Z");
const bytes = Buffer.from("synthetic encrypted backup fixture, not user data");

async function fixture(run: (args: { directory: string; marker: string; backup: string }) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "werks-retention-backup-"));
  await chmod(directory, 0o700);
  const marker = join(directory, "attestation.json");
  const backup = join(directory, "backup.enc");
  await writeFile(backup, bytes, { mode: 0o600 });
  try { await run({ directory, marker, backup }); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

async function writeAttestation(marker: string, backup: string, overrides: Record<string, unknown> = {}) {
  await writeFile(marker, JSON.stringify({
    schemaVersion: 1,
    target: "werks-c3-dev/neondb",
    encryptedBackupPath: backup,
    backupSha256: createHash("sha256").update(bytes).digest("hex"),
    backupCreatedAt: "2026-11-29T03:00:00.000Z",
    restoreVerifiedAt: "2026-11-29T04:00:00.000Z",
    operatorConfirmed: true,
    ...overrides,
  }), { mode: 0o600 });
}

test("accepts a fresh protected synthetic backup and restore attestation for exact dev target", async () => {
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup);
    const verified = await verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() });
    assert.equal(verified.backupSha256, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(verified.backupCreatedAt, "2026-11-29T03:00:00.000Z");
  });
});

test("rejects stale backup, stale restore verification, target mismatch, and digest changes", async () => {
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup, { backupCreatedAt: "2026-11-20T03:00:00.000Z" });
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_ATTESTATION_STALE/);
  });
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup, { restoreVerifiedAt: "2026-10-01T03:00:00.000Z" });
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_ATTESTATION_STALE/);
  });
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup, { target: "production/neondb" });
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_ATTESTATION_INVALID/);
  });
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup, { backupSha256: "0".repeat(64) });
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_DIGEST_MISMATCH/);
  });
});

test("rejects missing operator restore attestation and insecure backup file permissions", async () => {
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup, { operatorConfirmed: false });
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_ATTESTATION_INVALID/);
  });
  await fixture(async ({ marker, backup }) => {
    await writeAttestation(marker, backup);
    await chmod(backup, 0o644);
    await assert.rejects(verifyRetentionBackupAttestation({ path: marker, repoRoot: process.cwd(), databaseNow: now, uid: process.getuid?.() }), /RETENTION_BACKUP_FILE_INSECURE/);
  });
});
