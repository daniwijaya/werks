"use client";

import { signIn } from "next-auth/react";

export function CommunitySignInButton({ enabled, callbackUrl = "/saved" }: { enabled: boolean; callbackUrl?: string }) {
  return <button className="button-secondary" type="button" disabled={!enabled} onClick={() => enabled && void signIn("google", { callbackUrl })}>
    {enabled ? "Sign in with Google" : "Sign-in is not configured"}
  </button>;
}
