import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityAccountRestrictions, communityModerationEvents, communityPosts, users } from "@/db/schema";
import { isCommunityAccountModerationEnabled, isCommunityAdmin } from "@/lib/community-account-access";
import { and, desc, eq, gt, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isCommunityAccountModerationEnabled()) return NextResponse.json({ error: "Account moderation is not enabled." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const adminId = (await auth())?.user?.id;
  if (!adminId || !isCommunityAdmin(adminId)) return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim().slice(0, 100);
  const filterStatus = url.searchParams.get("status") || "all";
  const offset = Math.max(0, Math.min(100_000, Number(url.searchParams.get("offset")) || 0));
  const now = new Date();
  const conditions = and(
    query ? or(ilike(users.name, `%${query}%`), eq(users.id, query)) : undefined,
    filterStatus === "suspended" ? and(eq(communityAccountRestrictions.active, true), eq(communityAccountRestrictions.restrictionType, "suspended"), gt(communityAccountRestrictions.expiresAt, now))
      : filterStatus === "banned" ? and(eq(communityAccountRestrictions.active, true), eq(communityAccountRestrictions.restrictionType, "banned"))
        : filterStatus === "active" ? or(isNull(communityAccountRestrictions.userId), eq(communityAccountRestrictions.active, false), and(eq(communityAccountRestrictions.restrictionType, "suspended"), lte(communityAccountRestrictions.expiresAt, now)))
          : undefined,
  );
  const { db } = getDatabase();
  const rows = await db.select({ id: users.id, name: users.name, createdAt: users.createdAt })
    .from(users).leftJoin(communityAccountRestrictions, eq(users.id, communityAccountRestrictions.userId)).where(conditions).orderBy(desc(users.createdAt)).limit(50).offset(offset);
  const ids = rows.map((row) => row.id);
  if (!ids.length) return NextResponse.json({ users: [], hasMore: false }, { headers: { "Cache-Control": "no-store" } });
  const [restrictions, events] = await Promise.all([
    db.select().from(communityAccountRestrictions).where(inArray(communityAccountRestrictions.userId, ids)),
    db.select({ id: communityModerationEvents.id, postId: communityModerationEvents.postId, subjectUserId: communityModerationEvents.subjectUserId, action: communityModerationEvents.action, actorType: communityModerationEvents.actorType, actorName: users.name, reasonCode: communityModerationEvents.reasonCode, previousStatus: communityModerationEvents.previousStatus, newStatus: communityModerationEvents.newStatus, note: communityModerationEvents.note, createdAt: communityModerationEvents.createdAt, metadata: communityModerationEvents.metadata })
      .from(communityModerationEvents).leftJoin(users, eq(communityModerationEvents.actorUserId, users.id))
      .where(and(inArray(communityModerationEvents.subjectUserId, ids), sql`${communityModerationEvents.action} LIKE 'account_%'`))
      .orderBy(desc(communityModerationEvents.createdAt)).limit(500),
  ]);
  const activeWarningsByUser = new Map<string, { id: string; reasonCode: string | null; createdAt: Date }[]>();
  const warningRows = await db.select({ id: communityModerationEvents.id, subjectUserId: communityModerationEvents.subjectUserId, reasonCode: communityModerationEvents.reasonCode, createdAt: communityModerationEvents.createdAt })
    .from(communityModerationEvents).where(and(
      inArray(communityModerationEvents.subjectUserId, ids),
      eq(communityModerationEvents.action, "account_warning"),
      sql`NOT EXISTS (SELECT 1 FROM community_moderation_events lifecycle WHERE lifecycle.subject_user_id = ${communityModerationEvents.subjectUserId} AND lifecycle.action IN ('account_warning_acknowledged', 'account_warning_revoked') AND lifecycle.metadata->>'warningEventId' = ${communityModerationEvents.id}::text)`,
    )).orderBy(desc(communityModerationEvents.createdAt)).limit(500);
  for (const warning of warningRows) {
    const userWarnings = activeWarningsByUser.get(warning.subjectUserId!) ?? [];
    userWarnings.push({ id: warning.id, reasonCode: warning.reasonCode, createdAt: warning.createdAt });
    activeWarningsByUser.set(warning.subjectUserId!, userWarnings);
  }
  const banPostIds = events.filter((event) => event.action === "account_ban_post_hidden" && event.postId).map((event) => event.postId!);
  const hiddenPosts = banPostIds.length ? await db.select({ id: communityPosts.id, authorId: communityPosts.authorId, content: communityPosts.content, status: communityPosts.status })
    .from(communityPosts).where(and(inArray(communityPosts.id, banPostIds), eq(communityPosts.status, "temporarily_hidden"))) : [];
  const results = rows.map((row) => {
    const restriction = restrictions.find((item) => item.userId === row.id && item.active);
    const active = restriction && (restriction.restrictionType === "banned" || (restriction.expiresAt && restriction.expiresAt > now));
    const accountEvents = events.filter((event) => event.subjectUserId === row.id);
    return { ...row, status: active ? restriction.restrictionType : "active", isAdmin: isCommunityAdmin(row.id), restrictionExpiresAt: active ? restriction.expiresAt : null, restrictionReason: active ? restriction.reasonCode : null, warningCount: accountEvents.filter((event) => event.action === "account_warning").length, activeWarnings: activeWarningsByUser.get(row.id) ?? [], history: accountEvents.slice(0, 25), hiddenPosts: hiddenPosts.filter((post) => post.authorId === row.id) };
  });
  return NextResponse.json({ users: results, hasMore: rows.length === 50, ownUserId: adminId }, { headers: { "Cache-Control": "no-store" } });
}
