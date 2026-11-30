import { auth } from "@/auth";
import { requireSameOrigin } from "@/lib/community-request";
import { isSelfServiceDeletionEnabled, verifyPrivacyToken } from "@/lib/privacy-security";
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
  const proof = cookieStore.get(proofCookie)?.value;
  if (!verifyPrivacyToken(proof, "deletion-proof", userId)) {
    return NextResponse.json({ error: "Google did not confirm a recent sign-in. Please try again." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  cookieStore.set(intentCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return NextResponse.json({ verified: true }, { headers: { "Cache-Control": "no-store" } });
}
