import { requireSameOrigin } from "@/lib/community-request";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  return NextResponse.json({ error: "Reports are queued for moderator review. Automated report retries are unavailable." }, { status: 409, headers: { "Cache-Control": "no-store" } });
}
