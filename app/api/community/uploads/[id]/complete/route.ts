import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityUploads } from "@/db/schema";
import { normalizeCommunityImage } from "@/lib/community-image-validation";
import { privateImageObjectKey, readPrivateImage, removePrivateImage, writePrivateImage } from "@/lib/community-storage";
import { and, eq, gt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireSameOrigin } from "@/lib/community-request";
import { COMMUNITY_IMAGE_ATTACHMENTS_ENABLED } from "@/lib/community-features";
import { lockAndAssertCommunityAccountActive } from "@/lib/community-account-access";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(_request);
  if (rejectedOrigin) return rejectedOrigin;
  if (!COMMUNITY_IMAGE_ATTACHMENTS_ENABLED) return NextResponse.json({ error: "Image attachments are disabled." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const ownerUserId = (await auth())?.user?.id;
  if (!ownerUserId) return NextResponse.json({ error: "Sign in to verify the image upload." }, { status: 401 });
  const { id } = await params;
  const { db } = getDatabase();
  const [upload] = await db.transaction(async (tx) => {
    await lockAndAssertCommunityAccountActive(tx, ownerUserId);
    return tx.select().from(communityUploads).where(and(eq(communityUploads.id, id), eq(communityUploads.ownerUserId, ownerUserId), eq(communityUploads.status, "pending"), gt(communityUploads.expiresAt, new Date()))).limit(1);
  });
  if (!upload) return NextResponse.json({ error: "Upload was not found or has expired." }, { status: 404 });

  let normalizedKey: string | undefined;
  try {
    const input = await readPrivateImage(upload.objectKey);
    if (input.length !== upload.expectedSize) throw new Error("Uploaded file size does not match the request.");
    const result = await normalizeCommunityImage(input, upload.declaredContentType);
    normalizedKey = privateImageObjectKey();
    await writePrivateImage(normalizedKey, result.data, result.contentType);
    const [updated] = await db.transaction(async (tx) => {
      await lockAndAssertCommunityAccountActive(tx, ownerUserId);
      return tx.update(communityUploads).set({ processedObjectKey: normalizedKey, processedContentType: result.contentType, processedSize: result.data.length, width: result.width, height: result.height, status: "validated" }).where(and(eq(communityUploads.id, id), eq(communityUploads.ownerUserId, ownerUserId), eq(communityUploads.status, "pending"))).returning({ id: communityUploads.id });
    });
    if (!updated) {
      await removePrivateImage(normalizedKey);
      return NextResponse.json({ error: "Upload has already been processed." }, { status: 409 });
    }
    await removePrivateImage(upload.objectKey);
    return NextResponse.json({ uploadId: id, width: result.width, height: result.height }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    if (normalizedKey) await removePrivateImage(normalizedKey).catch(() => undefined);
    return NextResponse.json({ error: "The image could not be verified. Choose a valid JPEG, PNG, or WebP under 5 MB." }, { status: 400 });
  }
}
