"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { resolveLocalDateTimeUpdate, toLocalDateTimeInput } from "@/lib/privacy-request-utils";

type PrivacyRequest = {
  id: string; reference: string; requestType: string; status: string; identityVerificationStatus: string; hasLinkedAccount: boolean;
  receivedAt: string; verifiedAt: string | null; responseDueAt: string | null; resolvedAt: string | null;
  resolutionCode: string | null; resolutionSummary: string | null;
};
type Event = { id: string; requestId: string; action: string; reasonCode: string | null; note: string | null; createdAt: string; actorName: string | null };
type DeletionDryRun = {
  targetUserId: string; executionEnabled: false; executionBlocker: string;
  counts: Record<string, number | Record<string, number>>; notes: string[];
};
const requestTypes = ["access", "export", "correction", "deletion", "complaint", "other"];
const statuses = ["new", "pending_verification", "in_progress", "awaiting_user", "completed", "rejected", "partially_completed"];
const verificationValues = ["pending", "verified", "failed", "not_required"];

export function PrivacyRequestDashboard({ enabled }: { enabled: boolean }) {
  const [requests, setRequests] = useState<PrivacyRequest[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dryRuns, setDryRuns] = useState<Record<string, DeletionDryRun>>({});
  const [busy, setBusy] = useState(false);
  const submissionLock = useRef(false);
  const createIdempotencyKey = useRef<string | null>(null);
  const [requestType, setRequestType] = useState("access");
  const [verification, setVerification] = useState("pending");
  const [responseDueAt, setResponseDueAt] = useState("");
  const [filterStatus, setFilterStatus] = useState("");

  const load = useCallback(async () => {
    setDryRuns({});
    const query = filterStatus ? `?status=${encodeURIComponent(filterStatus)}` : "";
    const response = await fetch(`/api/privacy/requests${query}`, { cache: "no-store" });
    const data = await response.json() as { requests?: PrivacyRequest[]; history?: Event[]; error?: string };
    if (!response.ok) throw new Error(data.error || "Privacy requests could not be loaded.");
    setRequests(data.requests || []); setEvents(data.history || []);
  }, [filterStatus]);

  useEffect(() => { if (enabled) void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load privacy requests.")); }, [enabled, load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current) return;
    submissionLock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const idempotencyKey = createIdempotencyKey.current ??= crypto.randomUUID();
      const response = await fetch("/api/privacy/requests", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify({ requestType, identityVerificationStatus: verification, responseDueAt: responseDueAt ? new Date(responseDueAt).toISOString() : "" }) });
      const result = await response.json() as { error?: string; duplicate?: boolean; reference?: string };
      if (!response.ok) throw new Error(result.error || "Could not log this request.");
      setNotice(result.duplicate ? `This request was already logged. Reference: ${result.reference || "available in the list"}.` : `Request logged. Reference: ${result.reference || "available in the list"}.`);
      await load();
      createIdempotencyKey.current = crypto.randomUUID();
      setResponseDueAt("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not log this request."); }
    finally { submissionLock.current = false; setBusy(false); }
  }

  async function update(item: PrivacyRequest, form: FormData) {
    if (submissionLock.current) return;
    submissionLock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const dueAt = resolveLocalDateTimeUpdate(String(form.get("dueAt") ?? ""), item.responseDueAt);
      const response = await fetch(`/api/privacy/requests/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: form.get("status"), identityVerificationStatus: form.get("verification"), reasonCode: form.get("reason"), resolutionSummary: form.get("summary"), responseDueAt: dueAt }) });
      const result = await response.json() as { error?: string; unchanged?: boolean };
      if (!response.ok) throw new Error(result.error || "Could not update this request.");
      setNotice(result.unchanged ? "No changes to save." : "Request updated.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update this request."); }
    finally { submissionLock.current = false; setBusy(false); }
  }

  async function linkAccount(item: PrivacyRequest, form: FormData) {
    if (submissionLock.current) return;
    submissionLock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/privacy/requests/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link_account", requesterUserId: form.get("requesterUserId") }) });
      const result = await response.json() as { error?: string; unchanged?: boolean };
      if (!response.ok) throw new Error(result.error || "Could not link this account.");
      setNotice(result.unchanged ? "This account is already linked." : "Verified account linked.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not link this account."); }
    finally { submissionLock.current = false; setBusy(false); }
  }

  async function prepareDeletionDryRun(item: PrivacyRequest) {
    if (submissionLock.current) return;
    submissionLock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/privacy/requests/${item.id}/deletion-dry-run`, { cache: "no-store" });
      const result = await response.json() as DeletionDryRun & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not prepare the deletion impact review.");
      setDryRuns((current) => ({ ...current, [item.id]: result }));
      setNotice("Read-only impact review prepared. No data was changed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not prepare the deletion impact review."); }
    finally { submissionLock.current = false; setBusy(false); }
  }

  if (!enabled) return <section className="privacy-setting-card"><h2>Privacy request tracking is not enabled</h2><p>Apply and verify the additive database migration first, then enable PRIVACY_REQUESTS_ENABLED in the local environment.</p></section>;
  return <section className="privacy-request-workspace" aria-label="Privacy request management">
    {error && <p className="moderation-error" role="alert">{error}</p>}
    {notice && <p className="privacy-request-notice" role="status">{notice}</p>}
    <form className="privacy-request-intake" onSubmit={(event) => void create(event)}>
      <h2>Log a request received by email</h2><p>Do not enter email threads, identity documents, credentials, or unnecessary personal information.</p>
      <label>Request type<select value={requestType} onChange={(event) => setRequestType(event.target.value)}>{requestTypes.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
      <label>Identity verification<select value={verification} onChange={(event) => setVerification(event.target.value)}>{verificationValues.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
      <label>Response deadline, if determined<input type="datetime-local" value={responseDueAt} onChange={(event) => setResponseDueAt(event.target.value)} /></label>
      <button className="button-primary" disabled={busy}>{busy ? "Logging…" : "Log request"}</button>
    </form>
    <div className="privacy-request-list-heading"><h2>Requests</h2><label>Status<select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}><option value="">All statuses</option>{statuses.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label></div>
    {!requests.length ? <p className="moderation-empty">No privacy requests match this view.</p> : <div className="privacy-request-list">{requests.map((item) => <article className="privacy-request-card" key={item.id}>
      <header><div><code>{item.reference}</code><span>{item.requestType.replaceAll("_", " ")}</span></div><small>Received {new Date(item.receivedAt).toLocaleString()}</small></header>
      <p>Verification: {item.identityVerificationStatus.replaceAll("_", " ")} · Account linked: {item.hasLinkedAccount ? "yes" : "no"}{item.responseDueAt ? ` · Review by ${new Date(item.responseDueAt).toLocaleString()}` : ""}</p>
      <form onSubmit={(event) => { event.preventDefault(); void update(item, new FormData(event.currentTarget)); }} className="privacy-request-edit">
        <label>Status<select name="status" defaultValue={item.status}>{statuses.filter((value) => item.requestType !== "deletion" || !["completed", "partially_completed"].includes(value) || value === item.status).map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
        <label>Verification<select name="verification" defaultValue={item.identityVerificationStatus}>{verificationValues.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
        <label>Deadline<input name="dueAt" type="datetime-local" defaultValue={toLocalDateTimeInput(item.responseDueAt)} /></label>
        <label>Decision reason code<input name="reason" maxLength={80} defaultValue={item.resolutionCode || ""} /></label>
        <label className="privacy-request-summary">Resolution summary<textarea name="summary" maxLength={500} defaultValue={item.resolutionSummary || ""} placeholder="Brief, minimal summary; no unnecessary personal data." /></label>
        <button className="button-secondary" disabled={busy}>{busy ? "Saving…" : "Save update"}</button>
      </form>
      {item.identityVerificationStatus === "verified" && <div className="privacy-request-account-link">
        {item.hasLinkedAccount ? <p>Verified WERKS account is linked.</p> : <form onSubmit={(event) => { event.preventDefault(); void linkAccount(item, new FormData(event.currentTarget)); }}>
          <label>Link verified WERKS account ID<input name="requesterUserId" required maxLength={200} autoComplete="off" /></label>
          <button className="button-secondary" disabled={busy}>{busy ? "Linking…" : "Link account"}</button>
        </form>}
      </div>}
      {item.requestType === "deletion" && <section className="privacy-deletion-review" aria-label="Account deletion review">
        <h3>Account deletion review</h3>
        {!item.hasLinkedAccount || item.identityVerificationStatus !== "verified" ? <p>Complete identity verification and link the verified WERKS account before preparing the dry run.</p> : !["new", "pending_verification", "in_progress", "awaiting_user"].includes(item.status) ? <p>Only an open account deletion request can be reviewed.</p> : <>
          <p>Prepare a read-only inventory of affected records. This does not delete data, revoke OAuth tokens, or contact storage.</p>
          <button type="button" className="button-secondary" onClick={() => void prepareDeletionDryRun(item)} disabled={busy}>{busy ? "Preparing…" : "Prepare read-only dry run"}</button>
        </>}
        {dryRuns[item.id] && <div className="privacy-deletion-dry-run" aria-live="polite">
          <p><strong>Target WERKS user ID:</strong> <code>{dryRuns[item.id].targetUserId}</code></p>
          <p><strong>Deletion execution:</strong> disabled. {dryRuns[item.id].executionBlocker}</p>
          <dl>{Object.entries(dryRuns[item.id].counts).map(([key, value]) => <div key={key}><dt>{key.replaceAll(/([A-Z])/g, " $1")}</dt><dd>{typeof value === "number" ? value : Object.entries(value).map(([status, count]) => `${status}: ${count}`).join(" · ")}</dd></div>)}</dl>
          <ul>{dryRuns[item.id].notes.map((note) => <li key={note}>{note}</li>)}</ul>
          <p>Before any future destructive operation, an administrator must verify the target and impact and explicitly confirm. That operation is not available while recent administrator identity verification is unsupported.</p>
        </div>}
      </section>}
      <details><summary>Request history ({events.filter((event) => event.requestId === item.id).length})</summary>{events.filter((event) => event.requestId === item.id).map((event) => <p key={event.id}>{event.action.replaceAll("_", " ")} · {event.actorName || "Administrator"} · {new Date(event.createdAt).toLocaleString()}{event.reasonCode ? ` · ${event.reasonCode}` : ""}{event.note ? ` · ${event.note}` : ""}</p>)}</details>
    </article>)}</div>}
  </section>;
}
