# Manual Account Deletion Dry-Run UAT and Technical Verification

Date: 2026-11-27\
Environment: local WERKS app, `feature/community-feed`; development database use is limited to the verified `werks-c3-dev` branch.\
Scope: read-only deletion impact inventory only. No account deletion, migration, production access, or deployment was performed.

## Manual UAT

The project owner confirmed that all seven core manual UAT scenarios for Manual Account Deletion Dry Run passed. This report records that result as user-confirmed. Individual scenario steps, account identifiers, and screenshots were not provided in this turn, so they are not inferred here. The confirmation applies only to the dry-run flow and does not approve or validate destructive deletion.

## Technical verification

The dry-run endpoint requires the privacy-request feature flag, an authenticated server-side administrator, a valid request ID, an account-deletion request, verified identity, a linked and existing WERKS account, an open request status, and a target that is not on the administrator allowlist. Completed, partially completed, rejected, unverified, unlinked, missing-account, and administrator-target cases are rejected server-side.

The account deletion request update endpoint independently rejects transitions to `completed` or `partially_completed` until a future authorized deletion operation and post-deletion verification exist. The dry-run endpoint returns `executionEnabled: false` and does not write request or audit rows, revoke tokens/sessions, or call storage services.

Counts are read inside a PostgreSQL `REPEATABLE READ READ ONLY` transaction so request eligibility and the inventory use a consistent snapshot. Synthetic fixture verification inserts representative related rows inside a transaction and deliberately rolls that transaction back; it asserts exact counts and confirms the synthetic target is absent afterward. The fixture test has strict pooled/direct hostname and database-name allowlists for `werks-c3-dev` and refuses to connect otherwise. It does not delete or update any pre-existing account.

The inventory includes the profile, OAuth account rows, sessions, authored post totals and statuses, post attachment rows, upload/object references, appreciations given and received on authored posts, bookmarks saved and on authored posts, reports submitted and on authored posts, moderation actions and subject events, account restriction state, linked privacy requests, and their events.

### Verification run results

- Database fixture integration: passed against the exact `werks-c3-dev` pooled/direct host allowlist and `neondb`; all 17 expected categories matched and the synthetic fixture transaction rolled back. No pre-existing account was changed.
- Privacy/security regression tests: 16 passed.
- Community regression tests: 50 passed.
- Aggregation regression tests: 61 passed.
- TypeScript typecheck: passed.
- ESLint: passed with one existing warning in `lib/community-publication.ts` (`legacyFingerprint` is defined but unused); no lint errors.
- Production build: passed with the same pre-existing warning.
- `git diff --check`: passed.
- Local feature flags: `SELF_SERVICE_ACCOUNT_DELETION_ENABLED=false`; `PRIVACY_REQUESTS_ENABLED=true`.

### Limits of the inventory

- Attachment and upload counts are database references; the endpoint does not enumerate or contact external object storage.
- Device-local drafts cannot be enumerated or removed remotely.
- This is a point-in-time count. Later activity can change the counts.
- It is an impact preview, not a promise that a future deletion transaction will succeed.

## Administrator identity verification proposal (not implemented)

Keep destructive execution disabled until a reviewed step-up mechanism is available. A low-cost option is administrator TOTP using an offline authenticator app, with per-administrator secrets protected server-side, recovery/rotation procedures, short validity, and rate limits. TOTP generation itself works without network access and has no recurring provider fee. It still requires careful secret provisioning and storage, implementation, recovery controls, and security testing.

For an operator-controlled alternative to Passkey/WebAuthn, use a separate local, one-shot deletion runbook/CLI rather than a public dashboard execution button. Require a verified user request, a fresh offline TOTP challenge from the executing authorized operator, a second authorized operator’s independent approval, the reviewed dry-run reference and exact target ID, a typed confirmation bound to that request/target, and a final locked server-side recheck before execution. Keep the production database credential out of the application UI and use an audited operator environment. The tool must fail closed if the target, request state, counts, approvals, or credential target differs from the reviewed manifest. A local CLI does not make the database connection itself offline; it means the destructive action is initiated only by an authorized operator through a controlled, non-public workflow.

This approach avoids paid services and external authentication vendors. The authenticator app can be free; implementation and operational review have no direct infrastructure charge but do add engineering and administration work. TOTP secrets, recovery, device loss, replay protection, and two-person availability are risks to resolve before approval. No part of this proposal has been implemented in this work.

## Status and next gate

`SELF_SERVICE_ACCOUNT_DELETION_ENABLED` must remain `false`; `PRIVACY_REQUESTS_ENABLED` remains `true` locally. Deletion execution remains disabled in the API and UI. Any future execution design, migration, or test that deletes an account requires separate explicit approval and a dedicated disposable development account. This report is not a legal-compliance determination.
