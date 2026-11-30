"use client";

import { ChevronDown, LogIn } from "lucide-react";
import { signIn, signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { useRef, useState } from "react";
import { useDismissableDetails } from "@/components/use-dismissable-details";

export function AccountControl({ enabled, className = "" }: { enabled: boolean; className?: string }) {
  const { data: session, status } = useSession();
  const [notice, setNotice] = useState("");
  const accountMenuRef = useRef<HTMLDetailsElement>(null);
  useDismissableDetails(accountMenuRef);
  const user = session?.user;

  async function startSignIn() {
    if (!enabled) {
      setNotice("Google sign-in is not configured yet. Your draft is preserved in this tab.");
      return;
    }
    await signIn("google", { redirectTo: typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}` });
  }

  if (status === "authenticated" && user) {
    const accountName = user.name || "WERKS member";
    return <details ref={accountMenuRef} className={`site-account-control ${className}`}>
      <summary aria-label="Open account menu">
        <span className="site-account-name">Hi, {accountName}</span>
        <ChevronDown className="site-account-chevron" size={14} aria-hidden="true" />
      </summary>
      <div className="site-account-menu">
        <span className="site-account-menu-name">{accountName}</span>
        <Link href="/account/settings">Account settings</Link>
        <button type="button" onClick={() => signOut({ redirectTo: "/" })}>Sign out</button>
      </div>
    </details>;
  }

  return <div className={`site-auth-control ${className}`}>
    <button className="site-auth-button" type="button" onClick={startSignIn} aria-disabled={!enabled} title={!enabled ? "Google sign-in needs server configuration" : undefined}>
      <LogIn size={16} aria-hidden="true" />
      <span>{status === "loading" ? "…" : "Sign in"}</span>
    </button>
    {notice && <span className="site-auth-notice" role="status">{notice}</span>}
  </div>;
}
