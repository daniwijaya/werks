import "server-only";
import { and, eq, inArray, or, gt, sql } from "drizzle-orm";
import { getDatabase } from "@/db/client";
import { communityAccountRestrictions, privacyDeletionOperations, users } from "@/db/schema";
import { isPrivacyDeletionWorkflowEnabled } from "@/lib/privacy-security";
import { DELETION_ACCESS_BLOCKING_STATUSES, isDeletionAccessBlocked } from "@/lib/privacy-deletion-policy";

type Database = ReturnType<typeof getDatabase>["db"];
export type CommunityTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function isCommunityAdmin(userId: string) {
  const allowed = (process.env.COMMUNITY_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return allowed.includes(userId);
}

export function isCommunityAccountModerationEnabled() {
  return process.env.COMMUNITY_ACCOUNT_MODERATION_ENABLED === "true";
}

export async function getActiveAccountRestriction(userId: string) {
  if (!isCommunityAccountModerationEnabled()) return null;
  const now = new Date();
  const { db } = getDatabase();
  const [restriction] = await db.select().from(communityAccountRestrictions).where(and(
    eq(communityAccountRestrictions.userId, userId),
    eq(communityAccountRestrictions.active, true),
    or(eq(communityAccountRestrictions.restrictionType, "banned"), gt(communityAccountRestrictions.expiresAt, now)),
  )).limit(1);
  return restriction ?? null;
}

export async function isCommunityAccountRestricted(userId: string) {
  return Boolean(await getActiveAccountRestriction(userId));
}

export async function isCommunityAccountDeletionLocked(userId: string) {
  if (!isPrivacyDeletionWorkflowEnabled()) return false;
  const { db } = getDatabase();
  const [operation] = await db.select({ status: privacyDeletionOperations.status }).from(privacyDeletionOperations).where(and(
    eq(privacyDeletionOperations.targetUserId, userId),
    inArray(privacyDeletionOperations.status, [...DELETION_ACCESS_BLOCKING_STATUSES]),
  )).limit(1);
  return Boolean(operation && isDeletionAccessBlocked(operation.status, true));
}

/** Must run inside the same transaction as an authenticated write. */
export async function lockAndAssertCommunityAccountActive(tx: CommunityTransaction, userId: string) {
  await lockAndAssertCommunityAccountsActive(tx, [userId]);
}

/** Acquire multiple account locks in a stable order before locking dependent rows. */
export async function lockAndAssertCommunityAccountsActive(tx: CommunityTransaction, userIds: string[]) {
  const ids = [...new Set(userIds)].sort();
  for (const userId of ids) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${userId}`}, 0))`);
  }
  for (const userId of ids) {
    const [account] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!account) throw new Error("COMMUNITY_ACCOUNT_UNAVAILABLE");
    if (isPrivacyDeletionWorkflowEnabled()) {
      const [deletion] = await tx.select({ status: privacyDeletionOperations.status }).from(privacyDeletionOperations).where(and(
        eq(privacyDeletionOperations.targetUserId, userId),
        inArray(privacyDeletionOperations.status, [...DELETION_ACCESS_BLOCKING_STATUSES]),
      )).limit(1);
      if (deletion && isDeletionAccessBlocked(deletion.status, true)) throw new Error("COMMUNITY_ACCOUNT_DELETION_PENDING");
    }
    if (!isCommunityAccountModerationEnabled()) continue;
    const now = new Date();
    const [restriction] = await tx.select({ restrictionType: communityAccountRestrictions.restrictionType, expiresAt: communityAccountRestrictions.expiresAt })
      .from(communityAccountRestrictions).where(and(
        eq(communityAccountRestrictions.userId, userId), eq(communityAccountRestrictions.active, true),
        or(eq(communityAccountRestrictions.restrictionType, "banned"), gt(communityAccountRestrictions.expiresAt, now)),
      )).limit(1);
    if (restriction) throw new Error("COMMUNITY_ACCOUNT_RESTRICTED");
  }
}
