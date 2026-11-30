import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { and, count, eq, gt, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDatabase } from "@/db/client";
import { communityModerationEvents, communityPostAppreciations, communityPostAuditEvents, communityPostBookmarks, communityPostReports, communityPosts } from "@/db/schema";
import { hasHighConfidenceSafetySignal } from "@/lib/community-moderation";
import { lockAndAssertCommunityAccountsActive } from "@/lib/community-account-access";

export const COMMUNITY_REPORT_REASONS = [
  "suspected_scam", "misleading_information", "suspicious_link", "spam_duplicate",
  "inappropriate_content", "unauthorized_personal_information", "copyright_concern", "broken_application_link", "other",
] as const;
export type CommunityReportReason = typeof COMMUNITY_REPORT_REASONS[number];

const REPORTS_PER_DAY = Math.max(1, Math.min(20, Number.parseInt(process.env.COMMUNITY_MAX_REPORTS_PER_DAY || "5", 10) || 5));
const ANONYMOUS_REPORTS_PER_DAY = Math.max(100, Math.min(5_000, Number.parseInt(process.env.COMMUNITY_MAX_ANONYMOUS_REPORTS_PER_DAY || "500", 10) || 500));

export function createAnonymousReporterToken() { return randomBytes(32).toString("base64url"); }

export function hashAnonymousReporterToken(token: string, now = new Date()) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("REPORT_IDENTITY_UNAVAILABLE");
  const day = now.toISOString().slice(0, 10);
  return createHmac("sha256", `${secret}:${day}`).update(token).digest("hex");
}

export function getAnonymousReporterHashCandidates(token: string, now = new Date()) {
  return [0, 1].map((daysAgo) => hashAnonymousReporterToken(token, new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000)));
}

export function hashAnonymousReporterLockToken(token: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("REPORT_IDENTITY_UNAVAILABLE");
  return createHmac("sha256", secret).update(token).digest("hex");
}

export function createReportReference() { return `WRK-${randomBytes(12).toString("hex").toUpperCase()}`; }

export async function setCommunityInteraction(postId: string, userId: string, kind: "appreciation" | "bookmark", enabled: boolean) {
  const { db } = getDatabase();
  return db.transaction(async (tx) => {
    const [post] = await tx.select({ id: communityPosts.id, authorId: communityPosts.authorId }).from(communityPosts).where(and(
      eq(communityPosts.id, postId), eq(communityPosts.status, "published"), eq(communityPosts.moderationStatus, "approved"),
      isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, new Date())),
    )).limit(1);
    if (!post) return null;
    await lockAndAssertCommunityAccountsActive(tx, [userId, post.authorId]);
    const [lockedPost] = await tx.select({ id: communityPosts.id }).from(communityPosts).where(and(
      eq(communityPosts.id, postId), eq(communityPosts.authorId, post.authorId), eq(communityPosts.status, "published"),
      eq(communityPosts.moderationStatus, "approved"), isNull(communityPosts.deletedAt),
      or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, new Date())),
    )).for("update").limit(1);
    if (!lockedPost) return null;
    const table = kind === "appreciation" ? communityPostAppreciations : communityPostBookmarks;
    if (enabled) {
      await tx.insert(table).values({ postId, userId }).onConflictDoNothing();
    } else {
      await tx.delete(table).where(and(eq(table.postId, postId), eq(table.userId, userId)));
    }
    if (kind === "appreciation") {
      const [total] = await tx.select({ value: count() }).from(communityPostAppreciations).where(eq(communityPostAppreciations.postId, postId));
      return { enabled, count: total?.value ?? 0 };
    }
    return { enabled };
  });
}

export async function submitCommunityReport(input: {
  postId: string;
  reporterUserId: string | null;
  anonymousReporterHash: string | null;
  anonymousReporterHashCandidates?: string[];
  anonymousReporterLockHash?: string | null;
  reason: CommunityReportReason;
  explanation: string | null;
}) {
  if ((!input.reporterUserId && !input.anonymousReporterHash) || (input.reporterUserId && input.anonymousReporterHash)) return { error: "invalid_reporter" as const };
  const { db } = getDatabase();
  const now = new Date();
  const reserved = await db.transaction(async (tx) => {
    if (!input.reporterUserId) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('community-report:anonymous-global', 0))`);
    const [post] = await tx.select({ id: communityPosts.id, authorId: communityPosts.authorId, content: communityPosts.content, externalUrl: communityPosts.externalUrl, category: communityPosts.category, contentFingerprint: communityPosts.contentFingerprint, moderationMetadata: communityPosts.moderationMetadata })
      .from(communityPosts).where(and(eq(communityPosts.id, input.postId), eq(communityPosts.status, "published"), eq(communityPosts.moderationStatus, "approved"), isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, now)))).limit(1);
    if (!post || (input.reporterUserId && post.authorId === input.reporterUserId)) return { error: "unavailable" as const };
    if (input.reporterUserId) await lockAndAssertCommunityAccountsActive(tx, [input.reporterUserId, post.authorId]);
    else await lockAndAssertCommunityAccountsActive(tx, [post.authorId]);
    const identityKey = input.reporterUserId ? `user:${input.reporterUserId}` : `anon:${input.anonymousReporterLockHash || input.anonymousReporterHash}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-report:${identityKey}`}, 0))`);
    const [lockedPost] = await tx.select({ id: communityPosts.id, content: communityPosts.content, externalUrl: communityPosts.externalUrl, category: communityPosts.category, contentFingerprint: communityPosts.contentFingerprint, moderationMetadata: communityPosts.moderationMetadata })
      .from(communityPosts).where(and(eq(communityPosts.id, input.postId), eq(communityPosts.authorId, post.authorId), eq(communityPosts.status, "published"), eq(communityPosts.moderationStatus, "approved"), isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, now)))).for("update").limit(1);
    if (!lockedPost) return { error: "unavailable" as const };
    Object.assign(post, lockedPost);
    const anonymousHashes = input.anonymousReporterHashCandidates?.length ? input.anonymousReporterHashCandidates : input.anonymousReporterHash ? [input.anonymousReporterHash] : [];
    const reporterCondition = input.reporterUserId ? eq(communityPostReports.reporterUserId, input.reporterUserId) : inArray(communityPostReports.anonymousReporterHash, anonymousHashes);
    const [recent] = await tx.select({ value: count() }).from(communityPostReports).where(and(
      reporterCondition,
      gte(communityPostReports.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
    ));
    if ((recent?.value ?? 0) >= REPORTS_PER_DAY) return { error: "rate_limited" as const };
    if (!input.reporterUserId) {
      const [anonymousTotal] = await tx.select({ value: count() }).from(communityPostReports).where(and(
        isNotNull(communityPostReports.anonymousReporterHash), gte(communityPostReports.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
      ));
      if ((anonymousTotal?.value ?? 0) >= ANONYMOUS_REPORTS_PER_DAY) return { error: "rate_limited" as const };
    }
    const [postRecent] = await tx.select({ value: count() }).from(communityPostReports).where(and(
      eq(communityPostReports.postId, input.postId), gte(communityPostReports.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
    ));
    if ((postRecent?.value ?? 0) >= 20) return { error: "rate_limited" as const };
    if (!input.reporterUserId) {
      const [priorForPost] = await tx.select({ id: communityPostReports.id }).from(communityPostReports).where(and(
        eq(communityPostReports.postId, input.postId), inArray(communityPostReports.anonymousReporterHash, anonymousHashes),
      )).limit(1);
      if (priorForPost) return { error: "duplicate" as const };
    }
    const publicReference = createReportReference();
    const severity = input.reason === "unauthorized_personal_information" ? "critical" : input.reason === "suspicious_link" || input.reason === "suspected_scam" ? "high" : "medium";
    const autoHide = hasHighConfidenceSafetySignal(post.moderationMetadata);
    const priority = autoHide || severity === "critical" ? "urgent" : severity === "high" ? "high" : "normal";
    const reportDecision = autoHide ? "high_confidence_safety_signal_temporary_hide" : "awaiting_human_review";
    if (autoHide) await tx.update(communityPosts).set({ status: "temporarily_hidden", moderationStartedAt: null, updatedAt: now }).where(and(eq(communityPosts.id, input.postId), eq(communityPosts.status, "published"), isNull(communityPosts.deletedAt)));
    const [report] = await tx.insert(communityPostReports).values({
      postId: input.postId, reporterUserId: input.reporterUserId, anonymousReporterHash: input.anonymousReporterHash,
      publicReference, reason: input.reason, explanation: input.explanation,
      status: "completed", decision: reportDecision, decisionMetadata: autoHide ? post.moderationMetadata : null,
      reviewStatus: "new", severity: autoHide ? "critical" : severity, priority, attempts: 0,
    }).onConflictDoNothing().returning({ id: communityPostReports.id });
    if (!report) return { error: "duplicate" as const };
    await tx.insert(communityPostAuditEvents).values({
      postId: input.postId, actorUserId: input.reporterUserId, eventType: "community_post_reported",
      metadata: { reportId: report.id, publicReference, reason: input.reason },
    });
    await tx.insert(communityModerationEvents).values({
      reportId: report.id, postId: input.postId, actorUserId: input.reporterUserId, actorType: input.reporterUserId ? "reporter" : "anonymous_reporter",
      action: autoHide ? "high_confidence_safety_temporary_hide" : "report_submitted", reasonCode: input.reason,
      previousStatus: autoHide ? "published" : null, newStatus: autoHide ? "temporarily_hidden" : "new",
      metadata: { publicReference, cachedSignalUsed: autoHide },
    });
    return { reportId: report.id, publicReference, decision: reportDecision };
  });
  if ("error" in reserved) return reserved;
  // Reports are queued for human review; they do not trigger provider calls or hide content by volume.
  return { reportId: reserved.reportId, publicReference: reserved.publicReference, decision: reserved.decision };
}
