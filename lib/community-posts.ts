import "server-only";
import { getDatabase } from "@/db/client";
import { communityPostAppreciations, communityPostBookmarks, communityPosts, privacyDeletionOperations, users } from "@/db/schema";
import { and, count, desc, eq, gt, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { isPrivacyDeletionWorkflowEnabled } from "@/lib/privacy-security";
import type { CommunityPost } from "@/types/community-post";

const PAGE_SIZE = 20;

export type PublicCommunityPost = CommunityPost & { authorAvatarUrl?: string; publishedAt: string; appreciationCount: number; appreciated: boolean; saved: boolean };

function formatPublishedLabel(date: Date, now = new Date()) {
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString("en", { month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric", timeZone: "UTC" });
}

function decodeCursor(cursor: string | null) {
  if (!cursor || cursor.length > 256) return null;
  try {
    const [time, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
    const date = new Date(time);
    if (!Number.isFinite(date.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { date, id };
  } catch { return null; }
}

export async function getPublishedCommunityPosts(options: { cursor?: string | null; limit?: number; viewerUserId?: string } = {}) {
  const { db } = getDatabase();
  const limit = Math.max(1, Math.min(options.limit ?? PAGE_SIZE, PAGE_SIZE));
  const cursor = decodeCursor(options.cursor ?? null);
  const now = new Date();
  const publicConditions = and(
    eq(communityPosts.status, "published"),
    eq(communityPosts.moderationStatus, "approved"),
    sql`${communityPosts.publishedAt} IS NOT NULL`,
    isNull(communityPosts.deletedAt),
    or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, now)),
    ...(isPrivacyDeletionWorkflowEnabled() ? [notExists(
      db.select({ id: privacyDeletionOperations.id }).from(privacyDeletionOperations).where(and(
        eq(privacyDeletionOperations.targetUserId, communityPosts.authorId),
        sql`${privacyDeletionOperations.status} IN ('processing', 'blocked')`,
      )),
    )] : []),
  );
  const conditions = cursor
    ? and(publicConditions, or(lt(communityPosts.publishedAt, cursor.date), and(eq(communityPosts.publishedAt, cursor.date), lt(communityPosts.id, cursor.id))))
    : publicConditions;
  const rows = await db.select({
    id: communityPosts.id,
    authorId: communityPosts.authorId,
    authorName: users.name,
    authorAvatarUrl: users.image,
    createdAt: communityPosts.publishedAt,
    content: communityPosts.content,
    category: communityPosts.category,
    externalUrl: communityPosts.externalUrl,
    externalLinkText: communityPosts.externalLinkText,
  }).from(communityPosts)
    .innerJoin(users, eq(communityPosts.authorId, users.id))
    .where(conditions)
    .orderBy(desc(communityPosts.publishedAt), desc(communityPosts.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const interactionData = await loadInteractionData(db, page.map((row) => row.id), options.viewerUserId);
  const posts: PublicCommunityPost[] = page.map((row) => {
    const date = row.createdAt ?? now;
    const name = row.authorName?.trim() || "WERKS member";
    return {
      id: row.id,
      authorName: name,
      authorInitials: name.slice(0, 1).toUpperCase(),
      authorAvatarUrl: row.authorAvatarUrl || undefined,
      publishedAt: date.toISOString(),
      publishedLabel: formatPublishedLabel(date, now),
      text: row.content,
      category: row.category as CommunityPost["category"],
      externalUrl: row.externalUrl || undefined,
      externalLinkText: row.externalLinkText || undefined,
      isOwner: Boolean(options.viewerUserId && row.authorId === options.viewerUserId),
      appreciationCount: interactionData.counts.get(row.id) ?? 0,
      appreciated: interactionData.appreciated.has(row.id),
      saved: interactionData.saved.has(row.id),
    };
  });
  const last = page.at(-1);
  const nextCursor = hasMore && last?.createdAt ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString("base64url") : null;
  return { posts, nextCursor };
}

async function loadInteractionData(db: ReturnType<typeof getDatabase>["db"], postIds: string[], viewerUserId?: string) {
  const counts = new Map<string, number>();
  const appreciated = new Set<string>();
  const saved = new Set<string>();
  if (!postIds.length) return { counts, appreciated, saved };
  try {
    const rows = await db.select({ postId: communityPostAppreciations.postId, value: count() })
      .from(communityPostAppreciations).where(inArray(communityPostAppreciations.postId, postIds))
      .groupBy(communityPostAppreciations.postId);
    for (const row of rows) counts.set(row.postId, row.value);
    if (viewerUserId) {
      const [likes, bookmarks] = await Promise.all([
        db.select({ postId: communityPostAppreciations.postId }).from(communityPostAppreciations)
          .where(and(eq(communityPostAppreciations.userId, viewerUserId), inArray(communityPostAppreciations.postId, postIds))),
        db.select({ postId: communityPostBookmarks.postId }).from(communityPostBookmarks)
          .where(and(eq(communityPostBookmarks.userId, viewerUserId), inArray(communityPostBookmarks.postId, postIds))),
      ]);
      likes.forEach((row) => appreciated.add(row.postId));
      bookmarks.forEach((row) => saved.add(row.postId));
    }
  } catch {
    // Phase C5 migration is intentionally separate from code rollout. Until it is approved
    // and applied, keep the existing public feed available with neutral interaction state.
  }
  return { counts, appreciated, saved };
}

function toPublicPost(row: { id: string; authorId: string; authorName: string | null; authorAvatarUrl: string | null; createdAt: Date | null; content: string; category: string | null; externalUrl: string | null; externalLinkText: string | null }, viewerUserId?: string, interactions = { counts: new Map<string, number>(), appreciated: new Set<string>(), saved: new Set<string>() }, now = new Date()): PublicCommunityPost {
  const date = row.createdAt ?? now;
  const name = row.authorName?.trim() || "WERKS member";
  return {
    id: row.id,
    authorName: name,
    authorInitials: name.slice(0, 1).toUpperCase(),
    authorAvatarUrl: row.authorAvatarUrl || undefined,
    publishedAt: date.toISOString(),
    publishedLabel: formatPublishedLabel(date, now),
    text: row.content,
    category: row.category as CommunityPost["category"],
    externalUrl: row.externalUrl || undefined,
    externalLinkText: row.externalLinkText || undefined,
    isOwner: Boolean(viewerUserId && row.authorId === viewerUserId),
    appreciationCount: interactions.counts.get(row.id) ?? 0,
    appreciated: interactions.appreciated.has(row.id),
    saved: interactions.saved.has(row.id),
  };
}

export async function getPublicCommunityPostById(postId: string, viewerUserId?: string) {
  const { db } = getDatabase();
  const now = new Date();
  const [row] = await db.select({
    id: communityPosts.id, authorId: communityPosts.authorId, authorName: users.name, authorAvatarUrl: users.image,
    createdAt: communityPosts.publishedAt, content: communityPosts.content, category: communityPosts.category,
    externalUrl: communityPosts.externalUrl, externalLinkText: communityPosts.externalLinkText,
  }).from(communityPosts).innerJoin(users, eq(communityPosts.authorId, users.id)).where(and(
    eq(communityPosts.id, postId), eq(communityPosts.status, "published"), eq(communityPosts.moderationStatus, "approved"),
    sql`${communityPosts.publishedAt} IS NOT NULL`, isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, now)),
    ...(isPrivacyDeletionWorkflowEnabled() ? [notExists(
      db.select({ id: privacyDeletionOperations.id }).from(privacyDeletionOperations).where(and(
        eq(privacyDeletionOperations.targetUserId, communityPosts.authorId),
        sql`${privacyDeletionOperations.status} IN ('processing', 'blocked')`,
      )),
    )] : []),
  )).limit(1);
  if (!row) return null;
  const interactions = await loadInteractionData(db, [row.id], viewerUserId);
  return toPublicPost(row, viewerUserId, interactions, now);
}

export async function getSavedCommunityPosts(userId: string) {
  const { db } = getDatabase();
  const now = new Date();
  const rows = await db.select({
    id: communityPosts.id, authorId: communityPosts.authorId, authorName: users.name, authorAvatarUrl: users.image,
    createdAt: communityPosts.publishedAt, content: communityPosts.content, category: communityPosts.category,
    externalUrl: communityPosts.externalUrl, externalLinkText: communityPosts.externalLinkText,
  }).from(communityPostBookmarks)
    .innerJoin(communityPosts, eq(communityPostBookmarks.postId, communityPosts.id))
    .innerJoin(users, eq(communityPosts.authorId, users.id))
    .where(and(eq(communityPostBookmarks.userId, userId), eq(communityPosts.status, "published"), eq(communityPosts.moderationStatus, "approved"),
      isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, now)),
      ...(isPrivacyDeletionWorkflowEnabled() ? [notExists(
        db.select({ id: privacyDeletionOperations.id }).from(privacyDeletionOperations).where(and(
          eq(privacyDeletionOperations.targetUserId, communityPosts.authorId),
          sql`${privacyDeletionOperations.status} IN ('processing', 'blocked')`,
        )),
      )] : [])))
    .orderBy(desc(communityPostBookmarks.createdAt)).limit(PAGE_SIZE);
  const interactions = await loadInteractionData(db, rows.map((row) => row.id), userId);
  return rows.map((row) => toPublicPost(row, userId, interactions, now));
}
