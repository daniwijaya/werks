export type AccountModerationAction = "warn" | "suspend_7_days" | "suspend_30_days" | "ban" | "restore" | "revoke_warning";

export const ACCOUNT_ACTION_REASON_CODES: Record<AccountModerationAction, readonly string[]> = {
  warn: ["repeated_violation", "serious_violation", "recruitment_fraud", "phishing", "other_confirmed_violation"],
  suspend_7_days: ["repeated_violation"],
  suspend_30_days: ["serious_violation"],
  ban: ["recruitment_fraud", "phishing", "other_confirmed_violation"],
  restore: ["appeal_approved", "restriction_lifted", "incorrect_moderation_decision", "other"],
  revoke_warning: ["incorrect_moderation_decision", "other"],
};

export function getAccountActionReasonCodes(action: AccountModerationAction) {
  return ACCOUNT_ACTION_REASON_CODES[action];
}

export function getAccountSuspensionExpiry(action: AccountModerationAction, now: Date) {
  if (action === "suspend_7_days") return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  if (action === "suspend_30_days") return new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return null;
}

export function isAccountRestrictionActive(restriction: { restrictionType: "suspended" | "banned"; active: boolean; expiresAt: Date | null }, now: Date) {
  return restriction.active && (restriction.restrictionType === "banned" || Boolean(restriction.expiresAt && restriction.expiresAt > now));
}

export function isAccountActionReasonAllowed(action: AccountModerationAction, reasonCode: string) {
  return ACCOUNT_ACTION_REASON_CODES[action]?.includes(reasonCode) ?? false;
}
