"use client";

import { useCallback, useEffect, useState } from "react";
import { CommunityAccountModeration } from "@/components/community-account-moderation";

type Report = {
  id: string; reference: string; reason: string; explanation: string | null; automatedStatus: string;
  decision: string | null; decisionMetadata: Record<string, unknown> | null; reviewStatus: "new" | "in_review" | "resolved" | "dismissed";
  severity: string; priority: "low" | "normal" | "high" | "urgent"; createdAt: string; resolvedAt: string | null;
  resolutionCode: string | null; postId: string; postContent: string; postUrl: string | null; postCategory: string | null;
  postStatus: string; authorName: string | null;
  postModerationStatus: string; postModerationMetadata: Record<string, unknown> | null; postModeratedAt: string | null;
};
type ModerationHistoryEvent = { action: string; actorType: string; actorName: string | null; reasonCode: string | null; previousStatus: string | null; newStatus: string | null; note: string | null; createdAt: string };
type Overview = { new: number; urgent: number; inReview: number; resolved: number };
type ModerationEvent = ModerationHistoryEvent & { id: string; reference: string | null; postId: string | null };

const reasonLabels: Record<string, string> = {
  suspected_scam: "Recruitment scam or fraud", misleading_information: "Misleading information", suspicious_link: "Suspicious or malicious link",
  spam_duplicate: "Spam", inappropriate_content: "Inappropriate content", unauthorized_personal_information: "Unauthorized personal information",
  copyright_concern: "Intellectual property violation", broken_application_link: "Broken link", other: "Other",
};

export function CommunityModerationDashboard({ accountModerationEnabled = false }: { accountModerationEnabled?: boolean }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [historyByReport, setHistoryByReport] = useState<Record<string, ModerationHistoryEvent[]>>({});
  const [history, setHistory] = useState<ModerationEvent[]>([]);
  const [overview, setOverview] = useState<Overview>({ new: 0, urgent: 0, inReview: 0, resolved: 0 });
  const [status, setStatus] = useState("new");
  const [priority, setPriority] = useState("");
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (priority) params.set("priority", priority);
    if (query.trim()) params.set("q", query.trim());
    params.set("offset", String(offset));
    const response = await fetch(`/api/community/admin/reports?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load moderation reports.");
    const data = await response.json() as { reports: Report[]; historyByReport: Record<string, ModerationHistoryEvent[]>; overview: Overview; hasMore: boolean };
    setReports((current) => offset ? [...current.filter((item) => !data.reports.some((next) => next.id === item.id)), ...data.reports] : data.reports);
    setHistoryByReport(data.historyByReport);
    setOverview(data.overview);
    setHasMore(data.hasMore);
    const historyResponse = await fetch("/api/community/admin/history", { cache: "no-store" });
    if (historyResponse.ok) setHistory((await historyResponse.json() as { events: ModerationEvent[] }).events);
  }, [offset, priority, query, status]);
  useEffect(() => { void load().catch(() => setError("Reports could not be loaded. Please try again.")); }, [load]);

  async function update(report: Report, action: "update" | "remove_post" | "restore_post", nextStatus = report.reviewStatus, nextPriority = report.priority) {
    setBusyId(report.id); setError("");
    try {
      const response = await fetch(`/api/community/admin/reports/${report.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, status: nextStatus, priority: nextPriority, note: notes[report.id] || "" }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not save the moderation decision.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the moderation decision."); }
    finally { setBusyId(""); }
  }

  return <section className="moderation-workspace" aria-label="Moderation workspace">
    <nav className="moderation-tabs" aria-label="Moderation sections"><a href="#overview">Overview</a><a href="#reports">Reports</a>{accountModerationEnabled && <a href="#users">Users</a>}<a href="#history">Moderation History</a></nav>
    <section id="overview" className="moderation-overview" aria-label="Overview">
      {[ ["New reports", overview.new], ["High priority", overview.urgent], ["Under review", overview.inReview], ["Resolved", overview.resolved] ].map(([label, value]) => <article key={String(label)}><span>{label}</span><strong>{value}</strong></article>)}
    </section>
    <section id="reports" className="moderation-reports" aria-labelledby="moderation-reports-title">
      <div className="moderation-section-heading"><div><p className="eyebrow">INBOX</p><h2 id="moderation-reports-title">Reports</h2></div>
        <div className="moderation-filters"><label>Search<input value={query} onChange={(event) => { setOffset(0); setQuery(event.target.value); }} placeholder="Reference or post text" /></label><label>Status<select value={status} onChange={(event) => { setOffset(0); setStatus(event.target.value); }}><option value="">All statuses</option><option value="new">New</option><option value="in_review">Under review</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option></select></label><label>Priority<select value={priority} onChange={(event) => { setOffset(0); setPriority(event.target.value); }}><option value="">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label></div>
      </div>
      {error && <p className="moderation-error" role="alert">{error}</p>}
      {!reports.length ? <p className="moderation-empty">No reports match these filters.</p> : <div className="moderation-report-list">{reports.map((report) => <article className="moderation-report" key={report.id}>
        <header><div><span className={`moderation-priority priority-${report.priority}`}>{report.priority}</span><span className="moderation-state">{report.reviewStatus.replaceAll("_", " ")}</span><h3>{reasonLabels[report.reason] || report.reason}</h3></div><code>{report.reference}</code></header>
        <p className="moderation-report-meta">Reported {new Date(report.createdAt).toLocaleString()} · Severity {report.severity} · Post {report.postStatus}</p>
        {report.explanation && <blockquote>{report.explanation}</blockquote>}
        <section className="moderation-post-preview"><p className="eyebrow">POST PREVIEW · {report.authorName || "WERKS member"}{report.postCategory ? ` · ${report.postCategory}` : ""}</p><p>{report.postContent}</p>{report.postUrl && <a href={report.postUrl} target="_blank" rel="noopener noreferrer">Open the reported link in a new tab</a>}</section>
        <details className="moderation-automated"><summary>Automated moderation results</summary><p>Report processing: {report.automatedStatus} · Report signal: {report.decision || "No automated report assessment"}</p><p>Post checks: {report.postModerationStatus}{report.postModeratedAt ? ` · ${new Date(report.postModeratedAt).toLocaleString()}` : ""}</p><pre>{JSON.stringify({ report: report.decisionMetadata, post: report.postModerationMetadata }, null, 2)}</pre></details>
        <details className="moderation-automated"><summary>Decision history ({(historyByReport[report.id] || []).length})</summary>{(historyByReport[report.id] || []).map((event, index) => <p key={`${event.createdAt}-${index}`}><strong>{event.action.replaceAll("_", " ")}</strong> · {event.actorName || event.actorType} · {new Date(event.createdAt).toLocaleString()} · {event.previousStatus || "—"} → {event.newStatus || "—"}{event.reasonCode ? ` · ${event.reasonCode}` : ""}{event.note ? <><br />{event.note}</> : null}</p>)}</details>
        <label className="moderation-note-label">Moderator note<textarea maxLength={1000} value={notes[report.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))} placeholder="Internal note; do not add unnecessary personal data." /></label>
        <div className="moderation-actions"><label>Status<select value={report.reviewStatus} onChange={(event) => void update(report, "update", event.target.value as Report["reviewStatus"])} disabled={busyId === report.id}><option value="new">New</option><option value="in_review">Under review</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option></select></label><label>Priority<select value={report.priority} onChange={(event) => void update(report, "update", report.reviewStatus, event.target.value as Report["priority"])} disabled={busyId === report.id}><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label><button type="button" onClick={() => void update(report, "update")} disabled={busyId === report.id}>Save note</button><button type="button" className="danger" onClick={() => void update(report, "remove_post")} disabled={busyId === report.id || report.postStatus === "removed"}>Remove post</button><button type="button" onClick={() => void update(report, "restore_post")} disabled={busyId === report.id || !["removed", "temporarily_hidden"].includes(report.postStatus)}>Restore & reassess</button></div>
      </article>)}</div>}
      {hasMore && <button className="moderation-load-more" type="button" onClick={() => setOffset((value) => value + 30)}>Load more reports</button>}
    </section>
    {accountModerationEnabled && <CommunityAccountModeration />}
    <section id="history" className="moderation-history"><h2>Moderation History</h2>{history.length ? <ol>{history.map((event) => <li key={event.id}><strong>{event.action.replaceAll("_", " ")}</strong><span>{event.actorName || event.actorType} · {new Date(event.createdAt).toLocaleString()}{event.reference ? ` · ${event.reference}` : ""}{event.reasonCode ? ` · ${event.reasonCode}` : ""}</span><small>{event.previousStatus || "—"} → {event.newStatus || "—"}{event.note ? ` · ${event.note}` : ""}</small></li>)}</ol> : <p>No moderation decisions have been recorded yet.</p>}</section>
  </section>;
}
