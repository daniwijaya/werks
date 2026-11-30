import "server-only";
import { createHash } from "node:crypto";
import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { getDatabase } from "@/db/client";
import { communityPostAuditEvents, communityPostAttachments, communityPosts } from "@/db/schema";
import {
  assessCommunityRules,
  checkUrlWithWebRisk,
  COMMUNITY_MODERATION_POLICY_VERSION,
  fingerprintCommunityPost,
  getPostRateLimitCode,
  getUserFacingModerationMessage,
  MAX_MODERATION_ATTEMPTS,
  moderateWithOpenAI,
  type ModerationOutcome,
} from "@/lib/community-moderation";
import type { CommunityPostInput } from "@/lib/community-input";
import { COMMUNITY_IMAGE_ATTACHMENTS_ENABLED } from "@/lib/community-features";
import { isCommunityAdmin, lockAndAssertCommunityAccountActive } from "@/lib/community-account-access";

const DUPLICATE_LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000;
const ACTIVE_MODERATION_MS = 20_000;

type SubmissionResult = {
  postId: string;
  outcome: ModerationOutcome;
  code?: string;
  message: string;
  duplicate?: boolean;
};

function envLimit(name: string, fallback: number, min: number, max: number) {
  const parsed = Number(process.env[name]);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

function legacyFingerprint(content: string, externalUrl: string | null) {
  const normalized = `${content.normalize("NFC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim()}\n${externalUrl ?? ""}`;
  return createHash("sha256").update(normalized).digest("hex");
}

function postMessage(outcome: ModerationOutcome, code?: string) {
  if (code === "duplicate_submission") return "You already submitted a matching post. Open or edit that post instead of creating another.";
  if (code === "moderation_retry_limit") return "Safety checks are still unavailable after several attempts. Your post remains private; contact WERKS support for help.";
  if (code === "moderation_in_progress") return "Safety checks are still running for this post. Please wait a moment and refresh.";
  return getUserFacingModerationMessage(outcome, code);
}

async function saveEvent(tx: Parameters<Parameters<ReturnType<typeof getDatabase>["db"]["transaction"]>[0]>[0], postId: string, actorUserId: string, eventType: string, metadata: Record<string, unknown>) {
  await tx.insert(communityPostAuditEvents).values({ postId, actorUserId, eventType, metadata });
}

export async function processCommunitySubmission(userId: string, input: CommunityPostInput, postId?: string): Promise<SubmissionResult> {
  if (input.uploadId && !COMMUNITY_IMAGE_ATTACHMENTS_ENABLED) throw new Error("IMAGE_PUBLICATION_DISABLED");
  const { db } = getDatabase();
  const now = new Date();
  const fingerprint = fingerprintCommunityPost({ content: input.content, externalUrl: input.externalUrl, category: null });
  const rule = assessCommunityRules({ content: input.content, externalUrl: input.externalUrl, category: input.category });
  const reservation = await db.transaction(async (tx) => {
    await lockAndAssertCommunityAccountActive(tx, userId);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-post-submit:${userId}`}, 0))`);

    if (postId) {
      const [recentEdits] = await tx.select({ value: count() }).from(communityPostAuditEvents).where(and(
        eq(communityPostAuditEvents.actorUserId, userId),
        inArray(communityPostAuditEvents.eventType, ["moderation_retry_started", "post_edit_submitted"]),
        gte(communityPostAuditEvents.createdAt, new Date(now.getTime() - 10 * 60 * 1000)),
      ));
      if ((recentEdits?.value ?? 0) >= 6) throw new Error("POST_RATE_LIMIT_SHORT");
    }

    let existing: { id: string; status: string; moderationStatus: string; moderationAttempts: number; moderationStartedAt: Date | null; contentFingerprint: string | null; content: string; externalUrl: string | null; externalLinkText: string | null; category: string | null } | undefined;
    if (postId) {
      [existing] = await tx.select({
        id: communityPosts.id,
        status: communityPosts.status,
        moderationStatus: communityPosts.moderationStatus,
        moderationAttempts: communityPosts.moderationAttempts,
        moderationStartedAt: communityPosts.moderationStartedAt,
        contentFingerprint: communityPosts.contentFingerprint,
        content: communityPosts.content,
        externalUrl: communityPosts.externalUrl,
        externalLinkText: communityPosts.externalLinkText,
        category: communityPosts.category,
      }).from(communityPosts).where(and(eq(communityPosts.id, postId), eq(communityPosts.authorId, userId), isNull(communityPosts.deletedAt))).limit(1);
      if (!existing || !["draft", "published", "pending_moderation", "revision_required", "rejected"].includes(existing.status)) throw new Error("POST_NOT_FOUND");
      const samePostContent = existing.content === input.content && existing.externalUrl === input.externalUrl;
      if (existing.status === "published" && samePostContent && existing.externalLinkText === input.externalLinkText && existing.category === input.category) {
        return { kind: "finished" as const, postId: existing.id, outcome: "approved" as const };
      }
      if (existing.status === "published" && samePostContent && existing.externalLinkText === input.externalLinkText && existing.category !== input.category) {
        await tx.update(communityPosts).set({ category: input.category, updatedAt: now }).where(and(eq(communityPosts.id, existing.id), eq(communityPosts.authorId, userId), eq(communityPosts.status, "published"), isNull(communityPosts.deletedAt)));
        await saveEvent(tx, existing.id, userId, "post_edit_submitted", { policyVersion: COMMUNITY_MODERATION_POLICY_VERSION, metadataOnly: true, fields: ["category"] });
        return { kind: "finished" as const, postId: existing.id, outcome: "approved" as const };
      }
      if (existing.contentFingerprint === fingerprint && ["revision_required", "rejected"].includes(existing.status)) {
        return { kind: "finished" as const, postId: existing.id, outcome: existing.status as "revision_required" | "rejected", code: "unchanged_after_decision" };
      }
    }

    const [duplicate] = await tx.select({
      id: communityPosts.id,
      status: communityPosts.status,
      moderationStatus: communityPosts.moderationStatus,
      content: communityPosts.content,
      externalUrl: communityPosts.externalUrl,
    }).from(communityPosts).where(and(
      eq(communityPosts.authorId, userId),
      gte(communityPosts.createdAt, new Date(now.getTime() - DUPLICATE_LOOKBACK_MS)),
      isNull(communityPosts.deletedAt),
      sql`${communityPosts.id} <> ${postId ?? "00000000-0000-0000-0000-000000000000"}`,
      sql`(${communityPosts.contentFingerprint} = ${fingerprint} OR (${communityPosts.contentFingerprint} IS NULL AND ${communityPosts.content} = ${input.content} AND coalesce(${communityPosts.externalUrl}, '') = coalesce(${input.externalUrl ?? ""}, '')))`
    )).orderBy(desc(communityPosts.createdAt)).limit(1);
    if (duplicate) return { kind: "duplicate" as const, postId: duplicate.id };

    if (existing && existing.status === "pending_moderation" && existing.contentFingerprint === fingerprint) {
      if (existing.moderationAttempts >= MAX_MODERATION_ATTEMPTS) return { kind: "finished" as const, postId: existing.id, outcome: "pending" as const, code: "moderation_retry_limit" };
      if (existing.moderationStartedAt && now.getTime() - existing.moderationStartedAt.getTime() < ACTIVE_MODERATION_MS) return { kind: "finished" as const, postId: existing.id, outcome: "pending" as const, code: "moderation_in_progress" };
      await tx.update(communityPosts).set({ moderationAttempts: existing.moderationAttempts + 1, moderationStartedAt: now, updatedAt: now }).where(and(eq(communityPosts.id, existing.id), eq(communityPosts.authorId, userId), eq(communityPosts.status, "pending_moderation")));
      await saveEvent(tx, existing.id, userId, "moderation_retry_started", { attempt: existing.moderationAttempts + 1 });
      return { kind: "moderate" as const, postId: existing.id, attempt: existing.moderationAttempts + 1, fingerprint };
    }

    if (!postId) {
      const dayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const shortWindowStart = new Date(now.getTime() - 10 * 60 * 1000);
      const [daily] = await tx.select({ value: count() }).from(communityPosts).where(and(eq(communityPosts.authorId, userId), gte(communityPosts.createdAt, dayStart), sql`${communityPosts.status} <> 'draft'`));
      const [shortWindow] = await tx.select({ value: count() }).from(communityPosts).where(and(eq(communityPosts.authorId, userId), gte(communityPosts.createdAt, shortWindowStart), sql`${communityPosts.status} <> 'draft'`));
      const rateLimitCode = getPostRateLimitCode(daily?.value ?? 0, shortWindow?.value ?? 0, envLimit("COMMUNITY_MAX_POSTS_PER_DAY", 5, 1, 20), envLimit("COMMUNITY_MAX_POSTS_PER_10_MINUTES", 3, 1, 10));
      if (rateLimitCode) throw new Error(rateLimitCode);
    }

    const moderationStatus = rule.outcome === "candidate" ? "pending" : rule.outcome;
    const status = rule.outcome === "candidate" ? "pending_moderation" : rule.outcome;
    let id: string;
    if (existing) {
      const [updated] = await tx.update(communityPosts).set({
        content: input.content,
        externalUrl: input.externalUrl,
        externalLinkText: input.externalLinkText,
        category: input.category,
        status,
        moderationStatus,
        contentFingerprint: fingerprint,
        moderationAttempts: rule.outcome === "candidate" ? 1 : 0,
        moderationStartedAt: rule.outcome === "candidate" ? now : null,
        moderatedAt: rule.outcome === "candidate" ? null : now,
        moderationPolicyVersion: COMMUNITY_MODERATION_POLICY_VERSION,
        moderationMetadata: rule.outcome === "candidate" ? null : { provider: "werks-rules", policyVersion: COMMUNITY_MODERATION_POLICY_VERSION, outcome: rule.outcome, ruleCodes: rule.code ? [rule.code] : [] },
        publishedAt: null,
        expiresAt: null,
        updatedAt: now,
      }).where(and(eq(communityPosts.id, existing.id), eq(communityPosts.authorId, userId), isNull(communityPosts.deletedAt))).returning({ id: communityPosts.id });
      if (!updated) throw new Error("POST_NOT_FOUND");
      id = updated.id;
    } else {
      const [created] = await tx.insert(communityPosts).values({
        authorId: userId,
        content: input.content,
        externalUrl: input.externalUrl,
        externalLinkText: input.externalLinkText,
        category: input.category,
        status,
        moderationStatus,
        contentFingerprint: fingerprint,
        moderationAttempts: rule.outcome === "candidate" ? 1 : 0,
        moderationStartedAt: rule.outcome === "candidate" ? now : null,
        moderatedAt: rule.outcome === "candidate" ? null : now,
        moderationPolicyVersion: COMMUNITY_MODERATION_POLICY_VERSION,
        moderationMetadata: rule.outcome === "candidate" ? null : { provider: "werks-rules", policyVersion: COMMUNITY_MODERATION_POLICY_VERSION, outcome: rule.outcome, ruleCodes: rule.code ? [rule.code] : [] },
      }).returning({ id: communityPosts.id });
      id = created.id;
    }
    await saveEvent(tx, id, userId, existing ? "post_edit_submitted" : "post_submitted", { policyVersion: COMMUNITY_MODERATION_POLICY_VERSION });
    if (rule.outcome !== "candidate") {
      await saveEvent(tx, id, userId, "automated_decision", { provider: "werks-rules", outcome: rule.outcome, ruleCode: rule.code ?? null });
      return { kind: "finished" as const, postId: id, outcome: rule.outcome, code: rule.code };
    }
    return { kind: "moderate" as const, postId: id, attempt: 1, fingerprint };
  });

  if (reservation.kind === "duplicate") return { postId: reservation.postId, outcome: "revision_required", code: "duplicate_submission", message: postMessage("revision_required", "duplicate_submission"), duplicate: true };
  if (reservation.kind === "finished") return { postId: reservation.postId, outcome: reservation.outcome, code: reservation.code, message: postMessage(reservation.outcome, reservation.code) };

  const moderationInput = [input.content, input.externalLinkText, input.externalUrl ? new URL(input.externalUrl).hostname : null].filter(Boolean).join("\n");
  const [openai, urlCheck] = await Promise.all([
    moderateWithOpenAI(moderationInput),
    input.externalUrl ? checkUrlWithWebRisk(input.externalUrl) : Promise.resolve({ outcome: "not_configured" as const, provider: "google_web_risk" as const }),
  ]);

  let outcome: ModerationOutcome = "approved";
  let code: string | undefined;
  const serviceUnavailable = openai.outcome === "unavailable" || urlCheck.outcome === "unavailable";
  if (serviceUnavailable) { outcome = "pending"; code = "safety_service_unavailable"; }
  else if (urlCheck.outcome === "flagged") { outcome = "rejected"; code = "unsafe_url"; }
  else if (openai.outcome === "flagged") { outcome = openai.severe ? "rejected" : "revision_required"; code = "harmful_content"; }

  const metadata = {
    policyVersion: COMMUNITY_MODERATION_POLICY_VERSION,
    providers: [openai, urlCheck].map((provider) => ({ provider: provider.provider, model: "model" in provider ? provider.model : null, outcome: provider.outcome, flags: "flags" in provider ? provider.flags : [], code: "code" in provider ? provider.code : null })),
    outcome,
    ruleCodes: [],
  };
  const finalizedAt = new Date();
  const status = outcome === "approved" ? "published" : outcome === "pending" ? "pending_moderation" : outcome;
  const { db: database } = getDatabase();
  const updated = await database.transaction(async (tx) => {
    await lockAndAssertCommunityAccountActive(tx, userId);
    const [row] = await tx.update(communityPosts).set({
      status,
      moderationStatus: outcome,
      moderationStartedAt: null,
      moderationMetadata: metadata,
      moderationPolicyVersion: COMMUNITY_MODERATION_POLICY_VERSION,
      moderatedAt: outcome === "pending" ? null : finalizedAt,
      publishedAt: outcome === "approved" ? finalizedAt : null,
      expiresAt: outcome === "approved" ? new Date(finalizedAt.getTime() + 30 * 24 * 60 * 60 * 1000) : null,
      updatedAt: finalizedAt,
    }).where(and(eq(communityPosts.id, reservation.postId), eq(communityPosts.authorId, userId), eq(communityPosts.contentFingerprint, reservation.fingerprint), eq(communityPosts.status, "pending_moderation"), isNull(communityPosts.deletedAt))).returning({ id: communityPosts.id });
    if (!row) return false;
    await saveEvent(tx, row.id, userId, "automated_decision", { outcome, policyVersion: COMMUNITY_MODERATION_POLICY_VERSION, attempt: reservation.attempt });
    return true;
  });
  if (!updated) return { postId: reservation.postId, outcome: "pending", code: "moderation_in_progress", message: postMessage("pending", "moderation_in_progress") };
  return { postId: reservation.postId, outcome, code, message: postMessage(outcome, code) };
}

export { isCommunityAdmin };

export async function removeCommunityPost(postId: string, actorUserId: string, eventType: "author_removed" | "admin_removed") {
  const { db } = getDatabase();
  const now = new Date();
  const removed = await db.transaction(async (tx) => {
    if (eventType === "author_removed") await lockAndAssertCommunityAccountActive(tx, actorUserId);
    const conditions = eventType === "author_removed"
      ? and(eq(communityPosts.id, postId), eq(communityPosts.authorId, actorUserId), isNull(communityPosts.deletedAt))
      : and(eq(communityPosts.id, postId), isNull(communityPosts.deletedAt));
    const [row] = await tx.update(communityPosts).set({ status: "removed", deletedAt: now, updatedAt: now, moderationStartedAt: null }).where(conditions).returning({ id: communityPosts.id });
    if (!row) return null;
    const [attachment] = await tx.select({ objectKey: communityPostAttachments.objectKey }).from(communityPostAttachments).where(eq(communityPostAttachments.postId, row.id)).limit(1);
    await saveEvent(tx, row.id, actorUserId, eventType, { attachmentRemoved: Boolean(attachment) });
    return { id: row.id, objectKey: attachment?.objectKey ?? null };
  });
  if (!removed) return false;
  return removed;
}

/** Reopen a removed or temporarily hidden post only for an allowlisted administrator, then pass it through C4 checks. */
export async function restoreCommunityPostForReassessment(postId: string, adminUserId: string): Promise<SubmissionResult | null> {
  if (!isCommunityAdmin(adminUserId)) return null;
  const { db } = getDatabase();
  const [post] = await db.select({
    id: communityPosts.id, authorId: communityPosts.authorId, content: communityPosts.content,
    externalUrl: communityPosts.externalUrl, externalLinkText: communityPosts.externalLinkText, category: communityPosts.category,
  }).from(communityPosts).where(and(eq(communityPosts.id, postId), inArray(communityPosts.status, ["removed", "temporarily_hidden"]))).limit(1);
  if (!post) return null;
  const input: CommunityPostInput = { content: post.content, externalUrl: post.externalUrl, externalLinkText: post.externalLinkText, category: post.category as CommunityPostInput["category"], uploadId: null };
  const rule = assessCommunityRules({ content: input.content, externalUrl: input.externalUrl, category: input.category });
  if (rule.outcome !== "candidate") return { postId, outcome: rule.outcome, code: rule.code, message: postMessage(rule.outcome, rule.code) };
  const now = new Date();
  const reopened = await db.transaction(async (tx) => {
    await lockAndAssertCommunityAccountActive(tx, post.authorId);
    const [row] = await tx.update(communityPosts).set({
      status: "pending_moderation", moderationStatus: "pending", deletedAt: null,
      moderationAttempts: 0, moderationStartedAt: null, publishedAt: null, expiresAt: null, updatedAt: now,
    }).where(and(eq(communityPosts.id, postId), inArray(communityPosts.status, ["removed", "temporarily_hidden"]))).returning({ id: communityPosts.id });
    if (!row) return false;
    await saveEvent(tx, postId, adminUserId, "admin_restore_reassessment_started", { policyVersion: COMMUNITY_MODERATION_POLICY_VERSION });
    return true;
  });
  if (!reopened) return null;
  return processCommunitySubmission(post.authorId, input, postId);
}
