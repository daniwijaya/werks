import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { createReadStream } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

const MAX_BACKUP_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RESTORE_VERIFICATION_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SHA256 = /^[a-f0-9]{64}$/;

export type RetentionBackupAttestation = {
  schemaVersion: 1;
  target: "werks-c3-dev/neondb";
  encryptedBackupPath: string;
  backupSha256: string;
  backupCreatedAt: string;
  restoreVerifiedAt: string;
  operatorConfirmed: true;
};

async function assertPrivateDirectory(directory: string, repoRoot: string, uid?: number) {
  const info = await lstat(directory);
  if (info.isSymbolicLink() || !info.isDirectory() || (info.mode & 0o077) !== 0 || (uid !== undefined && info.uid !== uid)) {
    throw new Error("RETENTION_BACKUP_DIRECTORY_INSECURE");
  }
  const canonicalDirectory = await realpath(directory);
  const relativePath = relative(await realpath(repoRoot), canonicalDirectory);
  if (relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath))) {
    throw new Error("RETENTION_BACKUP_MUST_BE_OUTSIDE_REPOSITORY");
  }
}

async function sha256File(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function verifyRetentionBackupAttestation(input: {
  path: string;
  repoRoot: string;
  databaseNow: Date;
  uid?: number;
}): Promise<{ backupSha256: string; backupCreatedAt: string; restoreVerifiedAt: string }> {
  if (!isAbsolute(input.path)) throw new Error("RETENTION_BACKUP_ATTESTATION_PATH_INVALID");
  const markerPath = resolve(input.path);
  await assertPrivateDirectory(resolve(markerPath, ".."), input.repoRoot, input.uid);
  const repo = await realpath(input.repoRoot);
  const markerCanonical = await realpath(markerPath);
  const markerRelative = relative(repo, markerCanonical);
  if (markerRelative === "" || (!markerRelative.startsWith("..") && !isAbsolute(markerRelative))) throw new Error("RETENTION_BACKUP_ATTESTATION_MUST_BE_OUTSIDE_REPOSITORY");
  const markerInfo = await lstat(markerPath);
  if (markerInfo.isSymbolicLink() || !markerInfo.isFile() || (markerInfo.mode & 0o077) !== 0 || (input.uid !== undefined && markerInfo.uid !== input.uid)) throw new Error("RETENTION_BACKUP_ATTESTATION_INSECURE");
  const markerHandle = await open(markerPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let parsed: unknown;
  try { parsed = JSON.parse(await markerHandle.readFile("utf8")); } catch { throw new Error("RETENTION_BACKUP_ATTESTATION_INVALID"); }
  finally { await markerHandle.close(); }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("RETENTION_BACKUP_ATTESTATION_INVALID");
  const record = parsed as Record<string, unknown>;
  const expectedKeys = ["schemaVersion", "target", "encryptedBackupPath", "backupSha256", "backupCreatedAt", "restoreVerifiedAt", "operatorConfirmed"];
  if (Object.keys(record).length !== expectedKeys.length || Object.keys(record).some((key) => !expectedKeys.includes(key))
      || record.schemaVersion !== 1 || record.target !== "werks-c3-dev/neondb" || record.operatorConfirmed !== true
      || typeof record.encryptedBackupPath !== "string" || !isAbsolute(record.encryptedBackupPath)
      || typeof record.backupSha256 !== "string" || !SHA256.test(record.backupSha256)
      || typeof record.backupCreatedAt !== "string" || typeof record.restoreVerifiedAt !== "string") {
    throw new Error("RETENTION_BACKUP_ATTESTATION_INVALID");
  }

  const createdAt = Date.parse(record.backupCreatedAt);
  const restoreAt = Date.parse(record.restoreVerifiedAt);
  const now = input.databaseNow.getTime();
  if (!Number.isFinite(createdAt) || !Number.isFinite(restoreAt) || createdAt > now || restoreAt > now
      || now - createdAt > MAX_BACKUP_AGE_MS || now - restoreAt > MAX_RESTORE_VERIFICATION_AGE_MS || restoreAt < createdAt) {
    throw new Error("RETENTION_BACKUP_ATTESTATION_STALE");
  }

  const backupPath = resolve(record.encryptedBackupPath);
  await assertPrivateDirectory(resolve(backupPath, ".."), input.repoRoot, input.uid);
  const backupCanonical = await realpath(backupPath);
  const backupRelative = relative(repo, backupCanonical);
  if (backupRelative === "" || (!backupRelative.startsWith("..") && !isAbsolute(backupRelative))) throw new Error("RETENTION_BACKUP_MUST_BE_OUTSIDE_REPOSITORY");
  const backupInfo = await lstat(backupPath);
  if (backupInfo.isSymbolicLink() || !backupInfo.isFile() || backupInfo.size < 1 || (backupInfo.mode & 0o077) !== 0 || (input.uid !== undefined && backupInfo.uid !== input.uid)) throw new Error("RETENTION_BACKUP_FILE_INSECURE");
  const actualDigest = await sha256File(backupCanonical);
  if (actualDigest !== record.backupSha256) throw new Error("RETENTION_BACKUP_DIGEST_MISMATCH");

  return { backupSha256: actualDigest, backupCreatedAt: record.backupCreatedAt, restoreVerifiedAt: record.restoreVerifiedAt };
}
