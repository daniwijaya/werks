import { and, eq, inArray, sql } from "drizzle-orm";
import type { getDatabase } from "../db/client.ts";
import {
  accounts, communityAccountRestrictions, communityModerationEvents, communityPostAppreciations,
  communityPostBookmarks, communityPostReports, communityPosts, privacyDeletionOperations,
  privacyRequestEvents, privacyRequests, users,
} from "../db/schema.ts";
import { buildPrivacyExport, validatePrivacyExportRequest } from "./privacy-data-export.ts";

type Database = ReturnType<typeof getDatabase>["db"];

/** Read only the verified request owner's allowlisted fields under one repeatable snapshot. */
export async function collectPrivacyExport(db: Database, requestId: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
    const [candidate] = await tx.select({
      id: privacyRequests.id,
      reference: privacyRequests.reference,
      requestType: privacyRequests.requestType,
      status: privacyRequests.status,
      identityVerificationStatus: privacyRequests.identityVerificationStatus,
      requesterUserId: privacyRequests.requesterUserId,
      databaseName: sql<string>`current_database()`.as("database_name"),
    }).from(privacyRequests).where(eq(privacyRequests.id, requestId)).limit(1);
    if (candidate?.databaseName !== "neondb") throw new Error("development_database_identity_mismatch");
    const eligible = validatePrivacyExportRequest(candidate);
    if (!eligible.allowed) throw new Error(eligible.code);
    const targetUserId = eligible.targetUserId;
    const [activeDeletion] = await tx.select({ id: privacyDeletionOperations.id }).from(privacyDeletionOperations).where(and(
      eq(privacyDeletionOperations.targetUserId, targetUserId),
      inArray(privacyDeletionOperations.status, ["waiting", "processing", "blocked"]),
    )).limit(1);
    if (activeDeletion) throw new Error("active_deletion_operation_export_blocked");
    const [profile] = await tx.select({
      name: users.name, email: users.email, image: users.image, createdAt: users.createdAt, updatedAt: users.updatedAt,
    }).from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!profile) throw new Error("linked_account_not_found");

    const [databaseClock] = await tx.select({ generatedAt: sql<string>`now()`.as("generated_at") })
      .from(users).where(eq(users.id, targetUserId)).limit(1);
    const [authProviders, posts, appreciations, bookmarks, reports, moderationActions, restrictions, requestRows] = await Promise.all([
      tx.select({ provider: accounts.provider, type: accounts.type }).from(accounts).where(eq(accounts.userId, targetUserId)),
      tx.select({
        id: communityPosts.id, content: communityPosts.content, externalUrl: communityPosts.externalUrl,
        externalLinkText: communityPosts.externalLinkText, category: communityPosts.category, status: communityPosts.status,
        moderationStatus: communityPosts.moderationStatus, createdAt: communityPosts.createdAt,
        updatedAt: communityPosts.updatedAt, publishedAt: communityPosts.publishedAt, expiresAt: communityPosts.expiresAt,
        moderatedAt: communityPosts.moderatedAt,
      }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId)),
      tx.select({ postId: communityPostAppreciations.postId, createdAt: communityPostAppreciations.createdAt })
        .from(communityPostAppreciations).where(eq(communityPostAppreciations.userId, targetUserId)),
      tx.select({ postId: communityPostBookmarks.postId, createdAt: communityPostBookmarks.createdAt })
        .from(communityPostBookmarks).where(eq(communityPostBookmarks.userId, targetUserId)),
      tx.select({ publicReference: communityPostReports.publicReference, reason: communityPostReports.reason, createdAt: communityPostReports.createdAt })
        .from(communityPostReports).where(eq(communityPostReports.reporterUserId, targetUserId)),
      tx.select({
        action: communityModerationEvents.action, reasonCode: communityModerationEvents.reasonCode,
        previousStatus: communityModerationEvents.previousStatus, newStatus: communityModerationEvents.newStatus,
        createdAt: communityModerationEvents.createdAt,
      }).from(communityModerationEvents).where(eq(communityModerationEvents.subjectUserId, targetUserId)),
      tx.select({
        restrictionType: communityAccountRestrictions.restrictionType, active: communityAccountRestrictions.active,
        startsAt: communityAccountRestrictions.startsAt, expiresAt: communityAccountRestrictions.expiresAt,
        reasonCode: communityAccountRestrictions.reasonCode,
      }).from(communityAccountRestrictions).where(eq(communityAccountRestrictions.userId, targetUserId)),
      tx.select({
        id: privacyRequests.id, reference: privacyRequests.reference, requestType: privacyRequests.requestType,
        status: privacyRequests.status, receivedAt: privacyRequests.receivedAt, verifiedAt: privacyRequests.verifiedAt,
        resolvedAt: privacyRequests.resolvedAt,
      }).from(privacyRequests).where(eq(privacyRequests.requesterUserId, targetUserId)),
    ]);
    const requestIds = requestRows.map((row) => row.id);
    const requestEvents = requestIds.length
      ? await tx.select({ requestId: privacyRequestEvents.requestId, action: privacyRequestEvents.action, reasonCode: privacyRequestEvents.reasonCode, createdAt: privacyRequestEvents.createdAt })
        .from(privacyRequestEvents).where(inArray(privacyRequestEvents.requestId, requestIds))
      : [];
    const generatedAt = new Date(databaseClock.generatedAt);
    if (!Number.isFinite(generatedAt.getTime())) throw new Error("database_clock_unavailable");
    const payload = buildPrivacyExport({
      generatedAt: generatedAt.toISOString(), requestReference: candidate.reference, profile,
      authProviders, posts, appreciations, bookmarks, submittedReports: reports, moderationActions,
      accountRestrictions: restrictions,
      privacyRequests: requestRows.map((request) => ({
        ...request,
        events: requestEvents.filter((event) => event.requestId === request.id),
      })),
    });
    return { payload, requestReference: candidate.reference, targetUserId };
  });
}

/** Revalidate under the account-scoped lock and append only a minimized audit event. */
export async function appendPrivacyExportAudit(db: Database, requestId: string, targetUserId: string, adminUserId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${targetUserId}`}, 0))`);
    const [activeDeletion] = await tx.select({ id: privacyDeletionOperations.id }).from(privacyDeletionOperations).where(and(
      eq(privacyDeletionOperations.targetUserId, targetUserId),
      inArray(privacyDeletionOperations.status, ["waiting", "processing", "blocked"]),
    )).limit(1);
    if (activeDeletion) throw new Error("active_deletion_operation_export_blocked");
    const [request] = await tx.select({
      requestType: privacyRequests.requestType, status: privacyRequests.status,
      identityVerificationStatus: privacyRequests.identityVerificationStatus, requesterUserId: privacyRequests.requesterUserId,
    }).from(privacyRequests).where(eq(privacyRequests.id, requestId)).for("update").limit(1);
    const eligibility = validatePrivacyExportRequest(request);
    if (!eligibility.allowed || eligibility.targetUserId !== targetUserId) throw new Error("request_changed_before_audit");
    await tx.insert(privacyRequestEvents).values({
      requestId, actorUserId: adminUserId, action: "data_export_file_created",
      reasonCode: "encrypted_local_json", note: "Encrypted export created locally; delivery remains pending.",
    });
  });
}
