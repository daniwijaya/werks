import {
  boolean,
  bigint,
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const sourceTypeEnum = pgEnum("source_type", ["greenhouse", "lever", "ashby", "rss", "jobicy", "sitemap", "json_ld", "html", "remoteok"]);
export const sourceComplianceEnum = pgEnum("source_compliance", ["approved", "review_required", "blocked"]);
export const workArrangementEnum = pgEnum("work_arrangement", ["remote", "hybrid", "on_site"]);
export const jobStatusEnum = pgEnum("job_status", ["active", "expired", "closed"]);
export const jobEligibilityDecisionEnum = pgEnum("job_eligibility_decision", ["eligible", "manual_review", "excluded"]);
export const syncStatusEnum = pgEnum("sync_status", ["running", "succeeded", "partial", "failed"]);
export const communityPostStatusEnum = pgEnum("community_post_status", ["draft", "pending_moderation", "published", "revision_required", "rejected", "expired", "removed", "temporarily_hidden"]);
export const communityModerationStatusEnum = pgEnum("community_moderation_status", ["unreviewed", "pending", "approved", "revision_required", "rejected", "failed"]);
export const communityUploadStatusEnum = pgEnum("community_upload_status", ["pending", "validated", "attached", "expired"]);
export const communityReportStatusEnum = pgEnum("community_report_status", ["pending", "completed", "retry_pending"]);
export const communityReportReviewStatusEnum = pgEnum("community_report_review_status", ["new", "in_review", "resolved", "dismissed"]);
export const communityReportPriorityEnum = pgEnum("community_report_priority", ["low", "normal", "high", "urgent"]);
export const communityReportSeverityEnum = pgEnum("community_report_severity", ["low", "medium", "high", "critical"]);
export const communityAccountRestrictionTypeEnum = pgEnum("community_account_restriction_type", ["suspended", "banned"]);

export const jobSources = pgTable(
  "job_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceName: text("source_name").notNull(),
    companyName: text("company_name").notNull(),
    sourceType: sourceTypeEnum("source_type").notNull(),
    careersUrl: text("careers_url").notNull(),
    endpointUrl: text("endpoint_url").notNull(),
    boardIdentifier: text("board_identifier"),
    companyDomain: text("company_domain"),
    atsProvider: text("ats_provider"),
    aggregationMethod: text("aggregation_method"),
    allowedDomains: jsonb("allowed_domains").$type<string[]>().notNull().default([]),
    parserConfig: jsonb("parser_config").$type<Record<string, unknown>>().notNull().default({}),
    httpValidators: jsonb("http_validators").$type<Record<string, { etag?: string; lastModified?: string }>>().notNull().default({}),
    requestLimitPerRun: integer("request_limit_per_run").notNull().default(25),
    minRequestIntervalSeconds: integer("min_request_interval_seconds").notNull().default(10),
    isActive: boolean("is_active").notNull().default(false),
    complianceStatus: sourceComplianceEnum("compliance_status").notNull().default("review_required"),
    endpointVerifiedAt: timestamp("endpoint_verified_at", { withTimezone: true }),
    termsUrl: text("terms_url"),
    evidenceUrl: text("evidence_url"),
    reviewNotes: text("review_notes"),
    complianceEvidenceUrls: jsonb("compliance_evidence_urls").$type<string[]>().notNull().default([]),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
    redistributionAllowed: boolean("redistribution_allowed"),
    attributionRequired: boolean("attribution_required"),
    allowedFields: jsonb("allowed_fields").$type<string[]>().notNull().default([]),
    usageRestrictions: jsonb("usage_restrictions").$type<string[]>().notNull().default([]),
    attributionText: text("attribution_text"),
    pollingIntervalHours: integer("polling_interval_hours").notNull().default(6),
    lastSuccessfulSyncAt: timestamp("last_successful_sync_at", { withTimezone: true }),
    lastSyncStatus: syncStatusEnum("last_sync_status"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "job_sources_active_requires_compliance",
      sql`NOT ${table.isActive} OR (
        ${table.complianceStatus} = 'approved'
        AND ${table.redistributionAllowed} = true
        AND ${table.evidenceUrl} IS NOT NULL
        AND ${table.reviewNotes} IS NOT NULL
        AND ${table.reviewedAt} IS NOT NULL
        AND ${table.reviewedBy} IS NOT NULL
        AND ${table.attributionRequired} IS NOT NULL
        AND ${table.allowedFields} @> '["title", "companyName", "sourceUrl"]'::jsonb
        AND (${table.attributionRequired} IS NOT TRUE OR ${table.attributionText} IS NOT NULL)
      )`,
    ),
    uniqueIndex("job_sources_type_board_uidx").on(table.sourceType, table.boardIdentifier),
    index("job_sources_active_idx").on(table.isActive, table.complianceStatus),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id").notNull().references(() => jobSources.id, { onDelete: "restrict" }),
    externalId: text("external_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    canonicalUrl: text("canonical_url"),
    applicationUrl: text("application_url"),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    companyName: text("company_name").notNull(),
    normalizedCompanyName: text("normalized_company_name").notNull(),
    companyLogoUrl: text("company_logo_url"),
    description: text("description"),
    department: text("department"),
    locationText: text("location_text"),
    countryCode: char("country_code", { length: 2 }),
    employmentType: text("employment_type"),
    workArrangement: workArrangementEnum("work_arrangement"),
    salaryMinimum: numeric("salary_minimum", { precision: 14, scale: 2 }),
    salaryMaximum: numeric("salary_maximum", { precision: 14, scale: 2 }),
    salaryCurrency: char("salary_currency", { length: 3 }),
    salaryInterval: text("salary_interval"),
    experienceLevel: text("experience_level"),
    originalPostedAt: timestamp("original_posted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
    aggregatedAt: timestamp("aggregated_at", { withTimezone: true }).notNull().defaultNow(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    missingFromSyncCount: integer("missing_from_sync_count").notNull().default(0),
    status: jobStatusEnum("status").notNull().default("active"),
    duplicateGroupId: uuid("duplicate_group_id"),
  },
  (table) => [
    uniqueIndex("jobs_source_external_uidx").on(table.sourceId, table.externalId),
    index("jobs_status_posted_idx").on(table.status, table.originalPostedAt),
    index("jobs_canonical_url_idx").on(table.canonicalUrl),
    index("jobs_duplicate_group_idx").on(table.duplicateGroupId),
    index("jobs_company_title_idx").on(table.normalizedCompanyName, table.normalizedTitle),
  ],
);

export const jobCategories = pgTable(
  "job_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
  },
  (table) => [
    uniqueIndex("job_categories_job_category_uidx").on(table.jobId, table.category),
    index("job_categories_category_idx").on(table.category),
  ],
);

/** Durable per-source-job publication decisions, independent of the source compliance status. */
export const jobEligibilityDecisions = pgTable(
  "job_eligibility_decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id").notNull().references(() => jobSources.id, { onDelete: "restrict" }),
    externalJobId: text("external_job_id").notNull(),
    decision: jobEligibilityDecisionEnum("decision").notNull(),
    reason: text("reason").notNull(),
    locationFingerprint: text("location_fingerprint").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedBy: text("reviewed_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("job_eligibility_decisions_source_external_uidx").on(table.sourceId, table.externalJobId),
    index("job_eligibility_decisions_decision_idx").on(table.decision),
  ],
);

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id").notNull().references(() => jobSources.id, { onDelete: "restrict" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: syncStatusEnum("status").notNull().default("running"),
    fetchedCount: integer("fetched_count").notNull().default(0),
    acceptedCount: integer("accepted_count").notNull().default(0),
    insertedCount: integer("inserted_count").notNull().default(0),
    updatedCount: integer("updated_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    errorMessage: text("error_message"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  },
  (table) => [index("sync_runs_source_started_idx").on(table.sourceId, table.startedAt)],
);

// Auth.js adapter tables. Emails and provider tokens remain server-side and are never
// selected by public community queries.
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date", withTimezone: true }),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accounts = pgTable("accounts", {
  userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  providerAccountId: text("providerAccountId").notNull(),
  refresh_token: text("refresh_token"),
  access_token: text("access_token"),
  expires_at: integer("expires_at"),
  token_type: text("token_type"),
  scope: text("scope"),
  id_token: text("id_token"),
  session_state: text("session_state"),
}, (table) => [primaryKey({ name: "accounts_provider_account_pk", columns: [table.provider, table.providerAccountId] })]);

export const sessions = pgTable("sessions", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
}, (table) => [index("sessions_user_id_idx").on(table.userId)]);

export const communityPosts = pgTable("community_posts", {
  id: uuid("id").defaultRandom().primaryKey(),
  authorId: text("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull().default(""),
  externalUrl: text("external_url"),
  externalLinkText: text("external_link_text"),
  category: text("category"),
  status: communityPostStatusEnum("status").notNull().default("draft"),
  moderationStatus: communityModerationStatusEnum("moderation_status").notNull().default("unreviewed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  contentFingerprint: text("content_fingerprint"),
  moderationAttempts: integer("moderation_attempts").notNull().default(0),
  moderationStartedAt: timestamp("moderation_started_at", { withTimezone: true }),
  moderatedAt: timestamp("moderated_at", { withTimezone: true }),
  moderationPolicyVersion: text("moderation_policy_version"),
  moderationMetadata: jsonb("moderation_metadata").$type<Record<string, unknown> | null>(),
}, (table) => [
  check("community_posts_content_limit", sql`char_length(${table.content}) <= 1000`),
  check("community_posts_category_valid", sql`${table.category} IS NULL OR ${table.category} IN ('Product Design', 'UI/UX Design', 'UX Research', 'Graphic Design', 'Brand Design', 'Motion Design', 'Illustration', 'Others')`),
  check("community_posts_external_url_protocol", sql`${table.externalUrl} IS NULL OR ${table.externalUrl} ~ '^https?://'`),
  index("community_posts_author_created_idx").on(table.authorId, table.createdAt),
  index("community_posts_public_timeline_idx").on(table.publishedAt, table.id),
  index("community_posts_author_fingerprint_idx").on(table.authorId, table.contentFingerprint, table.createdAt),
]);

export const communityPostAuditEvents = pgTable("community_post_audit_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id"),
  eventType: text("event_type").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("community_post_audit_events_post_created_idx").on(table.postId, table.createdAt)]);

/** Private, durable reactions; uniqueness prevents duplicate interactions under concurrency. */
export const communityPostAppreciations = pgTable("community_post_appreciations", {
  postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "community_post_appreciations_pk", columns: [table.postId, table.userId] }),
  index("community_post_appreciations_post_idx").on(table.postId),
]);

/** Private bookmarks; only their owner may read them through server-authorized queries. */
export const communityPostBookmarks = pgTable("community_post_bookmarks", {
  postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "community_post_bookmarks_pk", columns: [table.postId, table.userId] }),
  index("community_post_bookmarks_user_created_idx").on(table.userId, table.createdAt),
]);

/** A reporter can submit one report per post. Decision details are auditable but never public. */
export const communityPostReports = pgTable("community_post_reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
  reporterUserId: text("reporter_user_id").references(() => users.id, { onDelete: "set null" }),
  anonymousReporterHash: text("anonymous_reporter_hash"),
  publicReference: text("public_reference").notNull().unique(),
  reason: text("reason").notNull(),
  explanation: text("explanation"),
  status: communityReportStatusEnum("status").notNull().default("pending"),
  decision: text("decision"),
  decisionMetadata: jsonb("decision_metadata").$type<Record<string, unknown> | null>(),
  attempts: integer("attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reassessedAt: timestamp("reassessed_at", { withTimezone: true }),
  reviewStatus: communityReportReviewStatusEnum("review_status").notNull().default("new"),
  severity: communityReportSeverityEnum("severity").notNull().default("medium"),
  priority: communityReportPriorityEnum("priority").notNull().default("normal"),
  assignedAdminUserId: text("assigned_admin_user_id").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolutionCode: text("resolution_code"),
}, (table) => [
  check("community_post_reports_at_most_one_reporter", sql`NOT (${table.reporterUserId} IS NOT NULL AND ${table.anonymousReporterHash} IS NOT NULL)`),
  uniqueIndex("community_post_reports_post_reporter_uidx").on(table.postId, table.reporterUserId).where(sql`${table.reporterUserId} IS NOT NULL`),
  uniqueIndex("community_post_reports_post_anon_uidx").on(table.postId, table.anonymousReporterHash).where(sql`${table.anonymousReporterHash} IS NOT NULL`),
  index("community_post_reports_reporter_created_idx").on(table.reporterUserId, table.createdAt),
  index("community_post_reports_status_created_idx").on(table.status, table.createdAt),
  index("community_post_reports_created_idx").on(table.createdAt),
  index("community_post_reports_review_priority_created_idx").on(table.reviewStatus, table.priority, table.createdAt),
  index("community_post_reports_reference_idx").on(table.publicReference),
]);

/** Append-only human and automated moderation decisions; report records remain the source of reporter details. */
export const communityModerationEvents = pgTable("community_moderation_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  reportId: uuid("report_id").references(() => communityPostReports.id, { onDelete: "set null" }),
  postId: uuid("post_id").references(() => communityPosts.id, { onDelete: "set null" }),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  subjectUserId: text("subject_user_id").references(() => users.id, { onDelete: "set null" }),
  actorType: text("actor_type").notNull(),
  action: text("action").notNull(),
  reasonCode: text("reason_code"),
  previousStatus: text("previous_status"),
  newStatus: text("new_status"),
  note: text("note"),
  metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("community_moderation_events_report_created_idx").on(table.reportId, table.createdAt),
  index("community_moderation_events_post_created_idx").on(table.postId, table.createdAt),
  index("community_moderation_events_actor_created_idx").on(table.actorUserId, table.createdAt),
  index("community_moderation_events_subject_created_idx").on(table.subjectUserId, table.createdAt),
]);

/** Current account restriction state. Historical actions stay in community_moderation_events. */
export const communityAccountRestrictions = pgTable("community_account_restrictions", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restrictionType: communityAccountRestrictionTypeEnum("restriction_type").notNull(),
  active: boolean("active").notNull().default(true),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  reasonCode: text("reason_code").notNull(),
  imposedByUserId: text("imposed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_account_restrictions_expiration_valid", sql`(${table.restrictionType} = 'banned' AND ${table.expiresAt} IS NULL) OR (${table.restrictionType} = 'suspended' AND ${table.expiresAt} IS NOT NULL)`),
  index("community_account_restrictions_status_expiry_idx").on(table.active, table.restrictionType, table.expiresAt),
]);

/** Minimal operational record for manual data-subject requests. Never stores email threads or identity documents. */
export const privacyRequests = pgTable("privacy_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  reference: text("reference").notNull().unique(),
  requestType: text("request_type").notNull(),
  status: text("status").notNull().default("new"),
  identityVerificationStatus: text("identity_verification_status").notNull().default("pending"),
  requesterUserId: text("requester_user_id").references(() => users.id, { onDelete: "set null" }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  responseDueAt: timestamp("response_due_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolutionCode: text("resolution_code"),
  resolutionSummary: text("resolution_summary"),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedByUserId: text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("privacy_requests_type_valid", sql`${table.requestType} IN ('access', 'export', 'correction', 'deletion', 'complaint', 'other')`),
  check("privacy_requests_status_valid", sql`${table.status} IN ('new', 'pending_verification', 'in_progress', 'awaiting_user', 'completed', 'rejected', 'partially_completed')`),
  check("privacy_requests_verification_valid", sql`${table.identityVerificationStatus} IN ('pending', 'verified', 'failed', 'not_required')`),
  check("privacy_requests_resolution_summary_length", sql`${table.resolutionSummary} IS NULL OR char_length(${table.resolutionSummary}) <= 500`),
  index("privacy_requests_status_received_idx").on(table.status, table.receivedAt),
  index("privacy_requests_requester_idx").on(table.requesterUserId),
]);

/** Append-only, minimized history; notes are bounded and must not contain unnecessary personal data. */
export const privacyRequestEvents = pgTable("privacy_request_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => privacyRequests.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  reasonCode: text("reason_code"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("privacy_request_events_action_length", sql`char_length(${table.action}) BETWEEN 1 AND 80`),
  check("privacy_request_events_note_length", sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
  index("privacy_request_events_request_created_idx").on(table.requestId, table.createdAt),
]);

/** Encrypted per-admin RFC 6238 verifier material; the encryption key stays in the operator OS key store. */
export const privacyAdminAuthenticators = pgTable("privacy_admin_authenticators", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  encryptedSecret: text("encrypted_secret").notNull(),
  nonce: text("nonce").notNull(),
  keyVersion: integer("key_version").notNull().default(1),
  status: text("status").notNull().default("pending"),
  lastAcceptedStep: bigint("last_accepted_step", { mode: "number" }),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  failureWindowStartedAt: timestamp("failure_window_started_at", { withTimezone: true }),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("privacy_admin_authenticator_status_valid", sql`${table.status} IN ('pending', 'active', 'revoked')`),
  check("privacy_admin_authenticator_key_version_valid", sql`${table.keyVersion} > 0`),
  check("privacy_admin_authenticator_failures_nonnegative", sql`${table.failedAttempts} >= 0`),
  index("privacy_admin_authenticator_status_idx").on(table.status, table.lockedUntil),
]);

/** One-use recovery credentials. Only salted hashes are persisted; raw codes are shown once by the local CLI. */
export const privacyAdminRecoveryCodes = pgTable("privacy_admin_recovery_codes", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: char("code_hash", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  usedAt: timestamp("used_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("privacy_admin_recovery_codes_hash_uidx").on(table.userId, table.codeHash),
  index("privacy_admin_recovery_codes_user_unused_idx").on(table.userId, table.usedAt),
]);

/** Approval and resumable execution state; no raw TOTP, recovery code, OAuth token, or object key is stored here. */
export const privacyDeletionOperations = pgTable("privacy_deletion_operations", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => privacyRequests.id, { onDelete: "restrict" }),
  targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
  adminUserId: text("admin_user_id").references(() => users.id, { onDelete: "set null" }),
  operation: text("operation").notNull().default("account_deletion"),
  status: text("status").notNull().default("waiting"),
  manifestDigest: char("manifest_digest", { length: 64 }).notNull(),
  waitUntil: timestamp("wait_until", { withTimezone: true }).notNull(),
  processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
  googleRevokedAt: timestamp("google_revoked_at", { withTimezone: true }),
  googleRevocationStatus: text("google_revocation_status"),
  googleRevocationHttpStatus: integer("google_revocation_http_status"),
  googleRevocationErrorCode: text("google_revocation_error_code"),
  googleManualReviewedAt: timestamp("google_manual_reviewed_at", { withTimezone: true }),
  googleRevocationUnverifiedAcceptedAt: timestamp("google_revocation_unverified_accepted_at", { withTimezone: true }),
  storageCompletedAt: timestamp("storage_completed_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("privacy_deletion_operations_type_valid", sql`${table.operation} = 'account_deletion'`),
  check("privacy_deletion_operations_status_valid", sql`${table.status} IN ('waiting', 'processing', 'blocked', 'completed', 'cancelled')`),
  check("privacy_deletion_operations_digest_valid", sql`${table.manifestDigest} ~ '^[0-9a-f]{64}$'`),
  check("privacy_deletion_operations_google_status_valid", sql`${table.googleRevocationStatus} IS NULL OR ${table.googleRevocationStatus} IN ('provider_confirmed', 'credential_expired', 'credential_missing', 'invalid_token', 'provider_rejected', 'ambiguous_response', 'network_failure')`),
  check("privacy_deletion_operations_google_http_status_valid", sql`${table.googleRevocationHttpStatus} IS NULL OR ${table.googleRevocationHttpStatus} BETWEEN 100 AND 599`),
  check("privacy_deletion_operations_google_error_code_valid", sql`${table.googleRevocationErrorCode} IS NULL OR ${table.googleRevocationErrorCode} IN ('invalid_token', 'invalid_request', 'invalid_grant', 'invalid_client', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'access_denied')`),
  check("privacy_deletion_operations_google_manual_checkpoint_valid", sql`${table.googleManualReviewedAt} IS NULL OR ${table.googleRevokedAt} IS NULL`),
  check("privacy_deletion_operations_google_unverified_checkpoint_valid", sql`${table.googleRevocationUnverifiedAcceptedAt} IS NULL OR (${table.googleRevocationStatus} IS NOT NULL AND ${table.googleRevokedAt} IS NULL AND ${table.googleManualReviewedAt} IS NULL)`),
  check("privacy_deletion_operations_google_provider_checkpoint_valid", sql`${table.googleRevocationStatus} <> 'provider_confirmed' OR ${table.googleRevokedAt} IS NOT NULL`),
  index("privacy_deletion_operations_target_status_idx").on(table.targetUserId, table.status),
  index("privacy_deletion_operations_request_created_idx").on(table.requestId, table.createdAt),
  uniqueIndex("privacy_deletion_operations_one_active_request_uidx").on(table.requestId)
    .where(sql`${table.status} IN ('waiting', 'processing', 'blocked')`),
]);

/** Minimized audit trail for local step-up, recovery, and deletion workflow events. */
export const privacyAdminAuthEvents = pgTable("privacy_admin_auth_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  requestId: uuid("request_id").references(() => privacyRequests.id, { onDelete: "set null" }),
  operationId: uuid("operation_id").references(() => privacyDeletionOperations.id, { onDelete: "set null" }),
  eventType: text("event_type").notNull(),
  reasonCode: text("reason_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("privacy_admin_auth_events_type_valid", sql`${table.eventType} IN ('authenticator_enrollment_completed', 'authenticator_recovery_used', 'authenticator_verification_succeeded', 'authenticator_verification_failed', 'authenticator_lockout_started', 'deletion_waiting_period_started', 'deletion_grant_consumed', 'deletion_stage_blocked', 'deletion_oauth_manual_review_approved', 'deletion_oauth_unverified_exception_approved', 'deletion_completed')`),
  check("privacy_admin_auth_events_reason_length", sql`${table.reasonCode} IS NULL OR char_length(${table.reasonCode}) <= 80`),
  index("privacy_admin_auth_events_actor_created_idx").on(table.actorUserId, table.createdAt),
  index("privacy_admin_auth_events_operation_created_idx").on(table.operationId, table.createdAt),
]);

/** Short-lived, single-use authorization, consumed atomically by the local CLI. */
export const privacyDeletionGrants = pgTable("privacy_deletion_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  operationId: uuid("operation_id").notNull().references(() => privacyDeletionOperations.id, { onDelete: "cascade" }),
  requestId: uuid("request_id").notNull().references(() => privacyRequests.id, { onDelete: "restrict" }),
  targetUserId: text("target_user_id").references(() => users.id, { onDelete: "set null" }),
  adminUserId: text("admin_user_id").references(() => users.id, { onDelete: "set null" }),
  operation: text("operation").notNull(),
  manifestDigest: char("manifest_digest", { length: 64 }).notNull(),
  tokenHash: char("token_hash", { length: 64 }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
}, (table) => [
  check("privacy_deletion_grants_type_valid", sql`${table.operation} = 'account_deletion'`),
  check("privacy_deletion_grants_digest_valid", sql`${table.manifestDigest} ~ '^[0-9a-f]{64}$'`),
  index("privacy_deletion_grants_operation_expiry_idx").on(table.operationId, table.expiresAt, table.consumedAt),
]);

export const communityPostAttachments = pgTable("community_post_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  width: integer("width"),
  height: integer("height"),
  visibility: text("visibility").notNull().default("quarantined"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_post_attachments_size_valid", sql`${table.byteSize} BETWEEN 1 AND 5242880`),
  check("community_post_attachments_type_valid", sql`${table.contentType} IN ('image/jpeg', 'image/png', 'image/webp')`),
  check("community_post_attachments_visibility_valid", sql`${table.visibility} IN ('quarantined', 'approved')`),
  index("community_post_attachments_post_idx").on(table.postId),
  uniqueIndex("community_post_attachments_one_per_post_uidx").on(table.postId),
]);

/** Private R2 quarantine uploads owned by one signed-in user and short-lived until attached. */
export const communityUploads = pgTable("community_uploads", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerUserId: text("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull().unique(),
  processedObjectKey: text("processed_object_key").unique(),
  declaredContentType: text("declared_content_type").notNull(),
  processedContentType: text("processed_content_type"),
  expectedSize: integer("expected_size").notNull(),
  processedSize: integer("processed_size"),
  width: integer("width"),
  height: integer("height"),
  status: communityUploadStatusEnum("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_uploads_size_valid", sql`${table.expectedSize} BETWEEN 1 AND 5242880`),
  check("community_uploads_type_valid", sql`${table.declaredContentType} IN ('image/jpeg', 'image/png', 'image/webp')`),
  index("community_uploads_owner_created_idx").on(table.ownerUserId, table.createdAt),
  index("community_uploads_expiry_idx").on(table.status, table.expiresAt),
]);

export type JobSource = typeof jobSources.$inferSelect;
export type NewJobSource = typeof jobSources.$inferInsert;
export type JobRecord = typeof jobs.$inferSelect;
export type NewJobRecord = typeof jobs.$inferInsert;
