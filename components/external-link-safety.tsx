"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";

export function ExternalLinkSafety({ href, children }: { href: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pendingUrl, setPendingUrl] = useState("");
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    try {
      const parsed = new URL(href);
      if (!/^https?:$/.test(parsed.protocol)) return;
      setPendingUrl(parsed.href);
      dialog.current?.showModal();
    } catch { /* Invalid destinations remain non-navigable. */ }
  }
  return <>
    <a className="community-post-link" href={href} target="_blank" rel="noopener noreferrer" onClick={open}><span>{children}</span><ExternalLink size={15} aria-label="Opens an external website" /></a>
    <dialog ref={dialog} className="external-safety-dialog" aria-labelledby="external-safety-title" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <section><p className="eyebrow">WERKS · QUICK CHECK</p><h2 id="external-safety-title">Stay sharp. Stay safe.</h2>
        <p>You&apos;re about to leave WERKS. Job opportunities are shared by the community and may not be independently verified.</p>
        <ul><li>Verify the company and recruiter.</li><li>Never pay upfront recruitment fees.</li><li>Protect your personal information.</li></ul>
        <Link className="external-safety-disclaimer" href="/disclaimer">Read our Disclaimer</Link>
        <div className="external-safety-actions"><button className="button-secondary" type="button" onClick={() => dialog.current?.close()}>Cancel</button><a className="button-primary" href={pendingUrl || href} target="_blank" rel="noopener noreferrer" onClick={() => dialog.current?.close()}>Continue to website</a></div>
      </section>
    </dialog>
  </>;
}
