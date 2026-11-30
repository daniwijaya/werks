import type { getDatabase } from "../db/client.ts";
import {
  accounts, communityAccountRestrictions, communityModerationEvents, communityPostAppreciations,
  communityPostAttachments, communityPostBookmarks, communityPostReports, communityPosts,
  communityPostAuditEvents, communityUploads, privacyRequestEvents, privacyRequests, sessions, users,
} from "../db/schema.ts";
import { eq, or, sql } from "drizzle-orm";


type ReadExecutor = Pick<ReturnType<typeof getDatabase>["db"], "select">;

const countRows = async (query: PromiseLike<{ count: number }[]>) => Number((await query)[0]?.count ?? 0);

/** Counts database rows that would be affected. Caller supplies a read-only consistent-snapshot transaction. */
export async function collectDeletionDryRunCounts(db: ReadExecutor, targetUserId: string) {
  const [counts, postStatusCounts] = await Promise.all([
    Promise.all([
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(users).where(eq(users.id, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(accounts).where(eq(accounts.userId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(sessions).where(eq(sessions.userId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostAttachments).innerJoin(communityPosts, eq(communityPostAttachments.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostAuditEvents).innerJoin(communityPosts, eq(communityPostAuditEvents.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostAuditEvents).where(eq(communityPostAuditEvents.actorUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityUploads).where(eq(communityUploads.ownerUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostAppreciations).where(eq(communityPostAppreciations.userId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostAppreciations).innerJoin(communityPosts, eq(communityPostAppreciations.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostBookmarks).where(eq(communityPostBookmarks.userId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostBookmarks).innerJoin(communityPosts, eq(communityPostBookmarks.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostReports).where(eq(communityPostReports.reporterUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityPostReports).innerJoin(communityPosts, eq(communityPostReports.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityModerationEvents).where(eq(communityModerationEvents.actorUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityModerationEvents).where(eq(communityModerationEvents.subjectUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityModerationEvents).innerJoin(communityPosts, eq(communityModerationEvents.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(communityAccountRestrictions).where(eq(communityAccountRestrictions.userId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(privacyRequests).where(eq(privacyRequests.requesterUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(privacyRequestEvents).innerJoin(privacyRequests, eq(privacyRequestEvents.requestId, privacyRequests.id)).where(eq(privacyRequests.requesterUserId, targetUserId))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(privacyRequests).where(or(eq(privacyRequests.createdByUserId, targetUserId), eq(privacyRequests.updatedByUserId, targetUserId)))),
      countRows(db.select({ count: sql<number>`count(*)::int` }).from(privacyRequestEvents).where(eq(privacyRequestEvents.actorUserId, targetUserId))),
    ]),
    db.select({ status: communityPosts.status, count: sql<number>`count(*)::int` }).from(communityPosts)
      .where(eq(communityPosts.authorId, targetUserId)).groupBy(communityPosts.status),
  ]);

  const [profile, oauthConnections, activeSessions, posts, attachmentRows, postAuditRows, postAuditActorRows, uploadRows, appreciationsGiven, appreciationsOnPosts,
    bookmarksSaved, bookmarksOnPosts, reportsSubmitted, reportsOnPosts, moderationActions, moderationSubjectEvents,
    moderationEventsOnPosts, restrictionRows, relatedPrivacyRequests, relatedPrivacyEvents, privacyRequestsCreatedOrUpdated, privacyRequestEventsByAccount] = counts;
  return {
    accountProfile: profile,
    oauthConnections,
    activeSessions,
    authoredPosts: posts,
    authoredPostStatus: Object.fromEntries(postStatusCounts.map(({ status, count }) => [status, Number(count)])),
    postAttachmentRecords: attachmentRows,
    postAuditEvents: postAuditRows,
    postAuditEventsByAccount: postAuditActorRows,
    uploadRecordsAndPrivateObjectReferences: uploadRows,
    appreciationsByAccount: appreciationsGiven,
    appreciationsOnAuthoredPosts: appreciationsOnPosts,
    bookmarksByAccount: bookmarksSaved,
    bookmarksOnAuthoredPosts: bookmarksOnPosts,
    reportsSubmittedByAccount: reportsSubmitted,
    reportsOnAuthoredPosts: reportsOnPosts,
    moderationActionsByAccount: moderationActions,
    moderationEventsAboutAccount: moderationSubjectEvents,
    moderationEventsOnAuthoredPosts: moderationEventsOnPosts,
    accountRestrictionState: restrictionRows,
    linkedPrivacyRequests: relatedPrivacyRequests,
    linkedPrivacyRequestEvents: relatedPrivacyEvents,
    privacyRequestsCreatedOrUpdatedByAccount: privacyRequestsCreatedOrUpdated,
    privacyRequestEventsByAccount,
  };
}
