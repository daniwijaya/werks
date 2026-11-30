import { handlers } from "@/auth";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const GET = isAuthenticationConfigured
  ? handlers.GET
  : async () => NextResponse.json(null, { headers: { "Cache-Control": "no-store" } });
export const POST = isAuthenticationConfigured
  ? handlers.POST
  : async () => NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
