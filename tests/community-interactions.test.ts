import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { safeErrorSummary } from "../lib/safe-logging.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("safe error summaries never include error messages or credential values", () => {
  const secret = "not-a-real-credential-that-must-not-be-logged";
  const summary = safeErrorSummary(new Error(`request failed for postgresql://user:${secret}@host/db`));
  assert.equal(summary, "Operation failed (Error).");
  assert.doesNotMatch(summary, /not-a-real-credential|postgresql|credential/);
});

test("appreciations and bookmarks are durable unique private relationships", () => {
  const schema = source("../db/schema.ts");
  const interactions = source("../lib/community-interactions.ts");
  const route = source("../app/api/community/posts/[id]/interactions/route.ts");
  assert.match(schema, /communityPostAppreciations = pgTable/);
  assert.match(schema, /communityPostBookmarks = pgTable/);
  assert.match(schema, /community_post_appreciations_pk/);
  assert.match(schema, /community_post_bookmarks_pk/);
  assert.match(interactions, /onConflictDoNothing/);
  assert.match(interactions, /tx\.delete\(table\)/);
  assert.match(route, /const userId = \(await auth\(\)\)\?\.user\?\.id/);
  assert.doesNotMatch(route, /value\.userId/);
  assert.match(route, /requireSameOrigin\(request\)/);
});

test("reports support anonymous and signed-in reporters with references and human review", () => {
  const schema = source("../db/schema.ts");
  const implementation = source("../lib/community-interactions.ts");
  const route = source("../app/api/community/posts/[id]/report/route.ts");
  assert.match(schema, /community_post_reports_post_reporter_uidx/);
  assert.match(schema, /community_post_reports_reporter_created_idx/);
  assert.match(implementation, /COMMUNITY_MAX_REPORTS_PER_DAY/);
  assert.match(schema, /community_post_reports_post_anon_uidx/);
  assert.match(implementation, /publicReference/);
  assert.match(implementation, /awaiting_human_review/);
  assert.match(implementation, /ANONYMOUS_REPORTS_PER_DAY/);
  assert.match(implementation, /getAnonymousReporterHashCandidates/);
  assert.match(implementation, /communityModerationEvents/);
  assert.match(implementation, /postRecent/);
  assert.match(implementation, /onConflictDoNothing/);
  assert.match(route, /const userId = \(await auth\(\)\)\?\.user\?\.id \?\? null/);
  assert.match(route, /createAnonymousReporterToken/);
  assert.match(route, /maxAge: 60 \* 60 \* 24/);
  assert.match(source("../components/community-post-card.tsx"), /Report reference/);
  assert.doesNotMatch(route, /Sign in to report/);
  assert.doesNotMatch(implementation, /moderateWithOpenAI|checkUrlWithWebRisk/);
});

test("automatic report hiding requires high-confidence provider signals and is reversible", () => {
  const implementation = source("../lib/community-interactions.ts");
  const publication = source("../lib/community-publication.ts");
  const schema = source("../db/schema.ts");
  assert.match(implementation, /hasHighConfidenceSafetySignal\(post\.moderationMetadata\)/);
  assert.match(source("../lib/community-moderation.ts"), /SOCIAL_ENGINEERING/);
  assert.match(implementation, /status: "temporarily_hidden"/);
  assert.match(schema, /"temporarily_hidden"/);
  assert.match(publication, /"removed", "temporarily_hidden"/);
  assert.match(implementation, /community-report:anonymous-global/);
  assert.match(source("../app/api/community/reports/[id]/retry/route.ts"), /automated report retries are unavailable/i);
});

test("admin moderation APIs enforce server allowlisting and record report decisions", () => {
  const page = source("../app/admin/moderation/page.tsx");
  const reports = source("../app/api/community/admin/reports/route.ts");
  const decision = source("../app/api/community/admin/reports/[id]/route.ts");
  const history = source("../app/api/community/admin/history/route.ts");
  assert.match(page, /isCommunityAdmin\(userId\)/);
  assert.match(reports, /isCommunityAdmin\(userId\)/);
  assert.match(decision, /isCommunityAdmin\(userId\)/);
  assert.match(history, /isCommunityAdmin\(userId\)/);
  assert.match(decision, /communityModerationEvents/);
  assert.match(decision, /readJsonBody\(request, 4_000\)/);
});

test("external community links require an accessible safety confirmation", () => {
  const link = source("../components/external-link-safety.tsx");
  assert.match(link, /Stay sharp\. Stay safe\./);
  assert.match(link, /Verify the company and recruiter/);
  assert.match(link, /Never pay upfront recruitment fees/);
  assert.match(link, /Protect your personal information/);
  assert.match(link, /Read our Disclaimer/);
  assert.match(link, /Continue to website/);
  assert.match(link, /rel="noopener noreferrer"/);
});

test("saved posts are private and only load currently public posts", () => {
  const loader = source("../lib/community-posts.ts");
  const route = source("../app/api/community/bookmarks/route.ts");
  const page = source("../app/saved/page.tsx");
  const signInButton = source("../components/community-sign-in-button.tsx");
  assert.match(loader, /getSavedCommunityPosts\(userId: string\)/);
  assert.match(loader, /eq\(communityPostBookmarks\.userId, userId\)/);
  assert.match(loader, /eq\(communityPosts\.status, "published"\)/);
  assert.match(loader, /eq\(communityPosts\.moderationStatus, "approved"\)/);
  assert.match(route, /const userId = \(await auth\(\)\)\?\.user\?\.id/);
  assert.match(page, /No saved posts yet\./);
  assert.match(page, /CommunitySignInButton/);
  assert.match(signInButton, /signIn\("google"/);
  assert.match(page, /CommunityPostCard/);
  assert.match(source("../app/saved-jobs/page.tsx"), /redirect\("\/saved"\)/);
});

test("share menu keeps consistent options while disabling unsupported native sharing", () => {
  const loader = source("../lib/community-posts.ts");
  const page = source("../app/posts/[id]/page.tsx");
  const card = source("../components/community-post-card.tsx");
  assert.match(loader, /getPublicCommunityPostById/);
  assert.match(page, /safeExcerpt/);
  assert.match(page, /notFound\(\)/);
  assert.doesNotMatch(page, /authorName[\s\S]*openGraph|openGraph[\s\S]*authorName/);
  assert.match(card, /aria-haspopup="menu"/);
  assert.match(card, /role="menu"/);
  assert.match(card, /role="menuitem"/);
  assert.match(card, /navigator\.clipboard\.writeText/);
  assert.match(card, /document\.execCommand\("copy"\)/);
  assert.match(card, /Link copied!/);
  assert.match(card, /https:\/\/wa\.me\/\?text=\$\{encodeURIComponent\(message\)\}/);
  assert.match(card, /setSupportsNativeShare\(typeof navigator !== "undefined" && typeof navigator\.share === "function"\)/);
  assert.match(card, /disabled=\{!supportsNativeShare\}/);
  assert.match(card, /error\.name === "AbortError"/);
  assert.match(card, /new URL\(`\/posts\/\$\{post\.id\}`, window\.location\.origin\)/);
  assert.match(card, /process\.env\.NODE_ENV === "production"/);
  assert.match(card, /event\.key === "Escape"/);
  assert.match(card, /closeOnOutsidePointer/);
  assert.doesNotMatch(card, /https:\/\/wa\.me[\s\S]*job\/\$\{post\.id\}/);
});

test("admin restore requires allowlisting and re-runs moderation; emergency removal remains available", () => {
  const restore = source("../app/api/community/admin/posts/[id]/restore/route.ts");
  const publication = source("../lib/community-publication.ts");
  const remove = source("../app/api/community/admin/posts/[id]/remove/route.ts");
  assert.match(restore, /isCommunityAdmin\(userId\)/);
  assert.match(publication, /restoreCommunityPostForReassessment/);
  assert.match(publication, /processCommunitySubmission\(post\.authorId, input, postId\)/);
  assert.match(remove, /isCommunityAdmin\(userId\)/);
  assert.match(publication, /admin_restore_reassessment_started/);
});

test("C5 migration is additive and excludes job/source table changes", () => {
  const migration = source("../drizzle/0011_community_c5_interactions.sql");
  assert.match(migration, /CREATE TABLE "community_post_appreciations"/);
  assert.match(migration, /CREATE TABLE "community_post_bookmarks"/);
  assert.match(migration, /CREATE TABLE "community_post_reports"/);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN|TYPE)/i);
  assert.doesNotMatch(migration, /ALTER TABLE "(?:jobs|job_sources)"/);
});

test("Phase 2 migrations preserve existing report rows and avoid destructive cleanup", () => {
  const migration = [12, 13, 14, 15, 16].map((number) => source(`../drizzle/${String(number).padStart(4, "0")}_${number === 12 ? "loud_sersi" : number === 13 ? "futuristic_cassandra_nova" : number === 14 ? "spooky_agent_brand" : number === 15 ? "lumpy_siren" : "friendly_strong_guy"}.sql`)).join("\n");
  assert.match(migration, /UPDATE "community_post_reports" SET "public_reference"/);
  assert.match(migration, /CREATE TABLE "community_moderation_events"/);
  assert.match(migration, /ADD VALUE 'temporarily_hidden'/);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN)\s+"(?:community_posts|community_post_reports|community_moderation_events)"/i);
  assert.doesNotMatch(migration, /DELETE\s+FROM\s+"community_post_reports"/i);
});
