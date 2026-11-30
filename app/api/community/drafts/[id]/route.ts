import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityPostAttachments, communityPosts, communityUploads } from "@/db/schema";
import { parseCommunityPostInput } from "@/lib/community-input";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { removePrivateImage } from "@/lib/community-storage";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { lockAndAssertCommunityAccountActive } from "@/lib/community-account-access";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to update this draft." }, { status: 401 });
  let raw: unknown;
  try { raw = await readJsonBody(request, 12_000); } catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Draft request is too large." : "Invalid draft request." }, { status: error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400 }); }
  if (raw && typeof raw === "object" && "removeImage" in raw && typeof (raw as { removeImage?: unknown }).removeImage !== "boolean") return NextResponse.json({ error: "Invalid image operation." }, { status: 400 });
  const input = parseCommunityPostInput(raw);
  if (!input) return NextResponse.json({ error: "Add valid post content before saving." }, { status: 400 });
  const { id } = await params;
  const { db } = getDatabase();
  let oldKey: string | null = null;
  try {
    await db.transaction(async (tx) => {
      await lockAndAssertCommunityAccountActive(tx, userId);
      const now = new Date();
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-post:${userId}`}, 0))`);
      const [usage] = await tx.select({ value: count() }).from(communityPosts).where(and(eq(communityPosts.authorId, userId), gt(communityPosts.updatedAt, new Date(now.getTime() - 24 * 60 * 60 * 1000))));
      if ((usage?.value ?? 0) >= 30) throw new Error("DRAFT_UPDATE_RATE_LIMIT");
      const [post] = await tx.select({ id: communityPosts.id }).from(communityPosts).where(and(eq(communityPosts.id, id), eq(communityPosts.authorId, userId), sql`${communityPosts.status} IN ('draft', 'revision_required')`, isNull(communityPosts.deletedAt))).limit(1);
      if (!post) throw new Error("DRAFT_NOT_FOUND");
      const [attachment] = await tx.select().from(communityPostAttachments).where(eq(communityPostAttachments.postId, id)).limit(1);
      if (input.uploadId) {
        const [upload] = await tx.select().from(communityUploads).where(and(eq(communityUploads.id, input.uploadId), eq(communityUploads.ownerUserId, userId), eq(communityUploads.status, "validated"), gt(communityUploads.expiresAt, new Date()))).limit(1);
        if (!upload?.processedObjectKey || !upload.processedContentType || !upload.processedSize) throw new Error("UPLOAD_NOT_READY");
        if (attachment) {
          oldKey = attachment.objectKey;
          await tx.delete(communityPostAttachments).where(eq(communityPostAttachments.id, attachment.id));
        }
        await tx.insert(communityPostAttachments).values({ postId: id, objectKey: upload.processedObjectKey, contentType: upload.processedContentType, byteSize: upload.processedSize, width: upload.width, height: upload.height, visibility: "quarantined" });
        await tx.update(communityUploads).set({ status: "attached" }).where(eq(communityUploads.id, upload.id));
      } else if ((raw as { removeImage?: boolean }).removeImage && attachment) {
        oldKey = attachment.objectKey;
        await tx.delete(communityPostAttachments).where(eq(communityPostAttachments.id, attachment.id));
      }
      await tx.update(communityPosts).set({ content: input.content, externalUrl: input.externalUrl, externalLinkText: input.externalLinkText, category: input.category, updatedAt: now }).where(eq(communityPosts.id, id));
    });
    if (oldKey) {
      try {
        await removePrivateImage(oldKey);
        await db.delete(communityUploads).where(eq(communityUploads.processedObjectKey, oldKey));
      } catch {
        await db.update(communityUploads).set({ status: "expired", expiresAt: new Date() }).where(eq(communityUploads.processedObjectKey, oldKey));
      }
    }
    return NextResponse.json({ id, status: "draft", message: "Saved privately. The post is not public." }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "DRAFT_NOT_FOUND") return NextResponse.json({ error: "Draft not found." }, { status: 404 });
    if (error instanceof Error && error.message === "DRAFT_UPDATE_RATE_LIMIT") return NextResponse.json({ error: "Draft update limit reached. Try again later." }, { status: 429 });
    if (error instanceof Error && error.message === "UPLOAD_NOT_READY") return NextResponse.json({ error: "The image is not verified or has expired." }, { status: 400 });
    return NextResponse.json({ error: "Could not update the private draft." }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to delete this draft." }, { status: 401 });
  const { id } = await params;
  const { db } = getDatabase();
  const deleted = await db.transaction(async (tx) => {
    await lockAndAssertCommunityAccountActive(tx, userId);
    const [attachment] = await tx.select({ objectKey: communityPostAttachments.objectKey }).from(communityPostAttachments).where(eq(communityPostAttachments.postId, id)).limit(1);
    const [post] = await tx.delete(communityPosts).where(and(eq(communityPosts.id, id), eq(communityPosts.authorId, userId), sql`${communityPosts.status} IN ('draft', 'revision_required')`, isNull(communityPosts.deletedAt))).returning({ id: communityPosts.id });
    return post ? { attachmentKey: attachment?.objectKey ?? null } : null;
  });
  if (!deleted) return NextResponse.json({ error: "Draft not found." }, { status: 404 });
  if (deleted.attachmentKey) {
    try {
      await removePrivateImage(deleted.attachmentKey);
      await db.delete(communityUploads).where(eq(communityUploads.processedObjectKey, deleted.attachmentKey));
    } catch {
      await db.update(communityUploads).set({ status: "expired", expiresAt: new Date() }).where(eq(communityUploads.processedObjectKey, deleted.attachmentKey));
    }
  }
  return NextResponse.json({ deleted: true });
}
