export type OAuthRevocationStatus =
  | "provider_confirmed"
  | "credential_expired"
  | "credential_missing"
  | "invalid_token"
  | "provider_rejected"
  | "ambiguous_response"
  | "network_failure";

export type OAuthRevocationResult = {
  status: OAuthRevocationStatus;
  httpStatus: number | null;
  errorCode: string | null;
};

const knownProviderErrors = new Set([
  "invalid_token", "invalid_request", "invalid_grant", "invalid_client", "unauthorized_client",
  "unsupported_grant_type", "invalid_scope", "access_denied",
]);

export function classifyOAuthRevocationResponse(httpStatus: number, body: unknown): OAuthRevocationResult {
  const rawCode = body && typeof body === "object" && "error" in body ? (body as { error?: unknown }).error : null;
  const errorCode = typeof rawCode === "string" && knownProviderErrors.has(rawCode) ? rawCode : null;
  if (httpStatus === 200) return { status: "provider_confirmed", httpStatus, errorCode: null };
  if (httpStatus === 400 && errorCode === "invalid_token") {
    // Google documents this token error as expired or already revoked. It is
    // intentionally not called provider-confirmed; manual review resolves it.
    return { status: "invalid_token", httpStatus, errorCode };
  }
  if (httpStatus === 400 && errorCode) return { status: "provider_rejected", httpStatus, errorCode };
  if (httpStatus >= 401 && httpStatus < 500) return { status: "provider_rejected", httpStatus, errorCode };
  if (httpStatus >= 500 || httpStatus < 200 || httpStatus >= 300) {
    return { status: "ambiguous_response", httpStatus, errorCode };
  }
  return { status: "ambiguous_response", httpStatus, errorCode };
}

export function classifyOAuthCredential(input: {
  token: string | null | undefined;
  expiresAt: number | null | undefined;
  nowSeconds?: number;
}): OAuthRevocationResult | null {
  if (!input.token) return { status: "credential_missing", httpStatus: null, errorCode: null };
  if (input.expiresAt != null && input.expiresAt <= (input.nowSeconds ?? Math.floor(Date.now() / 1000))) {
    return { status: "credential_expired", httpStatus: null, errorCode: null };
  }
  return null;
}

export async function requestOAuthRevocation(input: {
  token: string;
  fetcher?: typeof fetch;
}): Promise<OAuthRevocationResult> {
  try {
    const response = await (input.fetcher ?? fetch)("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: input.token }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    let body: unknown = null;
    try { body = await response.json(); } catch { /* malformed body remains ambiguous */ }
    return classifyOAuthRevocationResponse(response.status, body);
  } catch {
    return { status: "network_failure", httpStatus: null, errorCode: null };
  }
}

export function isOAuthRevocationCheckpoint(status: string | null | undefined, providerConfirmedAt: Date | null) {
  return providerConfirmedAt !== null || status === "provider_confirmed";
}

export function assertManualOAuthReviewEligible(input: {
  operationStatus: string;
  failureCode: string | null;
  oauthStatus: string | null;
  providerConfirmedAt: Date | null;
  manualReviewedAt: Date | null;
  unverifiedAcceptedAt?: Date | null;
  manifestMatches: boolean;
  waitingPeriodElapsed: boolean;
  requestVerifiedAndLinked: boolean;
  targetIsAuthorizedAdmin: boolean;
}) {
  const unresolved = new Set(["credential_expired", "credential_missing", "invalid_token", "provider_rejected", "ambiguous_response", "network_failure"]);
  const oauthFailures = new Set(["oauth_revocation_failed", "oauth_credential_expired", "oauth_credential_missing", "oauth_invalid_token", "oauth_provider_rejected", "oauth_ambiguous_response", "oauth_network_failure"]);
  if (input.operationStatus !== "blocked" || !input.failureCode || !oauthFailures.has(input.failureCode)) throw new Error("manual_review_operation_not_oauth_blocked");
  if (!input.oauthStatus || !unresolved.has(input.oauthStatus)) throw new Error("manual_review_oauth_state_not_eligible");
  if (input.providerConfirmedAt || input.manualReviewedAt || input.unverifiedAcceptedAt) throw new Error("manual_review_checkpoint_already_exists");
  if (!input.manifestMatches) throw new Error("manual_review_manifest_changed");
  if (!input.waitingPeriodElapsed) throw new Error("manual_review_waiting_period_incomplete");
  if (!input.requestVerifiedAndLinked) throw new Error("manual_review_request_invalid");
  if (input.targetIsAuthorizedAdmin) throw new Error("manual_review_protected_target");
}

export function manualOAuthReviewConfirmation(operationId: string, targetUserId: string, manifestDigest: string, action: "remove" | "unverified" = "remove") {
  if (!/^[a-f\d-]{36}$/i.test(operationId) || !/^[a-z\d._:-]{1,200}$/i.test(targetUserId) || !/^[a-f\d]{64}$/i.test(manifestDigest)) {
    throw new Error("invalid_manual_review_binding");
  }
  const prefix = action === "remove" ? "ATTEST GOOGLE REMOVAL" : "ACCEPT UNVERIFIED GOOGLE REVOCATION";
  return `${prefix} ${operationId} ${targetUserId} ${manifestDigest}`;
}
