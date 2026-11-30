import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityModerationEvents, communityPostReports, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-publication";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { db } = getDatabase();
  const events = await db.select({
    id: communityModerationEvents.id, action: communityModerationEvents.action, actorType: communityModerationEvents.actorType,
    actorName: users.name, reasonCode: communityModerationEvents.reasonCode,
    previousStatus: communityModerationEvents.previousStatus, newStatus: communityModerationEvents.newStatus,
    note: communityModerationEvents.note, createdAt: communityModerationEvents.createdAt,
    reference: communityPostReports.publicReference, postId: communityModerationEvents.postId,
  }).from(communityModerationEvents).leftJoin(users, eq(communityModerationEvents.actorUserId, users.id))
    .leftJoin(communityPostReports, eq(communityModerationEvents.reportId, communityPostReports.id))
    .orderBy(desc(communityModerationEvents.createdAt)).limit(100);
  return NextResponse.json({ events }, { headers: { "Cache-Control": "no-store" } });
}
