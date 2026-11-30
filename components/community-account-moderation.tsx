"use client";

import { useCallback, useEffect, useState } from "react";
import { getAccountActionReasonCodes } from "@/lib/community-account-policy";

type AccountEvent = { id: string; action: string; actorType: string; actorName: string | null; reasonCode: string | null; previousStatus: string | null; newStatus: string | null; note: string | null; createdAt: string; metadata: Record<string, unknown> | null };
type Account = { id: string; name: string | null; createdAt: string; status: "active" | "suspended" | "banned"; isAdmin: boolean; restrictionExpiresAt: string | null; restrictionReason: string | null; warningCount: number; activeWarnings: { id: string; reasonCode: string | null; createdAt: string }[]; history: AccountEvent[]; hiddenPosts: { id: string; content: string; status: string }[] };
type Action = "warn" | "suspend_7_days" | "suspend_30_days" | "ban" | "restore" | "revoke_warning";

const reasonLabels: Record<string, string> = { repeated_violation: "Repeated guideline violations", serious_violation: "Serious guideline violation", recruitment_fraud: "Confirmed recruitment fraud", phishing: "Confirmed phishing", other_confirmed_violation: "Other confirmed severe violation", appeal_approved: "Appeal approved", restriction_lifted: "Restriction lifted", incorrect_moderation_decision: "Incorrect moderation decision", other: "Other" };
const actionLabels: Record<Action, string> = { warn: "Issue warning", suspend_7_days: "Suspend · 7 days", suspend_30_days: "Suspend · 30 days", ban: "Permanently ban", restore: "Restore account", revoke_warning: "Revoke warning" };

export function CommunityAccountModeration() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [ownId, setOwnId] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { action: Action; reasonCode: string; note: string; warningEventId: string }>>({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [restoringPostId, setRestoringPostId] = useState("");
  const load = useCallback(async (pageOffset = 0, append = false) => {
    const params = new URLSearchParams({ q: query.trim(), status, offset: String(pageOffset) });
    const response = await fetch(`/api/community/admin/users?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load users.");
    const data = await response.json() as { users: Account[]; ownUserId: string; hasMore: boolean };
    setAccounts((current) => append ? [...current, ...data.users] : data.users);
    setOwnId(data.ownUserId);
    setHasMore(data.hasMore);
    setOffset(append ? pageOffset + data.users.length : data.users.length);
  }, [query, status]);
  useEffect(() => { setOffset(0); void load(0).catch(() => setError("Users could not be loaded. Please try again.")); }, [load]);

  function draftFor(account: Account) {
    return drafts[account.id] ?? { action: "warn" as Action, reasonCode: "repeated_violation", note: "", warningEventId: account.activeWarnings?.[0]?.id ?? "" };
  }
  function changeAction(account: Account, action: Action) {
    const draft = draftFor(account); const reasons = getAccountActionReasonCodes(action);
    setDrafts((current) => ({ ...current, [account.id]: { ...draft, action, reasonCode: reasons.includes(draft.reasonCode) ? draft.reasonCode : reasons[0], warningEventId: action === "revoke_warning" ? account.activeWarnings?.[0]?.id ?? "" : "" } }));
  }
  async function submit(account: Account) {
    const draft = draftFor(account);
    if (["suspend_7_days", "suspend_30_days", "ban", "restore", "revoke_warning"].includes(draft.action)) {
      const detail = draft.action === "ban" ? "This will revoke all sessions and hide the user's currently published posts." : draft.action === "restore" ? "This lifts the account restriction. Posts hidden by a ban will remain hidden until reviewed separately." : draft.action === "revoke_warning" ? "This will mark the selected warning as revoked while preserving its history." : "This will revoke all active sessions and block account actions.";
      if (!window.confirm(`${actionLabels[draft.action]}. ${detail} Continue?`)) return;
    }
    setBusyId(account.id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/community/admin/users/${encodeURIComponent(account.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
      const result = await response.json() as { error?: string; status?: string; expiresAt?: string; hiddenPostCount?: number };
      if (!response.ok) throw new Error(result.error || "Could not save account moderation.");
      setMessage(draft.action === "ban" ? `Account permanently banned. ${result.hiddenPostCount ?? 0} published posts hidden for individual review.` : `${actionLabels[draft.action]} saved.`);
      setDrafts((current) => ({ ...current, [account.id]: { ...draft, note: "", warningEventId: "" } }));
      await load(0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save account moderation."); }
    finally { setBusyId(""); }
  }
  async function restorePost(postId: string) {
    if (!window.confirm("Restore and re-check this hidden post? It will stay private unless it passes the existing safety checks.")) return;
    setRestoringPostId(postId); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/community/admin/posts/${encodeURIComponent(postId)}/restore`, { method: "POST" });
      const result = await response.json() as { error?: string; message?: string; outcome?: string };
      if (!response.ok) throw new Error(result.error || "Could not reassess this post.");
      setMessage(result.message || "The post was submitted for safety review.");
      await load(0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not reassess this post."); }
    finally { setRestoringPostId(""); }
  }

  return <section id="users" className="moderation-users" aria-labelledby="moderation-users-title">
    <div className="moderation-section-heading"><div><p className="eyebrow">ACCOUNT SAFETY</p><h2 id="moderation-users-title">Users</h2></div>
      <div className="moderation-filters"><label>Search<input value={query} onChange={(event) => { setOffset(0); setQuery(event.target.value); }} placeholder="Name or user ID" /></label><label>Account status<select value={status} onChange={(event) => { setOffset(0); setStatus(event.target.value); }}><option value="all">All accounts</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="banned">Banned</option></select></label></div>
    </div>
    {error && <p className="moderation-error" role="alert">{error}</p>}{message && <p className="moderation-success" role="status">{message}</p>}
    {!accounts.length ? <p className="moderation-empty">No accounts match these filters.</p> : <div className="moderation-account-list">{accounts.map((account) => {
      const draft = draftFor(account); const protectedAccount = account.id === ownId || account.isAdmin;
      return <article className="moderation-account" key={account.id}>
        <header><div><span className={`moderation-state account-state-${account.status}`}>{account.status}</span><h3>{account.name || "WERKS member"}</h3><code>{account.id}</code></div><span className="moderation-account-warnings">{account.warningCount} warning{account.warningCount === 1 ? "" : "s"}</span></header>
        {account.status === "suspended" && account.restrictionExpiresAt && <p className="moderation-report-meta">Suspended until {new Date(account.restrictionExpiresAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB · {reasonLabels[account.restrictionReason || ""] || account.restrictionReason}</p>}
        {account.status === "banned" && <p className="moderation-report-meta">Permanent ban · {reasonLabels[account.restrictionReason || ""] || account.restrictionReason}</p>}
        <details className="moderation-automated"><summary>Account moderation history ({account.history.length})</summary>{account.history.length ? <ol>{account.history.map((event) => <li key={event.id}><strong>{event.action.replaceAll("_", " ")}</strong> · {event.actorName || event.actorType} · {new Date(event.createdAt).toLocaleString()}<br />{event.reasonCode ? `${reasonLabels[event.reasonCode] || event.reasonCode} · ` : ""}{event.previousStatus || "—"} → {event.newStatus || "—"}{event.note ? ` · ${event.note}` : ""}</li>)}</ol> : <p>No account moderation actions recorded.</p>}</details>
        {account.hiddenPosts.length > 0 && <section className="moderation-account-hidden-posts" aria-label="Posts hidden by permanent ban"><h4>Posts hidden by permanent ban</h4><p>Review each post after restoring the account. Restored posts are reassessed before publication.</p>{account.hiddenPosts.map((post) => <article key={post.id}><p>{post.content.slice(0, 300)}{post.content.length > 300 ? "…" : ""}</p><button type="button" disabled={restoringPostId === post.id || account.status !== "active"} onClick={() => void restorePost(post.id)}>{restoringPostId === post.id ? "Checking…" : "Review & reassess post"}</button></article>)}</section>}
        <div className="moderation-account-form">
          <label>Action<select value={draft.action} disabled={protectedAccount || busyId === account.id} onChange={(event) => changeAction(account, event.target.value as Action)}>{(account.status === "active" ? ["warn", "suspend_7_days", "suspend_30_days", "ban"] : ["warn", "suspend_7_days", "suspend_30_days", "ban", "restore"]).map((action) => <option key={action} value={action}>{actionLabels[action as Action]}</option>)}{account.activeWarnings?.length > 0 && <option value="revoke_warning">{actionLabels.revoke_warning}</option>}</select></label>
          <label>Reason<select value={draft.reasonCode} disabled={protectedAccount || busyId === account.id} onChange={(event) => setDrafts((current) => ({ ...current, [account.id]: { ...draft, reasonCode: event.target.value } }))}>{getAccountActionReasonCodes(draft.action).map((code) => <option key={code} value={code}>{reasonLabels[code]}</option>)}</select></label>
          {draft.action === "revoke_warning" && <label>Warning to revoke<select value={draft.warningEventId} disabled={protectedAccount || busyId === account.id} onChange={(event) => setDrafts((current) => ({ ...current, [account.id]: { ...draft, warningEventId: event.target.value } }))}>{account.activeWarnings.map((warning) => <option key={warning.id} value={warning.id}>{reasonLabels[warning.reasonCode || ""] || "Community guideline warning"} · {new Date(warning.createdAt).toLocaleDateString()}</option>)}</select></label>}
          <label className="moderation-account-note">Documented reason<textarea maxLength={1000} minLength={10} required value={draft.note} disabled={protectedAccount || busyId === account.id} onChange={(event) => setDrafts((current) => ({ ...current, [account.id]: { ...draft, note: event.target.value } }))} placeholder={draft.action === "restore" ? "Document why the account restriction is being lifted." : draft.action === "revoke_warning" ? "Document why this warning is being revoked." : "Describe the specific violation and evidence; do not use report counts alone."} /></label>
          <button type="button" disabled={protectedAccount || busyId === account.id || draft.note.trim().length < 10 || (draft.action === "revoke_warning" && !draft.warningEventId)} onClick={() => void submit(account)}>{busyId === account.id ? "Saving…" : "Save moderation action"}</button>
        </div>
        {protectedAccount && <p className="moderation-protected-account">Your account and other authorized administrators are protected from account moderation actions.</p>}
      </article>;
    })}</div>}
    {hasMore && <button className="moderation-load-more" type="button" disabled={loadingMore} onClick={() => { setLoadingMore(true); void load(offset, true).catch(() => setError("More users could not be loaded." )).finally(() => setLoadingMore(false)); }}>{loadingMore ? "Loading…" : "Load more users"}</button>}
  </section>;
}
