import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { createPrivacyToken, isPrivacyRequestsEnabled, isSelfServiceDeletionEnabled, verifyPrivacyToken } from "../lib/privacy-security.ts";
import { googleReauthAuthorizationParams, inspectRecentGoogleAuthToken, isRecentGoogleAuthToken } from "../lib/privacy-reauth.ts";
import { isPrivacyRequestUpdateUnchanged, resolveLocalDateTimeUpdate, toLocalDateTimeInput } from "../lib/privacy-request-utils.ts";
import { validateDeletionDryRunRequest } from "../lib/privacy-deletion-eligibility.ts";

test("Google re-auth requires a fresh, correctly bound OIDC auth_time token", () => {
  const now = 1_800_000_000;
  const makeToken = (overrides: Record<string, unknown> = {}) => {
    const claims = { sub: "google-account", aud: "werks-client", iss: "https://accounts.google.com", auth_time: now - 10, exp: now + 600, ...overrides };
    return `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
  };
  assert.equal(isRecentGoogleAuthToken(makeToken(), "google-account", "werks-client", now), true);
  assert.equal(inspectRecentGoogleAuthToken(makeToken(), "google-account", "werks-client", now), "valid");
  assert.equal(isRecentGoogleAuthToken(makeToken({ auth_time: now - 301 }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken(makeToken({ auth_time: now + 1 }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken(makeToken({ auth_time: undefined }), "google-account", "werks-client", now), false);
  assert.equal(inspectRecentGoogleAuthToken(makeToken({ auth_time: undefined }), "google-account", "werks-client", now), "auth_time_missing_or_invalid");
  assert.equal(inspectRecentGoogleAuthToken(makeToken({ auth_time: now - 301 }), "google-account", "werks-client", now), "auth_time_stale");
  assert.equal(isRecentGoogleAuthToken(makeToken({ sub: "other-account" }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken(makeToken({ aud: "other-client" }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken(makeToken({ iss: "https://attacker.invalid" }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken(makeToken({ exp: now }), "google-account", "werks-client", now), false);
  assert.equal(isRecentGoogleAuthToken("malformed", "google-account", "werks-client", now), false);
});

test("Google re-auth parameters are passed as Auth.js authorization parameters", () => {
  const params = googleReauthAuthorizationParams();
  assert.equal(params.prompt, "select_account");
  assert.equal(params.max_age, "0");
  assert.equal(JSON.parse(params.claims).id_token.auth_time.essential, true);
  const client = readFileSync(resolve(process.cwd(), "components/account-privacy-settings.tsx"), "utf8");
  assert.ok(client.includes('signIn("google", { redirectTo: "/account/settings?reauth=complete" }, googleReauthAuthorizationParams());'));
});

test("fresh Google callback proof is bound to the pending user intent and linked account", () => {
  const authConfig = readFileSync(resolve(process.cwd(), "auth.ts"), "utf8");
  const completion = readFileSync(resolve(process.cwd(), "app/api/privacy/account-deletion/reauth-complete/route.ts"), "utf8");
  const intent = readFileSync(resolve(process.cwd(), "app/api/privacy/account-deletion/reauth-intent/route.ts"), "utf8");
  assert.match(authConfig, /events:\s*\{\s*async signIn\(/);
  assert.match(authConfig, /verifyPrivacyToken\(intent, "reauth-intent", user\.id\)/);
  assert.ok(authConfig.includes('eq(accounts.userId, user.id), eq(accounts.provider, "google"), eq(accounts.providerAccountId, account.providerAccountId)'));
  assert.match(authConfig, /inspectRecentGoogleAuthToken\(account\.id_token, account\.providerAccountId/);
  assert.match(authConfig, /createPrivacyToken\("deletion-proof", user\.id\)/);
  assert.doesNotMatch(authConfig, /logReauth|console\.(?:info|log|debug)/);
  assert.match(completion, /verifyPrivacyToken\(proof, "deletion-proof", userId\)/);
  assert.doesNotMatch(completion, /console\.(?:info|log|debug)/);
  assert.doesNotMatch(completion, /accounts\.id_token|readVerifiedAuthTime/);
  assert.match(intent, /cookieStore\.set\(proofCookie, ""/);
  assert.match(intent, /sameSite: "lax", path: "\/", maxAge: PRIVACY_TOKEN_MAX_AGE_SECONDS/);
  assert.match(intent, /path: "\/api\/privacy\/account-deletion", maxAge: 0/);
  assert.match(authConfig, /sameSite: "lax"/);
  assert.match(authConfig, /sameSite: "lax",\s*\n\s*path: "\/", maxAge: 0/);
});

test("OAuth callback request logging is suppressed and manual deletion stays available without sign-in", () => {
  const nextConfig = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
  const settings = readFileSync(resolve(process.cwd(), "components/account-privacy-settings.tsx"), "utf8");
  const accountPage = readFileSync(resolve(process.cwd(), "app/account/settings/page.tsx"), "utf8");
  assert.match(nextConfig, /incomingRequests:\s*\{\s*ignore:\s*\[[\s\S]*api\\\/auth\\\/callback\\\/google/);
  assert.match(settings, /Request account deletion/);
  assert.match(settings, /!selfServiceEnabled/);
  assert.match(accountPage, /without signing in, including if your account is suspended or banned/);
  assert.match(accountPage, /account%20deletion%20request/);
});

test("manual deletion dry run is admin-only, verified-account-only, read-only, and cannot execute deletion", () => {
  const route = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/[id]/deletion-dry-run/route.ts"), "utf8");
  const dashboard = readFileSync(resolve(process.cwd(), "components/privacy-request-dashboard.tsx"), "utf8");
  const update = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/[id]/route.ts"), "utf8");
  assert.match(route, /isCommunityAdmin\(actorId\)/);
  assert.match(route, /isCommunityAdmin\(actorId\)/);
  assert.match(route, /validateDeletionDryRunRequest\(request/);
  assert.match(route, /READ ONLY/);
  assert.match(route, /validateDeletionDryRunRequest/);
  assert.match(route, /executionEnabled: false/);
  assert.match(route, /No deletion, token revocation, storage request, or audit write was performed/);
  assert.doesNotMatch(route, /\.(?:insert|update|delete)\(/);
  assert.match(dashboard, /Prepare read-only dry run/);
  assert.match(dashboard, /Deletion execution:<\/strong> disabled/);
  assert.match(update, /current\.requestType === "deletion"/);
  assert.match(update, /deletionExecutionRequired/);
  assert.match(update, /securely authorized deletion and post-deletion verification/);
});

test("dry-run eligibility rejects non-deletion, unverified, unlinked, closed, and administrator targets", () => {
  const valid = { requestType: "deletion", status: "in_progress", identityVerificationStatus: "verified", targetUserId: "synthetic-user" };
  assert.deepEqual(validateDeletionDryRunRequest({ ...valid, requestType: "access" }, true, false), {
    allowed: false, status: 409, error: "This is not an account deletion request.",
  });
  assert.equal(validateDeletionDryRunRequest({ ...valid, identityVerificationStatus: "pending" }, true, false).allowed, false);
  assert.equal(validateDeletionDryRunRequest({ ...valid, targetUserId: null }, false, false).allowed, false);
  for (const status of ["completed", "partially_completed", "rejected"]) {
    const result = validateDeletionDryRunRequest({ ...valid, status }, true, false);
    assert.equal(result.allowed, false, `${status} must not allow a dry run`);
  }
  assert.deepEqual(validateDeletionDryRunRequest(valid, true, true), {
    allowed: false, status: 403, error: "Authorized administrator accounts are protected from deletion.",
  });
  assert.equal(validateDeletionDryRunRequest(valid, false, false).allowed, false);
  assert.equal(validateDeletionDryRunRequest(valid, true, false).allowed, true);
});

test("deletion requests cannot be marked completed or partially completed without execution verification", () => {
  const update = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/[id]/route.ts"), "utf8");
  assert.match(update, /current\.requestType === "deletion" && \["completed", "partially_completed"\]\.includes\(status\)/);
  assert.match(update, /securely authorized deletion and post-deletion verification/);
});

test("privacy proof tokens are bound to purpose, account, signature, and short lifetime", () => {
  const previous = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-only-secret-with-enough-entropy-for-unit-tests-123";
  try {
    const now = 1_800_000_000_000;
    const token = createPrivacyToken("deletion-proof", "synthetic-user", now);
    assert.equal(verifyPrivacyToken(token, "deletion-proof", "synthetic-user", now + 60_000), true);
    assert.equal(verifyPrivacyToken(token, "reauth-intent", "synthetic-user", now + 60_000), false);
    assert.equal(verifyPrivacyToken(token, "deletion-proof", "another-user", now + 60_000), false);
    assert.equal(verifyPrivacyToken(`${token}x`, "deletion-proof", "synthetic-user", now + 60_000), false);
    assert.equal(verifyPrivacyToken(token, "deletion-proof", "synthetic-user", now + 5 * 60_000 + 1), false);
  } finally {
    if (previous === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previous;
  }
});

test("privacy request and destructive deletion flags fail closed by default", () => {
  const previousRequests = process.env.PRIVACY_REQUESTS_ENABLED;
  const previousDeletion = process.env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED;
  delete process.env.PRIVACY_REQUESTS_ENABLED;
  delete process.env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED;
  try {
    assert.equal(isPrivacyRequestsEnabled(), false);
    assert.equal(isSelfServiceDeletionEnabled(), false);
    process.env.PRIVACY_REQUESTS_ENABLED = "true";
    assert.equal(isPrivacyRequestsEnabled(), true);
    assert.equal(isSelfServiceDeletionEnabled(), false);
  } finally {
    if (previousRequests === undefined) delete process.env.PRIVACY_REQUESTS_ENABLED;
    else process.env.PRIVACY_REQUESTS_ENABLED = previousRequests;
    if (previousDeletion === undefined) delete process.env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED;
    else process.env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED = previousDeletion;
  }
});

test("Phase 3A migration is additive, uses minimized ownership links, and is journaled once", () => {
  const migration = readFileSync(resolve(process.cwd(), "drizzle/0018_worthless_major_mapleleaf.sql"), "utf8");
  const journal = JSON.parse(readFileSync(resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  assert.match(migration, /CREATE TABLE "privacy_requests"/);
  assert.match(migration, /CREATE TABLE "privacy_request_events"/);
  assert.match(migration, /ON DELETE set null/);
  assert.match(migration, /ON DELETE cascade/);
  assert.doesNotMatch(migration, /\b(DROP TABLE|TRUNCATE|DELETE FROM|UPDATE\s+"?users|ALTER TABLE.+DROP)\b/i);
  assert.equal(journal.entries.filter(({ tag }) => tag === "0018_worthless_major_mapleleaf").length, 1);
});

test("account deletion is feature-gated, same-origin, user-bound, and blocks configured admins", () => {
  const route = readFileSync(resolve(process.cwd(), "app/api/privacy/account-deletion/route.ts"), "utf8");
  assert.match(route, /isSelfServiceDeletionEnabled\(\)/);
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /verifyPrivacyToken\(proof, "deletion-proof", userId\)/);
  assert.match(route, /isCommunityAdmin\(userId\)/);
  assert.match(route, /pg_advisory_xact_lock/);
  assert.match(route, /revokeWerksGoogleToken/);
  assert.match(route, /removePrivateImageForDeletion/);
  assert.match(route, /tx\.delete\(users\)/);
});

test("privacy request endpoints enforce admin authorization and fail closed until enabled", () => {
  const collection = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/route.ts"), "utf8");
  const update = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/[id]/route.ts"), "utf8");
  assert.match(collection, /isPrivacyRequestsEnabled\(\)/);
  assert.match(collection, /isCommunityAdmin\(id\)/);
  assert.match(collection, /Cache-Control.*no-store/);
  assert.match(update, /isPrivacyRequestsEnabled\(\)/);
  assert.match(update, /isCommunityAdmin\(actorId\)/);
  assert.match(update, /\["rejected", "partially_completed"\].includes\(status\)/);
  assert.match(update, /!reasonCode \|\| !summary/);
});

test("privacy request deadline editing round-trips local time without changing the stored instant", () => {
  const stored = "2026-11-27T02:00:37.000Z";
  const displayed = toLocalDateTimeInput(stored);
  assert.ok(displayed);
  assert.equal(new Date(resolveLocalDateTimeUpdate(displayed, stored)).getTime(), new Date(stored).getTime());
  assert.equal(resolveLocalDateTimeUpdate("", null), "");
  assert.notEqual(resolveLocalDateTimeUpdate(`${displayed.slice(0, 11)}03:30`, stored), stored);
});

test("privacy request no-op updates are detectable and do not need duplicate audit events", () => {
  const current = { status: "in_progress", identityVerificationStatus: "verified", responseDueAt: new Date("2026-11-27T02:00:37.000Z"), resolutionCode: null, resolutionSummary: null };
  assert.equal(isPrivacyRequestUpdateUnchanged(current, { ...current, responseDueAt: new Date(current.responseDueAt) }), true);
  assert.equal(isPrivacyRequestUpdateUnchanged(current, { ...current, status: "completed" }), false);
  assert.equal(isPrivacyRequestUpdateUnchanged(current, { ...current, responseDueAt: new Date("2026-11-28T02:00:37.000Z") }), false);
});

test("privacy request intake is idempotent and account linking requires verified identity with audit history", () => {
  const collection = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/route.ts"), "utf8");
  const update = readFileSync(resolve(process.cwd(), "app/api/privacy/requests/[id]/route.ts"), "utf8");
  const dashboard = readFileSync(resolve(process.cwd(), "components/privacy-request-dashboard.tsx"), "utf8");
  assert.match(collection, /Idempotency-Key/);
  assert.match(collection, /onConflictDoNothing/);
  assert.match(collection, /createHmac/);
  assert.match(update, /isPrivacyRequestUpdateUnchanged\(current, next\)/);
  assert.match(update, /data\.action === "link_account"/);
  assert.match(update, /current\.identityVerificationStatus !== "verified"/);
  assert.match(update, /eq\(users\.id, requesterUserId\)/);
  assert.match(update, /action: "account_linked", reasonCode: "identity_verified"/);
  assert.match(dashboard, /crypto\.randomUUID\(\)/);
  assert.match(dashboard, /toLocalDateTimeInput\(item\.responseDueAt\)/);
  assert.match(dashboard, /item\.identityVerificationStatus === "verified"/);
  assert.doesNotMatch(dashboard, /setRequesterUserId/);
});

test("privacy request contact details are public and available without signing in", () => {
  const policy = readFileSync(resolve(process.cwd(), "app/[info]/page.tsx"), "utf8");
  const contact = readFileSync(resolve(process.cwd(), "app/contact/page.tsx"), "utf8");
  assert.match(policy, /heading: "7\. Privacy Requests and Your Rights"/);
  assert.match(policy, /Email WERKS to request access to or correction, a copy or export, processing restriction, consent withdrawal where consent applies, account deletion/);
  assert.match(policy, /emailLink: "werks\.indonesia@gmail\.com"/);
  assert.match(policy, /href=\{`mailto:\$\{section\.emailLink\}`\}/);
  assert.match(contact, /Privacy Requests/);
  assert.match(contact, /you do not need to sign in/i);
  assert.match(contact, /suspended or banned/i);
  assert.match(contact, /href="mailto:werks\.indonesia@gmail\.com"/);
  assert.doesNotMatch(contact, /auth\(\)/);
});
