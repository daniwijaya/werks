import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityModerationEvents, communityPostReports, communityPosts, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-publication";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const priority = url.searchParams.get("priority");
  const query = url.searchParams.get("q")?.trim().slice(0, 100);
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 30));
  const offset = Math.max(0, Math.min(100_000, Number(url.searchParams.get("offset")) || 0));
  const filters = [];
  if (["new", "in_review", "resolved", "dismissed"].includes(status || "")) filters.push(eq(communityPostReports.reviewStatus, status as "new" | "in_review" | "resolved" | "dismissed"));
  if (["low", "normal", "high", "urgent"].includes(priority || "")) filters.push(eq(communityPostReports.priority, priority as "low" | "normal" | "high" | "urgent"));
  if (query) filters.push(or(ilike(communityPostReports.publicReference, `%${query}%`), ilike(communityPostReports.reason, `%${query}%`), ilike(communityPosts.content, `%${query}%`))!);
  const { db } = getDatabase();
  const rows = await db.select({
    id: communityPostReports.id, reference: communityPostReports.publicReference, reason: communityPostReports.reason,
    explanation: communityPostReports.explanation, automatedStatus: communityPostReports.status, decision: communityPostReports.decision,
    decisionMetadata: communityPostReports.decisionMetadata, reviewStatus: communityPostReports.reviewStatus,
    severity: communityPostReports.severity, priority: communityPostReports.priority, createdAt: communityPostReports.createdAt,
    resolvedAt: communityPostReports.resolvedAt, resolutionCode: communityPostReports.resolutionCode,
    postId: communityPosts.id, postContent: communityPosts.content, postUrl: communityPosts.externalUrl,
    postCategory: communityPosts.category, postStatus: communityPosts.status, authorName: users.name,
    postModerationStatus: communityPosts.moderationStatus, postModerationMetadata: communityPosts.moderationMetadata, postModeratedAt: communityPosts.moderatedAt,
  }).from(communityPostReports).innerJoin(communityPosts, eq(communityPostReports.postId, communityPosts.id))
    .innerJoin(users, eq(communityPosts.authorId, users.id)).where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(communityPostReports.createdAt)).limit(limit).offset(offset);
  const [statusCounts, priorityCounts] = await Promise.all([
    db.select({ key: communityPostReports.reviewStatus, value: count() }).from(communityPostReports).groupBy(communityPostReports.reviewStatus),
    db.select({ value: count() }).from(communityPostReports).where(and(inArray(communityPostReports.reviewStatus, ["new", "in_review"]), inArray(communityPostReports.priority, ["high", "urgent"]))),
  ]);
  const events = rows.length ? await db.select({ reportId: communityModerationEvents.reportId, action: communityModerationEvents.action, actorType: communityModerationEvents.actorType, actorName: users.name, reasonCode: communityModerationEvents.reasonCode, previousStatus: communityModerationEvents.previousStatus, newStatus: communityModerationEvents.newStatus, note: communityModerationEvents.note, createdAt: communityModerationEvents.createdAt })
    .from(communityModerationEvents).leftJoin(users, eq(communityModerationEvents.actorUserId, users.id))
    .where(inArray(communityModerationEvents.reportId, rows.map((row) => row.id))).orderBy(desc(communityModerationEvents.createdAt)).limit(250) : [];
  const historyByReport = Object.fromEntries(rows.map((row) => [row.id, events.filter((event) => event.reportId === row.id)]));
  const statusMap = Object.fromEntries(statusCounts.map((item) => [item.key, item.value]));
  return NextResponse.json({ reports: rows, historyByReport, hasMore: rows.length === limit, overview: { new: statusMap.new || 0, inReview: statusMap.in_review || 0, resolved: (statusMap.resolved || 0) + (statusMap.dismissed || 0), urgent: priorityCounts[0]?.value || 0 } }, { headers: { "Cache-Control": "no-store" } });
}
