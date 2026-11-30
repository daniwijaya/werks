import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityUploads } from "@/db/schema";
import { parseCommunityPostInput } from "@/lib/community-input";
import { processCommunitySubmission, removeCommunityPost } from "@/lib/community-publication";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { removePrivateImage } from "@/lib/community-storage";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to edit your post." }, { status: 401 });
  let raw: unknown;
  try { raw = await readJsonBody(request, 12_000); }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Post is too large." : "Invalid post request." }, { status: error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400 }); }
  const input = parseCommunityPostInput(raw);
  if (!input) return NextResponse.json({ error: "Add valid post content before sharing." }, { status: 400 });
  if (input.uploadId) return NextResponse.json({ error: "Image posts are temporarily unavailable. Remove the image to share text or a link." }, { status: 503 });
  try {
    const { id } = await params;
    const result = await processCommunitySubmission(userId, input, id);
    return NextResponse.json({ postId: result.postId, outcome: result.outcome, message: result.message, duplicate: result.duplicate ?? false }, { status: result.duplicate ? 409 : result.outcome === "pending" ? 202 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "POST_NOT_FOUND") return NextResponse.json({ error: "Post not found or you cannot edit it." }, { status: 404 });
    if (error instanceof Error && error.message === "IMAGE_PUBLICATION_DISABLED") return NextResponse.json({ error: "Image posts are temporarily unavailable. Remove the image to share text or a link." }, { status: 503 });
    return NextResponse.json({ error: "Could not submit the edit. Your local copy is preserved." }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to remove your post." }, { status: 401 });
  const { id } = await params;
  const removed = await removeCommunityPost(id, userId, "author_removed");
  if (!removed) return NextResponse.json({ error: "Post not found or you cannot remove it." }, { status: 404 });
  if (removed.objectKey) {
    try {
      await removePrivateImage(removed.objectKey);
      await getDatabase().db.delete(communityUploads).where(eq(communityUploads.processedObjectKey, removed.objectKey));
    } catch { /* the post is hidden; cleanup can be retried by an operator */ }
  }
  return NextResponse.json({ removed: true }, { headers: { "Cache-Control": "no-store" } });
}
