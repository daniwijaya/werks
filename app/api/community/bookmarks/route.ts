import { auth } from "@/auth";
import { getSavedCommunityPosts } from "@/lib/community-posts";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to view Saved Posts." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    return NextResponse.json({ posts: await getSavedCommunityPosts(userId) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Saved Posts are temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
