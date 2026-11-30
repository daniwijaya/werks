import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import dotenv from "dotenv";
import postgres from "postgres";
import { assertManualOAuthReviewEligible } from "../lib/privacy-oauth-revocation.ts";
import { withDeletionOperationLock } from "../lib/privacy-deletion-operation-lock.ts";

dotenv.config({ path: [".env.local", ".env"] });

test("OAuth revocation checkpoints, manual-resolution audit, partial completion, rollback, and operation locking use synthetic fixtures only", async () => {
  const directUrl = process.env.DIRECT_URL;
  const pooledUrl = process.env.DATABASE_URL;
  const target = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
  const pooled = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
  const matches = (value: string | undefined, hostname: string) => {
    if (!value) return false;
    try { const u = new URL(value); return ["postgres:", "postgresql:"].includes(u.protocol) && u.hostname === hostname && u.pathname === "/neondb"; }
    catch { return false; }
  };
  assert.ok(matches(directUrl, target) && matches(pooledUrl, pooled), "database endpoints must be the approved development branch");
  assert.notEqual(process.env.PRIVACY_DELETION_EXECUTION_ENABLED, "true", "destructive execution must stay disabled");
  assert.notEqual(process.env.PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED, "true", "enrollment must stay disabled");
  assert.equal(process.env.PRIVACY_REQUESTS_ENABLED, "true");

  const db = postgres(directUrl!, { max: 2, connect_timeout: 10, idle_timeout: 5, prepare: false, ssl: "require" });
  const requestId = randomUUID();
  const operationId = randomUUID();
  const targetUserId = `synthetic-oauth-target-${randomUUID()}`;
  const reference = `WERKS-OAUTH-DB-UAT-${randomUUID()}`;
  const digest = "a".repeat(64);
  const baseline = await db`
    SELECT (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM community_posts) AS posts,
      (SELECT count(*)::int FROM privacy_requests) AS requests,
      (SELECT count(*)::int FROM privacy_deletion_operations) AS operations,
      (SELECT count(*)::int FROM privacy_admin_auth_events) AS audit_events`;
  let rolledBack = false;

  try {
    try {
      await db.begin(async (tx) => {
        const [identity] = await tx`SELECT current_database() AS name`;
        assert.equal(identity.name, "neondb");
        await tx`INSERT INTO users(id,name) VALUES (${targetUserId},'Synthetic OAuth UAT target')`;
        await tx`INSERT INTO privacy_requests(id,reference,request_type,status,identity_verification_status,requester_user_id,verified_at)
          VALUES (${requestId},${reference},'deletion','in_progress','verified',${targetUserId},now())`;
        await tx`INSERT INTO privacy_deletion_operations(id,request_id,target_user_id,operation,status,manifest_digest,wait_until,failure_code)
          VALUES (${operationId},${requestId},${targetUserId},'account_deletion','blocked',${digest},now()-interval '1 day','oauth_revocation_failed')`;

        const outcomes = [
          { status: "credential_expired", http: null, code: null, revoked: null },
          { status: "credential_missing", http: null, code: null, revoked: null },
          { status: "invalid_token", http: 400, code: "invalid_token", revoked: null },
          { status: "provider_rejected", http: 401, code: "invalid_client", revoked: null },
          { status: "ambiguous_response", http: 502, code: null, revoked: null },
          { status: "network_failure", http: null, code: null, revoked: null },
          { status: "provider_confirmed", http: 200, code: null, revoked: new Date() },
        ];
        for (const outcome of outcomes) {
          await tx`UPDATE privacy_deletion_operations SET google_revocation_status=${outcome.status},
            google_revocation_http_status=${outcome.http}, google_revocation_error_code=${outcome.code}, google_revoked_at=${outcome.revoked}
            WHERE id=${operationId}`;
          const [stored] = await tx`SELECT google_revocation_status AS status,google_revocation_http_status AS http,
            google_revocation_error_code AS code,google_revoked_at AS revoked FROM privacy_deletion_operations WHERE id=${operationId}`;
          assert.equal(stored.status, outcome.status);
          assert.equal(stored.http, outcome.http);
          assert.equal(stored.code, outcome.code);
          assert.equal(!!stored.revoked, !!outcome.revoked);
        }

        const now = new Date();
        const eligible = {
          operationStatus: "blocked", failureCode: "oauth_revocation_failed", oauthStatus: "ambiguous_response",
          providerConfirmedAt: null, manualReviewedAt: null, unverifiedAcceptedAt: null,
          manifestMatches: true, waitingPeriodElapsed: true, requestVerifiedAndLinked: true, targetIsAuthorizedAdmin: false,
        };
        assert.doesNotThrow(() => assertManualOAuthReviewEligible(eligible));
        assert.throws(() => assertManualOAuthReviewEligible({ ...eligible, targetIsAuthorizedAdmin: true }), /protected_target/u);
        assert.throws(() => assertManualOAuthReviewEligible({ ...eligible, manifestMatches: false }), /manifest_changed/u);
        await tx`UPDATE privacy_deletion_operations SET google_revocation_status='ambiguous_response',google_revocation_http_status=502,
          google_revocation_error_code=NULL,google_revoked_at=NULL,google_manual_reviewed_at=${now} WHERE id=${operationId}`;
        await tx`INSERT INTO privacy_admin_auth_events(request_id,operation_id,event_type,reason_code)
          VALUES (${requestId},${operationId},'deletion_oauth_manual_review_approved','synthetic_review_fixture')`;
        const [manualEvent] = await tx`SELECT count(*)::int AS count FROM privacy_admin_auth_events
          WHERE operation_id=${operationId} AND event_type='deletion_oauth_manual_review_approved'`;
        assert.equal(manualEvent.count, 1, "manual review is separately audited");

        const expectCheckViolation = async (name: string, query: () => Promise<unknown>) => {
          await tx.unsafe(`SAVEPOINT ${name}`);
          let caught: { code?: string } | undefined;
          try { await query(); } catch (error) { caught = error as { code?: string }; }
          await tx.unsafe(`ROLLBACK TO SAVEPOINT ${name}`);
          await tx.unsafe(`RELEASE SAVEPOINT ${name}`);
          assert.equal(caught?.code, "23514", `${name} must be rejected by a database check constraint`);
        };
        await expectCheckViolation("invalid_provider_checkpoint", async () => tx`
          UPDATE privacy_deletion_operations SET google_revocation_status='provider_confirmed',google_revoked_at=NULL WHERE id=${operationId}`);
        await expectCheckViolation("conflicting_manual_provider_checkpoint", async () => tx`
          UPDATE privacy_deletion_operations SET google_revocation_status='provider_confirmed',google_revoked_at=${now} WHERE id=${operationId}`);
        await tx`UPDATE privacy_deletion_operations SET google_revocation_status='ambiguous_response',google_revoked_at=NULL,
          google_manual_reviewed_at=NULL,google_revocation_unverified_accepted_at=${now} WHERE id=${operationId}`;
        await tx`INSERT INTO privacy_admin_auth_events(request_id,operation_id,event_type,reason_code)
          VALUES (${requestId},${operationId},'deletion_oauth_unverified_exception_approved','synthetic_unverified_fixture')`;
        await tx`UPDATE privacy_requests SET status='partially_completed',resolved_at=${now},resolution_code='provider_revocation_unverified',
          resolution_summary='Synthetic UAT: provider state remains unverified.' WHERE id=${requestId}`;
        const [partial] = await tx`SELECT r.status AS request_status,r.resolution_code,o.status AS operation_status,
          o.google_revocation_status AS provider_status,o.google_revocation_unverified_accepted_at AS accepted_at,
          count(e.id)::int AS unverified_audit_events
          FROM privacy_requests r JOIN privacy_deletion_operations o ON o.request_id=r.id
          LEFT JOIN privacy_admin_auth_events e ON e.operation_id=o.id AND e.event_type='deletion_oauth_unverified_exception_approved'
          WHERE r.id=${requestId} GROUP BY r.status,r.resolution_code,o.status,o.google_revocation_status,o.google_revocation_unverified_accepted_at`;
        assert.equal(partial.request_status, "partially_completed");
        assert.equal(partial.resolution_code, "provider_revocation_unverified");
        assert.equal(partial.operation_status, "blocked", "synthetic OAuth resolution does not resume deletion");
        assert.equal(partial.provider_status, "ambiguous_response", "manual exception does not relabel provider outcome");
        assert.ok(partial.accepted_at);
        assert.equal(partial.unverified_audit_events, 1);
        await expectCheckViolation("unverified_requires_provider_state", async () => tx`
          UPDATE privacy_deletion_operations SET google_revocation_status=NULL,google_revocation_unverified_accepted_at=${now} WHERE id=${operationId}`);

        rolledBack = true;
        throw new Error("synthetic_fixture_rollback");
      });
    } catch (error) {
      assert.equal((error as Error).message, "synthetic_fixture_rollback");
    }
    assert.ok(rolledBack, "synthetic fixture transaction must reach intentional rollback");

    const lockOperationId = randomUUID();
    let signalEntered!: () => void;
    const entered = new Promise<void>((resolve) => { signalEntered = resolve; });
    let signalRelease!: () => void;
    const release = new Promise<void>((resolve) => { signalRelease = resolve; });
    const owner = withDeletionOperationLock(directUrl!, lockOperationId, async (assertHeld) => {
      await assertHeld(); signalEntered(); await release; await assertHeld();
    });
    await entered;
    await assert.rejects(withDeletionOperationLock(directUrl!, lockOperationId, async () => assert.fail("second runner entered")), /deletion_execution_already_active/u);
    signalRelease();
    await owner;

    const after = await db`
      SELECT (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM community_posts) AS posts,
        (SELECT count(*)::int FROM privacy_requests) AS requests,
        (SELECT count(*)::int FROM privacy_deletion_operations) AS operations,
        (SELECT count(*)::int FROM privacy_admin_auth_events) AS audit_events`;
    assert.deepEqual(after, baseline, "rollback must clean all synthetic rows and preserve baseline totals");
  } finally { await db.end({ timeout: 2 }); }
});
