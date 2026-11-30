import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("public submission requires same-origin authenticated server handling and rejects image publishing", () => {
  const route = source("../app/api/community/posts/route.ts");
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /const userId = \(await auth\(\)\)\?\.user\?\.id/);
  assert.match(route, /processCommunitySubmission\(userId, input\)/);
  assert.match(route, /IMAGE_PUBLICATION_DISABLED/);
  assert.doesNotMatch(route, /status:\s*["']published["']/);
});

test("image attachments stay disabled in the MVP while their storage adapter remains available", () => {
  const feature = source("../lib/community-features.ts");
  const composer = source("../components/community-post-composer.tsx");
  const uploadRoute = source("../app/api/community/uploads/route.ts");
  const completeRoute = source("../app/api/community/uploads/[id]/complete/route.ts");
  const storage = source("../lib/community-storage.ts");
  assert.match(feature, /COMMUNITY_IMAGE_ATTACHMENTS_ENABLED\s*=\s*false/);
  assert.match(composer, /COMMUNITY_IMAGE_ATTACHMENTS_ENABLED && <button/);
  assert.match(composer, /without-image-attachment/);
  assert.match(uploadRoute, /if \(!COMMUNITY_IMAGE_ATTACHMENTS_ENABLED\)/);
  assert.match(completeRoute, /if \(!COMMUNITY_IMAGE_ATTACHMENTS_ENABLED\)/);
  assert.match(storage, /createPrivateImageUpload/);
});

test("publication writes pending first and publishes only after mandatory provider checks", () => {
  const publication = source("../lib/community-publication.ts");
  assert.match(publication, /"pending_moderation"/);
  assert.match(publication, /moderateWithOpenAI\(moderationInput\)/);
  assert.match(publication, /urlCheck\.outcome === "unavailable"/);
  assert.match(publication, /outcome === "approved" \? "published"/);
  assert.match(publication, /MAX_MODERATION_ATTEMPTS/);
  assert.match(publication, /contentFingerprint/);
});

test("clients cannot choose publication status and edits/deletes enforce ownership", () => {
  const input = source("../lib/community-input.ts");
  const editDelete = source("../app/api/community/posts/[id]/route.ts");
  const admin = source("../app/api/community/admin/posts/[id]/remove/route.ts");
  assert.match(input, /acceptedKeys = new Set/);
  assert.doesNotMatch(input, /"status"/);
  assert.match(editDelete, /processCommunitySubmission\(userId, input, id\)/);
  assert.match(editDelete, /removeCommunityPost\(id, userId, "author_removed"\)/);
  assert.match(admin, /isCommunityAdmin\(userId\)/);
  assert.match(admin, /"admin_removed"/);
});

test("audit records and expired-publication behavior are present", () => {
  const schema = source("../db/schema.ts");
  const migration = source("../drizzle/0010_community_c4_moderation.sql");
  const loader = source("../lib/community-posts.ts");
  assert.match(schema, /communityPostAuditEvents = pgTable/);
  assert.match(migration, /CREATE TABLE "community_post_audit_events"/);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN|TYPE)/i);
  assert.match(loader, /eq\(communityPosts\.status, "published"\)/);
  assert.match(loader, /eq\(communityPosts\.moderationStatus, "approved"\)/);
  assert.match(loader, /communityPosts\.expiresAt, now/);
});

test("homepage fixtures are opt-in in development and live posts use the Neon loader", () => {
  const homepage = source("../app/page.tsx");
  assert.match(homepage, /COMMUNITY_USE_FIXTURES === "true"/);
  assert.match(homepage, /getPublishedCommunityPosts\(/);
  assert.match(homepage, /posts = \[\];\s*state = "error"/);
});
