"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const reasonCopy: Record<string, string> = {
  repeated_violation: "repeated community guideline violations",
  serious_violation: "a serious community guideline concern",
  recruitment_fraud: "a recruitment fraud concern",
  phishing: "a phishing concern",
  other_confirmed_violation: "a community guideline concern",
};

export function CommunityAccountWarning() {
  const [warning, setWarning] = useState<{ id: string; reasonCode: string | null; createdAt: string } | null>(null);
  const [acknowledging, setAcknowledging] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/community/account-notice", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return null;
      return await response.json() as { warning: { id: string; reasonCode: string | null; createdAt: string } | null };
    }).then((result) => { if (!cancelled) setWarning(result?.warning ?? null); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!warning) return null;
  const reason = warning.reasonCode ? reasonCopy[warning.reasonCode] : null;
  async function acknowledge() {
    const warningId = warning?.id;
    if (!warningId) return;
    setAcknowledging(true); setError("");
    try {
      const response = await fetch("/api/community/account-notice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ warningId }) });
      if (!response.ok) throw new Error("Could not acknowledge this notice. Please try again.");
      setWarning(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not acknowledge this notice."); }
    finally { setAcknowledging(false); }
  }
  return <aside className="account-warning-notice" role="status"><strong>Account warning</strong><span>{reason ? `Your account received a warning concerning ${reason}.` : "Your account received a community moderation warning."} Your account remains available. Please review the <Link href="/community-guidelines">Community Guidelines</Link>. Questions? <a href="mailto:werks.indonesia@gmail.com?subject=WERKS%20account%20warning">Contact WERKS</a>.{error && <span role="alert"> {error}</span>}</span><button type="button" disabled={acknowledging} onClick={() => void acknowledge()}>{acknowledging ? "Saving…" : "Acknowledge"}</button></aside>;
}
