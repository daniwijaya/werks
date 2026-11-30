import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { CommunityPostCard } from "@/components/community-post-card";
import { getPublicCommunityPostById } from "@/lib/community-posts";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";

export const dynamic = "force-dynamic";

function safeExcerpt(value: string) {
  return value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const post = await getPublicCommunityPostById(id);
    if (!post) return { title: "Post unavailable | WERKS" };
    const description = safeExcerpt(post.text) || "A creative opportunity shared with the WERKS community.";
    return { title: "Community opportunity | WERKS", description, openGraph: { title: "Community opportunity | WERKS", description, type: "article", url: `/posts/${id}` } };
  } catch { return { title: "Community opportunity | WERKS" }; }
}

export default async function CommunityPostPermalink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewerId = isAuthenticationConfigured ? (await auth())?.user?.id : undefined;
  let post;
  try { post = await getPublicCommunityPostById(id, viewerId); } catch { notFound(); }
  if (!post) notFound();
  return <main className="listing-page wrap community-permalink-page">
    <Link className="back-link" href="/#community-feed-heading">← Back to Community Feed</Link>
    <section className="community-post-list" aria-label="Shared community post"><CommunityPostCard post={post} /></section>
  </main>;
}
