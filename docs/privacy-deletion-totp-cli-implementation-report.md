# WERKS Manual Account Deletion: TOTP and Local CLI Implementation Report

> **Historical implementation report.** Detailed setup and test instructions below are retained as evidence, not as current executable guidance. Use [the WERKS Operations Handbook](werks-operations-handbook.md) for current operational direction; no production use is authorized by this report.

> **Final status — 2026-11-29:** OAuth revocation handling and manual review were implemented, migration 0022 was applied and verified on `werks-c3-dev`, and the separately approved disposable-account deletion UAT completed. The provider outcome remains `ambiguous_response`; the separately audited manual removal review is not provider-confirmed revocation. The final operation and UAT limitations are recorded in `docs/phase-3a-implementation-report.md`. Production was not accessed.

**Historical implementation status:** the initial report preceded migration, enrollment, and destructive UAT. The final development results supersede that snapshot. The current local deletion, workflow, CLI, and enrollment gates are off; see the Phase 3A closure report for final gate values.

## 1. Implementation summary

- Added RFC 6238 six-digit, 30-second TOTP generation and validation, base32 enrollment secrets, ±1-step clock tolerance, replay rejection using the persisted accepted counter, AES-256-GCM secret encryption, one-time recovery-code generation/hash helpers, and hash-only one-time grant helpers in `lib/privacy-totp.ts`.
- Added manual, local-only CLI at `scripts/privacy-deletion-cli.ts` with enrollment, authenticator recovery, scheduling after a verified request, and a separately gated execute/resume path. OTP and recovery input are hidden; neither are accepted as command-line arguments. Generic CLI errors are sanitized; provider tokens, raw database errors, credentials, and object keys are not logged.
- CLI allows only the verified `werks-c3-dev` direct/pooler host pair and `neondb`, and checks the target before database access. It requires an interactive local terminal, the single configured admin, macOS Keychain encryption-key access, and three manual workflow gates. A fourth execution-specific gate keeps destructive execution disabled.
- Added exact-row deletion manifest calculation in `lib/privacy-deletion-manifest.ts`, including hashes of OAuth credentials, session identities, object keys, and other affected row identifiers. Only a digest and record count are returned; raw identifiers are not returned to the browser or persisted in the operation manifest.
- The approval binds request, target, operation, administrator, and manifest digest; requires an exact typed request/target phrase; waits at least 24 hours according to Neon server time; and rechecks the manifest immediately before execution. Grants are hash-only, short-lived, transactionally consumed, and single-use.
- Added durable operation checkpoints for Google credential revocation and private object deletion. On failure, the request remains incomplete, the operation is marked `blocked`, and the application hides public posts and denies authenticated access/writes for the target. Idempotent storage deletion can resume from checkpoints; ambiguous OAuth outcomes remain blocked for review.
- Added sorted advisory account locks and account-state checks around dependent interaction/report writes. Public feed, permalink, and saved-post queries exclude accounts while an operation is processing or blocked. Auth.js sign-in and session access fail closed during those states.
- The final database deletion stage is serializable, rechecks the manifest under locks, scrubs unnecessary personal references from retained privacy/report/moderation history, revokes Auth.js sessions, relies on existing cascades for owned data, verifies the account row is gone, and marks the privacy request complete only after every prior stage and postcheck succeeds.
- Added a minimized `privacy_admin_auth_events` ledger for enrollment/recovery and operation lifecycle events. No OTP, recovery code, token, or secret is stored in that audit ledger.

## 2. Database migrations

Two additive migrations are prepared and not applied:

- `drizzle/0019_same_madelyne_pryor.sql`: authenticator records (encrypted secret, nonce, accepted TOTP counter, rate-limit state), hashed recovery codes, deletion operation/checkpoints, and one-time grant records.
- `drizzle/0020_sour_sphinx.sql`: minimized administrator step-up and deletion lifecycle audit events.

Both contain new tables, indexes, foreign keys, and check constraints only. They contain no `DROP`, `TRUNCATE`, `DELETE`, destructive `UPDATE`, or alteration/removal of existing data. Migration order is 0019 then 0020. The Drizzle journal/snapshots were generated locally. No migration command was run.

## 3. Security safeguards and limitations

- Existing feature state is preserved locally: `PRIVACY_REQUESTS_ENABLED=true`; `SELF_SERVICE_ACCOUNT_DELETION_ENABLED=false`; `PRIVACY_DELETION_WORKFLOW_ENABLED=false`; `PRIVACY_MANUAL_DELETION_CLI_ENABLED=false`; `PRIVACY_DELETION_EXECUTION_ENABLED=false`.
- Admin IDs come from `COMMUNITY_ADMIN_USER_IDS`; an admin cannot be the target. No new admin ID was granted or enrolled.
- TOTP accepts each time counter once; repeated/invalid authenticator and recovery attempts share a five-attempt/15-minute lockout. Recovery codes can only revoke the active authenticator and force reenrollment; they cannot create a deletion grant or execute an operation.
- The local CLI is the only destructive path added. There is no public destructive endpoint. The existing self-service endpoint remains disabled.
- A single operator still has no independent approver. The 24-hour delay, TOTP, offline recovery codes, OS Keychain key, exact manifest, typed confirmation, dev-only host allowlist, single-use grant, event history, and no-public-endpoint design are compensating controls, not equivalent to dual control.
- Google revocation and object deletion cannot be rolled back with PostgreSQL. A crash after a remote success but before its checkpoint can be ambiguous. The system remains blocked and requires operator review; it never guesses that an uncertain provider action succeeded.
- Direct SQL or a future worker that ignores the shared account-lock protocol could undermine concurrency protection. All routes/workers that write account-related or post-dependent data should be reviewed before destructive UAT.
- A lost macOS Keychain key makes existing encrypted TOTP secrets unreadable. A recovery code can revoke the old authenticator, but recovery still requires the local administrator account and a new secure Keychain key before enrollment. Recovery material must be stored offline.
- The 24-hour guard uses database time; only pure policy tests inject a controlled time. There is no runtime clock-bypass option.
- The TOTP proof is not phishing-resistant. This is a local operator control for a single founder; protect the workstation, macOS account, Keychain, and offline recovery-code location.

## 4. Automated testing

The new privacy suite covers RFC TOTP output, counter replay, encrypted-secret tamper detection, recovery-code hashing, controlled-clock 24-hour wait, five-minute grant TTL, binding changes, fail-closed feature gates, dev-host/hidden-input CLI guards, additive migrations, and mocked OAuth/storage failure and resume scenarios.

Execution-stage tests use injected mocks only. No real database, OAuth revocation, storage object, or account deletion was used. See test results in the delivery summary; the local CLI `help` command was run and performs no database access.

## 5. Google Authenticator enrollment instructions

Enrollment is **not authorized to run yet**. After migration and a separate enrollment approval:

1. In macOS Keychain Access, create a Generic Password item in the local login keychain with service `com.werks.account-deletion.totp-key`, account `werks-account-deletion-key`, and a 32-byte random base64 value. Keep it local/non-synchronizing; do not place it in `.env.local` or share it.
2. Open Google Authenticator and choose **Add a code → Enter a setup key**. The CLI will display a one-time base32 secret after the enrollment command is explicitly enabled. Enter it manually with the displayed WERKS admin label; select **Time based**, six digits, 30 seconds.
3. Enter the current code at the hidden terminal prompt. After success, store the one-time recovery codes offline. The database stores only encrypted TOTP material and recovery-code hashes.
4. Do not run enrollment until migrations 0019–0020 are approved/applied and the owner explicitly approves enrollment. The current local flags prevent it.

## 6. Step-by-step UAT plan

Proceed only after separate approvals for migration, enrollment, and destructive development testing. Use a disposable synthetic non-admin account and synthetic, verified, linked deletion request in `werks-c3-dev` only. Test one scenario at a time and pause for owner confirmation between scenarios.

1. **Gates and target rejection:** with current flags off, verify all CLI action commands reject; separately validate wrong direct/pooler host, wrong database path, production host, non-TTY, and non-admin ID are blocked before action. Do not enter secrets.
2. **Authenticator enrollment:** verify manual Google Authenticator setup, correct code activation, incorrect code rejection, five-attempt lockout, replay rejection, encrypted value at rest, and audit event creation. Check no OTP/secret appears in logs or process arguments.
3. **Recovery:** consume one synthetic recovery code; verify old TOTP is revoked, code cannot be reused, recovery attempts are rate-limited, and recovery alone cannot approve/schedule/execute deletion. Reenroll only after approval.
4. **Eligibility and admin protection:** try unverified/unlinked/non-deletion/closed requests, an admin target, and an existing active operation. All must reject without scheduling or deletion.
5. **Manifest and wait:** schedule a synthetic test operation after review. Verify the digest covers exact affected identities and the wait ends at least 24 hours after database `now()`. Test boundary behavior with the pure clock-injected helper/fixtures, not a modified production clock.
6. **Grant binding and replay:** reject changed target/request/admin/operation/digest, wrong confirmation, expired grant, and grant replay. Verify an accepted TOTP counter cannot be replayed.
7. **Concurrency and public state:** attempt account writes, login/session access, interactions/reports on owned posts, and public post lookups while processing/blocked. Authenticated work must be denied; target posts must be hidden. Include concurrent tests for lock-order/deadlock behavior.
8. **Mocked stage recovery:** simulate Google failure, storage unavailable, deletion failure, successful checkpoint followed by restart, and manifest drift. Verify no failure marks the privacy request completed and the blocked operation can resume only with fresh admin verification.
9. **Destructive synthetic UAT:** only after an additional explicit approval, execute against the disposable synthetic account. Verify session/OAuth/storage handling, data cascade/scrub, retained minimal audit, post-deletion checks, and request completion. Do not use any real user or production data.

## 7. Remaining blockers before UAT

- Migration 0019 and 0020 must be separately approved/applied to `werks-c3-dev`.
- The designated administrator must be re-confirmed in `COMMUNITY_ADMIN_USER_IDS`; no enrollment was performed in this task.
- The owner must separately approve authenticator enrollment and later destructive synthetic UAT. Local workflow/CLI/execution flags remain off.
- The exact Neon target must be re-confirmed before any future CLI action; this task did not connect to the database.
- The current tests mock external stages and policy time; they do not prove live Neon lock behavior, Google revocation, macOS Keychain permissions, or storage behavior. These require controlled UAT after the above approvals.
- Retention and post-deletion treatment of reports/moderation metadata remain subject to privacy/legal review; no legal compliance is asserted.
