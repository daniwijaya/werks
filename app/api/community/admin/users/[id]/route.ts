import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { isCommunityAccountModerationEnabled, isCommunityAdmin } from "@/lib/community-account-access";
import { ACCOUNT_MODERATION_REASONS, moderateCommunityAccount, type AccountModerationAction, type AccountModerationReason } from "@/lib/community-account-moderation";
import { readJsonBody, requireSameOrigin } from "@/lib/community-request";

export const dynamic = "force-dynamic";
const actions = ["warn", "suspend_7_days", "suspend_30_days", "ban", "restore", "revoke_warning"] as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isCommunityAccountModerationEnabled()) return NextResponse.json({ error: "Account moderation is not enabled." }, { status: 503 });
  const rejected = requireSameOrigin(request);
  if (rejected) return rejected;
  const adminId = (await auth())?.user?.id;
  if (!adminId || !isCommunityAdmin(adminId)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let body: unknown;
  try { body = await readJsonBody(request, 4_000); } catch { return NextResponse.json({ error: "Invalid account moderation request." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid account moderation request." }, { status: 400 });
  const value = body as Record<string, unknown>;
  if (!actions.includes(value.action as typeof actions[number]) || !ACCOUNT_MODERATION_REASONS.includes(value.reasonCode as AccountModerationReason)
    || typeof value.note !== "string" || value.note.trim().length < 10 || value.note.length > 1_000) {
    return NextResponse.json({ error: "Choose an action and reason, and add a documented reason of 10–1,000 characters." }, { status: 400 });
  }
  const action = value.action as AccountModerationAction;
  const reasonCode = value.reasonCode as AccountModerationReason;
  if (action === "restore" && !["appeal_approved", "restriction_lifted", "incorrect_moderation_decision", "other"].includes(reasonCode)) return NextResponse.json({ error: "Choose a restoration-specific reason." }, { status: 400 });
  if (action === "revoke_warning" && !["incorrect_moderation_decision", "other"].includes(reasonCode)) return NextResponse.json({ error: "Choose a warning-revocation reason." }, { status: 400 });
  if (action === "suspend_7_days" && reasonCode !== "repeated_violation") return NextResponse.json({ error: "A 7-day suspension is reserved for repeated violations." }, { status: 400 });
  if (action === "suspend_30_days" && reasonCode !== "serious_violation") return NextResponse.json({ error: "A 30-day suspension is reserved for serious violations." }, { status: 400 });
  if (action === "ban" && !["recruitment_fraud", "phishing", "other_confirmed_violation"].includes(reasonCode)) return NextResponse.json({ error: "Permanent bans require a confirmed severe violation reason." }, { status: 400 });
  const { id } = await params;
  const result = await moderateCommunityAccount({ targetUserId: id, adminUserId: adminId, action, reasonCode, note: value.note, warningEventId: typeof value.warningEventId === "string" ? value.warningEventId : undefined });
  if ("error" in result) {
    if (result.error === "disabled") return NextResponse.json({ error: "Account moderation is not enabled." }, { status: 503 });
    if (result.error === "forbidden") return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (result.error === "protected_account") return NextResponse.json({ error: "Administrators cannot moderate their own account or another authorized administrator." }, { status: 403 });
    if (result.error === "not_found") return NextResponse.json({ error: "User not found." }, { status: 404 });
    if (result.error === "no_active_restriction") return NextResponse.json({ error: "This account has no active restriction to restore." }, { status: 409 });
    if (result.error === "warning_not_found") return NextResponse.json({ error: "The selected warning was not found for this account." }, { status: 404 });
    if (result.error === "warning_already_resolved") return NextResponse.json({ error: "This warning has already been acknowledged or revoked." }, { status: 409 });
    return NextResponse.json({ error: "Invalid moderation reason." }, { status: 400 });
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
