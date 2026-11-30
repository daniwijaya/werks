import dotenv from "dotenv";
import postgres from "postgres";
import { homedir } from "node:os";
import { dirname, resolve, join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../db/schema.ts";
import { privacyAdminAuthenticators, users } from "../db/schema.ts";
import { consumeTotpStep, isAuthenticatorLocked, recordTotpFailure } from "../lib/privacy-admin-authenticator.ts";
import { decryptTotpSecret, verifyTotp } from "../lib/privacy-totp.ts";
import { isPrivacyAdminAllowed } from "../lib/privacy-deletion-policy.ts";
import { applyRetentionRegister, loadRetentionRegister } from "../lib/retention-register.ts";
import { buildRetentionPreview, validateRetentionDatabaseTarget } from "../lib/data-retention-preview.ts";
import { assertApprovedRetentionManifest, buildRetentionCleanupManifest, executeRetentionCleanup, RETENTION_CLEANUP_KINDS, sanitizedRetentionFailure, type RetentionCleanupCandidate, type RetentionCleanupStore } from "../lib/retention-cleanup.ts";
import { createRetentionCleanupAudit } from "../lib/retention-cleanup-audit.ts";
import { verifyRetentionBackupAttestation } from "../lib/retention-backup-attestation.ts";
import { stdin, stdout } from "node:process";
import { execFileSync } from "node:child_process";

dotenv.config({ path: [".env.local", ".env"] });

function assertDevTarget() {
  if (process.env.NODE_ENV === "production" || !validateRetentionDatabaseTarget(process.env.DIRECT_URL, process.env.DATABASE_URL)) throw new Error("RETENTION_DEVELOPMENT_TARGET_REQUIRED");
}

function assertApplyGate() {
  if (process.env.RETENTION_CLEANUP_APPLY_ENABLED !== "true") throw new Error("RETENTION_APPLY_GATE_DISABLED");
  const deletionGates = ["SELF_SERVICE_ACCOUNT_DELETION_ENABLED", "PRIVACY_DELETION_WORKFLOW_ENABLED", "PRIVACY_MANUAL_DELETION_CLI_ENABLED", "PRIVACY_DELETION_EXECUTION_ENABLED", "PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED"];
  if (deletionGates.some((name) => process.env[name] === "true")) throw new Error("RETENTION_CONFLICTING_DELETION_GATE_ENABLED");
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== "function") throw new Error("RETENTION_INTERACTIVE_TERMINAL_REQUIRED");
}

const queryDefinitions: { kind: string; query: string; lockAlias?: string }[] = [
  {
    kind: "expired_sessions",
    query: `SELECT md5(s."sessionToken") AS id, s.expires AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM community_account_restrictions r WHERE r.user_id=s."userId" AND r.active AND (r.restriction_type='banned' OR r.expires_at > now())) THEN 'active_account_restriction' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_requests p WHERE p.requester_user_id=s."userId" AND p.status NOT IN ('completed','rejected','partially_completed')) THEN 'open_privacy_request' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o WHERE o.target_user_id=s."userId" AND o.status IN ('waiting','processing','blocked')) THEN 'blocked_or_active_deletion_operation' END
      ], NULL) AS hold_reasons,
      '{}'::jsonb AS dependent_counts, jsonb_build_array('account:'||s."userId") AS related_references
      FROM sessions s WHERE s.expires <= now()`,
    lockAlias: "s",
  },
  {
    kind: "expired_drafts",
    query: `SELECT p.id, p.expires_at AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM community_post_reports r WHERE r.post_id=p.id AND r.review_status NOT IN ('resolved','dismissed')) THEN 'active_report' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_reports r WHERE r.post_id=p.id) THEN 'report_retention_or_case_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.post_id=p.id) THEN 'moderation_case_or_appeal_state_not_reliably_closed' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_attachments a WHERE a.post_id=p.id) THEN 'external_storage_dependency_excluded' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_audit_events a WHERE a.post_id=p.id) THEN 'post_audit_history_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_appreciations a WHERE a.post_id=p.id) THEN 'appreciation_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_bookmarks b WHERE b.post_id=p.id) THEN 'bookmark_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_account_restrictions r WHERE r.user_id=p.author_id AND r.active AND (r.restriction_type='banned' OR r.expires_at > now())) THEN 'active_account_restriction' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_requests q WHERE q.requester_user_id=p.author_id AND q.status NOT IN ('completed','rejected','partially_completed')) THEN 'open_privacy_request' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o WHERE o.target_user_id=p.author_id AND o.status IN ('waiting','processing','blocked')) THEN 'blocked_or_active_deletion_operation' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('reports',(SELECT count(*) FROM community_post_reports r WHERE r.post_id=p.id), 'moderationEvents',(SELECT count(*) FROM community_moderation_events m WHERE m.post_id=p.id), 'attachments',(SELECT count(*) FROM community_post_attachments a WHERE a.post_id=p.id), 'postAuditEvents',(SELECT count(*) FROM community_post_audit_events a WHERE a.post_id=p.id), 'appreciations',(SELECT count(*) FROM community_post_appreciations a WHERE a.post_id=p.id), 'bookmarks',(SELECT count(*) FROM community_post_bookmarks b WHERE b.post_id=p.id)) AS dependent_counts,
      jsonb_build_array('post:'||p.id::text, 'account:'||p.author_id) AS related_references
      FROM community_posts p WHERE p.status IN ('draft','revision_required') AND p.expires_at <= now() AND p.deleted_at IS NULL`,
    lockAlias: "p",
  },
  {
    kind: "expired_posts",
    query: `SELECT p.id, p.expires_at + interval '30 days' AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM community_post_reports r WHERE r.post_id=p.id) THEN 'report_retention_or_case_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.post_id=p.id) THEN 'moderation_case_or_appeal_state_not_reliably_closed' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_attachments a WHERE a.post_id=p.id) THEN 'external_storage_dependency_excluded' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_audit_events a WHERE a.post_id=p.id) THEN 'post_audit_history_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_appreciations a WHERE a.post_id=p.id) THEN 'appreciation_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_bookmarks b WHERE b.post_id=p.id) THEN 'bookmark_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_account_restrictions r WHERE r.user_id=p.author_id AND r.active AND (r.restriction_type='banned' OR r.expires_at > now())) THEN 'active_account_restriction' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_requests q WHERE q.requester_user_id=p.author_id AND q.status NOT IN ('completed','rejected','partially_completed')) THEN 'open_privacy_request' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o WHERE o.target_user_id=p.author_id AND o.status IN ('waiting','processing','blocked')) THEN 'blocked_or_active_deletion_operation' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('reports',(SELECT count(*) FROM community_post_reports r WHERE r.post_id=p.id), 'moderationEvents',(SELECT count(*) FROM community_moderation_events m WHERE m.post_id=p.id), 'attachments',(SELECT count(*) FROM community_post_attachments a WHERE a.post_id=p.id), 'postAuditEvents',(SELECT count(*) FROM community_post_audit_events a WHERE a.post_id=p.id), 'appreciations',(SELECT count(*) FROM community_post_appreciations a WHERE a.post_id=p.id), 'bookmarks',(SELECT count(*) FROM community_post_bookmarks b WHERE b.post_id=p.id)) AS dependent_counts,
      jsonb_build_array('post:'||p.id::text, 'account:'||p.author_id) AS related_references
      FROM community_posts p WHERE p.status IN ('published','expired') AND p.expires_at IS NOT NULL AND p.expires_at + interval '30 days' <= now()`,
  },
  {
    kind: "removed_posts",
    query: `SELECT p.id, p.deleted_at + interval '30 days' AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM community_post_reports r WHERE r.post_id=p.id) THEN 'report_retention_or_case_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.post_id=p.id) THEN 'moderation_case_or_appeal_state_not_reliably_closed' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_attachments a WHERE a.post_id=p.id) THEN 'external_storage_dependency_excluded' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_audit_events a WHERE a.post_id=p.id) THEN 'post_audit_history_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_appreciations a WHERE a.post_id=p.id) THEN 'appreciation_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_post_bookmarks b WHERE b.post_id=p.id) THEN 'bookmark_dependency' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_account_restrictions r WHERE r.user_id=p.author_id AND r.active AND (r.restriction_type='banned' OR r.expires_at > now())) THEN 'active_account_restriction' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_requests q WHERE q.requester_user_id=p.author_id AND q.status NOT IN ('completed','rejected','partially_completed')) THEN 'open_privacy_request' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o WHERE o.target_user_id=p.author_id AND o.status IN ('waiting','processing','blocked')) THEN 'blocked_or_active_deletion_operation' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('reports',(SELECT count(*) FROM community_post_reports r WHERE r.post_id=p.id), 'moderationEvents',(SELECT count(*) FROM community_moderation_events m WHERE m.post_id=p.id), 'attachments',(SELECT count(*) FROM community_post_attachments a WHERE a.post_id=p.id), 'postAuditEvents',(SELECT count(*) FROM community_post_audit_events a WHERE a.post_id=p.id), 'appreciations',(SELECT count(*) FROM community_post_appreciations a WHERE a.post_id=p.id), 'bookmarks',(SELECT count(*) FROM community_post_bookmarks b WHERE b.post_id=p.id)) AS dependent_counts,
      jsonb_build_array('post:'||p.id::text, 'account:'||p.author_id) AS related_references
      FROM community_posts p WHERE p.status='removed' AND p.deleted_at IS NOT NULL AND p.deleted_at + interval '30 days' <= now()`,
  },
  {
    kind: "resolved_reports",
    query: `SELECT r.id, r.resolved_at + interval '365 days' AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.report_id=r.id AND m.created_at + interval '365 days' > now()) THEN 'moderation_history_still_in_retention' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.report_id=r.id AND m.created_at + interval '365 days' <= now()) THEN 'moderation_history_must_be_co_purged_with_report' END,
        CASE WHEN EXISTS (SELECT 1 FROM community_moderation_events m WHERE m.report_id=r.id AND m.post_id IS NOT NULL) THEN 'post_case_history_linked' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o JOIN community_posts p ON p.author_id=o.target_user_id WHERE p.id=r.post_id AND o.status IN ('waiting','processing','blocked')) THEN 'blocked_or_active_deletion_operation' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('moderationEvents',(SELECT count(*) FROM community_moderation_events m WHERE m.report_id=r.id)) AS dependent_counts,
      jsonb_build_array('report:'||r.id::text, 'post:'||r.post_id::text, 'account:'||r.reporter_user_id) AS related_references
      FROM community_post_reports r WHERE r.resolved_at IS NOT NULL AND r.resolved_at + interval '365 days' <= now() AND r.review_status IN ('resolved','dismissed')`,
  },
  {
    kind: "completed_privacy_requests",
    query: `SELECT p.id, p.resolved_at + interval '365 days' AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM privacy_deletion_operations o WHERE o.request_id=p.id) THEN 'deletion_operation_retention_or_restrict_fk' END,
        CASE WHEN EXISTS (SELECT 1 FROM privacy_request_events e WHERE e.request_id=p.id AND e.created_at + interval '365 days' > now()) THEN 'privacy_request_event_still_in_retention' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('requestEvents',(SELECT count(*) FROM privacy_request_events e WHERE e.request_id=p.id)) AS dependent_counts,
      jsonb_build_array('privacy_request:'||p.id::text, 'account:'||p.requester_user_id) AS related_references
      FROM privacy_requests p WHERE p.resolved_at IS NOT NULL AND p.resolved_at + interval '365 days' <= now() AND p.status IN ('completed','rejected','partially_completed')`,
  },
  {
    kind: "security_audit_events",
    query: `SELECT e.id, e.created_at + interval '365 days' AS trigger_at,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN e.operation_id IS NOT NULL OR e.request_id IS NOT NULL THEN 'privacy_workflow_audit_reference' END
      ], NULL) AS hold_reasons,
      jsonb_build_object('operationLinked', (e.operation_id IS NOT NULL)::int, 'requestLinked', (e.request_id IS NOT NULL)::int) AS dependent_counts,
      jsonb_build_array('account:'||e.actor_user_id, 'privacy_request:'||e.request_id::text, 'deletion_operation:'||e.operation_id::text) AS related_references
      FROM privacy_admin_auth_events e WHERE e.created_at + interval '365 days' <= now()`,
  },
];

let failureStage = "environment_guard";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDirectory, "..");
const localDirectory = join(homedir(), "Library", "Application Support", "WERKS");
const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
const registerPath = process.env.WERKS_RETENTION_REGISTER_PATH ?? join(localDirectory, "retention-hold-register.json");
const backupAttestationPath = process.env.WERKS_RETENTION_BACKUP_ATTESTATION_PATH ?? join(localDirectory, "retention-backup-attestation.json");
const auditPath = process.env.WERKS_RETENTION_CLEANUP_AUDIT_PATH ?? join(localDirectory, "retention-cleanup-audit.jsonl");
const keychainService = "com.werks.account-deletion.totp-key";
const keychainAccount = "werks-account-deletion-key";

async function loadRegister(databaseNow: Date) {
  failureStage = "local_register_validation";
  return loadRetentionRegister({ path: registerPath, repoRoot, now: databaseNow, uid });
}

async function readCandidateRows(tx: postgres.TransactionSql, lockForApply: boolean): Promise<RetentionCleanupCandidate[]> {
  const rows: RetentionCleanupCandidate[] = [];
  for (const definition of queryDefinitions) {
    if (lockForApply && !RETENTION_CLEANUP_KINDS.includes(definition.kind as typeof RETENTION_CLEANUP_KINDS[number])) continue;
    failureStage = `schema_query_${definition.kind}`;
    let query = definition.query;
    if (lockForApply && definition.lockAlias) query += ` FOR UPDATE OF ${definition.lockAlias}`;
    const found = await tx.unsafe(query) as {
      id: string; trigger_at: Date; hold_reasons: string[] | null;
      dependent_counts: Record<string, number>; related_references: Array<string | null>;
    }[];
    for (const row of found) rows.push({
      id: row.id, kind: definition.kind, triggerAt: row.trigger_at,
      holdReasons: row.hold_reasons ?? [], dependentCounts: row.dependent_counts ?? {},
      relatedReferences: (row.related_references ?? []).filter((reference): reference is string => typeof reference === "string"),
    });
  }
  return rows;
}

async function readOnlyPreview(client: postgres.Sql) {
  failureStage = "preview_read_only_transaction";
  return client.begin(async (tx) => {
    await tx`SET TRANSACTION READ ONLY`;
    await tx`SET LOCAL statement_timeout = '30s'`;
    failureStage = "database_identity_check";
    const [identity] = await tx`SELECT current_database() AS database_name, now() AS database_now`;
    if (identity?.database_name !== "neondb") throw new Error("RETENTION_DATABASE_IDENTITY_MISMATCH");
    const databaseNow = new Date(identity.database_now);
    const register = await loadRegister(databaseNow);
    const rows = await readCandidateRows(tx, false);
    const heldRows = applyRetentionRegister(rows, register);
    const preview = buildRetentionPreview(heldRows, databaseNow, queryDefinitions.map(({ kind }) => kind));
    const applyManifest = buildRetentionCleanupManifest(heldRows, databaseNow);
    return {
      database: "neondb",
      target: "werks-c3-dev",
      databaseTime: databaseNow.toISOString(),
      readOnlyTransaction: true,
      destructiveMode: false,
      registerReviewedAt: register.reviewedAt,
      activeLegalHoldCount: register.holds.filter((hold) => hold.status === "active" && hold.category === "legal_hold").length,
      activeAppealHoldCount: register.holds.filter((hold) => hold.status === "active" && hold.category === "appeal").length,
      appealTrackingAvailable: false,
      appealNotice: "Appeals have no structured database record. Posts with moderation history are held; external appeal evidence cannot be machine-verified.",
      moderationHistoryNotice: "Moderation events have no reliable resolved-at field and are excluded from eligible cleanup candidates.",
      ...preview,
      applyScope: {
        categories: ["expired_sessions", "expired_drafts"],
        candidateCount: applyManifest.candidateCount,
        sessionCount: applyManifest.sessionCount,
        draftCount: applyManifest.draftCount,
        manifestDigest: applyManifest.digest,
      },
    };
  });
}

async function hiddenPrompt(label: string, echoInput = false) {
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise<string>((resolveValue, reject) => {
    let value = "";
    const cleanup = () => { stdin.off("data", onData); stdin.setRawMode(false); };
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); reject(new Error("RETENTION_CANCELLED")); return; }
        if (byte === 13 || byte === 10) { cleanup(); stdout.write("\n"); resolveValue(value); return; }
        if (byte === 127 || byte === 8) { value = value.slice(0, -1); if (echoInput) stdout.write("\b \b"); }
        else if (byte >= 32 && byte <= 126 && value.length < 256) { const character = String.fromCharCode(byte); value += character; if (echoInput) stdout.write(character); }
      }
    };
    stdin.on("data", onData);
  });
}

function readAdministratorId() {
  let configuration: Record<string, string>;
  try { configuration = dotenv.parse(readFileSync(".env.local", "utf8")); }
  catch { throw new Error("RETENTION_ADMIN_ALLOWLIST_UNAVAILABLE"); }
  const ids = (configuration.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (ids.length !== 1 || !/^[0-9a-f-]{36}$/i.test(ids[0]) || !isPrivacyAdminAllowed(ids[0], configuration.COMMUNITY_ADMIN_USER_IDS)) throw new Error("RETENTION_EXACTLY_ONE_ADMIN_REQUIRED");
  return ids[0];
}

function readKeychainKey() {
  if (process.platform !== "darwin") throw new Error("RETENTION_MACOS_KEYCHAIN_REQUIRED");
  let value: string;
  try { value = execFileSync("/usr/bin/security", ["find-generic-password", "-a", keychainAccount, "-s", keychainService, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { throw new Error("RETENTION_ADMIN_KEYCHAIN_KEY_UNAVAILABLE"); }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) { key.fill(0); throw new Error("RETENTION_ADMIN_KEYCHAIN_KEY_INVALID"); }
  return key;
}

async function verifyAdminTotp(db: ReturnType<typeof drizzle<typeof schema>>, adminUserId: string) {
  const [record] = await db.select({ encryptedSecret: privacyAdminAuthenticators.encryptedSecret, nonce: privacyAdminAuthenticators.nonce, lockedUntil: privacyAdminAuthenticators.lockedUntil, lastAcceptedStep: privacyAdminAuthenticators.lastAcceptedStep }).from(privacyAdminAuthenticators).where(and(
    eq(privacyAdminAuthenticators.userId, adminUserId), eq(privacyAdminAuthenticators.status, "active"),
  )).limit(1);
  if (!record) throw new Error("RETENTION_ACTIVE_ADMIN_AUTHENTICATOR_REQUIRED");
  const now = new Date();
  if (isAuthenticatorLocked(record.lockedUntil, now)) throw new Error("RETENTION_ADMIN_AUTHENTICATOR_LOCKED");
  const key = readKeychainKey();
  let secret: string | undefined;
  try { secret = decryptTotpSecret(record.encryptedSecret, record.nonce, key); }
  finally { key.fill(0); }
  try {
    const code = await hiddenPrompt("Administrator authenticator code (hidden): ");
    const step = verifyTotp(secret, code, now.getTime(), record.lastAcceptedStep, 1);
    if (step === null) {
      const matched = verifyTotp(secret, code, now.getTime(), null, 1);
      await recordTotpFailure(db, adminUserId, now, matched !== null && record.lastAcceptedStep !== null && matched <= record.lastAcceptedStep ? "totp_replay" : "totp_invalid");
      throw new Error("RETENTION_ADMIN_AUTHENTICATION_FAILED");
    }
    if (!await consumeTotpStep(db, adminUserId, step, now)) throw new Error("RETENTION_ADMIN_AUTHENTICATION_FAILED");
  } finally { secret = undefined; }
}

function createPostgresCleanupStore(client: postgres.Sql): RetentionCleanupStore {
  return {
    transaction: (callback) => client.begin(async (tx) => {
      await tx`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`;
      await tx`SET LOCAL statement_timeout = '60s'`;
      let integrityCount = 0;
      const store = {
        tryAcquireAdvisoryLock: async () => {
          failureStage = "transaction_advisory_lock";
          const [row] = await tx`SELECT pg_try_advisory_xact_lock(hashtextextended('werks-retention-cleanup-v1', 0)) AS acquired`;
          return Boolean(row?.acquired);
        },
        databaseNow: async () => {
          failureStage = "transaction_database_clock";
          const [row] = await tx`SELECT now() AS database_now`;
          return new Date(row.database_now);
        },
        selectCandidatesForUpdate: (now: Date) => {
          failureStage = "transaction_candidate_revalidation";
          return readCandidateRows(tx, true).then((rows) => rows.filter((row) => new Date(row.triggerAt).getTime() <= now.getTime()));
        },
        countTargets: async () => {
          failureStage = integrityCount++ === 0 ? "transaction_integrity_baseline" : "transaction_integrity_verification";
          const [sessionsRow] = await tx`SELECT count(*)::int AS count FROM sessions`;
          const [draftsRow] = await tx`SELECT count(*)::int AS count FROM community_posts`;
          return { sessions: Number(sessionsRow.count), drafts: Number(draftsRow.count) };
        },
        deleteSessions: async (fingerprints: string[]) => {
          failureStage = "delete_expired_sessions";
          return fingerprints.length ? (await tx.unsafe('DELETE FROM sessions WHERE md5("sessionToken") = ANY($1::text[]) AND expires <= now() RETURNING 1', [fingerprints])).length : 0;
        },
        deleteDrafts: async (ids: string[]) => {
          failureStage = "delete_expired_drafts";
          return ids.length ? (await tx.unsafe("DELETE FROM community_posts WHERE id = ANY($1::uuid[]) AND status IN ('draft','revision_required') AND expires_at <= now() AND deleted_at IS NULL RETURNING 1", [ids])).length : 0;
        },
        countRemaining: async (candidates: ReturnType<typeof buildRetentionCleanupManifest>["candidates"]) => {
          failureStage = "transaction_candidate_postcheck";
          const fingerprints = candidates.filter((candidate) => candidate.kind === "expired_sessions").map((candidate) => candidate.id);
          const ids = candidates.filter((candidate) => candidate.kind === "expired_drafts").map((candidate) => candidate.id);
          const [sessionRows, draftRows] = await Promise.all([
            fingerprints.length ? tx.unsafe('SELECT count(*)::int AS count FROM sessions WHERE md5("sessionToken") = ANY($1::text[])', [fingerprints]) : Promise.resolve([{ count: 0 }]),
            ids.length ? tx.unsafe("SELECT count(*)::int AS count FROM community_posts WHERE id = ANY($1::uuid[])", [ids]) : Promise.resolve([{ count: 0 }]),
          ]);
          return Number(sessionRows[0].count) + Number(draftRows[0].count);
        },
      };
      return callback(store);
    }),
  };
}

async function runApply(client: postgres.Sql, preview: Awaited<ReturnType<typeof readOnlyPreview>>) {
  failureStage = "apply_gate";
  assertApplyGate();
  const { candidateCount, manifestDigest, sessionCount, draftCount } = preview.applyScope;
  // Pin apply to the manifest approved during UAT preflight. The transaction
  // independently recomputes this same identity-and-trigger digest immediately
  // before deleting, so a changed candidate set cannot be authorized by typing
  // a newly printed confirmation phrase.
  assertApprovedRetentionManifest({ approvedDigest: process.env.WERKS_RETENTION_EXPECTED_MANIFEST_DIGEST, approvedCount: process.env.WERKS_RETENTION_EXPECTED_CANDIDATE_COUNT, actualDigest: manifestDigest, actualCount: candidateCount });
  if (!candidateCount) throw new Error("RETENTION_NO_CANDIDATES");
  failureStage = "backup_preflight";
  const backupEvidence = await verifyRetentionBackupAttestation({ path: backupAttestationPath, repoRoot, databaseNow: new Date(preview.databaseTime), uid });
  failureStage = "local_cleanup_audit_preflight";
  const audit = createRetentionCleanupAudit({ path: auditPath, repoRoot, uid });
  await audit.readEvents();

  failureStage = "administrator_authorization";
  const adminUserId = readAdministratorId();
  const db = drizzle(client, { schema });
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.id, adminUserId)).limit(1);
  if (!admin || !isPrivacyAdminAllowed(admin.id, adminUserId)) throw new Error("RETENTION_ADMIN_NOT_AUTHORIZED");
  stdout.write(`Retention apply scope: werks-c3-dev/neondb\nCategories: expired authentication sessions, expired database-only drafts\nCandidates: ${candidateCount} (sessions ${sessionCount}, drafts ${draftCount})\nManifest digest: ${manifestDigest}\nVerified backup digest: ${backupEvidence.backupSha256}\n`);
  const expectedPhrase = `APPLY RETENTION ${candidateCount} ${manifestDigest}`;
  const confirmation = await hiddenPrompt(`Type ${expectedPhrase} to apply this exact cleanup manifest: `, true);
  if (confirmation !== expectedPhrase) throw new Error("RETENTION_CONFIRMATION_MISMATCH");

  // Obtain and consume a fresh TOTP only after the final confirmation, so the
  // operator's review time cannot make the proof stale before the transaction.
  failureStage = "administrator_totp";
  await verifyAdminTotp(db, adminUserId);
  failureStage = "transactional_cleanup";
  const result = await executeRetentionCleanup({
    store: createPostgresCleanupStore(client),
    audit,
    expectedDigest: manifestDigest,
    expectedCount: candidateCount,
    onStage: (stage) => { failureStage = stage; },
    loadReviewedRegister: async (databaseNow) => {
      await verifyRetentionBackupAttestation({ path: backupAttestationPath, repoRoot, databaseNow, uid });
      return loadRegister(databaseNow);
    },
  });
  stdout.write(JSON.stringify({ status: "completed", target: "werks-c3-dev/neondb", categories: ["expired_sessions", "expired_drafts"], deletedSessions: result.deletedSessions, deletedDrafts: result.deletedDrafts, candidateCount: result.deletedSessions + result.deletedDrafts, manifestDigest: result.digest, runId: result.runId, audit: "local_minimized_record_written" }, null, 2) + "\n");
}

async function main() {
  const mode = process.argv[2] ?? "--preview";
  if (!new Set(["--preview", "--apply", "help"]).has(mode) || process.argv.length > 3) throw new Error("RETENTION_USAGE_INVALID");
  assertDevTarget();
  if (mode === "--apply") assertApplyGate();
  const client = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false, ssl: "require" });
  try {
    failureStage = "database_connection_or_preview";
    const preview = await readOnlyPreview(client);
    if (mode === "--apply") await runApply(client, preview);
    else stdout.write(JSON.stringify(preview, null, 2) + "\n");
  } finally { await client.end({ timeout: 2 }); }
}

main().catch((caught: unknown) => {
  const code = sanitizedRetentionFailure(caught);
  console.error(`Retention operation stopped at ${failureStage} [${code}]. No record identities or credentials were logged.`);
  process.exitCode = 1;
});
