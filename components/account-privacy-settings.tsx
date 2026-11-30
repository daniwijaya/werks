"use client";

import { signIn, signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { clearLocalDraftImage } from "@/lib/community-draft-storage";
import { googleReauthAuthorizationParams } from "@/lib/privacy-reauth";

const DRAFT_KEY = "werks-community-post-draft-v2";

export function AccountPrivacySettings({ userId, selfServiceEnabled, isAdmin }: { userId: string; selfServiceEnabled: boolean; isAdmin: boolean }) {
  const [verified, setVerified] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reauth") !== "complete") return;
    void fetch("/api/privacy/account-deletion/reauth-complete", { method: "POST", cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as { error?: string };
        if (!response.ok) throw new Error(data.error || "Google verification could not be confirmed.");
        setVerified(true);
        setMessage("Google identity verified. Confirm below to continue.");
        window.history.replaceState({}, "", "/account/settings");
      }).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Google verification could not be confirmed."));
  }, []);

  async function startVerification() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/privacy/account-deletion/reauth-intent", { method: "POST", cache: "no-store" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not start Google verification.");
      await signIn("google", { redirectTo: "/account/settings?reauth=complete" }, googleReauthAuthorizationParams());
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not start Google verification."); setBusy(false); }
  }

  async function deleteAccount() {
    if (!confirmation) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/privacy/account-deletion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }) });
      const result = await response.json() as { error?: string; reference?: string };
      if (!response.ok) throw new Error(result.error || "Account deletion could not be completed.");
      try {
        const raw = sessionStorage.getItem(DRAFT_KEY);
        if (raw && (JSON.parse(raw) as { ownerId?: string }).ownerId === userId) sessionStorage.removeItem(DRAFT_KEY);
        await clearLocalDraftImage(userId);
      } catch { /* browser-local draft cleanup is best-effort and does not contain server account data */ }
      setMessage(`Your account has been deleted. Reference: ${result.reference || "recorded"}. Signing out…`);
      await signOut({ redirectTo: "/?account-deleted=1" });
    } catch (error) { setMessage(error instanceof Error ? error.message : "Account deletion could not be completed."); setBusy(false); }
  }

  return <div className="account-privacy-settings">
    <section className="privacy-setting-card">
      <p className="eyebrow">PRIVACY REQUESTS</p><h2>Need a copy, correction, or help?</h2>
      <p>WERKS handles access, export, correction, deletion questions, and privacy complaints through a verified manual process. Email us from an address you control; please do not include passwords, identity documents, or OAuth tokens.</p>
      <a className="button-secondary" href="mailto:werks.indonesia@gmail.com?subject=WERKS%20privacy%20request">Email a privacy request</a>
      <p className="privacy-settings-note">If you cannot sign in, this email channel remains available. The response process and timing may require verification.</p>
    </section>
    <section className="privacy-setting-card privacy-delete-card" aria-labelledby="delete-account-heading">
      <p className="eyebrow">ACCOUNT</p><h2 id="delete-account-heading">Leaving WERKS?</h2>
      <p>Deleting your account is permanent. Please make sure you&apos;re ready before saying goodbye.</p>
      <ul>
        <li>Your profile, Google sign-in association, active sessions, drafts, saved posts, appreciations, and posts will be removed from the active WERKS database.</li>
        <li>Minimal, de-identified privacy-request and moderation decision records may remain for the provisional periods under review.</li>
        <li>Provider backups and browser copies on other devices may persist until their own retention or deletion process removes them.</li>
        <li>WERKS will attempt to revoke the Google token issued to this app before completing deletion. If that cannot be done safely, deletion will stop and show a retry/contact message.</li>
      </ul>
      {isAdmin ? <><p className="privacy-settings-note">Self-service account deletion is currently unavailable. To request account deletion, contact WERKS through the privacy request channel. Administrator accounts require independent review and cannot be deleted through this account page.</p><a className="button-primary" href="mailto:werks.indonesia@gmail.com?subject=WERKS%20account%20deletion%20request">Request account deletion</a></> : !selfServiceEnabled ? <><p className="privacy-settings-note">Self-service account deletion is currently unavailable. You can request deletion by email; WERKS may verify your identity and review account-related data before taking action.</p><a className="button-primary" href="mailto:werks.indonesia@gmail.com?subject=WERKS%20account%20deletion%20request">Request account deletion</a></> : !verified ? <button className="button-primary" type="button" onClick={() => void startVerification()} disabled={busy}>{busy ? "Opening Google…" : "Verify with Google"}</button> : <>
        <label className="privacy-delete-confirm"><input type="checkbox" checked={confirmation} onChange={(event) => setConfirmation(event.target.checked)} />I understand the consequences and want to permanently delete my WERKS account.</label>
        <div className="privacy-delete-actions"><button className="button-primary danger-button" type="button" onClick={() => void deleteAccount()} disabled={!confirmation || busy}>{busy ? "Deleting…" : "Delete my account"}</button><button className="button-secondary" type="button" onClick={() => { setVerified(false); setConfirmation(false); setMessage("Deletion cancelled."); }}>Cancel</button></div>
      </>}
      {message && <p className="privacy-settings-message" role="status">{message}</p>}
    </section>
  </div>;
}
