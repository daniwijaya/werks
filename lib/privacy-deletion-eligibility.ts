export type DeletionDryRunRequest = {
  requestType: string;
  status: string;
  identityVerificationStatus: string;
  targetUserId: string | null;
};

/** Server-side eligibility checks shared by the read-only endpoint and regression tests. */
export function validateDeletionDryRunRequest(request: DeletionDryRunRequest, targetExists: boolean, targetIsAdmin: boolean) {
  if (request.requestType !== "deletion") return { allowed: false as const, status: 409, error: "This is not an account deletion request." };
  if (request.identityVerificationStatus !== "verified" || !request.targetUserId) {
    return { allowed: false as const, status: 409, error: "Complete identity verification and link the verified WERKS account before preparing a dry run." };
  }
  if (!["new", "pending_verification", "in_progress", "awaiting_user"].includes(request.status)) {
    return { allowed: false as const, status: 409, error: "Only an open account deletion request can be reviewed." };
  }
  if (targetIsAdmin) return { allowed: false as const, status: 403, error: "Authorized administrator accounts are protected from deletion." };
  if (!targetExists) return { allowed: false as const, status: 409, error: "The linked WERKS account no longer exists." };
  return { allowed: true as const };
}
