import Link from "next/link";
import { auth } from "@/auth";
import { PrivacyRequestDashboard } from "@/components/privacy-request-dashboard";
import { isCommunityAdmin } from "@/lib/community-account-access";
import { isPrivacyRequestsEnabled } from "@/lib/privacy-security";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy requests · WERKS", robots: { index: false, follow: false } };

export default async function PrivacyRequestsPage() {
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) notFound();
  return <main className="moderation-dashboard wrap privacy-admin-page">
    <p className="eyebrow">WERKS · INTERNAL</p><h1>Privacy requests<span>.</span></h1>
    <p className="moderation-lead">Log and track requests received through the verified manual contact channel. Avoid storing identity documents or email contents here.</p>
    <nav className="moderation-tabs" aria-label="Admin sections"><Link href="/admin/moderation">Moderation</Link><Link href="/admin/privacy-requests" aria-current="page">Privacy Requests</Link></nav>
    <PrivacyRequestDashboard enabled={isPrivacyRequestsEnabled()} />
  </main>;
}
