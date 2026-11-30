export const PRIVACY_DELETION_WAIT_MS = 24 * 60 * 60 * 1000;
export const PRIVACY_DELETION_GRANT_TTL_MS = 5 * 60 * 1000;
export const DELETION_ACCESS_BLOCKING_STATUSES = ["processing", "blocked"] as const;

export function isDeletionAccessBlocked(status: string, workflowEnabled: boolean) {
  return workflowEnabled && DELETION_ACCESS_BLOCKING_STATUSES.includes(status as typeof DELETION_ACCESS_BLOCKING_STATUSES[number]);
}

/** Shared allowlist check for the local privacy operator CLI. */
export function isPrivacyAdminAllowed(userId: string, configuredAdminIds: string | undefined) {
  return (configuredAdminIds ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(userId);
}

export function isDeletionWaitComplete(waitUntil: Date | string, now = Date.now()) {
  const timestamp = waitUntil instanceof Date ? waitUntil.getTime() : new Date(waitUntil).getTime();
  return Number.isFinite(timestamp) && timestamp <= now;
}

export function deletionConfirmationPhrase(requestReference: string, targetUserId: string) {
  return `DELETE ${requestReference} ${targetUserId}`;
}

export function deletionGrantBinding(input: {
  requestId: string; targetUserId: string; operationId: string; adminUserId: string; manifestDigest: string;
}) {
  if (!/^[a-f0-9]{64}$/i.test(input.manifestDigest)) throw new Error("Invalid deletion manifest digest.");
  return [input.requestId, input.targetUserId, input.operationId, input.adminUserId, "account_deletion", input.manifestDigest].join(":");
}

export function isDeletionCliEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PRIVACY_REQUESTS_ENABLED === "true" && env.PRIVACY_DELETION_WORKFLOW_ENABLED === "true" && env.PRIVACY_MANUAL_DELETION_CLI_ENABLED === "true"
    && env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED !== "true";
}

export function isTotpEnrollmentEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PRIVACY_REQUESTS_ENABLED === "true"
    && env.PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED === "true"
    && env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED !== "true";
}
