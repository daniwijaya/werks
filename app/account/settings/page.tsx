import Link from "next/link";
import { auth } from "@/auth";
import { AccountPrivacySettings } from "@/components/account-privacy-settings";
import { isSelfServiceDeletionEnabled } from "@/lib/privacy-security";
import { isCommunityAdmin } from "@/lib/community-account-access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account settings · WERKS", robots: { index: false, follow: false } };

export default async function AccountSettingsPage() {
  const session = await auth();
  return <section className="listing-page wrap privacy-page account-settings-page">
    <header className="privacy-intro"><p className="eyebrow">YOUR ACCOUNT</p><h1>Account settings<span className="accent-dot">.</span></h1><p className="privacy-lead">Manage your account and privacy requests.</p></header>
    {session?.user?.id ? <AccountPrivacySettings userId={session.user.id} selfServiceEnabled={isSelfServiceDeletionEnabled()} isAdmin={isCommunityAdmin(session.user.id)} /> : <section className="privacy-setting-card">
      <h2>Request account deletion</h2>
      <p>You can request account deletion without signing in, including if your account is suspended or banned. WERKS may verify your identity before reviewing the request. Do not email passwords, identity documents, or OAuth tokens.</p>
      <a className="button-primary" href="mailto:werks.indonesia@gmail.com?subject=WERKS%20account%20deletion%20request">Request account deletion</a>
    </section>}
    <p className="privacy-settings-back"><Link href="/privacy">Read the Privacy Policy</Link></p>
  </section>;
}
