"use client";

import type { CommunityPost } from "@/types/community-post";
import { CommunityFeed } from "@/components/community-feed";
import { CommunityPostComposer } from "@/components/community-post-composer";

export function CommunityExperience({ posts, developmentPreview, authEnabled, state, nextCursor }: { posts: CommunityPost[]; developmentPreview: boolean; authEnabled: boolean; state: "ready" | "empty" | "error"; nextCursor: string | null }) {
  return <main className="community-content wrap">
    <CommunityPostComposer authEnabled={authEnabled} />
    <CommunityFeed posts={posts} developmentPreview={developmentPreview} state={state} nextCursor={nextCursor} />
  </main>;
}
