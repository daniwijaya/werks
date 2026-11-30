import { auth } from "@/auth";
import { setCommunityInteraction } from "@/lib/community-interactions";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in to use post interactions." }, { status: 401 });
  let body: unknown;
  try { body = await readJsonBody(request, 1_000); } catch { return NextResponse.json({ error: "Invalid interaction request." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid interaction request." }, { status: 400 });
  const value = body as Record<string, unknown>;
  if (!(value.kind === "appreciation" || value.kind === "bookmark") || typeof value.enabled !== "boolean") {
    return NextResponse.json({ error: "Invalid interaction request." }, { status: 400 });
  }
  try {
    const { id } = await params;
    const result = await setCommunityInteraction(id, userId, value.kind, value.enabled);
    if (!result) return NextResponse.json({ error: "This post is no longer available." }, { status: 404 });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Post interactions are temporarily unavailable." }, { status: 503 });
  }
}
