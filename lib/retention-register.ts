import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

const UUID_OR_FINGERPRINT = "(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9a-f]{32})";
const RECORD_REFERENCE = new RegExp(`^(?:expired_sessions|expired_drafts|expired_posts|removed_posts|resolved_reports|completed_privacy_requests|security_audit_events|account|post|report|privacy_request|deletion_operation):${UUID_OR_FINGERPRINT}$`);
const RESOLUTION_REASONS = new Set(["appeal_decided", "legal_hold_released", "case_closed", "entered_in_error", "other_reviewed"]);
const MAX_REGISTER_AGE_MS = 31 * 24 * 60 * 60 * 1000;

export type RetentionHoldCategory = "appeal" | "legal_hold";
export type RetentionHold = {
  reference: string;
  category: RetentionHoldCategory;
  status: "active" | "released";
  createdAt: string;
  lastReviewedAt: string;
  resolvedAt: string | null;
  resolutionReason: string | null;
};
export type RetentionRegister = {
  schemaVersion: 1;
  reviewedAt: string;
  confirmedNoUnlistedHolds: true;
  holds: RetentionHold[];
};

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) && value.includes("T") && value.endsWith("Z");
}

function assertRegister(value: unknown, now: Date): RetentionRegister {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("REGISTER_INVALID");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["schemaVersion", "reviewedAt", "confirmedNoUnlistedHolds", "holds"].includes(key))) throw new Error("REGISTER_UNEXPECTED_FIELDS");
  if (input.schemaVersion !== 1 || input.confirmedNoUnlistedHolds !== true || !validTimestamp(input.reviewedAt) || !Array.isArray(input.holds)) throw new Error("REGISTER_UNREVIEWED_OR_INVALID");
  const reviewedAt = Date.parse(input.reviewedAt);
  if (reviewedAt > now.getTime() + 5 * 60_000 || now.getTime() - reviewedAt > MAX_REGISTER_AGE_MS) throw new Error("REGISTER_REVIEW_STALE");

  const seen = new Set<string>();
  const holds = input.holds.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("REGISTER_INVALID");
    const row = raw as Record<string, unknown>;
    if (Object.keys(row).some((key) => !["reference", "category", "status", "createdAt", "lastReviewedAt", "resolvedAt", "resolutionReason"].includes(key))) throw new Error("REGISTER_UNEXPECTED_FIELDS");
    if (typeof row.reference !== "string" || !RECORD_REFERENCE.test(row.reference)
      || !["appeal", "legal_hold"].includes(String(row.category))
      || !["active", "released"].includes(String(row.status))
      || !validTimestamp(row.createdAt) || !validTimestamp(row.lastReviewedAt)
      || !(row.resolvedAt === null || validTimestamp(row.resolvedAt))
      || !(row.resolutionReason === null || (typeof row.resolutionReason === "string" && RESOLUTION_REASONS.has(row.resolutionReason)))) {
      throw new Error("REGISTER_INVALID");
    }
    const key = `${row.category}:${row.reference}`;
    if (seen.has(key)) throw new Error("REGISTER_DUPLICATE_REFERENCE");
    seen.add(key);
    const createdAt = Date.parse(row.createdAt);
    const recordReview = Date.parse(row.lastReviewedAt);
    if (createdAt > now.getTime() + 5 * 60_000 || recordReview < createdAt || recordReview > now.getTime() + 5 * 60_000) throw new Error("REGISTER_INVALID");
    if (row.status === "active" && now.getTime() - recordReview > MAX_REGISTER_AGE_MS) throw new Error("REGISTER_HOLD_REVIEW_STALE");
    if (row.status === "active" && (row.resolvedAt !== null || row.resolutionReason !== null)) throw new Error("REGISTER_INVALID");
    if (row.status === "released" && (!row.resolvedAt || !row.resolutionReason || Date.parse(row.resolvedAt) > now.getTime() + 5 * 60_000)) throw new Error("REGISTER_INVALID");
    return row as unknown as RetentionHold;
  });
  return { schemaVersion: 1, reviewedAt: input.reviewedAt, confirmedNoUnlistedHolds: true, holds };
}

export async function loadRetentionRegister(input: {
  path: string;
  repoRoot: string;
  now: Date;
  uid?: number;
}): Promise<RetentionRegister> {
  if (!isAbsolute(input.path)) throw new Error("REGISTER_PATH_INVALID");
  const absolutePath = resolve(input.path);
  const absoluteRepo = await realpath(input.repoRoot);
  const canonicalFilePath = await realpath(absolutePath);
  const pathRelativeToRepo = relative(absoluteRepo, canonicalFilePath);
  if (pathRelativeToRepo === "" || (!pathRelativeToRepo.startsWith("..") && !isAbsolute(pathRelativeToRepo))) throw new Error("REGISTER_MUST_BE_OUTSIDE_REPOSITORY");
  // Resolve benign OS path aliases (macOS /tmp -> /private/tmp), but inspect
  // the supplied entry itself so a file or containing-directory symlink fails.
  const fileInfo = await lstat(absolutePath);
  if (fileInfo.isSymbolicLink() || !fileInfo.isFile() || (fileInfo.mode & 0o077) !== 0 || (input.uid !== undefined && fileInfo.uid !== input.uid)) throw new Error("REGISTER_FILE_PERMISSIONS_INVALID");
  const directoryInfo = await lstat(resolve(absolutePath, ".."));
  if (directoryInfo.isSymbolicLink() || !directoryInfo.isDirectory() || (directoryInfo.mode & 0o077) !== 0 || (input.uid !== undefined && directoryInfo.uid !== input.uid)) throw new Error("REGISTER_DIRECTORY_PERMISSIONS_INVALID");
  const raw = await readFile(canonicalFilePath, "utf8");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("REGISTER_INVALID_JSON"); }
  return assertRegister(parsed, input.now);
}

export function applyRetentionRegister<T extends { id: string; kind: string; holdReasons: string[]; relatedReferences?: string[] }>(rows: T[], register: RetentionRegister): T[] {
  const activeHolds = register.holds.filter((hold) => hold.status === "active");
  return rows.map((row) => {
    const candidateRefs = new Set([`${row.kind}:${row.id}`, ...(row.relatedReferences ?? [])]);
    const matched = activeHolds.filter((hold) => candidateRefs.has(hold.reference));
    return {
      ...row,
      holdReasons: [
        ...row.holdReasons,
        ...matched.map((hold) => hold.category === "appeal" ? "unresolved_appeal_hold" : "active_legal_hold"),
      ],
    };
  });
}
