import { auth } from "@/auth";
import { getPublishedCommunityPosts } from "@/lib/community-posts";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";
import { NextResponse } from "next/server";
import { parseCommunityPostInput } from "@/lib/community-input";
import { requireSameOrigin, readJsonBody } from "@/lib/community-request";
import { processCommunitySubmission } from "@/lib/community-publication";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const cursor = new URL(request.url).searchParams.get("cursor");
    const viewerId = isAuthenticationConfigured ? (await auth())?.user?.id : undefined;
    const result = await getPublishedCommunityPosts({ cursor, viewerUserId: viewerId });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Posts are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to share an opportunity." }, { status: 401 });
  if (Number(request.headers.get("content-length") || 0) > 12_000) return NextResponse.json({ error: "Post is too large." }, { status: 413 });
  let raw: unknown;
  try { raw = await readJsonBody(request, 12_000); }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Post is too large." : "Invalid post request." }, { status: error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400 }); }
  const input = parseCommunityPostInput(raw);
  if (!input) return NextResponse.json({ error: "Add valid post content before sharing." }, { status: 400 });
  if (input.uploadId) return NextResponse.json({ error: "Image posts are temporarily unavailable. Remove the image to share text or a link." }, { status: 503 });
  try {
    const result = await processCommunitySubmission(userId, input);
    return NextResponse.json({ postId: result.postId, outcome: result.outcome, message: result.message, duplicate: result.duplicate ?? false }, { status: result.duplicate ? 409 : result.outcome === "pending" ? 202 : 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "POST_RATE_LIMIT_DAILY") return NextResponse.json({ error: "You have reached the daily sharing limit. Try again tomorrow." }, { status: 429 });
    if (error instanceof Error && error.message === "POST_RATE_LIMIT_SHORT") return NextResponse.json({ error: "Please wait a few minutes before sharing another opportunity." }, { status: 429 });
    if (error instanceof Error && error.message === "IMAGE_PUBLICATION_DISABLED") return NextResponse.json({ error: "Image posts are temporarily unavailable. Remove the image to share text or a link." }, { status: 503 });
    return NextResponse.json({ error: "Could not submit the post. Your local copy is preserved." }, { status: 503 });
  }
}
