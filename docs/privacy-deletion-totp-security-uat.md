# WERKS TOTP Security UAT and Manual Deletion Integration Preparation

> **Historical development UAT evidence.** Do not reuse setup commands as current operational instructions. The WERKS Operations Handbook is the current index for operational procedures; production readiness remains unverified.

**Environment:** local development connected to the owner-verified `werks-c3-dev` Neon branch only.
**Status — final update 2026-11-29:** TOTP Security UAT Scenarios 1–8 passed within the scopes below. The later controlled Account Deletion UAT also completed for the owner-approved disposable development account; the account was deleted only after separate explicit approval. See `docs/phase-3a-implementation-report.md` for final post-deletion results and limitations. No production account or environment was used.

## TOTP Security UAT results

| Scenario | Result | Verification record |
| --- | --- | --- |
| 1. Valid TOTP | Owner-confirmed PASS | Manual Google Authenticator sign-in verification. |
| 2. Invalid OTP | Owner-confirmed PASS | Manual rejection was confirmed. |
| 3. Expired OTP | Owner-confirmed PASS | Manual rejection was confirmed. |
| 4. OTP replay prevention | Owner-confirmed PASS | Manual replay rejection was confirmed; synthetic automated tests also verify the accepted time-step cannot be consumed twice. |
| 5. Rate limit and temporary lockout | Owner-confirmed PASS | Synthetic controlled-clock and database tests covered five failures in 15 minutes, rejection during lockout, expiry, success after expiry, concurrent failures, a single lockout event, and audit history. |
| 6. Authentication audit history | Owner-confirmed PASS | Migration 0021 and synthetic integration tests verified success, failure, replay, lockout, concurrent writes, and transaction rollback on audit-write failure. |
| 7. Recovery code security | Owner-confirmed PASS | Isolated synthetic fixtures covered validation, single use, replay rejection, authenticator revocation, reenrollment requirement, and audit history. Actual owner recovery codes and enrollment were not used. |
| 8. Unauthorized administrator verification | Owner-confirmed PASS within tested scope | Synthetic allowlist checks rejected non-admins, removed admins, and absent allowlists; synthetic missing/revoked authenticators failed the active-authenticator lookup; actual CLI operation was rejected with gates disabled before database access or secret prompts. Fixtures were cleaned up. |

## Remaining integration limitations

- The deletion workflow, local deletion CLI, execution, and enrollment gates remain disabled. Therefore Scenario 8 did not enable the CLI to exercise its later-stage allowlist/authenticator checks end-to-end; those policy checks and missing/revoked lookup behavior were verified separately with synthetic tests.
- No live grant approval, grant consumption, 24-hour elapsed-time operation, OAuth revocation, storage deletion, or account deletion was performed. No actual account was modified.
- Google OAuth revocation, live macOS Keychain permissions, storage-provider behavior, and restart recovery from provider ambiguity still require a separately approved controlled integration run.
- No production resources were accessed and no legal-compliance conclusion is made.

## Minimum Viable Launch UAT sequence

Proceed one scenario at a time and pause for the owner's confirmation after each:

1. Verify the designated disposable non-admin account exists in `werks-c3-dev`, is not in the admin allowlist, and is the intended test account. Read-only; no account mutation.
2. Verify a deletion request is for account deletion, is identity-verified, linked to that account, and in an eligible open state. Read-only.
3. Use synthetic fixtures and a controlled clock to test the 24-hour waiting-period boundary without a production bypass.
4. Verify exact dry-run manifest identity binding and drift detection using synthetic fixtures.
5. Exercise actual administrator TOTP authorization through the local CLI against the synthetic request only, after the required non-destructive gates are separately approved. Never expose OTPs or secrets.
6. Test grant expiry, one-time use, and concurrent execution rejection with synthetic data.
7. Inject OAuth, storage, database, and postcheck failures; verify blocked/incomplete states and safe resumption with fresh administrator verification.
8. Verify post-deletion data integrity using synthetic fixtures only. Actual deletion of the confirmed disposable account requires separate explicit approval immediately before execution.

All feature-gate checks must be fail-closed, the configured database must match `werks-c3-dev`, and no migration or production operation is part of this UAT preparation.

## Manual Account Deletion Integration UAT — Scenario 1

**Scenario:** confirm the designated disposable test account exists, is linked to Google, and is not an authorized administrator.

**Result:** PASS. A read-only transaction verified the pinned `werks-c3-dev` target (`neondb`), confirmed the previously owner-designated test account exists and has a linked Google identity, and confirmed its ID is absent from `COMMUNITY_ADMIN_USER_IDS`. All self-service deletion, workflow, local CLI, execution, and enrollment gates remained closed. No user or related data was changed.

The account's disposable status comes from the owner's prior designation; this database check does not itself establish that every associated record is safe to erase. Later dry-run review must enumerate affected data, and actual deletion still requires separate explicit approval for this exact account.

## Manual Account Deletion Integration UAT — Scenario 2

**Scenario:** verify an open account-deletion request is identity-verified and linked to the confirmed test account.

**Result:** PASS. The first read-only check ran before the new request was visible; a subsequent precise read-only transaction confirmed exactly one open `new` deletion request linked to the confirmed test account, with identity status `verified` and a verification timestamp. It also confirmed the account exists, has a linked Google identity, and is not an authorized admin. The three other deletion requests were not modified. All destructive and enrollment gates remained closed.

The new synthetic request was subsequently found and verified as described above. Its request reference and identity details are intentionally omitted from this report.

## Manual Account Deletion Integration UAT — Scenario 3

**Scenario:** verify the 24-hour waiting-period boundary without waiting 24 real hours or changing the request.

**Result:** PASS for the controlled-clock policy check. A synthetic timestamp was used to assert the wait is incomplete one millisecond before the deadline, complete exactly at the 24-hour deadline, and invalid for an unparseable timestamp. The related five-minute grant TTL assertion also passed. The existing database request was read-only and no deletion operation was scheduled. All destructive gates remained closed.

This validates the deadline comparison logic; it does not simulate a live scheduled operation against Neon or bypass the production wait.

## Manual Account Deletion Integration UAT — Scenario 4

**Scenario:** verify dry-run manifest identity binding and drift detection with isolated synthetic fixtures.

**Result:** PASS. A preflight pinned the pooled and direct connection configuration to the approved `werks-c3-dev` endpoints and `neondb`; all destructive and enrollment gates were confirmed closed. The fixture test ran against that development database in a transaction that was intentionally rolled back. It verified that changing a synthetic OAuth account identity value changed the SHA-256 manifest digest while all affected-record counts and the identity-record count remained the same. It also verified that the digest changes when the request ID or target account ID changes, and that manifest output did not expose the synthetic provider-account value. The fixture transaction rolled back successfully; no existing user, request, or account data was modified, and no deletion operation was created.

The fixture first exposed stale expected values for four dry-run count fields added since the original test was written. The test fixture expectations were updated to match the current count contract, then the full integration test passed. This was a test-maintenance correction, not a schema or production-data change.

This scenario verifies deterministic digest binding and synthetic drift detection. It does not execute a deletion, inspect external object storage contents, or prove behavior under concurrent live account activity; those remain later-scenario checks.

## Manual Account Deletion Integration UAT — Scenario 6

**Scenario:** verify grant expiry, single-use enforcement, operation-scoped concurrency protection, stage locking, interrupted recovery, and lock release after failure.

**Result:** PASS for isolated synthetic fixtures on `werks-c3-dev`. Expired grants were rejected using the database clock. Two simultaneous attempts to consume one grant produced exactly one winner. Two independent grants bound to the same operation could not bypass its session-level advisory lock; the competing runner was rejected while the first runner was paused in a synthetic external-processing stage. After an injected interruption with a durable stage checkpoint, a later runner reacquired the lock, skipped the completed checkpoint, and completed only the pending synthetic stage. An injected callback failure released the lock, allowing a subsequent runner to acquire it. Fixture grants, operation, and request were cleaned up and cleanup was verified.

The database-clock expiry check avoids relying on a stale application timestamp. The lock is tied to a dedicated direct-connection PostgreSQL session, and the code checks both that session identity and the exact advisory lock before processing checkpoints and external stages. These tests did not call Google OAuth, object storage, or the destructive database finalizer, and did not delete or modify an account. Destructive execution and enrollment gates remained disabled.

## Manual Account Deletion Integration UAT — Scenario 7

**Scenario:** verify failure handling, safe recovery, duplicate-action prevention, completion ordering, and access restrictions using mocked providers and isolated state fixtures.

**Result:** PASS for the mocked/unit-test scope. Synthetic executor tests verified that OAuth revocation failures and storage deletion failures leave the request incomplete and prevent finalization. Database checkpoint/finalizer failures also remain incomplete; if even the blocked-status write fails, the operation remains `processing`, which continues to deny authenticated access while the workflow gate is enabled. A provider action that succeeded before its checkpoint failed was retried with an idempotent mock, and produced one modeled provider-side effect. Interruption recovery skipped durably checkpointed OAuth work, retried storage safely, and invoked the finalizer only once after checkpoints succeeded. Completed operations are rejected for resume. Access tests cover `processing` and `blocked` statuses, the workflow gate, Auth.js sign-in/session checks, and transactional community write checks.

No external provider was called, no database transaction was executed against Neon for this scenario, no account data was changed, and no account was deleted. The behavior of Google token revocation and storage provider retries remains unverified against live providers; retry safety for an operation whose provider succeeded but checkpoint did not commit depends on the provider operation being idempotent. The destructive and enrollment gates remained disabled.
