import { createHash } from "node:crypto";
import { eq, inArray, or } from "drizzle-orm";
import {
  accounts, communityAccountRestrictions, communityModerationEvents, communityPostAppreciations,
  communityPostAttachments, communityPostAuditEvents, communityPostBookmarks, communityPostReports,
  communityPosts, communityUploads, privacyRequestEvents, privacyRequests, sessions, users,
} from "../db/schema.ts";
import type { getDatabase } from "../db/client.ts";
import { collectDeletionDryRunCounts } from "./privacy-deletion-dry-run.ts";

type ReadExecutor = Pick<ReturnType<typeof getDatabase>["db"], "select">;
type IdentityRow = Record<string, unknown>;
const digestRows = (rows: IdentityRow[]) => rows.map((row) => Object.keys(row).sort().map((key) => `${key}=${String(row[key] ?? "")}`).join("&"));

/** Digest exact affected row identities without returning them to the browser or persisting a raw list. */
export async function collectDeletionManifest(db: ReadExecutor, requestId: string, targetUserId: string) {
  const counts = await collectDeletionDryRunCounts(db, targetUserId);
  const hashSensitive = (value: string) => createHash("sha256").update(value).digest("hex");
  const postRows = await db.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId));
  const postIds = postRows.map(({ id }) => id);
  const requestRows = await db.select({ id: privacyRequests.id }).from(privacyRequests).where(or(
    eq(privacyRequests.requesterUserId, targetUserId), eq(privacyRequests.createdByUserId, targetUserId), eq(privacyRequests.updatedByUserId, targetUserId),
  ));
  const requestIds = requestRows.map(({ id }) => id);
  const postCondition = postIds.length ? inArray(communityPosts.id, postIds) : null;
  const recordSets: [string, Promise<IdentityRow[]>][] = [
    ["users", db.select({ id: users.id }).from(users).where(eq(users.id, targetUserId))],
    ["accounts", db.select({ provider: accounts.provider, providerAccountId: accounts.providerAccountId, refreshToken: accounts.refresh_token, accessToken: accounts.access_token, expiresAt: accounts.expires_at }).from(accounts).where(eq(accounts.userId, targetUserId)).then((rows) => rows.map((row) => ({ provider: row.provider, providerAccountIdHash: hashSensitive(row.providerAccountId), refreshTokenHash: row.refreshToken ? hashSensitive(row.refreshToken) : null, accessTokenHash: row.accessToken ? hashSensitive(row.accessToken) : null, expiresAt: row.expiresAt })))],
    ["sessions", db.select({ sessionToken: sessions.sessionToken }).from(sessions).where(eq(sessions.userId, targetUserId)).then((rows) => rows.map((row) => ({ sessionIdentityHash: hashSensitive(row.sessionToken) })))],
    ["posts", db.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, targetUserId))],
    ["post_attachments", db.select({ id: communityPostAttachments.id, objectKey: communityPostAttachments.objectKey }).from(communityPostAttachments).innerJoin(communityPosts, eq(communityPostAttachments.postId, communityPosts.id)).where(eq(communityPosts.authorId, targetUserId)).then((rows) => rows.map((row) => ({ id: row.id, objectKeyHash: hashSensitive(row.objectKey) })))],
    ["uploads", db.select({ id: communityUploads.id, objectKey: communityUploads.objectKey, processedObjectKey: communityUploads.processedObjectKey }).from(communityUploads).where(eq(communityUploads.ownerUserId, targetUserId)).then((rows) => rows.map((row) => ({ id: row.id, objectKeyHash: hashSensitive(row.objectKey), processedObjectKeyHash: row.processedObjectKey ? hashSensitive(row.processedObjectKey) : null })))],
    ["appreciations", db.select({ postId: communityPostAppreciations.postId, userId: communityPostAppreciations.userId }).from(communityPostAppreciations).where(postCondition ? or(eq(communityPostAppreciations.userId, targetUserId), inArray(communityPostAppreciations.postId, postIds)) : eq(communityPostAppreciations.userId, targetUserId))],
    ["bookmarks", db.select({ postId: communityPostBookmarks.postId, userId: communityPostBookmarks.userId }).from(communityPostBookmarks).where(postCondition ? or(eq(communityPostBookmarks.userId, targetUserId), inArray(communityPostBookmarks.postId, postIds)) : eq(communityPostBookmarks.userId, targetUserId))],
    ["reports", db.select({ id: communityPostReports.id }).from(communityPostReports).where(postCondition ? or(eq(communityPostReports.reporterUserId, targetUserId), inArray(communityPostReports.postId, postIds)) : eq(communityPostReports.reporterUserId, targetUserId))],
    ["post_audit_events", db.select({ id: communityPostAuditEvents.id }).from(communityPostAuditEvents).where(postIds.length
      ? or(eq(communityPostAuditEvents.actorUserId, targetUserId), inArray(communityPostAuditEvents.postId, postIds))
      : eq(communityPostAuditEvents.actorUserId, targetUserId))],
    ["moderation_events", db.select({ id: communityModerationEvents.id }).from(communityModerationEvents).where(postCondition ? or(eq(communityModerationEvents.actorUserId, targetUserId), eq(communityModerationEvents.subjectUserId, targetUserId), inArray(communityModerationEvents.postId, postIds)) : or(eq(communityModerationEvents.actorUserId, targetUserId), eq(communityModerationEvents.subjectUserId, targetUserId)))],
    ["account_restrictions", db.select({ userId: communityAccountRestrictions.userId }).from(communityAccountRestrictions).where(eq(communityAccountRestrictions.userId, targetUserId))],
    ["privacy_requests", db.select({ id: privacyRequests.id }).from(privacyRequests).where(or(
      eq(privacyRequests.requesterUserId, targetUserId), eq(privacyRequests.createdByUserId, targetUserId), eq(privacyRequests.updatedByUserId, targetUserId),
    ))],
    ["privacy_request_events", db.select({ id: privacyRequestEvents.id }).from(privacyRequestEvents).where(requestIds.length
      ? or(eq(privacyRequestEvents.actorUserId, targetUserId), inArray(privacyRequestEvents.requestId, requestIds))
      : eq(privacyRequestEvents.actorUserId, targetUserId))],
  ];
  const entries = await Promise.all(recordSets.map(async ([category, query]) => [category, await query] as const));
  const identities = entries.flatMap(([category, rows]) => digestRows(rows).map((identity) => `${category}:${identity}`)).sort();
  const manifestDigest = createHash("sha256").update(["operation=account_deletion", `request=${requestId}`, `target=${targetUserId}`, ...identities].join("\n")).digest("hex");
  const postAuditEvents = entries.find(([name]) => name === "post_audit_events")?.[1].length ?? 0;
  return { counts: { ...counts, postAuditEvents }, manifestDigest, identityRecordCount: identities.length };
}
