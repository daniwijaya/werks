import { auth } from "@/auth";
import { requireSameOrigin } from "@/lib/community-request";
import { createPrivacyToken, isSelfServiceDeletionEnabled, PRIVACY_TOKEN_MAX_AGE_SECONDS } from "@/lib/privacy-security";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const intentCookie = "werks-privacy-reauth-intent";
const proofCookie = "werks-privacy-deletion-proof";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!isSelfServiceDeletionEnabled()) return NextResponse.json({ error: "Self-service deletion is not enabled yet." }, { status: 503 });
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401 });
  const cookieStore = await cookies();
  // A new attempt must never inherit proof from an earlier verification.
  cookieStore.set(proofCookie, "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/privacy/account-deletion", maxAge: 0,
  });
  // Remove the old path-scoped intent cookie if a browser still has one from
  // the earlier flow; otherwise duplicate cookie names can be ambiguous.
  cookieStore.set(intentCookie, "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/privacy/account-deletion", maxAge: 0,
  });
  cookieStore.set(intentCookie, createPrivacyToken("reauth-intent", userId), {
    // The OAuth callback is a top-level navigation to /api/auth/callback/google.
    // Root path + Lax are required for the browser to return this one-time intent.
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: PRIVACY_TOKEN_MAX_AGE_SECONDS,
  });
  return NextResponse.json({ ready: true }, { headers: { "Cache-Control": "no-store" } });
}
