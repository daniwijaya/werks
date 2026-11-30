import { auth } from "@/auth";
import { COMMUNITY_REPORT_REASONS, createAnonymousReporterToken, getAnonymousReporterHashCandidates, hashAnonymousReporterLockToken, hashAnonymousReporterToken, submitCommunityReport } from "@/lib/community-interactions";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const rejectedOrigin = requireSameOrigin(request);
  if (rejectedOrigin) return rejectedOrigin;
  const userId = (await auth())?.user?.id ?? null;
  let body: unknown;
  try { body = await readJsonBody(request, 2_000); } catch { return NextResponse.json({ error: "Invalid report request." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Choose a report reason." }, { status: 400 });
  const value = body as Record<string, unknown>;
  if (!COMMUNITY_REPORT_REASONS.includes(value.reason as typeof COMMUNITY_REPORT_REASONS[number])) return NextResponse.json({ error: "Choose a report reason." }, { status: 400 });
  if (value.explanation !== undefined && value.explanation !== null && (typeof value.explanation !== "string" || value.explanation.length > 500)) {
    return NextResponse.json({ error: "The explanation must be 500 characters or fewer." }, { status: 400 });
  }
  try {
    const { id } = await params;
    const cookies = request.headers.get("cookie") || "";
    const existingToken = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith("werks_reporter="))?.slice("werks_reporter=".length);
    const anonymousToken = userId ? null : existingToken && /^[A-Za-z0-9_-]{40,60}$/.test(existingToken) ? existingToken : createAnonymousReporterToken();
    const anonymousReporterHash = anonymousToken ? hashAnonymousReporterToken(anonymousToken) : null;
    const anonymousReporterHashCandidates = anonymousToken ? getAnonymousReporterHashCandidates(anonymousToken) : [];
    const anonymousReporterLockHash = anonymousToken ? hashAnonymousReporterLockToken(anonymousToken) : null;
    const result = await submitCommunityReport({ postId: id, reporterUserId: userId, anonymousReporterHash, anonymousReporterHashCandidates, anonymousReporterLockHash, reason: value.reason as typeof COMMUNITY_REPORT_REASONS[number], explanation: typeof value.explanation === "string" ? value.explanation.trim().slice(0, 500) || null : null });
    if ("error" in result && result.error === "unavailable") return NextResponse.json({ error: "This post is no longer available to report." }, { status: 404 });
    if ("error" in result && result.error === "duplicate") return NextResponse.json({ error: "You have already reported this post." }, { status: 409 });
    if ("error" in result && result.error === "rate_limited") return NextResponse.json({ error: "You have reached the report limit. Please try again later." }, { status: 429 });
    if ("error" in result) return NextResponse.json({ error: "Could not submit this report." }, { status: 400 });
    const response = NextResponse.json({ reportId: result.reportId, reference: result.publicReference, message: "Your report has been received. Thanks for helping us keep WERKS safe for everyone." }, { status: 201, headers: { "Cache-Control": "no-store" } });
    if (anonymousToken) response.cookies.set("werks_reporter", anonymousToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
    return response;
  } catch {
    return NextResponse.json({ error: "We couldn’t submit this report right now. Please try again later." }, { status: 503 });
  }
}
