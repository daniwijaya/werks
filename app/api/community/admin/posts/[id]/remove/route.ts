import { auth } from "@/auth";
import { communityUploads } from "@/db/schema";
import { getDatabase } from "@/db/client";
import { removeCommunityPost, isCommunityAdmin } from "@/lib/community-publication";
import { requireSameOrigin } from "@/lib/community-request";
import { removePrivateImage } from "@/lib/community-storage";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { id } = await params;
  const removed = await removeCommunityPost(id, userId, "admin_removed");
  if (!removed) return NextResponse.json({ error: "Post not found." }, { status: 404 });
  if (removed.objectKey) {
    try {
      await removePrivateImage(removed.objectKey);
      await getDatabase().db.delete(communityUploads).where(eq(communityUploads.processedObjectKey, removed.objectKey));
    } catch { /* the post is already hidden; image cleanup can be retried by an operator */ }
  }
  return NextResponse.json({ removed: true }, { headers: { "Cache-Control": "no-store" } });
}
