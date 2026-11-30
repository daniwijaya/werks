import Image from "next/image";
import Link from "next/link";
import { auth } from "@/auth";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";
import { getSavedCommunityPosts } from "@/lib/community-posts";
import { CommunityPostCard } from "@/components/community-post-card";
import { CommunitySignInButton } from "@/components/community-sign-in-button";

export const dynamic = "force-dynamic";

export default async function SavedPostsPage() {
  const session = isAuthenticationConfigured ? await auth() : null;
  const userId = session?.user?.id;
  if (!userId) return <section className="listing-page wrap saved-posts-page">
    <div className="page-heading"><p className="eyebrow">YOUR PERSONAL SHORTLIST</p><h1>Saved posts<span className="accent-dot">.</span></h1><p className="section-sub">Sign in to keep community opportunities saved across your devices.</p></div>
    <div className="empty-state saved-signin-empty"><Image src="/images/werk-empty-sign-in.png" alt="" width={1254} height={1254} sizes="(max-width: 700px) 70vw, 240px" /><h2>Sign in to see Saved Posts.</h2><p>Appreciate or bookmark posts while signed in to find them here.</p><CommunitySignInButton enabled={isAuthenticationConfigured}/></div>
  </section>;
  let posts;
  try { posts = await getSavedCommunityPosts(userId); }
  catch { return <section className="listing-page wrap saved-posts-page"><div className="page-heading"><p className="eyebrow">YOUR PERSONAL SHORTLIST</p><h1>Saved posts<span className="accent-dot">.</span></h1></div><div className="empty-state job-feed-error" role="alert"><h2>Saved Posts are temporarily unavailable.</h2><p>We couldn’t retrieve your saved opportunities. Please try again shortly.</p></div></section>; }
  return <section className="listing-page wrap saved-posts-page">
    <div className="page-heading"><p className="eyebrow">YOUR PERSONAL SHORTLIST</p><h1>Saved posts<span className="accent-dot">.</span></h1><p className="section-sub">Keep community opportunities you want to return to.</p></div>
    {posts.length ? <div className="community-post-list">{posts.map((post) => <CommunityPostCard key={post.id} post={post} />)}</div> : <div className="empty-state"><Image src="/images/werk-empty-saved-posts.png" alt="" width={1254} height={1254} sizes="(max-width: 700px) 70vw, 240px" /><h2>No saved posts yet.</h2><p>Save opportunities you&apos;re interested in and find them here whenever you need them.</p><Link className="button-secondary" href="/#community-feed-heading">Explore opportunities</Link></div>}
  </section>;
}
