import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, open, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PRIVACY_EXPORT_FORMAT = "werks-personal-data-export-v1";
const SCRYPT_OPTIONS = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const ENCRYPTION_ALGORITHM = "aes-256-gcm" as const;

export type ExportRequestCandidate = {
  requestType: string;
  status: string;
  identityVerificationStatus: string;
  requesterUserId: string | null;
};

export function validatePrivacyExportRequest(request: ExportRequestCandidate | null | undefined) {
  if (!request) return { allowed: false as const, code: "request_not_found" };
  if (request.requestType !== "export") return { allowed: false as const, code: "request_type_mismatch" };
  if (request.identityVerificationStatus !== "verified" || !request.requesterUserId) {
    return { allowed: false as const, code: "request_not_verified_or_unlinked" };
  }
  if (!["new", "pending_verification", "in_progress", "awaiting_user"].includes(request.status)) {
    return { allowed: false as const, code: "request_closed" };
  }
  return { allowed: true as const, targetUserId: request.requesterUserId };
}

export function isPrivacyExportCliEnabled(env: Record<string, string | undefined>) {
  const deletionGates = [
    "SELF_SERVICE_ACCOUNT_DELETION_ENABLED", "PRIVACY_DELETION_WORKFLOW_ENABLED",
    "PRIVACY_MANUAL_DELETION_CLI_ENABLED", "PRIVACY_DELETION_EXECUTION_ENABLED",
  ];
  return env.PRIVACY_REQUESTS_ENABLED === "true"
    && env.PRIVACY_DATA_EXPORT_CLI_ENABLED === "true"
    && deletionGates.every((flag) => env[flag] !== "true");
}

/** Requires one administrator ID from the operator-supplied local allowlist. */
export function resolvePrivacyExportAdministrator(allowlist: string | undefined, requestedId?: string) {
  if (typeof allowlist !== "string") throw new Error("privacy_export_admin_allowlist_unavailable");
  if (!allowlist.trim()) throw new Error("privacy_export_requires_exactly_one_admin");
  const configured = allowlist.split(",");
  if (configured.length !== 1) throw new Error("privacy_export_requires_exactly_one_admin");
  const adminId = configured[0]?.trim();
  if (!adminId || adminId.length > 200 || /\s/.test(adminId)) throw new Error("privacy_export_admin_allowlist_invalid");
  if (requestedId !== undefined && requestedId !== adminId) throw new Error("administrator_not_authorized");
  return adminId;
}

type Row = Record<string, unknown>;

function project(row: Row, fields: readonly string[]) {
  return Object.fromEntries(fields.filter((field) => Object.hasOwn(row, field)).map((field) => [field, row[field]]));
}

const PROFILE_FIELDS = ["name", "email", "image", "createdAt", "updatedAt"] as const;
const POST_FIELDS = ["id", "content", "externalUrl", "externalLinkText", "category", "status", "moderationStatus", "createdAt", "updatedAt", "publishedAt", "expiresAt", "moderatedAt"] as const;
const LINK_FIELDS = ["postId", "createdAt"] as const;
const REPORT_FIELDS = ["publicReference", "reason", "createdAt"] as const;
const MODERATION_FIELDS = ["action", "reasonCode", "previousStatus", "newStatus", "createdAt"] as const;
const RESTRICTION_FIELDS = ["restrictionType", "active", "startsAt", "expiresAt", "reasonCode"] as const;
const PRIVACY_REQUEST_FIELDS = ["reference", "requestType", "status", "receivedAt", "verifiedAt", "resolvedAt"] as const;
const PRIVACY_EVENT_FIELDS = ["action", "reasonCode", "createdAt"] as const;

export type PrivacyExportData = {
  generatedAt: string;
  requestReference: string;
  profile: Row;
  authProviders: Row[];
  posts: Row[];
  appreciations: Row[];
  bookmarks: Row[];
  submittedReports: Row[];
  moderationActions: Row[];
  accountRestrictions: Row[];
  privacyRequests: Array<Row & { events: Row[] }>;
};

/** Projects only explicitly approved fields, even if a caller passes wider database rows. */
export function buildPrivacyExport(data: PrivacyExportData) {
  return {
    format: PRIVACY_EXPORT_FORMAT,
    generatedAt: data.generatedAt,
    requestReference: data.requestReference,
    profile: project(data.profile, PROFILE_FIELDS),
    authentication: {
      linkedProviders: data.authProviders.map((row) => project(row, ["provider", "type"])),
      omitted: ["session tokens", "OAuth access, refresh and ID tokens", "provider account identifiers", "authenticator secrets and recovery codes"],
    },
    community: {
      posts: data.posts.map((row) => project(row, POST_FIELDS)),
      appreciationsGiven: data.appreciations.map((row) => project(row, LINK_FIELDS)),
      bookmarksSaved: data.bookmarks.map((row) => project(row, LINK_FIELDS)),
      reportsSubmitted: data.submittedReports.map((row) => project(row, REPORT_FIELDS)),
      moderationActionsAboutAccount: data.moderationActions.map((row) => project(row, MODERATION_FIELDS)),
      accountRestrictions: data.accountRestrictions.map((row) => project(row, RESTRICTION_FIELDS)),
    },
    privacyRequests: data.privacyRequests.map((request) => ({
      ...project(request, PRIVACY_REQUEST_FIELDS),
      events: request.events.map((event) => project(event, PRIVACY_EVENT_FIELDS)),
    })),
    exclusions: [
      "Credentials, passwords, session tokens, OAuth tokens, authenticator secrets and recovery codes.",
      "Other users’ private data, report explanations, reporter identities, moderation notes, actor identifiers, and internal moderation metadata.",
      "Stored attachment bytes and object-storage keys; these require a separate manual review if present.",
      "Composer drafts held only in the requester’s browser storage.",
    ],
  };
}

type EncryptedExportEnvelope = {
  format: typeof PRIVACY_EXPORT_FORMAT;
  cipher: typeof ENCRYPTION_ALGORITHM;
  kdf: "scrypt";
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
};

export function encryptPrivacyExport(payload: unknown, passphrase: Buffer): Buffer {
  if (passphrase.length < 32) throw new Error("passphrase_too_short");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, SCRYPT_OPTIONS);
  try {
    const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
    const envelope: EncryptedExportEnvelope = {
      format: PRIVACY_EXPORT_FORMAT,
      cipher: ENCRYPTION_ALGORITHM,
      kdf: "scrypt",
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
    return Buffer.from(`${JSON.stringify(envelope)}\n`, "utf8");
  } finally {
    key.fill(0);
  }
}

export async function writeEncryptedPrivacyExport(payload: unknown, passphrase: Buffer, temporaryRoot = tmpdir()) {
  const directory = await mkdtemp(join(temporaryRoot, "werks-data-export-"));
  const outputPath = join(directory, `export-${randomBytes(16).toString("hex")}.json.enc`);
  try {
    const encrypted = encryptPrivacyExport(payload, passphrase);
    const handle = await open(outputPath, "wx", 0o600);
    try { await handle.writeFile(encrypted); } finally { await handle.close(); }
    return { directory, outputPath };
  } catch (error) {
    await unlink(outputPath).catch(() => undefined);
    await rmdir(directory).catch(() => undefined);
    throw error;
  }
}

/** Used by the local recipient decrypt command and synthetic tests; authentication fails on tampering. */
export function decryptPrivacyExport(encrypted: Buffer, passphrase: Buffer): unknown {
  const envelope = JSON.parse(encrypted.toString("utf8")) as EncryptedExportEnvelope;
  if (envelope.format !== PRIVACY_EXPORT_FORMAT || envelope.cipher !== ENCRYPTION_ALGORITHM || envelope.kdf !== "scrypt") {
    throw new Error("unsupported_export_format");
  }
  const salt = Buffer.from(envelope.salt, "base64");
  const iv = Buffer.from(envelope.iv, "base64");
  const tag = Buffer.from(envelope.tag, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || passphrase.length < 32) throw new Error("invalid_export_envelope");
  const key = scryptSync(passphrase, salt, 32, SCRYPT_OPTIONS);
  try {
    const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as unknown;
  } finally {
    key.fill(0);
  }
}
