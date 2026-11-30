import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { RetentionCleanupAudit, RetentionCleanupAuditEvent } from "./retention-cleanup.ts";

const events = new Set(["started", "completed", "rolled_back", "outcome_unknown"]);
const categories = new Set(["expired_sessions", "expired_drafts"]);

function validEvent(value: unknown): value is RetentionCleanupAuditEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const allowed = ["event", "runId", "at", "target", "categories", "candidateCount", "sessionCount", "draftCount", "manifestDigest", "reasonCode"];
  if (Object.keys(row).some((key) => !allowed.includes(key))) return false;
  return events.has(String(row.event))
    && typeof row.runId === "string" && /^[0-9a-f-]{36}$/i.test(row.runId)
    && typeof row.at === "string" && Number.isFinite(Date.parse(row.at))
    && row.target === "werks-c3-dev/neondb"
    && Array.isArray(row.categories) && row.categories.length === 2 && row.categories.every((category) => categories.has(String(category)))
    && [row.candidateCount, row.sessionCount, row.draftCount].every((count) => Number.isSafeInteger(count) && Number(count) >= 0)
    && typeof row.manifestDigest === "string" && /^[a-f0-9]{64}$/.test(row.manifestDigest)
    && (row.reasonCode === undefined || typeof row.reasonCode === "string" && /^RETENTION_[A-Z0-9_]{3,60}$/.test(row.reasonCode));
}

async function assertSecureDirectory(directory: string, repoRoot: string, uid?: number) {
  if (!isAbsolute(directory)) throw new Error("RETENTION_AUDIT_PATH_INVALID");
  const canonicalRepo = await realpath(repoRoot);
  const canonicalDirectory = await realpath(directory);
  const relativePath = relative(canonicalRepo, canonicalDirectory);
  if (relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath))) throw new Error("RETENTION_AUDIT_MUST_BE_OUTSIDE_REPOSITORY");
  const info = await lstat(directory);
  if (info.isSymbolicLink() || !info.isDirectory() || (info.mode & 0o077) !== 0 || (uid !== undefined && info.uid !== uid)) throw new Error("RETENTION_AUDIT_DIRECTORY_INSECURE");
}

export function createRetentionCleanupAudit(input: { path: string; repoRoot: string; uid?: number }): RetentionCleanupAudit {
  const path = resolve(input.path);
  const directory = resolve(path, "..");
  const secureFile = async (create: boolean) => {
    await assertSecureDirectory(directory, input.repoRoot, input.uid);
    try {
      const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const info = await handle.stat();
      if (!info.isFile() || (info.mode & 0o077) !== 0 || (input.uid !== undefined && info.uid !== input.uid)) {
        await handle.close();
        throw new Error("RETENTION_AUDIT_FILE_INSECURE");
      }
      return handle;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || !create) throw error;
      const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
      await handle.close();
      return secureFile(false);
    }
  };

  return {
    async readEvents() {
      let handle;
      try { handle = await secureFile(false); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      try {
        const raw = await handle.readFile("utf8");
        if (raw.length === 0) return [];
        const lines = raw.split("\n");
        if (lines.at(-1) === "") lines.pop();
        const parsed = lines.map((line) => {
          try { return JSON.parse(line); } catch { throw new Error("RETENTION_AUDIT_JOURNAL_INVALID"); }
        });
        if (!parsed.every(validEvent)) throw new Error("RETENTION_AUDIT_JOURNAL_INVALID");
        return parsed;
      } finally { await handle.close(); }
    },
    async append(event) {
      if (!validEvent(event)) throw new Error("RETENTION_AUDIT_EVENT_INVALID");
      await assertSecureDirectory(directory, input.repoRoot, input.uid);
      const handle = await open(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
      try {
        const info = await handle.stat();
        if (!info.isFile() || (info.mode & 0o077) !== 0 || (input.uid !== undefined && info.uid !== input.uid)) throw new Error("RETENTION_AUDIT_FILE_INSECURE");
        await handle.writeFile(`${JSON.stringify(event)}\n`, "utf8");
        await handle.sync();
      } finally { await handle.close(); }
    },
  };
}
