import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import * as schema from "../db/schema.ts";
import { users } from "../db/schema.ts";
import { collectDeletionDryRunCounts } from "../lib/privacy-deletion-dry-run.ts";
import { collectDeletionManifest } from "../lib/privacy-deletion-manifest.ts";

const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const enabled = process.env.WERKS_RUN_DEV_DB_FIXTURE_TEST === "true";

test("dry-run counts match isolated synthetic Neon development fixtures and leave no records", { skip: !enabled }, async () => {
  const pooled = new URL(process.env.DATABASE_URL ?? "");
  const direct = new URL(process.env.DIRECT_URL ?? "");
  assert.equal(pooled.hostname, pooledHost, "refusing fixture test: pooled endpoint is not werks-c3-dev");
  assert.equal(direct.hostname, directHost, "refusing fixture test: direct endpoint is not werks-c3-dev");
  assert.equal(pooled.pathname, "/neondb");
  assert.equal(direct.pathname, "/neondb");

  const { client, db } = getDatabase();
  const [database] = await client`select current_database() as name`;
  assert.equal(database.name, "neondb");
  const [tables] = await client`select
    to_regclass('public.users') is not null as users,
    to_regclass('public.accounts') is not null as accounts,
    to_regclass('public.sessions') is not null as sessions,
    to_regclass('public.community_posts') is not null as posts,
    to_regclass('public.community_post_attachments') is not null as attachments,
    to_regclass('public.community_uploads') is not null as uploads,
    to_regclass('public.community_post_appreciations') is not null as appreciations,
    to_regclass('public.community_post_bookmarks') is not null as bookmarks,
    to_regclass('public.community_post_reports') is not null as reports,
    to_regclass('public.community_moderation_events') is not null as moderation,
    to_regclass('public.community_account_restrictions') is not null as restrictions,
    to_regclass('public.privacy_requests') is not null as privacy_requests,
    to_regclass('public.privacy_request_events') is not null as privacy_events`;
  assert.ok(Object.values(tables).every(Boolean), "development schema is incomplete");

  const targetId = `dry-run-target-${randomUUID()}`;
  const peerId = `dry-run-peer-${randomUUID()}`;
  const postDraftId = randomUUID();
  const postPublishedId = randomUUID();
  const peerPostId = randomUUID();
  const requestId = randomUUID();
  const requestReference = `WERKS-DRYRUN-${randomUUID()}`;
  const providerAccountId = `dry-run-google-${randomUUID()}`;
  const reportReferenceA = `DRYRUN-${randomUUID()}`;
  const reportReferenceB = `DRYRUN-${randomUUID()}`;
  const now = new Date();
  const rollback = new Error("DRY_RUN_FIXTURE_ROLLBACK");

  try {
    await db.transaction(async (tx) => {
      await tx.insert(users).values([
        { id: targetId, name: "Synthetic dry-run target" },
        { id: peerId, name: "Synthetic dry-run peer" },
      ]);
      await tx.insert(schema.accounts).values({ userId: targetId, type: "oauth", provider: "google", providerAccountId });
      await tx.insert(schema.sessions).values({ sessionToken: randomUUID(), userId: targetId, expires: new Date(now.getTime() + 60_000) });
      await tx.insert(schema.communityPosts).values([
        { id: postDraftId, authorId: targetId, content: "Synthetic draft", status: "draft" },
        { id: postPublishedId, authorId: targetId, content: "Synthetic published post", status: "published" },
        { id: peerPostId, authorId: peerId, content: "Synthetic peer post", status: "published" },
      ]);
      await tx.insert(schema.communityPostAttachments).values({ postId: postPublishedId, objectKey: `dry-run/${randomUUID()}`, contentType: "image/png", byteSize: 128, visibility: "approved" });
      await tx.insert(schema.communityUploads).values({ ownerUserId: targetId, objectKey: `dry-run/${randomUUID()}`, declaredContentType: "image/png", expectedSize: 128, expiresAt: new Date(now.getTime() + 60_000) });
      await tx.insert(schema.communityPostAppreciations).values([
        { postId: peerPostId, userId: targetId }, { postId: postPublishedId, userId: peerId },
      ]);
      await tx.insert(schema.communityPostBookmarks).values([
        { postId: peerPostId, userId: targetId }, { postId: postPublishedId, userId: peerId },
      ]);
      await tx.insert(schema.communityPostReports).values([
        { postId: peerPostId, reporterUserId: targetId, publicReference: reportReferenceA, reason: "other" },
        { postId: postPublishedId, reporterUserId: peerId, publicReference: reportReferenceB, reason: "other" },
      ]);
      await tx.insert(schema.communityModerationEvents).values([
        { actorUserId: targetId, subjectUserId: peerId, actorType: "admin", action: "synthetic_test" },
        { actorUserId: peerId, subjectUserId: targetId, actorType: "admin", action: "synthetic_test" },
      ]);
      await tx.insert(schema.communityAccountRestrictions).values({ userId: targetId, restrictionType: "suspended", reasonCode: "synthetic_test", expiresAt: new Date(now.getTime() + 60_000) });
      await tx.insert(schema.privacyRequests).values({ id: requestId, reference: requestReference, requestType: "deletion", status: "in_progress", identityVerificationStatus: "verified", requesterUserId: targetId });
      await tx.insert(schema.privacyRequestEvents).values({ requestId, actorUserId: targetId, action: "synthetic_fixture" });

      const counts = await collectDeletionDryRunCounts(tx, targetId);
      assert.deepEqual(counts, {
        accountProfile: 1, oauthConnections: 1, activeSessions: 1, authoredPosts: 2,
        authoredPostStatus: { draft: 1, published: 1 }, postAttachmentRecords: 1,
        postAuditEvents: 0, postAuditEventsByAccount: 0,
        uploadRecordsAndPrivateObjectReferences: 1, appreciationsByAccount: 1,
        appreciationsOnAuthoredPosts: 1, bookmarksByAccount: 1, bookmarksOnAuthoredPosts: 1,
        reportsSubmittedByAccount: 1, reportsOnAuthoredPosts: 1, moderationActionsByAccount: 1,
        moderationEventsAboutAccount: 1, moderationEventsOnAuthoredPosts: 0,
        accountRestrictionState: 1, linkedPrivacyRequests: 1,
        linkedPrivacyRequestEvents: 1, privacyRequestsCreatedOrUpdatedByAccount: 0,
        privacyRequestEventsByAccount: 1,
      });

      const manifestBefore = await collectDeletionManifest(tx, requestId, targetId);
      assert.ok(/^[a-f0-9]{64}$/.test(manifestBefore.manifestDigest));
      assert.ok(manifestBefore.identityRecordCount > 0);

      // Change a synthetic OAuth identity value without changing row counts.
      // The exact affected-record manifest must still detect this drift.
      await tx.update(schema.accounts)
        .set({ providerAccountId: `${providerAccountId}-changed` })
        .where(eq(schema.accounts.userId, targetId));
      const manifestAfter = await collectDeletionManifest(tx, requestId, targetId);
      assert.deepEqual(manifestAfter.counts, manifestBefore.counts);
      assert.equal(manifestAfter.identityRecordCount, manifestBefore.identityRecordCount);
      assert.notEqual(manifestAfter.manifestDigest, manifestBefore.manifestDigest);
      assert.doesNotMatch(JSON.stringify(manifestBefore), /dry-run-google-/);
      assert.doesNotMatch(JSON.stringify(manifestAfter), /dry-run-google-/);

      const otherRequestManifest = await collectDeletionManifest(tx, randomUUID(), targetId);
      assert.notEqual(otherRequestManifest.manifestDigest, manifestAfter.manifestDigest);
      const otherTargetManifest = await collectDeletionManifest(tx, requestId, peerId);
      assert.notEqual(otherTargetManifest.manifestDigest, manifestAfter.manifestDigest);
      throw rollback;
    });
    const [remaining] = await db.select({ id: users.id }).from(users).where(eq(users.id, targetId)).limit(1);
    assert.equal(remaining, undefined, "fixture transaction must roll back without deleting any pre-existing account");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== rollback.message) throw error;
  } finally {
    await client.end({ timeout: 5 });
  }
});
