"use client";

import { Check, ChevronDown, ImagePlus, Link2, LoaderCircle, Send, Tag, Trash2, X } from "lucide-react";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession, signIn } from "next-auth/react";
import Image from "next/image";
import { communityCategories } from "@/types/community-post";
import { canPreviewCommunityPost, COMMUNITY_POST_CHAR_LIMIT, isValidCommunityUrl } from "@/lib/community-feed";
import { getLocalDraftImage, saveLocalDraftImage } from "@/lib/community-draft-storage";
import { useDismissableDetails } from "@/components/use-dismissable-details";
import { COMMUNITY_IMAGE_ATTACHMENTS_ENABLED } from "@/lib/community-features";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DRAFT_KEY = "werks-community-post-draft-v2";

type SavedDraft = { id?: string; submissionId?: string; ownerId?: string | null; text?: string; url?: string; linkText?: string; category?: string };

export function CommunityPostComposer({ authEnabled }: { authEnabled: boolean }) {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const [linkTextDraft, setLinkTextDraft] = useState("");
  const [linkUrlDraft, setLinkUrlDraft] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [image, setImage] = useState<{ file: File; preview: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftOwnerId, setDraftOwnerId] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [removeSavedImage, setRemoveSavedImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingMode, setSavingMode] = useState<"post" | "draft" | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const tagPickerRef = useRef<HTMLDetailsElement>(null);
  const linkControlRef = useRef<HTMLDivElement>(null);
  const linkTriggerRef = useRef<HTMLButtonElement>(null);
  useDismissableDetails(tagPickerRef);

  useEffect(() => {
    if (!linkOpen) return;
    function closeOnOutside(event: PointerEvent) {
      if (event.target instanceof Node && !linkControlRef.current?.contains(event.target)) setLinkOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setLinkOpen(false);
      linkTriggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [linkOpen]);

  useEffect(() => {
    if (sessionStatus === "loading") return;
    let active = true;
    async function restoreDraft() {
      let localDraft: SavedDraft | null = null;
      try {
        const stored = sessionStorage.getItem(DRAFT_KEY);
        if (stored) localDraft = JSON.parse(stored) as SavedDraft;
      } catch { /* session storage is optional */ }
      const currentOwnerId = sessionStatus === "authenticated" ? session?.user?.id ?? null : null;
      const hasUnscopedAccountDraft = Boolean(localDraft && (localDraft.id || localDraft.submissionId) && !localDraft.ownerId);
      const belongsToAnotherAccount = Boolean(localDraft?.ownerId && localDraft.ownerId !== currentOwnerId);
      const shouldDiscardLocalDraft = hasUnscopedAccountDraft || belongsToAnotherAccount;
      if (shouldDiscardLocalDraft) {
        const previousOwnerId = localDraft?.ownerId;
        localDraft = null;
        try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage is optional */ }
        void Promise.all([saveLocalDraftImage(null, previousOwnerId), saveLocalDraftImage(null)]).catch(() => undefined);
      }
      if (active) setDraftReady(false);
      if (localDraft && active) {
        setDraftOwnerId(localDraft.ownerId || currentOwnerId);
        setText(typeof localDraft.text === "string" ? localDraft.text.slice(0, COMMUNITY_POST_CHAR_LIMIT) : "");
        setUrl(typeof localDraft.url === "string" ? localDraft.url : "");
        setLinkText(typeof localDraft.linkText === "string" ? localDraft.linkText : "");
        setCategory(typeof localDraft.category === "string" && communityCategories.includes(localDraft.category as typeof communityCategories[number]) ? localDraft.category : "");
        setDraftId(typeof localDraft.id === "string" ? localDraft.id : null);
        setSubmissionId(typeof localDraft.submissionId === "string" ? localDraft.submissionId : null);
      } else if (active) {
        setDraftOwnerId(currentOwnerId);
        setText(""); setUrl(""); setLinkText(""); setCategory(""); setDraftId(null); setSubmissionId(null);
      }
      if (COMMUNITY_IMAGE_ATTACHMENTS_ENABLED) {
        try {
          const file = await getLocalDraftImage(currentOwnerId);
          if (file && active && !shouldDiscardLocalDraft) setImage({ file, preview: URL.createObjectURL(file) });
          else if (active) setImage(null);
        } catch { /* private browser storage may be disabled */ }
      } else if (active) setImage(null);
      if (active) setDraftReady(true);
    }
    void restoreDraft();
    return () => { active = false; };
  }, [sessionStatus, session?.user?.id]);

  useEffect(() => {
    if (!draftReady || sessionStatus === "loading") return;
    const currentOwnerId = sessionStatus === "authenticated" ? session?.user?.id ?? null : null;
    if (draftOwnerId && draftOwnerId !== currentOwnerId) return;
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id: draftId, submissionId, ownerId: draftOwnerId || currentOwnerId, text, url, linkText, category })); } catch { /* draft remains in memory */ }
  }, [text, url, linkText, category, draftId, submissionId, draftOwnerId, draftReady, sessionStatus, session?.user?.id]);

  useEffect(() => {
    if (!draftReady || !image) return;
    const ownerId = sessionStatus === "authenticated" ? session?.user?.id ?? null : null;
    void saveLocalDraftImage(image.file, ownerId).catch(() => setNotice("This browser could not keep a local copy of the image draft."));
  }, [image, draftReady, sessionStatus, session?.user?.id]);

  useEffect(() => {
    const field = textareaRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (sessionStatus !== "authenticated" || draftId || submissionId || !draftReady) return;
    let active = true;
    void fetch("/api/community/drafts", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return null;
      return response.json() as Promise<{ drafts?: SavedDraft[] }>;
    }).then((data) => {
      const draft = data?.drafts?.[0];
      if (!active || !draft?.id || text || url || image) return;
      setDraftId(draft.id);
      setText(draft.text || "");
      setUrl(draft.url || "");
      setLinkText(draft.linkText || "");
      setCategory(draft.category || "");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [sessionStatus, draftId, submissionId, draftReady, text, url, image]);

  useEffect(() => {
    function closeTagMenuOutside(event: PointerEvent) {
      if (tagPickerRef.current && !tagPickerRef.current.contains(event.target as Node)) tagPickerRef.current.open = false;
    }
    function closeTagMenuOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && tagPickerRef.current?.open) {
        tagPickerRef.current.open = false;
        tagPickerRef.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", closeTagMenuOutside);
    document.addEventListener("keydown", closeTagMenuOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeTagMenuOutside);
      document.removeEventListener("keydown", closeTagMenuOnEscape);
    };
  }, []);

  useEffect(() => () => { if (image) URL.revokeObjectURL(image.preview); }, [image]);

  function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setNotice("Choose a JPG, PNG, or WebP image."); return; }
    if (file.size > MAX_IMAGE_BYTES) { setNotice("Image must be 5 MB or smaller."); return; }
    setNotice("");
    setRemoveSavedImage(false);
    setImage({ file, preview: URL.createObjectURL(file) });
  }

  async function removeImage() {
    setImage(null);
    setRemoveSavedImage(true);
    if (imageInputRef.current) imageInputRef.current.value = "";
    const ownerId = sessionStatus === "authenticated" ? session?.user?.id ?? null : null;
    try { await saveLocalDraftImage(null, ownerId); } catch { /* best-effort cleanup */ }
  }

  function openLinkEditor() {
    setLinkTextDraft(linkText);
    setLinkUrlDraft(url);
    setNotice("");
    setLinkOpen((open) => !open);
  }

  function insertLink() {
    if (!linkUrlDraft.trim() || !isValidCommunityUrl(linkUrlDraft)) { setNotice("Enter a valid http:// or https:// link."); return; }
    setUrl(linkUrlDraft.trim());
    setLinkText(linkTextDraft.trim());
    setLinkOpen(false);
    setNotice("");
  }

  async function uploadImage(file: File) {
    const response = await fetch("/api/community/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentType: file.type, size: file.size }) });
    const result = await response.json() as { error?: string; uploadId?: string; url?: string; fields?: Record<string, string> };
    if (!response.ok || !result.uploadId || !result.url || !result.fields) throw new Error(result.error || "Could not prepare the image upload.");
    const formData = new FormData();
    for (const [key, value] of Object.entries(result.fields)) formData.append(key, value);
    formData.append("file", file);
    const uploaded = await fetch(result.url, { method: "POST", body: formData });
    if (!uploaded.ok) throw new Error("Image upload failed. Your local draft is still saved.");
    const verified = await fetch(`/api/community/uploads/${result.uploadId}/complete`, { method: "POST" });
    const checked = await verified.json() as { error?: string };
    if (!verified.ok) throw new Error(checked.error || "Image verification failed. Your local draft is still saved.");
    return result.uploadId;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPreviewCommunityPost(text, url, Boolean(image))) {
      setNotice(url && !isValidCommunityUrl(url) ? "Enter a valid http:// or https:// link." : "Add a message, link, or image before continuing.");
      return;
    }
    if (!authEnabled) { setNotice("Sign-in is not configured yet. Your draft remains saved in this browser."); return; }
    if (sessionStatus !== "authenticated") {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id: draftId, submissionId, ownerId: null, text, url, linkText, category })); } catch { /* in-memory draft remains */ }
      await signIn("google", { redirectTo: `${window.location.pathname}${window.location.search}` });
      return;
    }
    setSaving(true);
    setSavingMode("post");
    setNotice("");
    try {
      const targetId = submissionId ?? draftId;
      const payload = { content: text, externalUrl: url || null, externalLinkText: linkText || null, category: category || null };
      const response = await fetch(targetId ? `/api/community/posts/${targetId}` : "/api/community/posts", {
        method: targetId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as { postId?: string; outcome?: string; error?: string; message?: string };
      if (!result.postId && !response.ok) throw new Error(result.error || "Could not submit the post.");
      if (result.postId) { setSubmissionId(result.postId); setDraftId(null); }
      setNotice(result.message || result.error || "Your post was saved privately.");
      if (response.ok && result.outcome === "approved") {
        setText(""); setUrl(""); setLinkText(""); setCategory(""); setDraftId(null); setSubmissionId(null); setImage(null); setRemoveSavedImage(false);
        try { sessionStorage.removeItem(DRAFT_KEY); await saveLocalDraftImage(null, session?.user?.id); } catch { /* best-effort local cleanup */ }
        router.refresh();
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not submit the post. Your browser copy is preserved.");
    } finally { setSaving(false); setSavingMode(null); }
  }

  async function savePrivateDraft() {
    if (!authEnabled) { setNotice("Sign-in is not configured yet. Your draft remains saved in this browser."); return; }
    if (sessionStatus !== "authenticated") {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ id: draftId, submissionId, ownerId: null, text, url, linkText, category })); } catch { /* in-memory draft remains */ }
      await signIn("google", { redirectTo: `${window.location.pathname}${window.location.search}` });
      return;
    }
    setSaving(true); setSavingMode("draft"); setNotice("");
    try {
      const uploadId = image ? await uploadImage(image.file) : null;
      const payload = { content: text, externalUrl: url || null, externalLinkText: linkText || null, category: category || null, uploadId, removeImage: removeSavedImage };
      const response = await fetch(draftId ? `/api/community/drafts/${draftId}` : "/api/community/drafts", { method: draftId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json() as { id?: string; error?: string; message?: string };
      if (!response.ok || !result.id) throw new Error(result.error || "Could not save your private draft.");
      setDraftId(result.id); setSubmissionId(null); setNotice("Saved privately. This draft is not public.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save your private draft. Your browser copy is preserved.");
    } finally { setSaving(false); setSavingMode(null); }
  }

  async function clearDraft() {
    if (saving) return;
    if (submissionId && sessionStatus === "authenticated") {
      const response = await fetch(`/api/community/posts/${submissionId}`, { method: "DELETE" });
      if (!response.ok) { setNotice("Could not remove this submission."); return; }
    } else if (draftId && sessionStatus === "authenticated") {
      const response = await fetch(`/api/community/drafts/${draftId}`, { method: "DELETE" });
      if (!response.ok) { setNotice("Could not delete the saved private draft."); return; }
    } else if (draftId || submissionId) {
      setNotice("Sign in again to clear the private draft saved to your account.");
      return;
    }
    setText(""); setUrl(""); setLinkText(""); setCategory(""); setDraftId(null); setSubmissionId(null); setNotice("");
    await removeImage();
  }

  const savingToAccount = sessionStatus === "authenticated";

  return (
    <section className="community-composer" aria-labelledby="community-composer-heading">
      <div className="community-composer-title">
        <h2 id="community-composer-heading">Share an opportunity</h2>
      </div>
      <form onSubmit={submit}>
        <div className="community-composer-main">
          <div className="community-composer-fields">
            <label className="visually-hidden" htmlFor="community-post-text">Write a message</label>
            <textarea id="community-post-text" ref={textareaRef} value={text} maxLength={COMMUNITY_POST_CHAR_LIMIT} onChange={(event) => { setText(event.target.value); setNotice(""); }} placeholder="Share a job opportunity with the creative community…" rows={2} />
            <div className="community-composer-meta">
              <span className={text.length >= COMMUNITY_POST_CHAR_LIMIT * 0.9 ? "community-counter is-near-limit" : "community-counter"} aria-live="polite">{text.length}/{COMMUNITY_POST_CHAR_LIMIT}</span>
            </div>
            <div className="community-composer-attachments">
              <p className="community-insert-label">Insert:</p>
              <div className={`community-attach-controls${COMMUNITY_IMAGE_ATTACHMENTS_ENABLED ? " has-image-attachment" : " without-image-attachment"}`}>
                {COMMUNITY_IMAGE_ATTACHMENTS_ENABLED && <button className="community-tool-button" type="button" onClick={() => imageInputRef.current?.click()} aria-label={image ? "Replace image" : "Attach image"}><ImagePlus size={17} aria-hidden="true" /> Image</button>}
                <div ref={linkControlRef} className="community-link-control">
                  <button ref={linkTriggerRef} className="community-tool-button community-link-button" type="button" onClick={openLinkEditor} aria-expanded={linkOpen} aria-controls="community-link-editor"><Link2 size={16} aria-hidden="true" /> Link</button>
                  {linkOpen && <div className="community-link-editor" id="community-link-editor">
                    <label htmlFor="community-link-text">Text to display</label><input id="community-link-text" type="text" value={linkTextDraft} onChange={(event) => setLinkTextDraft(event.target.value)} placeholder="Optional link text" />
                    <label htmlFor="community-link-url">Web address</label><input id="community-link-url" type="url" value={linkUrlDraft} onChange={(event) => setLinkUrlDraft(event.target.value)} placeholder="https://example.com" />
                    <div className="community-link-editor-actions">
                      {url && <button className="community-remove-link" type="button" onClick={() => { setUrl(""); setLinkText(""); setLinkOpen(false); }}>Remove link</button>}
                      <button className="community-cancel-link" type="button" onClick={() => setLinkOpen(false)}>Cancel</button><button className="community-insert-link" type="button" onClick={insertLink}>Insert</button>
                    </div>
                  </div>}
                </div>
                <details ref={tagPickerRef} className="community-tag-picker">
                  <summary className="community-tool-button community-tag-trigger" aria-label={`Tag: ${category || "Tag"}`}><Tag size={16} aria-hidden="true" /><span>{category || "Tag"}</span><ChevronDown size={14} aria-hidden="true" /></summary>
                  <div className="community-tag-menu" role="menu" aria-label="Choose a tag">
                    <button type="button" role="menuitemradio" aria-checked={!category} className="community-tag-option" onClick={() => { setCategory(""); if (tagPickerRef.current) tagPickerRef.current.open = false; }}><span>Tag</span>{!category && <Check size={15} aria-hidden="true" />}</button>
                    {communityCategories.map((item) => <button key={item} type="button" role="menuitemradio" aria-checked={category === item} className="community-tag-option" onClick={() => { setCategory(item); if (tagPickerRef.current) tagPickerRef.current.open = false; }}><span>{item}</span>{category === item && <Check size={15} aria-hidden="true" />}</button>)}
                  </div>
                </details>
                <button className="community-post-button" type="submit" disabled={saving || sessionStatus === "loading"}>{saving && savingMode === "post" ? <LoaderCircle className="community-saving-icon" size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}{saving && savingMode === "post" ? "Checking…" : savingToAccount ? "Post" : "Sign in to post"}</button>
              </div>
              {COMMUNITY_IMAGE_ATTACHMENTS_ENABLED && <input ref={imageInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} aria-label="Choose an image, up to 5 MB" />}
              {COMMUNITY_IMAGE_ATTACHMENTS_ENABLED && image && <div className="community-image-preview">
                <Image src={image.preview} alt={`Local preview: ${image.file.name}`} width={48} height={42} unoptimized />
                <span>{image.file.name}</span><button type="button" onClick={() => void removeImage()} aria-label="Remove image"><X size={16} /></button>
              </div>}
            </div>
            <div className="community-composer-footer"><p className="community-composer-hint">Posts appear in the feed only after safety checks pass. Unavailable checks keep them private.</p>
              {savingToAccount && !submissionId && <button className="community-clear-draft" type="button" onClick={() => void savePrivateDraft()} disabled={saving}>{saving && savingMode === "draft" ? "Saving…" : "Save draft"}</button>}
              {(text || url || image || draftId || submissionId) && <button className="community-clear-draft" type="button" onClick={() => void clearDraft()} disabled={saving}><Trash2 size={14} aria-hidden="true" /> Clear draft</button>}
            </div>
          </div>
        </div>
        {notice && <p className="community-form-notice" role="status">{notice}</p>}
      </form>
    </section>
  );
}
