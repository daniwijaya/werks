import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { accounts, communityModerationEvents, communityPostAttachments, communityPostReports, communityPosts, communityUploads, privacyRequestEvents, privacyRequests, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-account-access";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { isSelfServiceDeletionEnabled, verifyPrivacyToken } from "@/lib/privacy-security";
import { classifyOAuthCredential, requestOAuthRevocation } from "@/lib/privacy-oauth-revocation";
import { removePrivateImageForDeletion } from "@/lib/community-storage";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const proofCookie = "werks-privacy-deletion-proof";

async function revokeWerksGoogleToken(token: string | null, expiresAt: number | null, hasRefreshToken: boolean) {
  const credentialResult = classifyOAuthCredential({ token, expiresAt: hasRefreshToken ? null : expiresAt });
  if (credentialResult) throw new Error("GOOGLE_TOKEN_REVOCATION_FAILED");
  const result = await requestOAuthRevocation({ token: token! });
  if (result.status !== "provider_confirmed") throw new Error("GOOGLE_TOKEN_REVOCATION_FAILED");
}

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!isSelfServiceDeletionEnabled()) return NextResponse.json({ error: "Self-service deletion is not enabled yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in again before continuing." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (isCommunityAdmin(userId)) return NextResponse.json({ error: "Authorized administrator accounts cannot be deleted through self-service." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  let body: unknown;
  try { body = await readJsonBody(request, 2048); }
  catch { return NextResponse.json({ error: "Invalid deletion confirmation." }, { status: 400 }); }
  if (!body || typeof body !== "object" || (body as { confirmed?: unknown }).confirmed !== true) {
    return NextResponse.json({ error: "Confirm that you understand the account deletion consequences." }, { status: 400 });
  }
  const cookieStore = await cookies();
  const proof = cookieStore.get(proofCookie)?.value;
  if (!verifyPrivacyToken(proof, "deletion-proof", userId)) return NextResponse.json({ error: "Verify your identity with Google again before deleting your account." }, { status: 403, headers: { "Cache-Control": "no-store" } });

  const { db } = getDatabase();
  const reference = `WERKS-${randomBytes(9).toString("base64url").toUpperCase()}`;
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${userId}`}, 0))`);
      const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update").limit(1);
      if (!target) throw new Error("ACCOUNT_NOT_FOUND");

      const [googleAccount] = await tx.select({ accessToken: accounts.access_token, refreshToken: accounts.refresh_token, expiresAt: accounts.expires_at })
        .from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.provider, "google"))).limit(1);
      await revokeWerksGoogleToken(googleAccount?.refreshToken || googleAccount?.accessToken || null, googleAccount?.expiresAt ?? null, !!googleAccount?.refreshToken);

      const ownedPosts = await tx.select({ id: communityPosts.id }).from(communityPosts).where(eq(communityPosts.authorId, userId));
      const postIds = ownedPosts.map(({ id }) => id);
      const uploads = await tx.select({ objectKey: communityUploads.objectKey, processedObjectKey: communityUploads.processedObjectKey })
        .from(communityUploads).where(eq(communityUploads.ownerUserId, userId));
      const [activeSignedUpload] = await tx.select({ id: communityUploads.id }).from(communityUploads).where(and(
        eq(communityUploads.ownerUserId, userId), eq(communityUploads.status, "pending"), gt(communityUploads.expiresAt, new Date()),
        sql`${communityUploads.objectKey} NOT LIKE 'pending/%'`,
      )).limit(1);
      if (activeSignedUpload) throw new Error("PENDING_UPLOADS");
      const attachments = postIds.length ? await tx.select({ objectKey: communityPostAttachments.objectKey })
        .from(communityPostAttachments).where(inArray(communityPostAttachments.postId, postIds)) : [];
      const objectKeys = new Set<string>();
      for (const upload of uploads) { objectKeys.add(upload.objectKey); if (upload.processedObjectKey) objectKeys.add(upload.processedObjectKey); }
      for (const attachment of attachments) objectKeys.add(attachment.objectKey);
      for (const key of objectKeys) await removePrivateImageForDeletion(key);

      const existingRequests = await tx.select({ id: privacyRequests.id }).from(privacyRequests).where(eq(privacyRequests.requesterUserId, userId));
      if (existingRequests.length) {
        const requestIds = existingRequests.map(({ id }) => id);
        await tx.update(privacyRequestEvents).set({ note: null }).where(inArray(privacyRequestEvents.requestId, requestIds));
        await tx.update(privacyRequests).set({ resolutionSummary: null, requesterUserId: null, updatedAt: new Date() }).where(inArray(privacyRequests.id, requestIds));
      }
      await tx.update(communityPostReports).set({ reporterUserId: null, explanation: null })
        .where(eq(communityPostReports.reporterUserId, userId));
      await tx.update(communityModerationEvents).set({ actorUserId: null, subjectUserId: null, note: null, metadata: null })
        .where(or(eq(communityModerationEvents.actorUserId, userId), eq(communityModerationEvents.subjectUserId, userId)));

      const [privacyRequest] = await tx.insert(privacyRequests).values({
        reference, requestType: "deletion", status: "completed", identityVerificationStatus: "verified",
        requesterUserId: userId, verifiedAt: new Date(), resolvedAt: new Date(), resolutionCode: "self_service_completed",
        resolutionSummary: "Account data removed from the active application database.", createdByUserId: userId, updatedByUserId: userId,
      }).returning({ id: privacyRequests.id });
      await tx.insert(privacyRequestEvents).values({ requestId: privacyRequest.id, actorUserId: userId, action: "account_deletion_completed", reasonCode: "user_requested_deletion" });
      await tx.delete(users).where(eq(users.id, userId));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = message === "ACCOUNT_NOT_FOUND" ? 404 : message === "PENDING_UPLOADS" ? 409 : message === "PRIVATE_STORAGE_UNAVAILABLE" || message === "GOOGLE_TOKEN_REVOCATION_FAILED" ? 503 : 500;
    const errorText = status === 404 ? "This account is no longer available." : status === 409 ? "A recent image upload link is still active. Wait 15 minutes and retry deletion." : status === 503 ? "Deletion could not be completed safely. Please retry or contact werks.indonesia@gmail.com." : "Account deletion could not be completed. No database deletion was committed; please retry or contact werks.indonesia@gmail.com.";
    return NextResponse.json({ error: errorText }, { status, headers: { "Cache-Control": "no-store" } });
  }
  cookieStore.set(proofCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/privacy/account-deletion", maxAge: 0 });
  cookieStore.set("werks-privacy-reauth-intent", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return NextResponse.json({ deleted: true, reference }, { headers: { "Cache-Control": "no-store" } });
}
