import { auth } from "@/auth";
import { isCommunityAdmin, restoreCommunityPostForReassessment } from "@/lib/community-publication";
import { requireSameOrigin } from "@/lib/community-request";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const { id } = await params;
    const result = await restoreCommunityPostForReassessment(id, userId);
    if (!result) return NextResponse.json({ error: "Removed post not found." }, { status: 404 });
    return NextResponse.json({ outcome: result.outcome, message: result.message }, { status: result.outcome === "pending" ? 202 : 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The post could not be safely reassessed." }, { status: 503 });
  }
}
