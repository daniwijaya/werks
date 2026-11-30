import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getAccountSuspensionExpiry, isAccountActionReasonAllowed, isAccountRestrictionActive } from "../lib/community-account-policy.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("suspension presets expire at exactly 7 and 30 days and expire without a cleanup job", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(getAccountSuspensionExpiry("suspend_7_days", now)?.toISOString(), "2026-01-08T00:00:00.000Z");
  assert.equal(getAccountSuspensionExpiry("suspend_30_days", now)?.toISOString(), "2026-01-31T00:00:00.000Z");
  assert.equal(getAccountSuspensionExpiry("ban", now), null);
  assert.equal(isAccountRestrictionActive({ restrictionType: "suspended", active: true, expiresAt: new Date("2026-01-08T00:00:00.000Z") }, now), true);
  assert.equal(isAccountRestrictionActive({ restrictionType: "suspended", active: true, expiresAt: new Date("2025-12-31T23:59:59.000Z") }, now), false);
  assert.equal(isAccountRestrictionActive({ restrictionType: "banned", active: true, expiresAt: null }, now), true);
  assert.equal(isAccountRestrictionActive({ restrictionType: "banned", active: false, expiresAt: null }, now), false);
  assert.equal(isAccountActionReasonAllowed("suspend_7_days", "repeated_violation"), true);
  assert.equal(isAccountActionReasonAllowed("suspend_7_days", "serious_violation"), false);
  assert.equal(isAccountActionReasonAllowed("suspend_30_days", "serious_violation"), true);
  assert.equal(isAccountActionReasonAllowed("ban", "recruitment_fraud"), true);
  assert.equal(isAccountActionReasonAllowed("ban", "repeated_violation"), false);
  assert.equal(isAccountActionReasonAllowed("restore", "appeal_approved"), true);
  assert.equal(isAccountActionReasonAllowed("restore", "restriction_lifted"), true);
  assert.equal(isAccountActionReasonAllowed("restore", "incorrect_moderation_decision"), true);
  assert.equal(isAccountActionReasonAllowed("restore", "other"), true);
  assert.equal(isAccountActionReasonAllowed("restore", "repeated_violation"), false);
  assert.equal(isAccountActionReasonAllowed("restore", "phishing"), false);
  assert.equal(isAccountActionReasonAllowed("revoke_warning", "incorrect_moderation_decision"), true);
});

test("account actions require admin authorization, documented reasons, and protect administrators", () => {
  const service = source("../lib/community-account-moderation.ts");
  const route = source("../app/api/community/admin/users/[id]/route.ts");
  assert.match(service, /isCommunityAdmin\(input\.adminUserId\)/);
  assert.match(service, /input\.targetUserId === input\.adminUserId \|\| isCommunityAdmin\(input\.targetUserId\)/);
  assert.match(route, /reasonCode/);
  assert.match(route, /note\.trim\(\)\.length < 10/);
  assert.match(route, /suspend_7_days.*repeated_violation/);
  assert.match(route, /suspend_30_days.*serious_violation/);
  assert.match(route, /confirmed severe violation reason/);
  assert.match(service, /isAccountActionReasonAllowed\(input\.action, input\.reasonCode\)/);
  assert.match(route, /Choose a restoration-specific reason/);
  assert.match(route, /Choose a warning-revocation reason/);
});

test("action changes show action-specific reasons and restoration reasons contain no violation labels", () => {
  const policy = source("../lib/community-account-policy.ts");
  const dashboard = source("../components/community-account-moderation.tsx");
  assert.match(policy, /restore: \["appeal_approved", "restriction_lifted", "incorrect_moderation_decision", "other"\]/);
  assert.match(policy, /return ACCOUNT_ACTION_REASON_CODES\[action\]/);
  assert.match(dashboard, /getAccountActionReasonCodes\(draft\.action\)/);
  assert.match(dashboard, /reasonCode: reasons\.includes\(draft\.reasonCode\) \? draft\.reasonCode : reasons\[0\]/);
  assert.match(dashboard, /warningEventId: action === "revoke_warning"/);
});

test("restrictions serialize with authenticated mutations, revoke sessions, and audit actions", () => {
  const guard = source("../lib/community-account-access.ts");
  const service = source("../lib/community-account-moderation.ts");
  const auth = source("../auth.ts");
  assert.match(guard, /pg_advisory_xact_lock/);
  assert.match(guard, /COMMUNITY_ACCOUNT_MODERATION_ENABLED === "true"/);
  assert.match(auth, /isCommunityAccountModerationEnabled\(\)/);
  assert.match(service, /pg_advisory_xact_lock/);
  assert.match(service, /tx\.delete\(sessions\)/);
  assert.match(service, /communityModerationEvents/);
  assert.match(auth, /getActiveAccountRestriction\(user\.id\)/);
  assert.match(auth, /isCommunityAccountRestricted\(userId\)/);
  assert.match(auth, /return null/);
});

test("bans hide published posts without deleting them; restoration requires an active account and re-moderation", () => {
  const service = source("../lib/community-account-moderation.ts");
  const publication = source("../lib/community-publication.ts");
  const dashboard = source("../components/community-account-moderation.tsx");
  assert.match(service, /status: "temporarily_hidden"/);
  assert.match(service, /eq\(communityPosts\.status, "published"\)/);
  assert.doesNotMatch(service, /delete\(communityPosts\)/);
  assert.match(publication, /lockAndAssertCommunityAccountActive\(tx, post\.authorId\)/);
  assert.match(dashboard, /Posts hidden by permanent ban/);
  assert.match(dashboard, /Review & reassess post/);
});

test("Phase 2C migration is additive and contains no destructive cleanup", () => {
  const migration = source("../drizzle/0017_account_moderation_phase2c.sql");
  assert.match(migration, /CREATE TABLE "community_account_restrictions"/);
  assert.match(migration, /ALTER TABLE "community_moderation_events" ADD COLUMN "subject_user_id"/);
  assert.match(migration, /community_account_restrictions_expiration_valid/);
  assert.match(migration, /community_moderation_events_subject_created_idx/);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX|TYPE)|\bDELETE\s+FROM\b/i);
});

test("warning notice exposes only the warning category and policy links, never internal moderator notes", () => {
  const route = source("../app/api/community/account-notice/route.ts");
  const notice = source("../components/community-account-warning.tsx");
  assert.match(route, /eq\(communityModerationEvents\.action, "account_warning"\)/);
  assert.match(route, /account_warning_acknowledged/);
  assert.match(route, /account_warning_revoked/);
  assert.match(route, /export async function POST/);
  assert.match(route, /pg_advisory_xact_lock/);
  assert.match(notice, /Community Guidelines/);
  assert.match(notice, /mailto:werks\.indonesia@gmail\.com/);
  assert.match(notice, /Acknowledge/);
  assert.match(notice, /setWarning\(null\)/);
  assert.doesNotMatch(route, /communityModerationEvents\.note/);
});

test("restoration lifts only the active restriction and records a separate event without issuing a warning", () => {
  const service = source("../lib/community-account-moderation.ts");
  const auth = source("../auth.ts");
  const route = source("../app/api/community/admin/users/[id]/route.ts");
  assert.match(service, /action: "account_restored"/);
  assert.match(service, /active: false, updatedAt: now/);
  const restoreBranch = service.slice(service.indexOf('if (input.action === "restore")'), service.indexOf('if (input.action === "warn")'));
  assert.doesNotMatch(restoreBranch, /account_warning/);
  assert.match(route, /Choose a restoration-specific reason/);
  assert.match(auth, /getActiveAccountRestriction\(user\.id\)/);
  assert.match(auth, /isCommunityAccountRestricted\(userId\)/);
});

test("warning revocation is an append-only event tied to the original warning", () => {
  const service = source("../lib/community-account-moderation.ts");
  const listRoute = source("../app/api/community/admin/users/route.ts");
  assert.match(service, /action: "account_warning_revoked"/);
  assert.match(service, /metadata: \{ warningEventId: warning\.id \}/);
  assert.match(service, /warning_already_resolved/);
  assert.match(listRoute, /activeWarnings/);
  assert.match(listRoute, /account_warning_acknowledged', 'account_warning_revoked/);
  assert.match(listRoute, /warningCount: accountEvents\.filter/);
});
