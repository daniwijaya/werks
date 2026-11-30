import { auth } from "@/auth";
import { getDatabase } from "@/db/client";
import { privacyRequestEvents, privacyRequests, users } from "@/db/schema";
import { isCommunityAdmin } from "@/lib/community-account-access";
import { isPrivacyRequestsEnabled } from "@/lib/privacy-security";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";
import { and, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const requestTypes = new Set(["access", "export", "correction", "deletion", "complaint", "other"]);
const statuses = new Set(["new", "pending_verification", "in_progress", "awaiting_user", "completed", "rejected", "partially_completed"]);
const verifications = new Set(["pending", "verified", "failed", "not_required"]);
const idempotencyKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function adminId() {
  const id = (await auth())?.user?.id;
  return id && isCommunityAdmin(id) ? id : null;
}

export async function GET(request: Request) {
  if (!isPrivacyRequestsEnabled()) return NextResponse.json({ error: "Privacy request management is not enabled." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  if (!(await adminId())) return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim().slice(0, 100);
  const status = url.searchParams.get("status");
  const { db } = getDatabase();
  const requests = await db.select({
    id: privacyRequests.id, reference: privacyRequests.reference, requestType: privacyRequests.requestType,
    status: privacyRequests.status, identityVerificationStatus: privacyRequests.identityVerificationStatus,
    hasLinkedAccount: sql<boolean>`${privacyRequests.requesterUserId} IS NOT NULL`, receivedAt: privacyRequests.receivedAt,
    verifiedAt: privacyRequests.verifiedAt, responseDueAt: privacyRequests.responseDueAt, resolvedAt: privacyRequests.resolvedAt,
    resolutionCode: privacyRequests.resolutionCode, resolutionSummary: privacyRequests.resolutionSummary,
  }).from(privacyRequests).where(and(status && statuses.has(status) ? eq(privacyRequests.status, status) : undefined,
    query ? ilike(privacyRequests.reference, `%${query}%`) : undefined)).orderBy(desc(privacyRequests.receivedAt)).limit(100);
  const ids = requests.map((item) => item.id);
  const history = ids.length ? await db.select({ id: privacyRequestEvents.id, requestId: privacyRequestEvents.requestId, action: privacyRequestEvents.action,
    reasonCode: privacyRequestEvents.reasonCode, note: privacyRequestEvents.note, createdAt: privacyRequestEvents.createdAt, actorName: users.name })
    .from(privacyRequestEvents).leftJoin(users, eq(privacyRequestEvents.actorUserId, users.id))
    .where(inArray(privacyRequestEvents.requestId, ids)).orderBy(desc(privacyRequestEvents.createdAt)).limit(500) : [];
  return NextResponse.json({ requests, history }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!isPrivacyRequestsEnabled()) return NextResponse.json({ error: "Privacy request management is not enabled." }, { status: 503 });
  const actorId = await adminId();
  if (!actorId) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (!idempotencyKeyPattern.test(idempotencyKey)) return NextResponse.json({ error: "A valid submission key is required. Please retry from the dashboard." }, { status: 400 });
  const idempotencySecret = process.env.AUTH_SECRET;
  if (!idempotencySecret || idempotencySecret.length < 32) return NextResponse.json({ error: "Request logging is temporarily unavailable." }, { status: 503 });
  let input: unknown;
  try { input = await readJsonBody(request, 6000); } catch { return NextResponse.json({ error: "Invalid request details." }, { status: 400 }); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid request details." }, { status: 400 });
  const data = input as Record<string, unknown>;
  const type = typeof data.requestType === "string" ? data.requestType : "";
  const verification = typeof data.identityVerificationStatus === "string" ? data.identityVerificationStatus : "pending";
  const dueAtText = typeof data.responseDueAt === "string" ? data.responseDueAt : "";
  const dueAt = dueAtText ? new Date(dueAtText) : null;
  if (!requestTypes.has(type) || !verifications.has(verification) || (dueAt && Number.isNaN(dueAt.getTime()))) return NextResponse.json({ error: "Choose valid request details." }, { status: 400 });
  const { db } = getDatabase();
  const submissionFingerprint = JSON.stringify({ type, verification, dueAt: dueAt?.toISOString() ?? null });
  const reference = `WERKS-${createHmac("sha256", idempotencySecret).update(`${actorId}:${idempotencyKey}:${submissionFingerprint}`).digest("base64url").slice(0, 16).toUpperCase()}`;
  try {
    const result = await db.transaction(async (tx) => {
      const [created] = await tx.insert(privacyRequests).values({ reference, requestType: type, status: "new", identityVerificationStatus: verification,
        responseDueAt: dueAt, createdByUserId: actorId, updatedByUserId: actorId }).onConflictDoNothing({ target: privacyRequests.reference }).returning({ id: privacyRequests.id });
      if (!created) {
        const [existing] = await tx.select().from(privacyRequests).where(eq(privacyRequests.reference, reference)).limit(1);
        if (!existing) throw new Error("IDEMPOTENCY_RECORD_UNAVAILABLE");
        return { id: existing.id, duplicate: true };
      }
      await tx.insert(privacyRequestEvents).values({ requestId: created.id, actorUserId: actorId, action: "request_logged", reasonCode: "manual_inbox_intake" });
      return { id: created.id, duplicate: false };
    });
    return NextResponse.json({ id: result.id, reference, duplicate: result.duplicate }, { status: result.duplicate ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not log the privacy request." }, { status: 500 });
  }
}
