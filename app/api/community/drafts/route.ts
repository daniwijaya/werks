import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityPostAttachments, communityPosts, communityUploads } from "@/db/schema";
import { parseCommunityPostInput } from "@/lib/community-input";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { and, count, desc, eq, gt, or, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { lockAndAssertCommunityAccountActive } from "@/lib/community-account-access";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to view your drafts." }, { status: 401 });
  try {
    const { db } = getDatabase();
    const rows = await db.select({ id: communityPosts.id, text: communityPosts.content, url: communityPosts.externalUrl, linkText: communityPosts.externalLinkText, category: communityPosts.category, updatedAt: communityPosts.updatedAt })
      .from(communityPosts).where(and(eq(communityPosts.authorId, userId), sql`${communityPosts.status} IN ('draft', 'revision_required')`, isNull(communityPosts.deletedAt), or(isNull(communityPosts.expiresAt), gt(communityPosts.expiresAt, new Date())))).orderBy(desc(communityPosts.updatedAt)).limit(10);
    return NextResponse.json({ drafts: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load private drafts." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to save a private draft." }, { status: 401 });
  if (Number(request.headers.get("content-length") || 0) > 12_000) return NextResponse.json({ error: "Draft request is too large." }, { status: 413 });
  let raw: unknown;
  try { raw = await readJsonBody(request, 12_000); }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Draft request is too large." : "Invalid draft request." }, { status: error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400 }); }
  const input = parseCommunityPostInput(raw);
  if (!input) return NextResponse.json({ error: "Add valid post content before saving." }, { status: 400 });

  const { db } = getDatabase();
  const now = new Date();
  try {
    const postId = await db.transaction(async (tx) => {
      await lockAndAssertCommunityAccountActive(tx, userId);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-post:${userId}`}, 0))`);
      const [usage] = await tx.select({ value: count() }).from(communityPosts).where(and(eq(communityPosts.authorId, userId), gt(communityPosts.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000))));
      if ((usage?.value ?? 0) >= 10) throw new Error("POST_RATE_LIMIT");
      if (input.uploadId) {
        const [upload] = await tx.select().from(communityUploads).where(and(eq(communityUploads.id, input.uploadId), eq(communityUploads.ownerUserId, userId), eq(communityUploads.status, "validated"), gt(communityUploads.expiresAt, now))).limit(1);
        if (!upload?.processedObjectKey || !upload.processedContentType || !upload.processedSize) throw new Error("UPLOAD_NOT_READY");
        const [post] = await tx.insert(communityPosts).values({ authorId: userId, content: input.content, externalUrl: input.externalUrl, externalLinkText: input.externalLinkText, category: input.category, status: "draft", moderationStatus: "unreviewed", expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) }).returning({ id: communityPosts.id });
        await tx.insert(communityPostAttachments).values({ postId: post.id, objectKey: upload.processedObjectKey, contentType: upload.processedContentType, byteSize: upload.processedSize, width: upload.width, height: upload.height, visibility: "quarantined" });
        await tx.update(communityUploads).set({ status: "attached" }).where(eq(communityUploads.id, upload.id));
        return post.id;
      }
      const [post] = await tx.insert(communityPosts).values({ authorId: userId, content: input.content, externalUrl: input.externalUrl, externalLinkText: input.externalLinkText, category: input.category, status: "draft", moderationStatus: "unreviewed", expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) }).returning({ id: communityPosts.id });
      return post.id;
    });
    return NextResponse.json({ id: postId, status: "draft", message: "Saved privately. The post is not public." }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "POST_RATE_LIMIT") return NextResponse.json({ error: "Draft limit reached. Try again tomorrow." }, { status: 429 });
    if (error instanceof Error && error.message === "UPLOAD_NOT_READY") return NextResponse.json({ error: "The image is not verified or has expired." }, { status: 400 });
    return NextResponse.json({ error: "Could not save the private draft." }, { status: 503 });
  }
}
