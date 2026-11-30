import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { privacyRequests, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-account-access";
import { isPrivacyRequestsEnabled } from "@/lib/privacy-security";
import { collectDeletionManifest } from "@/lib/privacy-deletion-manifest";
import { validateDeletionDryRunRequest } from "@/lib/privacy-deletion-eligibility";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Read-only account impact inventory. This endpoint never performs deletion or writes an audit event. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isPrivacyRequestsEnabled()) return NextResponse.json({ error: "Privacy request management is not enabled." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const actorId = (await auth())?.user?.id;
  if (!actorId || !isCommunityAdmin(actorId)) return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return NextResponse.json({ error: "Privacy request not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });

  const { db } = getDatabase();
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
    const [request] = await tx.select({
      id: privacyRequests.id, reference: privacyRequests.reference, requestType: privacyRequests.requestType, status: privacyRequests.status,
      identityVerificationStatus: privacyRequests.identityVerificationStatus, targetUserId: privacyRequests.requesterUserId,
    }).from(privacyRequests).where(eq(privacyRequests.id, id)).limit(1);
    if (!request) return { error: "Privacy request not found.", status: 404 };
    const targetUserId = request.targetUserId;
    const [target] = targetUserId
      ? await tx.select({ id: users.id }).from(users).where(eq(users.id, targetUserId)).limit(1)
      : [undefined];
    const eligibility = validateDeletionDryRunRequest(request, Boolean(target), Boolean(targetUserId && isCommunityAdmin(targetUserId)));
    if (!eligibility.allowed) return { error: eligibility.error, status: eligibility.status };
    const manifest = await collectDeletionManifest(tx, request.id, targetUserId!);
    return { request, targetUserId: targetUserId!, ...manifest };
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status, headers: { "Cache-Control": "no-store" } });
  const { request, targetUserId, counts, manifestDigest, identityRecordCount } = result;
  return NextResponse.json({
    requestId: request.id,
    requestReference: request.reference,
    targetUserId,
    identityVerificationStatus: request.identityVerificationStatus,
    administratorTarget: false,
    executionEnabled: false,
    executionBlocker: "Recent administrator identity verification is not available. Destructive execution remains disabled.",
    counts,
    manifestDigest,
    identityRecordCount,
    notes: [
      "Counts are a read-only database snapshot and may change if the account is active.",
      "Upload and attachment counts are database references; this dry run does not inspect external object storage.",
      "Client-side drafts on the user's devices cannot be enumerated or remotely removed.",
      "No deletion, token revocation, storage request, or audit write was performed.",
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}
