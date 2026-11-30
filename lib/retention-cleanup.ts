import { createHash, randomUUID } from "node:crypto";
import { applyRetentionRegister, type RetentionRegister } from "./retention-register.ts";

export const RETENTION_CLEANUP_KINDS = ["expired_sessions", "expired_drafts"] as const;
export const RETENTION_CLEANUP_LOCK_KEY = "werks-retention-cleanup-v1";

export type RetentionCleanupCandidate = {
  id: string;
  kind: string;
  triggerAt: Date | string;
  holdReasons: string[];
  dependentCounts: Record<string, number>;
  relatedReferences?: string[];
};

export type RetentionCleanupManifest = {
  digest: string;
  candidateCount: number;
  sessionCount: number;
  draftCount: number;
  candidates: Array<{
    id: string;
    kind: typeof RETENTION_CLEANUP_KINDS[number];
    triggerAt: string;
  }>;
};

export function assertApprovedRetentionManifest(input: {
  approvedDigest: string | undefined;
  approvedCount: string | undefined;
  actualDigest: string;
  actualCount: number;
}): void {
  const count = input.approvedCount === undefined ? Number.NaN : Number(input.approvedCount);
  if (!input.approvedDigest || !/^[a-f0-9]{64}$/.test(input.approvedDigest) || !Number.isSafeInteger(count) || count < 1 || input.approvedDigest !== input.actualDigest || count !== input.actualCount) {
    throw new Error("RETENTION_APPROVED_MANIFEST_MISMATCH");
  }
}

const requiredDraftDependencies = ["reports", "moderationEvents", "attachments", "postAuditEvents", "appreciations", "bookmarks"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function buildRetentionCleanupManifest(rows: RetentionCleanupCandidate[], now: Date): RetentionCleanupManifest {
  const candidates: RetentionCleanupManifest["candidates"] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!RETENTION_CLEANUP_KINDS.includes(row.kind as typeof RETENTION_CLEANUP_KINDS[number])) continue;
    const timestamp = new Date(row.triggerAt).getTime();
    if (!Number.isFinite(timestamp) || timestamp > now.getTime() || row.holdReasons.length !== 0) continue;
    if (row.kind === "expired_drafts") {
      if (!uuidPattern.test(row.id) || requiredDraftDependencies.some((key) => !Number.isSafeInteger(row.dependentCounts[key]) || row.dependentCounts[key] !== 0)) continue;
    } else {
      if (!/^[a-f0-9]{32}$/.test(row.id)) continue;
    }
    const identity = `${row.kind}:${row.id}`;
    if (seen.has(identity)) throw new Error("RETENTION_DUPLICATE_CANDIDATE");
    seen.add(identity);
    candidates.push({
      id: row.id,
      kind: row.kind as typeof RETENTION_CLEANUP_KINDS[number],
      triggerAt: new Date(timestamp).toISOString(),
    });
  }
  candidates.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
  // Bind the reviewed manifest to both row identity and the persisted trigger.
  // A timestamp change must require a fresh preview and confirmation.
  const digest = createHash("sha256").update(candidates.map(({ kind, id, triggerAt }) => `${kind}:${id}:${triggerAt}`).join("\n")).digest("hex");
  return {
    digest,
    candidateCount: candidates.length,
    sessionCount: candidates.filter((candidate) => candidate.kind === "expired_sessions").length,
    draftCount: candidates.filter((candidate) => candidate.kind === "expired_drafts").length,
    candidates,
  };
}

export type RetentionCleanupAuditEvent = {
  event: "started" | "completed" | "rolled_back" | "outcome_unknown";
  runId: string;
  at: string;
  target: "werks-c3-dev/neondb";
  categories: typeof RETENTION_CLEANUP_KINDS[number][];
  candidateCount: number;
  sessionCount: number;
  draftCount: number;
  manifestDigest: string;
  reasonCode?: string;
};

export type RetentionCleanupAudit = {
  readEvents(): Promise<RetentionCleanupAuditEvent[]>;
  append(event: RetentionCleanupAuditEvent): Promise<void>;
};

export type RetentionCleanupTx = {
  tryAcquireAdvisoryLock(): Promise<boolean>;
  databaseNow(): Promise<Date>;
  selectCandidatesForUpdate(now: Date): Promise<RetentionCleanupCandidate[]>;
  countTargets(): Promise<{ sessions: number; drafts: number }>;
  deleteSessions(sessionFingerprints: string[]): Promise<number>;
  deleteDrafts(ids: string[]): Promise<number>;
  countRemaining(candidates: RetentionCleanupManifest["candidates"]): Promise<number>;
};

export type RetentionCleanupStore = {
  transaction<T>(callback: (tx: RetentionCleanupTx) => Promise<T>): Promise<T>;
};

export function sanitizedRetentionFailure(error: unknown): string {
  const candidate = error && typeof error === "object" ? error as { safeCode?: unknown; code?: unknown; message?: unknown } : undefined;
  const value = typeof candidate?.safeCode === "string" ? candidate.safeCode : typeof candidate?.message === "string" ? candidate.message : "";
  if (/^RETENTION_[A-Z0-9_]{3,60}$/.test(value)) return value;
  if (/^REGISTER_[A-Z0-9_]{3,60}$/.test(value)) return "RETENTION_REGISTER_VALIDATION_FAILED";
  if (typeof candidate?.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) return `RETENTION_DATABASE_${candidate.code}`;
  if (typeof candidate?.code === "string" && ["ENOENT", "EACCES", "EPERM", "EEXIST", "ELOOP"].includes(candidate.code)) return `RETENTION_LOCAL_FILE_${candidate.code}`;
  return "RETENTION_UNEXPECTED_FAILURE";
}

export function retentionConfirmationPhrase(manifest: RetentionCleanupManifest) {
  return `APPLY RETENTION ${manifest.candidateCount} ${manifest.digest}`;
}

export async function executeRetentionCleanup(input: {
  store: RetentionCleanupStore;
  audit: RetentionCleanupAudit;
  expectedDigest: string;
  expectedCount: number;
  loadReviewedRegister: (databaseNow: Date) => Promise<RetentionRegister>;
  onStage?: (stage: string) => void;
}): Promise<{ runId: string; digest: string; deletedSessions: number; deletedDrafts: number; databaseNow: string }> {
  if (!/^[a-f0-9]{64}$/.test(input.expectedDigest) || !Number.isSafeInteger(input.expectedCount) || input.expectedCount < 1) throw new Error("RETENTION_MANIFEST_INVALID");
  input.onStage?.("audit_read");
  const priorEvents = await input.audit.readEvents();
  const matching = priorEvents.filter((event) => event.manifestDigest === input.expectedDigest);
  const latest = matching.at(-1)?.event;
  if (matching.some((event) => event.event === "completed") || latest === "started" || latest === "outcome_unknown") throw new Error("RETENTION_DUPLICATE_OR_UNRESOLVED_RUN");

  const runId = randomUUID();
  const categories = [...RETENTION_CLEANUP_KINDS];
  let auditStarted = false;
  let callbackReturned = false;
  let manifestCounts = { sessions: 0, drafts: 0 };
  let result: { digest: string; deletedSessions: number; deletedDrafts: number; databaseNow: string };
  try {
    input.onStage?.("transaction_open");
    result = await input.store.transaction(async (tx) => {
      if (!await tx.tryAcquireAdvisoryLock()) throw new Error("RETENTION_CONCURRENT_EXECUTION");
      const databaseNow = await tx.databaseNow();
      const register = await input.loadReviewedRegister(databaseNow);
      if (!register || !Array.isArray(register.holds)) throw new Error("RETENTION_REGISTER_INVALID");
      const rows = await tx.selectCandidatesForUpdate(databaseNow);
      // Apply reviewed local appeal/legal holds inside the same locked validation path.
      const heldRows = applyRetentionRegister(rows, register);
      const manifest = buildRetentionCleanupManifest(heldRows, databaseNow);
      if (manifest.digest !== input.expectedDigest || manifest.candidateCount !== input.expectedCount) throw new Error("RETENTION_MANIFEST_CHANGED");
      if (manifest.candidateCount < 1) throw new Error("RETENTION_NO_CANDIDATES");

      const before = await tx.countTargets();
      manifestCounts = { sessions: manifest.sessionCount, drafts: manifest.draftCount };
      input.onStage?.("audit_started_write");
      await input.audit.append({ event: "started", runId, at: databaseNow.toISOString(), target: "werks-c3-dev/neondb", categories, candidateCount: manifest.candidateCount, sessionCount: manifest.sessionCount, draftCount: manifest.draftCount, manifestDigest: manifest.digest });
      auditStarted = true;

      const sessionFingerprints = manifest.candidates.filter((candidate) => candidate.kind === "expired_sessions").map((candidate) => candidate.id);
      const draftIds = manifest.candidates.filter((candidate) => candidate.kind === "expired_drafts").map((candidate) => candidate.id);
      const [deletedSessions, deletedDrafts] = await Promise.all([
        tx.deleteSessions(sessionFingerprints),
        tx.deleteDrafts(draftIds),
      ]);
      if (deletedSessions !== manifest.sessionCount || deletedDrafts !== manifest.draftCount) throw new Error("RETENTION_DELETE_COUNT_MISMATCH");
      if (await tx.countRemaining(manifest.candidates) !== 0) throw new Error("RETENTION_POST_DELETE_CHECK_FAILED");
      const after = await tx.countTargets();
      if (before.sessions - after.sessions !== deletedSessions || before.drafts - after.drafts !== deletedDrafts) throw new Error("RETENTION_UNRELATED_INTEGRITY_CHECK_FAILED");
      callbackReturned = true;
      return { digest: manifest.digest, deletedSessions, deletedDrafts, databaseNow: databaseNow.toISOString() };
    });
  } catch (error) {
    if (auditStarted) {
      input.onStage?.("audit_rollback_write");
      const code = sanitizedRetentionFailure(error);
      await input.audit.append({
        event: callbackReturned ? "outcome_unknown" : "rolled_back",
        runId, at: new Date().toISOString(), target: "werks-c3-dev/neondb", categories,
        candidateCount: input.expectedCount,
        sessionCount: manifestCounts.sessions,
        draftCount: manifestCounts.drafts,
        manifestDigest: input.expectedDigest, reasonCode: code,
      }).catch(() => undefined);
    }
    throw error;
  }
  try {
    input.onStage?.("audit_completion_write");
    await input.audit.append({
      event: "completed", runId, at: result.databaseNow, target: "werks-c3-dev/neondb", categories,
      candidateCount: input.expectedCount, sessionCount: result.deletedSessions, draftCount: result.deletedDrafts,
      manifestDigest: result.digest,
    });
  } catch {
    // The database commit succeeded but local audit durability is uncertain.
    // Preserve a fail-closed unresolved run marker if possible.
    input.onStage?.("audit_outcome_unknown_write");
    await input.audit.append({
      event: "outcome_unknown", runId, at: new Date().toISOString(), target: "werks-c3-dev/neondb", categories,
      candidateCount: input.expectedCount, sessionCount: result.deletedSessions, draftCount: result.deletedDrafts,
      manifestDigest: result.digest, reasonCode: "RETENTION_AUDIT_COMPLETION_WRITE_FAILED",
    }).catch(() => undefined);
    throw new Error("RETENTION_AUDIT_COMPLETION_WRITE_FAILED");
  }
  return { runId, ...result };
}
