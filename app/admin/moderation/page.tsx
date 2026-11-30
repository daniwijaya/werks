import { auth } from "@/auth";
import { isCommunityAdmin } from "@/lib/community-publication";
import { isCommunityAccountModerationEnabled } from "@/lib/community-account-access";
import { notFound } from "next/navigation";
import { CommunityModerationDashboard } from "@/components/community-moderation-dashboard";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Moderation · WERKS", robots: { index: false, follow: false } };

export default async function ModerationPage() {
  const userId = (await auth())?.user?.id;
  if (!userId || !isCommunityAdmin(userId)) notFound();
  return <main className="moderation-dashboard wrap"><p className="eyebrow">WERKS · INTERNAL</p><h1>Community moderation<span>.</span></h1><p className="moderation-lead">Review reports and make considered decisions for the community.</p><nav className="moderation-tabs" aria-label="Admin sections"><Link href="/admin/moderation" aria-current="page">Moderation</Link><Link href="/admin/privacy-requests">Privacy Requests</Link></nav><CommunityModerationDashboard accountModerationEnabled={isCommunityAccountModerationEnabled()} /></main>;
}
