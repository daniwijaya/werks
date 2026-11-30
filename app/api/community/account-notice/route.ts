import { auth } from "@/auth";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDatabase } from "@/db/client";
import { communityModerationEvents } from "@/db/schema";
import { isCommunityAccountModerationEnabled } from "@/lib/community-account-access";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isCommunityAccountModerationEnabled()) return NextResponse.json({ warning: null }, { headers: { "Cache-Control": "no-store" } });
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ warning: null }, { headers: { "Cache-Control": "no-store" } });
  try {
    const { db } = getDatabase();
    const [warning] = await db.select({ id: communityModerationEvents.id, reasonCode: communityModerationEvents.reasonCode, createdAt: communityModerationEvents.createdAt })
      .from(communityModerationEvents)
      .where(and(
        eq(communityModerationEvents.subjectUserId, userId),
        eq(communityModerationEvents.action, "account_warning"),
        gte(communityModerationEvents.createdAt, new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)),
        sql`NOT EXISTS (SELECT 1 FROM community_moderation_events lifecycle WHERE lifecycle.subject_user_id = ${userId} AND lifecycle.action IN ('account_warning_acknowledged', 'account_warning_revoked') AND lifecycle.metadata->>'warningEventId' = ${communityModerationEvents.id}::text)`,
      ))
      .orderBy(desc(communityModerationEvents.createdAt)).limit(1);
    return NextResponse.json({ warning: warning ? { id: warning.id, reasonCode: warning.reasonCode, createdAt: warning.createdAt.toISOString() } : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    // Before migration 0017 is applied, warning history is unavailable; keep public pages usable.
    return NextResponse.json({ warning: null }, { headers: { "Cache-Control": "private, no-store" } });
  }
}

export async function POST(request: Request) {
  if (!isCommunityAccountModerationEnabled()) return NextResponse.json({ error: "Account moderation is not enabled." }, { status: 503 });
  const rejected = requireSameOrigin(request);
  if (rejected) return rejected;
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  let body: unknown;
  try { body = await readJsonBody(request, 1_000); } catch { return NextResponse.json({ error: "Invalid warning acknowledgement." }, { status: 400 }); }
  const warningId = body && typeof body === "object" && typeof (body as Record<string, unknown>).warningId === "string"
    ? (body as Record<string, string>).warningId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(warningId)) return NextResponse.json({ error: "Invalid warning acknowledgement." }, { status: 400 });
  try {
    const { db } = getDatabase();
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${userId}`}, 0))`);
      const [warning] = await tx.select({ id: communityModerationEvents.id, reasonCode: communityModerationEvents.reasonCode })
        .from(communityModerationEvents).where(and(
          eq(communityModerationEvents.id, warningId), eq(communityModerationEvents.subjectUserId, userId), eq(communityModerationEvents.action, "account_warning"),
        )).limit(1);
      if (!warning) return "not_found" as const;
      const [resolved] = await tx.select({ id: communityModerationEvents.id }).from(communityModerationEvents).where(and(
        eq(communityModerationEvents.subjectUserId, userId),
        inArray(communityModerationEvents.action, ["account_warning_acknowledged", "account_warning_revoked"]),
        sql`${communityModerationEvents.metadata}->>'warningEventId' = ${warning.id}`,
      )).limit(1);
      if (resolved) return "already_resolved" as const;
      await tx.insert(communityModerationEvents).values({
        subjectUserId: userId, actorUserId: userId, actorType: "user", action: "account_warning_acknowledged",
        reasonCode: warning.reasonCode, previousStatus: "unacknowledged", newStatus: "acknowledged", metadata: { warningEventId: warning.id },
      });
      return "acknowledged" as const;
    });
    if (outcome === "not_found") return NextResponse.json({ error: "Warning not found." }, { status: 404 });
    return NextResponse.json({ success: true, alreadyAcknowledged: outcome === "already_resolved" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not acknowledge this warning." }, { status: 500 });
  }
}
