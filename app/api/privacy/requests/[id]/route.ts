import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { privacyRequestEvents, privacyRequests, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-account-access";
import { isPrivacyRequestsEnabled } from "@/lib/privacy-security";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { isPrivacyRequestUpdateUnchanged } from "@/lib/privacy-request-utils";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const statuses = new Set(["new", "pending_verification", "in_progress", "awaiting_user", "completed", "rejected", "partially_completed"]);
const verifications = new Set(["pending", "verified", "failed", "not_required"]);

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!isPrivacyRequestsEnabled()) return NextResponse.json({ error: "Privacy request management is not enabled." }, { status: 503 });
  const actorId = (await auth())?.user?.id;
  if (!actorId || !isCommunityAdmin(actorId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: "Privacy request not found." }, { status: 404 });
  let input: unknown;
  try { input = await readJsonBody(request, 6000); } catch { return NextResponse.json({ error: "Invalid update." }, { status: 400 }); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  const data = input as Record<string, unknown>;
  if (data.action === "link_account") {
    const requesterUserId = typeof data.requesterUserId === "string" ? data.requesterUserId.trim() : "";
    if (!requesterUserId || requesterUserId.length > 200 || /\s/.test(requesterUserId)) return NextResponse.json({ error: "Enter a valid WERKS user ID." }, { status: 400 });
    const { db } = getDatabase();
    try {
      const linked = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(privacyRequests).where(eq(privacyRequests.id, id)).for("update").limit(1);
        if (!current) return { kind: "not_found" as const };
        if (current.identityVerificationStatus !== "verified") return { kind: "not_verified" as const };
        if (current.requesterUserId) return current.requesterUserId === requesterUserId ? { kind: "unchanged" as const } : { kind: "already_linked" as const };
        const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, requesterUserId)).limit(1);
        if (!user) return { kind: "user_not_found" as const };
        await tx.update(privacyRequests).set({ requesterUserId, updatedByUserId: actorId, updatedAt: new Date() }).where(eq(privacyRequests.id, id));
        await tx.insert(privacyRequestEvents).values({ requestId: id, actorUserId: actorId, action: "account_linked", reasonCode: "identity_verified" });
        return { kind: "linked" as const };
      });
      if (linked.kind === "not_found") return NextResponse.json({ error: "Privacy request not found." }, { status: 404 });
      if (linked.kind === "not_verified") return NextResponse.json({ error: "Verify the requester’s identity before linking an account." }, { status: 409 });
      if (linked.kind === "already_linked") return NextResponse.json({ error: "This request is already linked to a different account." }, { status: 409 });
      if (linked.kind === "user_not_found") return NextResponse.json({ error: "The WERKS account could not be found." }, { status: 400 });
      return NextResponse.json({ linked: linked.kind === "linked", unchanged: linked.kind === "unchanged" }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return NextResponse.json({ error: "Could not link the verified account." }, { status: 500 });
    }
  }
  const status = typeof data.status === "string" ? data.status : "";
  const verification = typeof data.identityVerificationStatus === "string" ? data.identityVerificationStatus : "";
  const reasonCode = typeof data.reasonCode === "string" ? data.reasonCode.trim().slice(0, 80) : "";
  const summary = typeof data.resolutionSummary === "string" ? data.resolutionSummary.trim().slice(0, 500) : "";
  const dueAtText = typeof data.responseDueAt === "string" ? data.responseDueAt : "";
  const dueAt = dueAtText ? new Date(dueAtText) : null;
  if (!statuses.has(status) || !verifications.has(verification) || (dueAt && Number.isNaN(dueAt.getTime()))
    || (["rejected", "partially_completed"].includes(status) && (!reasonCode || !summary))) {
    return NextResponse.json({ error: "Choose valid status and verification values. Rejected or partial requests require a reason and summary." }, { status: 400 });
  }
  const { db } = getDatabase();
  try {
    const updated = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(privacyRequests).where(eq(privacyRequests.id, id)).for("update").limit(1);
      if (!current) return null;
      if (current.requestType === "deletion" && ["completed", "partially_completed"].includes(status)
        && !["completed", "partially_completed"].includes(current.status)) {
        return { id: current.id, unchanged: false, deletionExecutionRequired: true };
      }
      const now = new Date();
      const next = { status, identityVerificationStatus: verification, responseDueAt: dueAt,
        resolutionCode: reasonCode || null, resolutionSummary: summary || null };
      if (isPrivacyRequestUpdateUnchanged(current, next)) return { id: current.id, unchanged: true };
      const [saved] = await tx.update(privacyRequests).set({ status, identityVerificationStatus: verification,
        verifiedAt: verification === "verified" ? current.verifiedAt ?? now : current.verifiedAt,
        responseDueAt: dueAt, resolvedAt: ["completed", "rejected", "partially_completed"].includes(status) ? current.resolvedAt ?? now : null,
        resolutionCode: reasonCode || null, resolutionSummary: summary || null, updatedByUserId: actorId, updatedAt: now,
      }).where(eq(privacyRequests.id, id)).returning({ id: privacyRequests.id });
      await tx.insert(privacyRequestEvents).values({ requestId: id, actorUserId: actorId,
        action: `status_${status}`, reasonCode: reasonCode || null, note: summary || null });
      return { id: saved.id, unchanged: false };
    });
    if (!updated) return NextResponse.json({ error: "Privacy request not found." }, { status: 404 });
    if ("deletionExecutionRequired" in updated && updated.deletionExecutionRequired) {
      return NextResponse.json({ error: "An account deletion request can only be completed after a securely authorized deletion and post-deletion verification." }, { status: 409 });
    }
    return NextResponse.json({ updated: !updated.unchanged, unchanged: updated.unchanged }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Could not update the privacy request." }, { status: 500 }); }
}
