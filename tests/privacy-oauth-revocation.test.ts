import assert from "node:assert/strict";
import test from "node:test";
import { continueDeletionStages } from "../lib/privacy-deletion-executor.ts";
import {
  assertManualOAuthReviewEligible,
  classifyOAuthCredential,
  classifyOAuthRevocationResponse,
  isOAuthRevocationCheckpoint,
  manualOAuthReviewConfirmation,
  requestOAuthRevocation,
} from "../lib/privacy-oauth-revocation.ts";

const digest = "a".repeat(64);

test("credential preflight distinguishes missing and expired tokens without provider calls", () => {
  assert.deepEqual(classifyOAuthCredential({ token: null, expiresAt: null, nowSeconds: 100 }), {
    status: "credential_missing", httpStatus: null, errorCode: null,
  });
  assert.deepEqual(classifyOAuthCredential({ token: "synthetic", expiresAt: 99, nowSeconds: 100 }), {
    status: "credential_expired", httpStatus: null, errorCode: null,
  });
  assert.equal(classifyOAuthCredential({ token: "synthetic", expiresAt: 101, nowSeconds: 100 }), null);
});

test("only documented successful HTTP 200 is provider-confirmed", () => {
  assert.deepEqual(classifyOAuthRevocationResponse(200, null), {
    status: "provider_confirmed", httpStatus: 200, errorCode: null,
  });
  assert.equal(classifyOAuthRevocationResponse(204, null).status, "ambiguous_response");
  assert.equal(classifyOAuthRevocationResponse(400, { error: "invalid_token" }).status, "invalid_token");
  assert.equal(classifyOAuthRevocationResponse(400, { error: "invalid_request" }).status, "provider_rejected");
  assert.deepEqual(classifyOAuthRevocationResponse(400, { error: "secret-bearing-untrusted-value" }), {
    status: "ambiguous_response", httpStatus: 400, errorCode: null,
  });
  assert.equal(classifyOAuthRevocationResponse(503, {}).status, "ambiguous_response");
  assert.equal(classifyOAuthRevocationResponse(403, {}).status, "provider_rejected");
});

test("network failure is sanitized and never provider-confirmed", async () => {
  const result = await requestOAuthRevocation({ token: "synthetic-token", fetcher: async () => { throw new Error("synthetic network failure with token"); } });
  assert.deepEqual(result, { status: "network_failure", httpStatus: null, errorCode: null });
});

test("manual attestation is a distinct checkpoint and requires complete operation binding", () => {
  assert.equal(isOAuthRevocationCheckpoint("credential_expired", null), false);
  assert.equal(isOAuthRevocationCheckpoint("provider_confirmed", null), true);
  const reviewedAt = new Date();
  assert.equal(isOAuthRevocationCheckpoint("credential_expired", null), false, "manual state is stored separately from provider status");
  assert.equal(reviewedAt instanceof Date, true);
  assert.equal(manualOAuthReviewConfirmation("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", digest),
    `ATTEST GOOGLE REMOVAL 11111111-1111-4111-8111-111111111111 22222222-2222-4222-8222-222222222222 ${digest}`);
  assert.throws(() => manualOAuthReviewConfirmation("bad", "bad", digest), /invalid_manual_review_binding/u);
  assert.match(manualOAuthReviewConfirmation("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", digest, "unverified"), /^ACCEPT UNVERIFIED GOOGLE REVOCATION /u);
  const eligible = {
    operationStatus: "blocked", failureCode: "oauth_revocation_failed", oauthStatus: "credential_expired",
    providerConfirmedAt: null, manualReviewedAt: null, manifestMatches: true, waitingPeriodElapsed: true,
    requestVerifiedAndLinked: true, targetIsAuthorizedAdmin: false,
  };
  assert.doesNotThrow(() => assertManualOAuthReviewEligible(eligible));
  assert.throws(() => assertManualOAuthReviewEligible({ ...eligible, unverifiedAcceptedAt: reviewedAt }), /checkpoint_already_exists/u);
  for (const invalid of [
    { manifestMatches: false, error: /manifest_changed/u },
    { waitingPeriodElapsed: false, error: /waiting_period_incomplete/u },
    { requestVerifiedAndLinked: false, error: /request_invalid/u },
    { targetIsAuthorizedAdmin: true, error: /protected_target/u },
    { oauthStatus: "provider_confirmed", error: /state_not_eligible/u },
  ]) {
    assert.throws(() => assertManualOAuthReviewEligible({ ...eligible, ...invalid }), invalid.error);
  }
});

test("uncertain stored provider result cannot trigger an automatic second revoke", async () => {
  let providerCalls = 0;
  let blockedWith = "";
  const result = await continueDeletionStages({
    status: "blocked", manifestDigest: digest, googleRevokedAt: null,
    googleRevocationStatus: "credential_expired", storageCompletedAt: null,
  }, {
    currentManifestDigest: async () => digest,
    revokeGoogleCredential: async () => { providerCalls += 1; return { status: "provider_confirmed", httpStatus: 200, errorCode: null }; },
    recordGoogleRevocationResult: async () => assert.fail("must not rewrite an unresolved provider result"),
    markGoogleRevoked: async () => assert.fail("must not mark expired credentials confirmed"),
    removeStorageObjects: async () => assert.fail("must not advance to storage"),
    markStorageCompleted: async () => {},
    finalizeDatabaseDeletion: async () => assert.fail("must not finalize"),
    markBlocked: async (code) => { blockedWith = code; },
  });
  assert.deepEqual(result, { completed: false, failureCode: "oauth_revocation_failed" });
  assert.equal(providerCalls, 0);
  assert.equal(blockedWith, "oauth_revocation_failed");
});

test("manual checkpoint advances only after an explicit reviewed timestamp and never claims provider confirmation", async () => {
  let finalized = false;
  const result = await continueDeletionStages({
    status: "blocked", manifestDigest: digest, googleRevokedAt: null,
    googleRevocationStatus: "invalid_token", googleManualReviewedAt: new Date(), storageCompletedAt: new Date(),
  }, {
    currentManifestDigest: async () => digest,
    revokeGoogleCredential: async () => assert.fail("manual checkpoint must skip provider retry"),
    recordGoogleRevocationResult: async () => assert.fail("manual checkpoint must preserve provider status"),
    markGoogleRevoked: async () => assert.fail("manual attestation is not provider confirmation"),
    removeStorageObjects: async () => assert.fail("storage checkpoint already exists"),
    markStorageCompleted: async () => {},
    finalizeDatabaseDeletion: async () => { finalized = true; },
    markBlocked: async () => assert.fail("synthetic resumable stages should complete"),
  });
  assert.deepEqual(result, { completed: true });
  assert.equal(finalized, true);
});

test("unverified-provider acceptance is separate from removal evidence and permits only local continuation", async () => {
  let providerCalls = 0;
  const result = await continueDeletionStages({
    status: "blocked", manifestDigest: digest, googleRevokedAt: null,
    googleRevocationStatus: "network_failure", googleRevocationUnverifiedAcceptedAt: new Date(), storageCompletedAt: new Date(),
  }, {
    currentManifestDigest: async () => digest,
    revokeGoogleCredential: async () => { providerCalls += 1; return { status: "provider_confirmed", httpStatus: 200, errorCode: null }; },
    recordGoogleRevocationResult: async () => assert.fail("exception must preserve the unverified provider status"),
    markGoogleRevoked: async () => assert.fail("exception must not mark provider-confirmed"),
    removeStorageObjects: async () => assert.fail("storage is already complete"),
    markStorageCompleted: async () => {},
    finalizeDatabaseDeletion: async () => {},
    markBlocked: async () => assert.fail("explicit unverified resolution should allow local finalization"),
  });
  assert.deepEqual(result, { completed: true });
  assert.equal(providerCalls, 0);
});
