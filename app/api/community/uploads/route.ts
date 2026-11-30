import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { communityUploads } from "@/db/schema";
import { createPrivateImageUpload, getCommunityStorage } from "@/lib/community-storage";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { COMMUNITY_IMAGE_ATTACHMENTS_ENABLED } from "@/lib/community-features";
import { lockAndAssertCommunityAccountActive } from "@/lib/community-account-access";

export const runtime = "nodejs";
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  if (!COMMUNITY_IMAGE_ATTACHMENTS_ENABLED) return NextResponse.json({ error: "Image attachments are disabled." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const session = await auth();
  const ownerUserId = session?.user?.id;
  if (!ownerUserId) return NextResponse.json({ error: "Sign in to attach an image." }, { status: 401 });
  if (!getCommunityStorage()) return NextResponse.json({ error: "Private image storage is not configured yet. Your local image draft is preserved." }, { status: 503 });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 4096) return NextResponse.json({ error: "Upload request is too large." }, { status: 413 });
  let body: { contentType?: unknown; size?: unknown };
  try { body = await readJsonBody(request, 4096) as typeof body; }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Upload request is too large." : "Invalid upload request." }, { status: error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400 }); }
  if (typeof body.contentType !== "string" || !allowedTypes.has(body.contentType) || typeof body.size !== "number" || !Number.isInteger(body.size) || body.size < 1 || body.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "Choose one JPEG, PNG, or WebP image up to 5 MB." }, { status: 400 });
  }

  const id = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  const { db } = getDatabase();
  try {
    await db.transaction(async (tx) => {
      await lockAndAssertCommunityAccountActive(tx, ownerUserId);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-upload:${ownerUserId}`}, 0))`);
      const [usage] = await tx.select({ value: count() }).from(communityUploads).where(and(eq(communityUploads.ownerUserId, ownerUserId), gte(communityUploads.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000))));
      if ((usage?.value ?? 0) >= 10) throw new Error("UPLOAD_RATE_LIMIT");
      await tx.insert(communityUploads).values({ id, ownerUserId, objectKey: `pending/${id}`, declaredContentType: body.contentType as string, expectedSize: body.size as number, expiresAt });
    });
    const presigned = await createPrivateImageUpload(body.contentType, body.size, id);
    const saved = await db.transaction(async (tx) => {
      await lockAndAssertCommunityAccountActive(tx, ownerUserId);
      return tx.update(communityUploads).set({ objectKey: presigned.key })
        .where(and(eq(communityUploads.id, id), eq(communityUploads.ownerUserId, ownerUserId))).returning({ id: communityUploads.id });
    });
    if (!saved.length) throw new Error("UPLOAD_OWNER_UNAVAILABLE");
    return NextResponse.json({ uploadId: id, url: presigned.url, fields: presigned.fields }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "UPLOAD_RATE_LIMIT") return NextResponse.json({ error: "Upload limit reached. Try again later." }, { status: 429 });
    return NextResponse.json({ error: "Could not prepare a private image upload." }, { status: 503 });
  }
}
