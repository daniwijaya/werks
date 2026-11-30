import type { OAuthRevocationResult } from "./privacy-oauth-revocation.ts";
import { isOAuthRevocationCheckpoint } from "./privacy-oauth-revocation.ts";

export type DeletionStageState = {
  status: string;
  manifestDigest: string;
  googleRevokedAt: Date | null;
  googleRevocationStatus?: string | null;
  googleManualReviewedAt?: Date | null;
  googleRevocationUnverifiedAcceptedAt?: Date | null;
  storageCompletedAt: Date | null;
};

export type DeletionStageDependencies = {
  currentManifestDigest: () => Promise<string>;
  revokeGoogleCredential: () => Promise<OAuthRevocationResult>;
  recordGoogleRevocationResult: (result: OAuthRevocationResult) => Promise<void>;
  markGoogleRevoked: () => Promise<void>;
  removeStorageObjects: () => Promise<void>;
  markStorageCompleted: () => Promise<void>;
  finalizeDatabaseDeletion: () => Promise<void>;
  markBlocked: (failureCode: string) => Promise<void>;
};

const allowedFailureCodes = new Set(["oauth_revocation_failed", "oauth_credential_expired", "oauth_credential_missing", "oauth_invalid_token", "oauth_provider_rejected", "oauth_ambiguous_response", "oauth_network_failure", "storage_unavailable", "storage_delete_failed", "manifest_changed", "integrity_check_failed", "database_failure"]);

/** The claim transaction changes a waiting operation to processing before external stages begin. */
export function toClaimedDeletionStageState(state: DeletionStageState): DeletionStageState {
  if (!["waiting", "processing", "blocked"].includes(state.status)) {
    throw new Error("Deletion operation is not resumable.");
  }
  return { ...state, status: "processing" };
}

/** Resumes external idempotent stages from durable checkpoints; any uncertainty stays blocked. */
export async function continueDeletionStages(state: DeletionStageState, deps: DeletionStageDependencies) {
  if (!["processing", "blocked"].includes(state.status)) throw new Error("Deletion operation is not resumable.");
  try {
    if (await deps.currentManifestDigest() !== state.manifestDigest) throw new Error("manifest_changed");
    if (!isOAuthRevocationCheckpoint(state.googleRevocationStatus, state.googleRevokedAt)
      && !state.googleManualReviewedAt && !state.googleRevocationUnverifiedAcceptedAt) {
      // Once an uncertain provider result is recorded, resume via manual review
      // instead of silently sending another revoke request.
      if (state.googleRevocationStatus && state.googleRevocationStatus !== "provider_confirmed") {
        throw new Error("oauth_revocation_failed");
      }
      const result = await deps.revokeGoogleCredential();
      await deps.recordGoogleRevocationResult(result);
      state.googleRevocationStatus = result.status;
      if (result.status !== "provider_confirmed") {
        const failureCode = ({
          credential_expired: "oauth_credential_expired",
          credential_missing: "oauth_credential_missing",
          invalid_token: "oauth_invalid_token",
          provider_rejected: "oauth_provider_rejected",
          ambiguous_response: "oauth_ambiguous_response",
          network_failure: "oauth_network_failure",
        } as const)[result.status];
        throw new Error(failureCode);
      }
      await deps.markGoogleRevoked();
      state.googleRevokedAt = new Date();
    }
    if (!state.storageCompletedAt) {
      await deps.removeStorageObjects();
      await deps.markStorageCompleted();
      state.storageCompletedAt = new Date();
    }
    await deps.finalizeDatabaseDeletion();
    return { completed: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const failureCode = allowedFailureCodes.has(message) ? message : "database_failure";
    await deps.markBlocked(failureCode);
    return { completed: false as const, failureCode };
  }
}
