import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDatabase } from "@/db/client";
import { communityAccountRestrictions, communityModerationEvents, communityPosts, sessions, users } from "@/db/schema";
import { isCommunityAccountModerationEnabled, isCommunityAdmin } from "@/lib/community-account-access";
import { getAccountSuspensionExpiry, isAccountActionReasonAllowed, isAccountRestrictionActive, type AccountModerationAction } from "@/lib/community-account-policy";

export const ACCOUNT_MODERATION_REASONS = [
  "repeated_violation", "serious_violation", "recruitment_fraud", "phishing", "other_confirmed_violation",
  "appeal_approved", "restriction_lifted", "incorrect_moderation_decision", "other",
] as const;
export type AccountModerationReason = typeof ACCOUNT_MODERATION_REASONS[number];
export type { AccountModerationAction } from "@/lib/community-account-policy";

export async function moderateCommunityAccount(input: {
  targetUserId: string;
  adminUserId: string;
  action: AccountModerationAction;
  reasonCode: AccountModerationReason;
  note: string;
  warningEventId?: string;
}) {
  if (!isCommunityAccountModerationEnabled()) return { error: "disabled" as const };
  if (!isCommunityAdmin(input.adminUserId)) return { error: "forbidden" as const };
  if (!input.targetUserId || input.targetUserId === input.adminUserId || isCommunityAdmin(input.targetUserId)) return { error: "protected_account" as const };
  if (!ACCOUNT_MODERATION_REASONS.includes(input.reasonCode) || input.note.trim().length < 10 || input.note.length > 1000) return { error: "invalid_reason" as const };
  if (!isAccountActionReasonAllowed(input.action, input.reasonCode)) return { error: "invalid_reason" as const };

  const { db } = getDatabase();
  const now = new Date();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${input.targetUserId}`}, 0))`);
    const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, input.targetUserId)).for("update").limit(1);
    if (!target) return { error: "not_found" as const };
    const [current] = await tx.select().from(communityAccountRestrictions).where(eq(communityAccountRestrictions.userId, target.id)).for("update").limit(1);
    const previousStatus = current && isAccountRestrictionActive(current, now)
      ? current.restrictionType : "active";

    if (input.action === "restore") {
      if (!current?.active) return { error: "no_active_restriction" as const };
      await tx.update(communityAccountRestrictions).set({ active: false, updatedAt: now }).where(eq(communityAccountRestrictions.userId, target.id));
      await tx.insert(communityModerationEvents).values({
        subjectUserId: target.id, actorUserId: input.adminUserId, actorType: "admin", action: "account_restored",
        reasonCode: input.reasonCode, previousStatus: previousStatus, newStatus: "active", note: input.note.trim(),
      });
      return { success: true as const, status: "active" as const, hiddenPostCount: 0 };
    }

    if (input.action === "warn") {
      await tx.insert(communityModerationEvents).values({
        subjectUserId: target.id, actorUserId: input.adminUserId, actorType: "admin", action: "account_warning",
        reasonCode: input.reasonCode, previousStatus, newStatus: previousStatus, note: input.note.trim(),
      });
      return { success: true as const, status: previousStatus, hiddenPostCount: 0 };
    }

    if (input.action === "revoke_warning") {
      if (!input.warningEventId) return { error: "warning_not_found" as const };
      const [warning] = await tx.select({ id: communityModerationEvents.id, reasonCode: communityModerationEvents.reasonCode })
        .from(communityModerationEvents).where(and(
          eq(communityModerationEvents.id, input.warningEventId),
          eq(communityModerationEvents.subjectUserId, target.id),
          eq(communityModerationEvents.action, "account_warning"),
        )).limit(1);
      if (!warning) return { error: "warning_not_found" as const };
      const [resolved] = await tx.select({ id: communityModerationEvents.id }).from(communityModerationEvents).where(and(
        eq(communityModerationEvents.subjectUserId, target.id),
        inArray(communityModerationEvents.action, ["account_warning_acknowledged", "account_warning_revoked"]),
        sql`${communityModerationEvents.metadata}->>'warningEventId' = ${warning.id}`,
      )).limit(1);
      if (resolved) return { error: "warning_already_resolved" as const };
      await tx.insert(communityModerationEvents).values({
        subjectUserId: target.id, actorUserId: input.adminUserId, actorType: "admin", action: "account_warning_revoked",
        reasonCode: input.reasonCode, previousStatus: "unacknowledged", newStatus: "revoked", note: input.note.trim(),
        metadata: { warningEventId: warning.id },
      });
      return { success: true as const, status: previousStatus, hiddenPostCount: 0 };
    }

    const restrictionType = input.action === "ban" ? "banned" : "suspended";
    const expiresAt = getAccountSuspensionExpiry(input.action, now);
    await tx.insert(communityAccountRestrictions).values({
      userId: target.id, restrictionType, active: true, startsAt: now, expiresAt,
      reasonCode: input.reasonCode, imposedByUserId: input.adminUserId, updatedAt: now,
    }).onConflictDoUpdate({
      target: communityAccountRestrictions.userId,
      set: { restrictionType, active: true, startsAt: now, expiresAt, reasonCode: input.reasonCode, imposedByUserId: input.adminUserId, updatedAt: now },
    });
    await tx.delete(sessions).where(eq(sessions.userId, target.id));
    const action = restrictionType === "banned" ? "account_banned" : "account_suspended";
    await tx.insert(communityModerationEvents).values({
      subjectUserId: target.id, actorUserId: input.adminUserId, actorType: "admin", action,
      reasonCode: input.reasonCode, previousStatus, newStatus: restrictionType, note: input.note.trim(),
      metadata: { expiresAt: expiresAt?.toISOString() ?? null },
    });

    let hiddenPostCount = 0;
    if (restrictionType === "banned") {
      const hidden = await tx.update(communityPosts).set({ status: "temporarily_hidden", moderationStartedAt: null, updatedAt: now })
        .where(and(eq(communityPosts.authorId, target.id), eq(communityPosts.status, "published"))).returning({ id: communityPosts.id });
      hiddenPostCount = hidden.length;
      for (const post of hidden) {
        await tx.insert(communityModerationEvents).values({
          subjectUserId: target.id, postId: post.id, actorUserId: input.adminUserId, actorType: "admin",
          action: "account_ban_post_hidden", reasonCode: input.reasonCode, previousStatus: "published",
          newStatus: "temporarily_hidden", note: input.note.trim(),
        });
      }
    }
    return { success: true as const, status: restrictionType, expiresAt, hiddenPostCount };
  });
}
