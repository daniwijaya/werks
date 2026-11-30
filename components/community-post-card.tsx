"use client";

import Image from "next/image";
import { Bookmark, Check, ChevronDown, Copy, Heart, ImageOff, MessageCircle, MoreHorizontal, Share2 } from "lucide-react";
import { signIn } from "next-auth/react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { communityCategories } from "@/types/community-post";
import { useDismissableDetails } from "@/components/use-dismissable-details";
import { ExternalLinkSafety } from "@/components/external-link-safety";
import type { CommunityPost } from "@/types/community-post";

const reportReasons = [
  ["suspected_scam", "Recruitment scam or fraud"], ["misleading_information", "Misleading information"],
  ["suspicious_link", "Suspicious or malicious link"], ["spam_duplicate", "Spam"],
  ["inappropriate_content", "Inappropriate content"], ["unauthorized_personal_information", "Unauthorized personal information"],
  ["copyright_concern", "Intellectual property violation"], ["broken_application_link", "Broken link"], ["other", "Other"],
] as const;

export function CommunityPostCard({ post, fixture = false }: { post: CommunityPost; fixture?: boolean }) {
  const router = useRouter();
  const [appreciated, setAppreciated] = useState(Boolean(post.appreciated));
  const [saved, setSaved] = useState(Boolean(post.saved));
  const [appreciationCount, setAppreciationCount] = useState(post.appreciationCount ?? 0);
  const [imageFailed, setImageFailed] = useState(false);
  const [textExpanded, setTextExpanded] = useState(false);
  const [message, setMessage] = useState("");
  const [signInPrompt, setSignInPrompt] = useState("");
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [editUrl, setEditUrl] = useState(post.externalUrl || "");
  const [editLinkText, setEditLinkText] = useState(post.externalLinkText || "");
  const [editCategory, setEditCategory] = useState(post.category || "");
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareToast, setShareToast] = useState("");
  const [supportsNativeShare, setSupportsNativeShare] = useState(false);
  const [reportReason, setReportReason] = useState<string>("");
  const [reportExplanation, setReportExplanation] = useState("");
  const [reportReference, setReportReference] = useState("");
  const [reportReasonOpen, setReportReasonOpen] = useState(false);
  const reportDialogRef = useRef<HTMLDialogElement>(null);
  const moreMenuRef = useRef<HTMLDetailsElement>(null);
  const editTagPickerRef = useRef<HTMLDetailsElement>(null);
  const reportReasonPickerRef = useRef<HTMLDetailsElement>(null);
  useDismissableDetails(moreMenuRef);
  useDismissableDetails(editTagPickerRef);
  useDismissableDetails(reportReasonPickerRef);
  const shareButtonRef = useRef<HTMLButtonElement>(null);
  const shareMenuRef = useRef<HTMLDivElement>(null);
  const shareToastTimerRef = useRef<number | null>(null);
  const authorMonogram = post.authorName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const postTextCharacters = Array.from(post.text);
  const hasExpandableText = postTextCharacters.length > 120;
  const postPreview = postTextCharacters.slice(0, 120).join("");

  useEffect(() => {
    setSupportsNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  useEffect(() => {
    if (!shareOpen) return;
    shareMenuRef.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !shareMenuRef.current?.contains(target) && !shareButtonRef.current?.contains(target)) setShareOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [shareOpen]);

  useEffect(() => () => {
    if (shareToastTimerRef.current !== null) window.clearTimeout(shareToastTimerRef.current);
  }, []);

  function canonicalPermalink() {
    const url = new URL(`/posts/${post.id}`, window.location.origin);
    if (process.env.NODE_ENV === "production" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
      throw new Error("A production permalink cannot use a localhost origin.");
    }
    return url.toString();
  }

  function showShareToast(text: string) {
    setShareToast(text);
    if (shareToastTimerRef.current !== null) window.clearTimeout(shareToastTimerRef.current);
    shareToastTimerRef.current = window.setTimeout(() => setShareToast(""), 2600);
  }

  async function copyPermalink() {
    try {
      const permalink = canonicalPermalink();
      try {
        await navigator.clipboard.writeText(permalink);
      } catch {
        const input = document.createElement("textarea");
        input.value = permalink;
        input.setAttribute("readonly", "");
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.append(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) throw new Error("Clipboard copy was rejected.");
      }
      showShareToast("Link copied!");
      setShareOpen(false);
    } catch {
      setMessage("Could not copy the link. Please copy the post URL from your browser.");
      setShareOpen(false);
    }
  }

  function shareMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(shareMenuRef.current?.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>("[role='menuitem']") ?? []);
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement | HTMLAnchorElement);
    let nextIndex: number | undefined;
    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
    if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = items.length - 1;
    if (event.key === "Escape") {
      event.preventDefault();
      setShareOpen(false);
      shareButtonRef.current?.focus();
    } else if (nextIndex !== undefined && items.length) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  }

  async function updatePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || fixture) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/community/posts/${post.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: editText, externalUrl: editUrl || null, externalLinkText: editLinkText || null, category: editCategory || null }),
      });
      const result = await response.json() as { message?: string; error?: string; reportId?: string; decision?: string };
      setMessage(result.message || result.error || "Post update submitted.");
      if (response.ok) { setEditing(false); router.refresh(); }
    } catch { setMessage("Could not update this post. Please try again."); }
    finally { setBusy(false); }
  }

  async function deletePost() {
    if (busy || fixture || !window.confirm("Remove this post from the community feed?")) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/community/posts/${post.id}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) { setMessage(result.error || "Could not remove this post."); return; }
      router.refresh();
    } catch { setMessage("Could not remove this post. Please try again."); }
    finally { setBusy(false); }
  }

  async function toggleInteraction(kind: "appreciation" | "bookmark") {
    if (busy) return;
    const oldAppreciated = appreciated;
    const oldSaved = saved;
    const oldCount = appreciationCount;
    const enabled = kind === "appreciation" ? !appreciated : !saved;
    if (kind === "appreciation") { setAppreciated(enabled); setAppreciationCount((value) => Math.max(0, value + (enabled ? 1 : -1))); }
    else setSaved(enabled);
    setBusy(true); setMessage(""); setSignInPrompt("");
    if (fixture) { setBusy(false); return; }
    try {
      const response = await fetch(`/api/community/posts/${post.id}/interactions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, enabled }),
      });
      const result = await response.json() as { count?: number; error?: string };
      if (response.status === 401) {
        setAppreciated(oldAppreciated); setSaved(oldSaved); setAppreciationCount(oldCount);
        setMessage(kind === "appreciation" ? "Sign in to appreciate this post." : "Sign in to save this post.");
        setSignInPrompt("google");
      } else if (!response.ok) {
        setAppreciated(oldAppreciated); setSaved(oldSaved); setAppreciationCount(oldCount);
        setMessage(result.error || "Could not update this post. Please try again.");
      } else if (kind === "appreciation" && typeof result.count === "number") setAppreciationCount(result.count);
      else if (kind === "bookmark") router.refresh();
    } catch {
      setAppreciated(oldAppreciated); setSaved(oldSaved); setAppreciationCount(oldCount);
      setMessage("Could not update this post. Please try again.");
    } finally { setBusy(false); }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportReason || busy || fixture) return;
    setBusy(true); setMessage(""); setSignInPrompt("");
    try {
      const response = await fetch(`/api/community/posts/${post.id}/report`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reportReason, explanation: reportExplanation }),
      });
      const result = await response.json() as { message?: string; error?: string; reportId?: string; reference?: string; decision?: string };
      if (!response.ok) { setMessage(result.error || "Could not submit this report."); return; }
      setReportReference(result.reference || ""); setMessage(result.message || "Your report has been received. Thanks for helping us keep WERKS safe for everyone.");
      setReportReason(""); setReportExplanation("");
    } catch { setMessage("We couldn’t submit this report right now. Please try again later."); }
    finally { setBusy(false); }
  }

  return (
    <article className="community-post-card" id={post.id} aria-label={`Post by ${post.authorName}`}>
      {fixture && <span className="community-fixture-label">Development preview</span>}
      <header className="community-post-header">
        <div className="community-avatar" aria-hidden="true">{authorMonogram || post.authorInitials}</div>
        <div className="community-post-byline"><strong>{post.authorName}</strong><time dateTime={post.publishedAt}>{post.publishedLabel}</time></div>
        <details ref={moreMenuRef} className="community-more-menu">
          <summary aria-label="More post actions"><MoreHorizontal size={19} /></summary>
          <div className="community-menu-items">
            {post.isOwner && <>
              <button type="button" onClick={() => { setEditText(post.text); setEditUrl(post.externalUrl || ""); setEditLinkText(post.externalLinkText || ""); setEditCategory(post.category || ""); setEditing((value) => !value); }}>Edit post</button>
              <button type="button" disabled={busy || fixture} onClick={() => void deletePost()}>Delete post</button>
            </>}
            <button type="button" disabled={fixture} onClick={() => { setReportReason(""); setReportExplanation(""); setReportReference(""); setMessage(""); reportDialogRef.current?.showModal(); }}>Report post</button>
          </div>
        </details>
      </header>

      <div className="community-post-body">
        <div className="community-post-copy">
          <p>{textExpanded || !hasExpandableText ? post.text : postPreview}{hasExpandableText && <button className="community-post-expand" type="button" aria-expanded={textExpanded} onClick={() => setTextExpanded((expanded) => !expanded)}>{textExpanded ? "...less" : "...more"}</button>}</p>
          {post.externalUrl && <ExternalLinkSafety href={post.externalUrl}>{post.externalLinkText || post.externalUrl.replace(/^https?:\/\//, "")}</ExternalLinkSafety>}
        </div>
        {post.imageUrl && <div className="community-post-image">{!imageFailed ? <Image src={post.imageUrl} alt="Image attached to this community post" fill sizes="(max-width: 700px) 90vw, 760px" onError={() => setImageFailed(true)} /> : <div className="community-image-fallback" role="img" aria-label="Attached image unavailable"><ImageOff size={22} /><span>Image unavailable</span></div>}</div>}
      </div>

      {editing && post.isOwner && <form className="community-post-edit-form" onSubmit={updatePost}>
        <label htmlFor={`edit-post-text-${post.id}`}>Edit your post</label><textarea id={`edit-post-text-${post.id}`} value={editText} maxLength={1000} onChange={(event) => setEditText(event.target.value)} required />
        <label htmlFor={`edit-post-url-${post.id}`}>Opportunity link (optional)</label><input id={`edit-post-url-${post.id}`} type="url" value={editUrl} onChange={(event) => setEditUrl(event.target.value)} placeholder="https://example.com/job" />
        {editUrl && <><label htmlFor={`edit-post-link-text-${post.id}`}>Link label (optional)</label><input id={`edit-post-link-text-${post.id}`} value={editLinkText} onChange={(event) => setEditLinkText(event.target.value)} maxLength={160} /></>}
        <label id={`edit-post-category-label-${post.id}`}>Tag (optional)</label>
        <details ref={editTagPickerRef} className="community-tag-picker community-edit-tag-picker">
          <summary id={`edit-post-category-${post.id}`} className="community-tool-button community-tag-trigger" aria-label={`Tag: ${editCategory || "Tag"}`} aria-labelledby={`edit-post-category-label-${post.id} edit-post-category-${post.id}`}><span>{editCategory || "Tag"}</span><ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="community-tag-menu" role="menu" aria-label="Choose a tag">
            <button type="button" role="menuitemradio" aria-checked={!editCategory} className="community-tag-option" onClick={() => { setEditCategory(""); if (editTagPickerRef.current) editTagPickerRef.current.open = false; }}><span>Tag</span>{!editCategory && <Check size={15} aria-hidden="true" />}</button>
            {communityCategories.map((category) => <button key={category} type="button" role="menuitemradio" aria-checked={editCategory === category} className="community-tag-option" onClick={() => { setEditCategory(category); if (editTagPickerRef.current) editTagPickerRef.current.open = false; }}><span>{category}</span>{editCategory === category && <Check size={15} aria-hidden="true" />}</button>)}
          </div>
        </details>
        <div><button className="button-primary" type="submit" disabled={busy}>{busy ? "Checking…" : "Save changes"}</button><button className="button-secondary community-edit-cancel" type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
      </form>}

      <footer className="community-post-actions" aria-label="Post actions">
        {post.category && <span className="community-post-category community-post-actions-category">{post.category}</span>}
        <button type="button" aria-label={`${appreciated ? "Remove appreciation" : "Appreciate post"}, ${appreciationCount} appreciations`} aria-pressed={appreciated} disabled={busy} onClick={() => void toggleInteraction("appreciation")}><Heart size={17} fill={appreciated ? "currentColor" : "none"} /><span className="community-count">{appreciationCount}</span><span className="visually-hidden">Appreciate</span></button>
        <button type="button" aria-label={saved ? "Remove from saved posts" : "Save post"} aria-pressed={saved} disabled={busy} onClick={() => void toggleInteraction("bookmark")}><Bookmark size={17} fill={saved ? "currentColor" : "none"} /><span>{saved ? "Saved" : "Save"}</span></button>
        <div className="community-share-control">
          <button ref={shareButtonRef} type="button" aria-label="Share post" aria-haspopup="menu" aria-expanded={shareOpen} aria-controls={`share-menu-${post.id}`} onClick={() => setShareOpen((open) => !open)}><Share2 size={17} /><span>Share</span></button>
          {shareOpen && <div ref={shareMenuRef} id={`share-menu-${post.id}`} className="community-share-menu" role="menu" aria-label="Share post" onKeyDown={shareMenuKeyDown}>
            <button type="button" role="menuitem" onClick={() => void copyPermalink()}><Copy size={15} />Copy link</button>
            <button type="button" role="menuitem" onClick={() => {
              try {
                const message = `Check out this post on WERKS: ${canonicalPermalink()}`;
                window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
              } catch { setMessage("Could not create a share link for this environment."); }
              setShareOpen(false);
            }}><MessageCircle size={15} />Share to WhatsApp</button>
            <button type="button" role="menuitem" disabled={!supportsNativeShare} title={supportsNativeShare ? undefined : "Native sharing is not supported in this browser"} onClick={async () => {
              try {
                await navigator.share({ title: "WERKS — Community opportunity", text: post.text.slice(0, 180), url: canonicalPermalink() });
              } catch (error) {
                if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("Could not open the share options. Please try another option.");
              } finally { setShareOpen(false); }
            }}><Share2 size={15} />More options</button>
          </div>}
        </div>
      </footer>
      {message && <p className="community-action-message" role="status">{message}{signInPrompt && <button className="community-sign-in-prompt" type="button" onClick={() => void signIn("google", { callbackUrl: window.location.href })}>Sign in</button>}</p>}
      {shareToast && <p className="community-share-toast" role="status" aria-live="polite">{shareToast}</p>}

      <dialog className="community-report-dialog" ref={reportDialogRef} aria-labelledby={`report-title-${post.id}`}>
        {reportReference ? <section className="report-confirmation"><p className="eyebrow">WERKS · COMMUNITY</p><h2 id={`report-title-${post.id}`}>Thanks for looking out.</h2><p>Your report has been received. Thanks for helping us keep WERKS safe for everyone.</p><strong>Report reference</strong><code>{reportReference}</code><p className="report-reference-note">This reference acknowledges receipt only. It does not provide report tracking.</p><button className="button-primary" type="button" onClick={() => { reportDialogRef.current?.close(); setReportReference(""); setMessage(""); }}>Done</button></section> :
        <form onSubmit={submitReport}>
          <button className="community-dialog-close" type="button" aria-label="Close report dialog" onClick={() => reportDialogRef.current?.close()}>×</button>
          <h2 id={`report-title-${post.id}`}>Report this post</h2>
          <p>Share what seems wrong so the WERKS team can review it. A report alone does not establish a violation.</p>
          <label id={`report-reason-label-${post.id}`}>Reason</label>
          <details className="community-tag-picker community-report-reason" ref={reportReasonPickerRef} onToggle={(event) => setReportReasonOpen(event.currentTarget.open)}>
            <summary className={`community-tool-button community-tag-trigger${reportReason ? "" : " is-placeholder"}`} aria-label={`Reason: ${reportReasons.find(([value]) => value === reportReason)?.[1] || "Choose a reason"}`} aria-haspopup="listbox" aria-expanded={reportReasonOpen} aria-controls={`report-reason-options-${post.id}`}>
              <span>{reportReasons.find(([value]) => value === reportReason)?.[1] || "Choose a reason"}</span><ChevronDown size={15} />
            </summary>
            <div className="community-tag-menu community-report-reason-menu" id={`report-reason-options-${post.id}`} role="listbox" aria-labelledby={`report-reason-label-${post.id}`}>
              {reportReasons.map(([value, label]) => <button key={value} type="button" role="option" aria-selected={reportReason === value} className="community-tag-option" onClick={() => { setReportReason(value); if (reportReasonPickerRef.current) reportReasonPickerRef.current.open = false; }}><span>{label}</span>{reportReason === value && <Check size={15} aria-hidden="true" />}</button>)}
            </div>
          </details>
          <label htmlFor={`report-explanation-${post.id}`}>Details (optional)</label>
          <textarea id={`report-explanation-${post.id}`} value={reportExplanation} onChange={(event) => setReportExplanation(event.target.value)} maxLength={500} rows={3} />
          <div className="community-report-dialog-actions"><button type="button" className="button-secondary" onClick={() => reportDialogRef.current?.close()}>Cancel</button><button className="button-primary" type="submit" disabled={busy || !reportReason}>{busy ? "Sending…" : "Submit report"}</button></div>
        </form>}
      </dialog>
    </article>
  );
}
