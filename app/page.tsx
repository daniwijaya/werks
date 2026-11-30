import Image from "next/image";
import { CommunityExperience } from "@/components/community-experience";
import { communityPostFixtures } from "@/data/community-post-fixtures";
import { getHomepageCommunityPosts } from "@/lib/community-feed";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";
import { getPublishedCommunityPosts } from "@/lib/community-posts";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const developmentPreview = process.env.NODE_ENV === "development" && process.env.COMMUNITY_USE_FIXTURES === "true";
  let posts = developmentPreview ? getHomepageCommunityPosts("development", communityPostFixtures).posts : [];
  let state: "ready" | "empty" | "error" = "ready";
  let nextCursor: string | null = null;
  if (!developmentPreview) {
    if (!process.env.DATABASE_URL) state = "error";
    else {
      try {
        const session = isAuthenticationConfigured ? await auth() : null;
        const page = await getPublishedCommunityPosts({ viewerUserId: session?.user?.id });
        posts = page.posts;
        nextCursor = page.nextCursor;
        if (!posts.length) state = "empty";
      } catch {
        posts = [];
        state = "error";
      }
    }
  }

  return <>
    <section className="home-hero wrap community-hero">
      <div className="hero-art" aria-hidden="true">
        <Image src="/images/werk-hero-illustration.png" alt="" fill priority sizes="(max-width: 700px) 90vw, 56vw" />
      </div>
      <div className="hero-copy">
        <h1>Make good things <em>WERKS.</em></h1>
        <p className="hero-sub">A space for designers to share and discover job opportunities across Indonesia.</p>
      </div>
    </section>
    <CommunityExperience posts={posts} developmentPreview={developmentPreview} authEnabled={isAuthenticationConfigured} state={state} nextCursor={nextCursor} />
  </>;
}
