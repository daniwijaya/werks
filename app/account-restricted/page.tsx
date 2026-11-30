export const metadata = { title: "Account access · WERKS", robots: { index: false, follow: false } };

const reasonCopy: Record<string, string> = {
  repeated_violation: "repeated community-guideline violations",
  serious_violation: "a serious community-guideline violation",
  recruitment_fraud: "confirmed recruitment fraud",
  phishing: "confirmed phishing activity",
  other_confirmed_violation: "a confirmed community-guideline violation",
};

export default async function AccountRestrictedPage({ searchParams }: { searchParams: Promise<{ type?: string; reason?: string; until?: string }> }) {
  const query = await searchParams;
  const isTemporary = query.type === "suspended";
  const expiresAt = query.until ? new Date(query.until) : null;
  const validExpiry = expiresAt && Number.isFinite(expiresAt.getTime());
  const expiryLabel = validExpiry ? expiresAt.toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }) : null;
  const reason = reasonCopy[query.reason ?? ""];

  return <main className="account-restricted-page wrap">
    <section className="account-restricted-card" aria-labelledby="account-restricted-title">
      <p className="eyebrow">WERKS ACCOUNT</p>
      <h1 id="account-restricted-title">Sign-in unavailable<span>.</span></h1>
      <p>This account is currently restricted from signing in to WERKS{reason ? ` because of ${reason}` : " following a moderation decision"}.</p>
      {isTemporary ? <p className="account-restricted-duration">{expiryLabel ? `Temporary suspension until ${expiryLabel} (WIB).` : "A temporary suspension is active."}</p> : <p className="account-restricted-duration">This is a permanent account restriction.</p>}
      <p>If you believe this decision was made in error, you can request a review by emailing <a href="mailto:werks.indonesia@gmail.com?subject=WERKS%20account%20restriction%20appeal">werks.indonesia@gmail.com</a>. Include the Google account email used for WERKS and a brief explanation. Do not send passwords, verification codes, or financial information.</p>
      <p className="account-restricted-footnote">Your existing posts are retained for moderation history. Posts hidden following a permanent ban require separate review before they can be restored.</p>
    </section>
  </main>;
}
