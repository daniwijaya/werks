import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityModerationEvents, communityPostReports } from "@/db/schema";
import { isCommunityAdmin, removeCommunityPost, restoreCommunityPostForReassessment } from "@/lib/community-publication";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const statuses = ["new", "in_review", "resolved", "dismissed"] as const;
const priorities = ["low", "normal", "high", "urgent"] as const;
const actions = ["update", "remove_post", "restore_post"] as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejected = requireSameOrigin(request);
  if (rejected) return rejected;
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: unknown;
  try { body = await readJsonBody(request, 4_000); } catch { return NextResponse.json({ error: "Invalid moderation request." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid moderation request." }, { status: 400 });
  const value = body as Record<string, unknown>;
  const action = value.action;
  if (!actions.includes(action as typeof actions[number])) return NextResponse.json({ error: "Choose a valid moderation action." }, { status: 400 });
  if (value.note !== undefined && (typeof value.note !== "string" || value.note.length > 1000)) return NextResponse.json({ error: "Notes must be 1,000 characters or fewer." }, { status: 400 });
  if (action === "update" && (!statuses.includes(value.status as typeof statuses[number]) || !priorities.includes(value.priority as typeof priorities[number]))) return NextResponse.json({ error: "Choose a valid status and priority." }, { status: 400 });
  const { id } = await params;
  const { db } = getDatabase();
  const [current] = await db.select().from(communityPostReports).where(eq(communityPostReports.id, id)).limit(1);
  if (!current) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  let postActionResult: unknown = null;
  if (action === "remove_post") {
    const result = await removeCommunityPost(current.postId, userId, "admin_removed");
    if (!result) return NextResponse.json({ error: "Post is no longer available." }, { status: 409 });
  }
  if (action === "restore_post") {
    postActionResult = await restoreCommunityPostForReassessment(current.postId, userId);
    if (!postActionResult) return NextResponse.json({ error: "Post cannot be restored." }, { status: 409 });
  }
  const now = new Date();
  const nextStatus = action === "update" ? value.status as typeof statuses[number] : "resolved";
  const resolutionCode = action === "remove_post" ? "post_removed" : action === "restore_post" ? "post_restore_reassessment" : nextStatus === "resolved" || nextStatus === "dismissed" ? nextStatus : null;
  await db.transaction(async (tx) => {
    await tx.update(communityPostReports).set({
      reviewStatus: nextStatus,
      priority: action === "update" ? value.priority as typeof priorities[number] : current.priority,
      assignedAdminUserId: userId,
      resolvedAt: nextStatus === "resolved" || nextStatus === "dismissed" ? now : null,
      resolutionCode,
    }).where(eq(communityPostReports.id, id));
    await tx.insert(communityModerationEvents).values({
      reportId: id, postId: current.postId, actorUserId: userId, actorType: "admin",
      action: action === "update" ? "report_updated" : action === "remove_post" ? "post_removed_from_report" : "post_restore_requested",
      reasonCode: resolutionCode, previousStatus: current.reviewStatus, newStatus: nextStatus,
      note: typeof value.note === "string" ? value.note.trim().slice(0, 1000) || null : null,
      metadata: { previousPriority: current.priority, newPriority: action === "update" ? value.priority : current.priority },
    });
  });
  return NextResponse.json({ updated: true, status: nextStatus, postActionResult }, { headers: { "Cache-Control": "no-store" } });
}
