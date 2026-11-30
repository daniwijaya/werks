# WERKS Phase 3A — Account & Data Management

> **Final closure update — 2026-11-29:** This section is the authoritative Phase 3A status and supersedes any earlier snapshot below that says migrations, export UAT, OAuth review, or account deletion are still pending. The implementation and UAT were completed only in the isolated `werks-c3-dev` development environment. Production was not accessed or validated. No legal-compliance claim is made.

**Current status — 2026-11-28:** Privacy Requests and the local Secure Data Export workflow have completed development-environment integration testing and manual UAT. The export gate is off again. Account deletion execution remains disabled and separately gated. No production database, data, provider settings, or deployment was accessed.

> The implementation and test notes below began as an earlier Phase 3A snapshot. The dated progress updates at the end of this document supersede earlier statements about migration readiness, export availability, and UAT status.

## Implementation

- Added `/account/settings` with the manual privacy-request channel and account-deletion consequences. The signed-in account menu links to it; signed-out or restricted visitors still see the email route.
- Added Google re-authentication for deletion. The flow initiates a new Google authorization request, asks for the OIDC `auth_time` claim, validates the returned account, audience, issuer, and authentication time against the stored provider token, then issues a short-lived, user-bound, HttpOnly proof.
- Added a same-origin, explicitly confirmed deletion endpoint. It blocks allowlisted administrators, serializes against account mutations, attempts to revoke only the Google token associated with WERKS, removes owned storage objects, minimizes linked report and moderation data, records a minimal privacy-request reference, and deletes the user row so configured foreign-key cascades remove related account records and sessions. The client then clears the current browser's account-scoped draft and calls Auth.js sign-out.
- Added admin-only `/admin/privacy-requests` and server-checked read, intake, and update APIs. The admin can log requests received through the manual inbox, track verification/status/deadline, add bounded resolution summaries, and review event history. The UI does not display requester email or arbitrary account profile data.
- Added fail-closed flags. Both default to off: `PRIVACY_REQUESTS_ENABLED=false` and `SELF_SERVICE_ACCOUNT_DELETION_ENABLED=false`. The account deletion route returns `503` while disabled. Keep deletion off until migration and synthetic database integration checks have been separately reviewed and approved.
- Added additive migration `0018_worthless_major_mapleleaf.sql` for `privacy_requests` and `privacy_request_events`. No existing rows are changed by the migration.

## Data-handling matrix

| Data | Deletion behavior |
|---|---|
| User/profile, OAuth association and local tokens, active sessions | User-row deletion cascades related Auth.js records. The WERKS-issued Google refresh token (or access token if no refresh token exists) is sent to Google’s revocation endpoint first; failure stops database deletion. |
| Authored posts and drafts | Existing FK cascade removes posts, including published posts and database drafts. Public content disappears with the row. |
| Saved posts and appreciations | Existing user foreign keys cascade these rows. |
| Uploads and post attachments | The endpoint attempts to delete each known object before the database transaction commits, then the existing cascades remove object references. Missing storage configuration or a deletion error stops the database transaction. Storage deletion is not transactional: if a later database error occurs, already deleted objects cannot be restored; retries are idempotent. |
| Reports filed by the account about other posts | The reporter link and free-text explanation are cleared; the report’s minimum case fields remain. Reports attached to an authored post follow the post’s existing cascade. |
| Moderation and warning records | Existing event rows remain for history, but references to the deleted actor/subject, free-text notes, and JSON metadata are cleared. Account restriction state cascades with the account. This is a product implementation choice, not a legal retention determination. |
| Privacy request record | A random reference, request type, status, and minimal completion record remain; account linkage becomes null. No email thread, identity document, token, or profile snapshot is stored. |
| Browser-local drafts | The current tab’s account-scoped session draft and current browser’s account-keyed IndexedDB image draft are cleared after success. Copies in another browser/device cannot be removed remotely by this implementation. |
| Provider backups and other devices | Not controlled by this endpoint. Neon backup expiry and other browser copies remain subject to their own verified lifecycle/configuration. No claim of immediate deletion from every backup is made. |

## Migration review

Migration 0018 creates two tables, adds their constraints and indexes, and adds foreign keys. Requester/actor/admin references use `ON DELETE SET NULL`; request-event rows cascade only when their parent request is eventually removed. Constraints bound request types, statuses, verification states, and free-text lengths. It contains no `DROP`, `TRUNCATE`, bulk `DELETE`, or existing-data `UPDATE` statements.

The migration is prepared only. `npm run db:generate` reports no schema drift, and `npx drizzle-kit check` passes. `npm run db:migrate` was not run. The migration target has not been contacted in this phase.

## Privacy request operations

The initial process remains manual. Users email `werks.indonesia@gmail.com` for access, export, correction, deletion questions, complaints, or other requests. Verify identity using a method appropriate to the request; do not request passwords, OAuth tokens, or identity documents by default. Admins may log a minimal record with an optional verified WERKS user ID, status, verification state, and deadline. Do not paste email threads or identity evidence into notes.

For a manual access/export request, prepare only the requester’s own eligible data; exclude credentials, OAuth tokens, session tokens, other users’ information, raw abuse hashes, and confidential moderation notes. Verify the destination through a separate trusted channel and use an appropriately protected delivery method. The application does not currently generate or securely deliver an export package, and this needs an operational procedure before promising fulfillment. The founder is the proposed primary operator; backup coverage and inbox monitoring remain unconfirmed.

The provisional retention values from the approved product decisions remain planning values, not enforced schedules or legal requirements. In particular, resolved requests are proposed for 365 days; no cleanup job was added. Phase 3B remains deferred.

## Security safeguards and remaining limits

- Server-side admin allowlist checks protect every privacy-request API and page; the account deletion route independently protects configured administrators.
- Mutations require same-origin requests, bounded JSON, allowlisted status/type values, mandatory rejection/partial-completion reason and summary, and a row lock for concurrent admin updates.
- Deletion requires a short-lived signed proof bound to the signed-in user and a recent Google `auth_time`; typing a word is not accepted as identity verification.
- Existing database account locking serializes deletion against community mutations that use the account lock. Routes without that lock should be audited before enabling deletion.
- External Google and object-storage operations cannot participate in a PostgreSQL transaction. Provider token revocation occurs before row deletion; if a later step fails, the token may already have been revoked while the account remains. Object deletion can likewise precede a transaction rollback. The flow reports failure and requires retry/manual follow-up; no queue retains provider credentials.
- Suspended/banned users who cannot authenticate retain the manual email channel. No ban-evasion identifiers or email blacklist were added. Re-registration circumvention remains a documented risk.
- Privacy request tracking and destructive deletion remain disabled until migration and synthetic integration testing are approved. No live account was deleted or used as a test fixture.
- Google privacy-flow parameter behavior is based on Google’s OIDC documentation: the `auth_time` claim must be requested through `claims`; actual OAuth testing is still required. See [Google OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference).

## Automated verification

- `npm run test:privacy`: pass (5 tests: signed proof binding/expiry, fail-closed feature flags, additive migration/journal check, deletion route safeguards, privacy-request access checks).
- `npm run test:community-ui`: pass (50 tests).
- `npm run test:aggregation`: pass (61 tests).
- `npm run typecheck`: pass.
- `npm run lint`: pass with one existing warning in `lib/community-publication.ts` (`legacyFingerprint` is unused).
- `npm run build`: pass; same lint warning reported during build.
- `npm run db:generate`: pass; no schema changes pending after generation.
- `npx drizzle-kit check`: pass.
- `git diff --check`: run after the final report edits.

These are code/unit/build checks. They do not verify Google OAuth, Neon foreign-key behavior, storage deletion, or actual account deletion in a database.

## UAT preparation (development only)

Do not start until migration 0018 has been separately approved and applied to the already verified `werks-c3-dev` branch, then schema verification succeeds. Do not use an existing personal or administrator account as the deletion target.

1. Create a synthetic, non-admin Google test account dedicated to UAT. Confirm its internal user ID and verify it is absent from `COMMUNITY_ADMIN_USER_IDS`.
2. Apply migration 0018 only after explicit approval; verify both privacy tables, indexes, constraints, and ledger entry on `werks-c3-dev`.
3. Enable `PRIVACY_REQUESTS_ENABLED=true` locally. Confirm an unauthenticated caller and a non-admin account receive `404`/`503` from admin APIs and cannot load the admin page.
4. As the configured admin, log synthetic access, correction, complaint, partial, and rejected requests. Verify generated references, required rejection reasons, status history, bounded notes, filters, and no email/profile detail in the list.
5. Confirm `SELF_SERVICE_ACCOUNT_DELETION_ENABLED` remains false while reviewing admin request functionality.
6. Only after explicit approval to perform database-backed deletion testing, enable `SELF_SERVICE_ACCOUNT_DELETION_ENABLED=true` for the local development environment. Confirm the settings page explains consequences and that administrator accounts cannot start deletion.
7. On the synthetic account only, test Google re-authentication, stale/expired proof rejection, cancellation, missing confirmation, and successful deletion. Verify the user, OAuth association, sessions, posts/drafts, bookmarks, appreciations, restriction, report linkage/explanation, and moderation-event redaction behavior. Check that the minimal deletion request remains and all sessions are invalidated.
8. If storage objects exist, use only synthetic test objects in the already configured development storage; verify failure stops deletion and retry behavior. Do not activate or configure paid storage for this test.
9. Confirm deleted user cannot access authenticated APIs, public authored posts are gone, and the browser signs out. Confirm the manual privacy contact remains reachable.
10. After UAT, disable both flags. Preserve only approved synthetic test evidence; do not delete unrelated community data.

Manual checks still required: desktop/mobile layout, keyboard and screen-reader labels, Google consent/re-auth behavior, admin role separation, privacy inbox monitoring and backup owner, secure manual export delivery procedure, and actual development database/storage integration after approval.

## Costs and open decisions

No new package, paid provider, or scheduled service was added. Expected direct infrastructure cost is none using the current Neon/Vercel setup; database rows and existing storage requests add small usage within current quotas. Google token revocation uses Google’s existing endpoint. Provider limits/settings are not verified here. Legal review may incur external counsel fees. Open operational/legal questions remain: inbox and backup ownership, secure export delivery procedure, final retention schedule and legal basis, policy transparency, provider/region/backup facts, and treatment of any exceptional lawful holds.

Phase 3A code is ready for migration review and synthetic development UAT preparation. It is **not** ready for deletion activation, production use, Phase 3B, or a legal-compliance claim.

## Privacy Requests manual UAT status — 2026-11-27

The project owner reports that all core Privacy Requests manual UAT scenarios passed. This records the owner's result; individual scenario evidence and counts were not included in the confirmation. No user records were changed as part of recording this status.

The previously prepared UAT section above is historical preparation guidance. Migration 0018 has since been applied and verified on the isolated `werks-c3-dev` database: the read-only preflight found 19 ledger entries (0000–0018), with sequential ledger IDs, SQL hashes, and journal timestamps matching the local migration files. The configured administrator allowlist also matched the intended WERKS admin account by an internal boolean check; no account identifier or credential is recorded here.

Self-service deletion remains a separate destructive flow and requires its own synthetic-account UAT and explicit approval before any deletion request is submitted.

## Secure Data Export Manual UAT — 2026-11-28

**Result: PASS in the isolated `werks-c3-dev` development environment.** The project owner confirmed successful recipient-side decryption. Testing used only a separate synthetic account, one verified and linked synthetic export request, and a private draft. The account scheduled for deletion was not used.

### Implementation and integration verification

- The local operator CLI requires the local export gate, the pinned development database endpoints, exactly one administrator configured in `.env.local`, an active administrator authenticator, a verified linked export request, a request-bound terminal confirmation, and an interactively entered passphrase. The administrator ID is read from `.env.local`; it is not a command argument or CLI output.
- The CLI generated a schema-versioned JSON package encrypted with AES-256-GCM using a passphrase-derived key. The resulting encrypted file had mode `0600`; its temporary directory had mode `0700`. The envelope format and ciphertext were checked without logging or displaying the export contents.
- After recipient-side decryption, synthetic profile and draft-post values were compared with the synthetic account’s database records. Ownership matched. Credential-shaped fields and unrelated third-party data were absent from the export projection.
- Exactly one minimized `data_export_file_created` history event was verified for the synthetic request. The request remained open; export creation did not mark it completed.
- Read-only checks confirmed the database was `neondb` on `werks-c3-dev`. The scheduled deletion operation’s state, timestamps, binding, manifest digest, and recomputed manifest remained unchanged through export, verification, and cleanup.

### Cleanup and gate state

- The decrypted plaintext and encrypted temporary file were removed; no export file remained in the CLI temporary directory.
- The synthetic account, its draft post, export request, and request history were removed. Post-cleanup checks found no remaining fixture rows.
- `PRIVACY_DATA_EXPORT_CLI_ENABLED` was returned to `false`. `SELF_SERVICE_ACCOUNT_DELETION_ENABLED`, `PRIVACY_DELETION_WORKFLOW_ENABLED`, `PRIVACY_MANUAL_DELETION_CLI_ENABLED`, `PRIVACY_DELETION_EXECUTION_ENABLED`, and `PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED` remained `false`. `.env.local` remains excluded from Git.
- No real user data was exported or delivered. No migration, production operation, or deployment occurred.

### Remaining production operational limitations

- The export CLI is pinned to `werks-c3-dev`; this UAT does not authorize or validate production use. Production endpoint safeguards, production administrator enrollment, and production operating procedures require separate review and approval.
- File delivery is manual and was not exercised with a real requester. For a real request, verify the recipient through an established channel, send the encrypted file through that verified channel, and provide the passphrase through a separate independently verified channel. Pause if a second verified channel is unavailable.
- The CLI does not automatically deliver files, confirm receipt, or complete the request. An administrator must review scope and exclusions, handle delivery, obtain receipt confirmation, and update request status manually.
- The export is limited to its implemented field allowlist. Browser-local drafts, attachment bytes/object storage, session dates/tokens, provider identifiers, report explanations, internal notes, and unrelated third-party data are excluded. Requests that require excluded data need separate manual review; do not imply the CLI exported it.
- The workflow depends on a single authorized operator and that operator’s local macOS Keychain/TOTP access. Device loss, unavailable access, or inability to verify the recipient must stop the export process and follow the documented recovery and privacy-request procedures.
- Retention of privacy-request and audit records, production provider configuration, backup lifecycle, and legal retention obligations still require operational and legal review. This UAT is not a claim of legal compliance.

Secure Data Export Manual UAT is marked passed for the tested development scope only. The feature remains gated off after testing; all deletion and enrollment gates remain off.

## OAuth revocation handling update — 2026-11-29

WERKS Auth.js uses the default `openid profile email` OIDC scopes. Code review found no Google API calls; persistent Google API access and refresh-token collection are unnecessary for Sign-In. The manual deletion CLI now distinguishes provider HTTP 200 confirmation from expired/missing credentials, `invalid_token`, provider rejection, ambiguous responses, and network failures. Only HTTP 200 sets `google_revoked_at`; sanitized status, numeric HTTP status, and allowlisted error codes are stored. An uncertain recorded outcome does not trigger an automatic provider retry.

An additive migration `0022_heavy_obadiah_stane.sql` is prepared but has not been run. It adds OAuth outcome/manual-review metadata and audit event types. The local CLI adds `review-google-removal <operationId>`: the sole allowlisted administrator must inspect the correct Google Account third-party connections page, attest removal, enter a phrase bound to operation, target and full manifest digest, and pass fresh TOTP. It writes a separate manual-review timestamp and audit event while preserving the original provider status. It leaves the operation blocked and does not run deletion. Manual attestation remains distinct from provider-confirmed revocation.

This supplies a documented resolution for expired or absent credentials without collecting broader scopes or refresh tokens. The user can remove WERKS from Google Account connections and confirm through the verified request channel; the authorized operator reviews that evidence. If removal cannot be independently verified, `accept-unverified-google-revocation <operationId>` requires the same TOTP, lock, manifest, request, target and wait checks plus a separate risk acknowledgement and bound confirmation. It records a distinct exception checkpoint but leaves provider status unverified. A later authorized local deletion may complete; the privacy request is marked `partially_completed` with a resolution note and the requester is told how to remove the Google connection. This is not a claim that revocation succeeded. Google connection status cannot be independently queried by this implementation.

Synthetic unit tests cover provider outcome classifications, safe HTTP/error handling, manual-review eligibility/binding, no automatic retries after uncertain state, and separate unverified-resolution behavior. Database-backed migration/integration checks and manual CLI UAT remain pending because migration 0022 has not been applied. No provider revocation, manual checkpoint approval, user-data change, deletion, production access, or deployment occurred. `.env.local` was left unchanged: destructive execution remains disabled, while workflow/CLI access gates remain enabled so the existing blocked-account restriction continues to apply.

## Phase 3A final verification and closure — 2026-11-29

### Closure verdict

**Phase 3A is closed for the tested development MVP scope.** Privacy Requests Management, the operator-only deletion workflow, administrator TOTP controls, encrypted local data export, and the approved disposable-account deletion UAT have been implemented and exercised within the evidence limits below. This is not production approval. The production environment, its secrets, provider configuration, administrator enrollment, backup/retention settings, and operational procedures remain unverified.

### Consolidated implementation and UAT record

- **Privacy Requests Management:** owner-confirmed core manual UAT passed. The dashboard/API enforce administrator authorization; identity verification and account linking are tracked with history. No account data or privacy-request data was changed during this closure pass.
- **Manual account deletion:** local CLI is administrator/TOTP protected, development-endpoint pinned, request/target/manifest bound, time-delayed, lock-protected, single-use-grant protected, resumable, and fail-closed. The actual controlled deletion UAT completed on `werks-c3-dev` for the previously approved disposable account. The CLI reported completion and its postchecks passed.
- **Administrator TOTP:** all eight security UAT scenarios were owner-confirmed PASS within the recorded manual and synthetic-fixture scope. Rate limiting, lockout, replay prevention, recovery codes, authorization and audit paths were tested. The owner’s authenticator and recovery codes were not used as synthetic fixtures or regenerated.
- **Scheduling and waiting period:** scheduling succeeded for the approved existing operation. The database-clock eligibility timestamp was 24 hours after scheduling. Synthetic clock tests covered the boundary and grant expiry.
- **Execution locks and recovery:** isolated database fixtures covered grant expiry/single use, operation-level concurrency (including separate grants for the same operation), stage locks, interruption recovery and safe lock release. Failure tests covered OAuth, storage, database/checkpoint and completion-order behavior. Scenarios 6–7 passed within those fixture/mock scopes.
- **OAuth:** the Google connection was removed by the owner and reviewed through the supported TOTP-protected CLI. The operation preserves `ambiguous_response` as provider outcome and records a separate manual-removal attestation. This is **not** provider-confirmed revocation; no provider revocation call was made during this manual-review path.
- **Secure Data Export:** synthetic end-to-end UAT passed, including encrypted JSON creation, recipient-side decryption, data ownership/field exclusion checks, request history, permissions and temporary-file cleanup. No real user data was exported. The scheduled deletion manifest remained unchanged during export testing.
- **Actual deletion and postchecks:** the operation is completed; the target account, sessions and OAuth association are absent; the storage stage and deletion completion checkpoints are recorded; the linked privacy request is retained with minimal completion history and nulled account linkage. Manual OAuth review remains distinct from provider confirmation. The completion CLI reported postchecks passed. The recorded aggregate counts moved from 4 to 3 users and 17 to 7 community posts; privacy requests remained 9 and deletion operations remained 1. Orphan-post checks returned none. These aggregate checks are **not** a complete per-record comparison of unrelated users’ data.
- **Migrations:** the approved development migration history is 0000–0022. The previous approved migration verification confirmed the development ledger through 0022; this closure pass verified that the local journal is continuous from 0000 through 0022, every journal entry has a corresponding SQL file, and `drizzle-kit check` passes. No migration was executed during this closure pass.
- **Final development gates:** `PRIVACY_REQUESTS_ENABLED=true`. `PRIVACY_DATA_EXPORT_CLI_ENABLED`, `SELF_SERVICE_ACCOUNT_DELETION_ENABLED`, `PRIVACY_DELETION_WORKFLOW_ENABLED`, `PRIVACY_MANUAL_DELETION_CLI_ENABLED`, `PRIVACY_DELETION_EXECUTION_ENABLED`, and `PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED` are all `false`. The gate check read only boolean values from local configuration; no credentials were displayed.

### Final automated checks

- `npm run test:privacy`: **PASS, 53 tests**.
- `npm run test:community-ui`: **PASS, 50 tests**.
- `npm run test:aggregation`: **PASS, 61 tests** (regression coverage only; this does not reactivate aggregation).
- `npm run typecheck`: **PASS**.
- `npm run lint`: **PASS with one warning**, `legacyFingerprint` unused in `lib/community-publication.ts`; no lint errors.
- `npx drizzle-kit check`: **PASS**.
- Local migration journal/file check: **PASS**, 23 entries/files, indexes 0–22 continuous, no missing SQL files.
- Final `git diff --check`: **PASS**.

Node emitted existing `MODULE_TYPELESS_PACKAGE_JSON` warnings while running TypeScript tests; the tests completed successfully. No production build was requested or run in this closure pass.

### Remaining items by disposition

| Classification | Item | Reason |
| --- | --- | --- |
| **Production-readiness requirement** | No complete per-record baseline exists for unrelated account data. | Aggregate counts and orphan checks are useful but cannot prove every unrelated row stayed identical. Before any production deletion, capture and compare a privacy-minimized exact manifest/baseline for the target and integrity invariants for unaffected records. |
| **Production-readiness requirement** | Actual external storage object deletion was not independently verified in UAT. | The deletion stage checkpoint passed, but the UAT did not inspect the external provider for each object. Verify storage account/bucket configuration and object outcomes before enabling production deletion. |
| **Production-readiness requirement** | Manual OAuth attestation is not provider-confirmed revocation. | It records the owner’s review of Google Account connections; Google API state is not queried. Keep these outcomes visibly distinct and disclose the limitation to the requester. |
| **Production-readiness requirement** | Production operational readiness is unverified. | No production access occurred: production DB migrations/ledger, gates, secrets, TOTP enrollment, Google settings, storage, monitoring, backups, incident handling, and retention were not checked. |
| **Production-readiness requirement** | Export delivery depends on independently verified channels. | No real requester delivery was tested or automated. Send the encrypted file through a verified channel and the key through a separate independently verified channel; pause if that cannot be done. |
| **Production-readiness requirement** | Privacy inbox coverage, retention/legal review, backup lifecycle, and incident response ownership remain unverified. | The implementation does not provide operational staffing, legal determinations, retention cleanup, or incident-response execution. Confirm owners and procedures before production commitments. |
| **Deferred enhancement** | Self-service account deletion remains disabled. | The supported MVP path is an administrator-operated local CLI; Google’s current Sign-In evidence does not provide the recent-auth proof the deferred self-service design requires. No in-app self-service or WebAuthn/Passkey path is included. |
| **Deferred enhancement** | Automated export delivery, receipt tracking, and multi-operator approval. | These add systems and operational complexity not needed for the current manually operated MVP. Continue with the encrypted local export SOP and single-operator compensating controls. |

**Launch assessment:** no additional code blocker was found for the tested local/development scope. The deletion and export tools remain gated off. Production use of either workflow is blocked until the production-readiness requirements above are reviewed and explicitly authorized. This is a scope/status assessment, not legal advice or a claim of compliance.

### Next minimum viable development milestone

Do not add features yet. The next milestone should be a **production-readiness evidence review**: assign privacy inbox/incident owners; verify provider, storage, backup and retention facts; define the exact unaffected-data integrity checks; rehearse the manual export delivery channels; and review production-specific configuration without changing it. Any later production migration or gate activation should be a separate approved change with its own preflight and rollback plan.
