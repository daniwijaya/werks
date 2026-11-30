# Phase 3B.2 — Provisional Data Retention Policy

> **Historical UAT identifiers sanitized:** The synthetic sample references below are placeholders. The dated UAT result is preserved, but its internal run identifier is intentionally omitted.

Status: approved as a provisional development baseline; final legal and operational review is still required. Durations below are product decisions, not asserted statutory periods. This document describes current code behavior separately from the proposed cleanup rule.

## Provisional retention matrix

| Data | Proposed trigger and duration | Current implementation / preview treatment | Holds and exclusions |
| --- | --- | --- | --- |
| User profiles | Keep while active or while legitimately required | No generic cleanup candidate | Excluded from generic cleanup; deletion uses its separately authorized workflow. |
| Google OAuth credentials | Keep only while needed for sign-in/security or a verified workflow | Credentials reside in `accounts`; no routine cleanup | Excluded. Do not purge separately from account/identity lifecycle. Existing deletion OAuth state must remain available until its operation is resolved. |
| Auth sessions | Auth.js database session expires at its stored `expires` instant; configured 30-day `maxAge` is rolling/idle expiry, not a fixed maximum from session creation | Preview selects only `sessions.expires <= database now()` | Hold for active account restriction, unresolved privacy request, or waiting/processing/blocked deletion operation. Session token is hashed in SQL and never displayed. |
| Published posts | Public visibility ends at `expires_at` (currently 30 days after approval); proposed physical purge at `expires_at + 30 days` | Preview uses `expires_at + 30 days`; current public query hides expired records without deleting them | Hold if any report, moderation event, attachment, post-audit row, appreciation, bookmark, active restriction, open privacy request, or active/blocked deletion operation is associated. This deliberately protects every dependent record from cascade loss. |
| Expired posts | Purge 30 days after `expires_at` | Same as published-post rule; `status` may still be `published` after the public expiry | Same post dependency holds. An eligible parent is never inferred while child records remain. |
| Removed posts | Purge 30 days after `deleted_at` | Removal is soft (`status='removed'`, `deleted_at`); no scheduled physical purge | Same post dependency holds, including all report and moderation history. |
| Drafts / revision-required posts | Current `expires_at` is set 30 days after draft creation; edits update `updated_at` but do not extend expiry. Proposed eligibility at stored `expires_at` | Preview selects expired draft/revision-required records | Hold if any report, moderation event, attachment, post audit, appreciation/bookmark, active restriction, open privacy request, or active/blocked deletion operation exists. Attachments are excluded because external storage deletion is out of scope. |
| Bookmarks and appreciations | Retain while both account and post remain available | Cascaded from user/post; not independent candidates | Never delete while the parent post is held. Parent post candidates with either relation are held. |
| Reports | 365 days from `resolved_at` | Preview only selects `resolved`/`dismissed` reports with a reliable timestamp and elapsed period | Unresolved reports are held. Reports with linked moderation events are held because the event/report relationship and case history cannot safely be severed by a preview-only step. A report cannot make its post eligible. |
| Moderation history / appeals | 365 days after resolution; retain records needed by active restrictions/cases | Events have `created_at`, but no dependable resolution timestamp or structured appeal record | All post-linked moderation events block parent-post cleanup; moderation events themselves are excluded from eligible candidates until resolution/appeal state can be determined reliably. External email appeals cannot be machine-verified. |
| Privacy requests | 365 days after `resolved_at` | Preview selects terminal statuses with a non-null resolution timestamp | Any linked deletion operation blocks cleanup (its FK is `ON DELETE RESTRICT`, including completed history); request events inside their own 365-day window also hold. Open requests are not candidates. |
| Security audit history | 365 days from event creation as a provisional limit | Preview includes aged `privacy_admin_auth_events` only when not linked to a request or deletion operation | Workflow-linked events are held to preserve operation evidence. Moderation history is not included because it lacks a reliable resolution timestamp. |
| Temporary uploads / encrypted exports | Upload metadata has an expiry (currently short-lived); export files: maximum 7 days, earlier cleanup after verified delivery | Excluded from this CLI | External objects and local encrypted files require separate provider/local-file procedures; no storage calls are made. |
| Backups | Provisional maximum 7-day retention for the manually created encrypted development backup | One `werks-c3-dev/neondb` backup was created locally, hash-checked, restored into isolated PostgreSQL 18.7, and attested on 2026-11-30. There is no automated backup creation or expiry-cleanup routine, and production backup/recovery remains unverified. | Restore may reintroduce records deleted after the backup. Reconcile later privacy resolutions, deletions, and restrictions before any recovered data is used. The 7-day duration is provisional, not a statutory period. |
| Neon recovery history | Current owner-verified configuration: 6 hours | Provider-managed; not controlled by this CLI | This is not a substitute for a tested backup. Verify current settings before launch. |
| Legacy aggregation data | No deletion in this phase | Excluded | Workflow was manually disabled on GitHub main; historical data is untouched. |
| Legal holds | Retain while documented hold is active; release only after authorized review | No legal-hold table exists; the protected local register is required | The preview/apply process cannot independently verify external legal status. The reviewed register and current inbox/dashboard review are mandatory before each apply; matching records are held. |

### Exact trigger semantics

- Boundaries are inclusive: a record is time-eligible when `trigger timestamp <= database now()`.
- Session trigger is the persisted `sessions.expires` timestamp; the configured 30-day Auth.js max age can slide on use, so it is not a fixed creation-age deletion rule.
- Draft trigger is its persisted `community_posts.expires_at` (normally creation plus 30 days; edits do not reset it).
- Published/expired post trigger is persisted `expires_at + 30 days`; this is 30 days after the public listing ceases, not 30 days after creation.
- Removed post trigger is persisted `deleted_at + 30 days`.
- Report trigger is `resolved_at + 365 days`, requiring resolved/dismissed review state.
- Privacy request trigger is `resolved_at + 365 days`, requiring a terminal request status.
- Security audit trigger is `created_at + 365 days`, except operation- or request-linked records are held.
- Missing trigger timestamps, unknown states, schema/query errors, unknown dependent rows, active holds, or unverifiable case closure are excluded from eligibility.

## Legal basis and review notes

Indonesia Law No. 27 of 2022 on Personal Data Protection does not establish the specific 30/365/7-day periods above. It does require purpose limitation, data minimization, security/accountability, transparency about retention and processing, and deletion/destruction when the retention period or purpose ends subject to applicable legal exceptions. The applicable lawful basis, retention period, handling of legal claims, and notice of deletion must be reviewed by Indonesian counsel before publishing a definitive policy. The proposal is not a legal-compliance finding.

Primary references: [UU No. 27/2022 (official JDIH Komdigi)](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%2Bnomor%2B27%2Btahun%2B2022), particularly Articles 16, 21, 31, and 42–45. Community complaint handling requirements under [Permenkominfo No. 5/2020](https://jdih.komdigi.go.id/index.php/produk_hukum/view/id/759/t/peraturan%2Bmenteri%2Bkomunikasi%2Bdan%2Binformatika%2Bnomor%2B5%2Btahun%2B2020), as amended by [Permenkominfo No. 10/2021](https://jdih.komdigi.go.id/produk_hukum/view/id/774/t/peraturan%2Bmenteri%2Bkomunikasi%2Bdan%2Binformatika%2Bnomor%2B10%2Btahun%2B2021), must be considered separately: monthly retention cleanup does not replace prompt daily report/moderation/privacy-inbox handling or applicable urgent takedown obligations.

## Read-only preview CLI

Run locally with the verified development configuration:

```sh
npm run privacy:retention:preview
```

The command requires both `DIRECT_URL` and `DATABASE_URL` to match the exact `werks-c3-dev` direct and pooler hosts and `/neondb`. It connects through the pooled endpoint, verifies `current_database()`, starts a read-only transaction, and applies a statement timeout. Shell-exported variables take precedence over dotenv values and are checked as-is. It prints aggregate counts, trigger date ranges, dependent-record counts, hold-reason counts, and a SHA-256 digest of eligible candidate identities. It does not print record IDs, names, emails, post content, session tokens, OAuth credentials, connection strings, or query errors.

The command also requires a reviewed local register at `~/Library/Application Support/WERKS/retention-hold-register.json`. `WERKS_RETENTION_REGISTER_PATH` may point to an alternate absolute path for controlled local use. The file must be outside the repository, owned by the current operator, non-symlink, mode `0600`; its containing directory must be owned by the operator and mode `0700`. Missing, malformed, stale, unreviewed, symlinked, or insecure register data aborts the preview before any database connection. An empty `holds` array is accepted only with a fresh `reviewedAt` and explicit `confirmedNoUnlistedHolds: true`. A review expires after 31 days. Register records are applied by exact record or related-account/post/report/request/operation references; neither register contents nor those references are printed.

The local file is intentionally excluded from Git and should not be copied into chat, issue trackers, cloud-synced folders, or email. It stores only internal opaque record references, hold category/status, creation and review/resolution timestamps, and a bounded resolution-reason code. Do not store names, emails, message text, identity documents, evidence attachments, or tokens. The session reference for a single session uses a one-way fingerprint; account-level holds are preferable when a case covers multiple records.

The output is a preview, not authorization to delete. Apply mode is now implemented but remains disabled unless `RETENTION_CLEANUP_APPLY_ENABLED=true` is explicitly supplied. It is limited to expired sessions and expired database-only draft/revision-required posts. Published/removed posts, reports, moderation history, privacy requests, OAuth credentials, account restrictions, deletion operations/grants, uploads, external objects, and legacy aggregation data are excluded. Drafts with any report, moderation event, attachment/storage metadata, post audit event, appreciation, bookmark, active restriction, open privacy request, blocked/active deletion operation, or matching register hold are held. Unknown dependency values fail closed.

### Manual apply mode (development only; gate remains off)

The same CLI remains read-only by default:

```sh
npm run privacy:retention:preview
```

Apply requires a separate explicit invocation and an enabled gate; it is not run by the preview command:

```sh
npm run privacy:retention:apply
```

The apply process rejects any target except the pinned `werks-c3-dev/neondb` direct and pooled endpoints, rejects production `NODE_ENV`, checks the database name, and refuses conflicting account-deletion gates. It requires all of the following before any delete statement:

1. A fresh read-only preview and the exact candidate count/digest.
2. The current, protected local register, re-read with the database clock immediately before execution. A stale, missing, invalid, or unreviewed register fails closed.
3. A protected local backup attestation and matching backup file digest. The marker and backup must live outside the repository in operator-owned, mode-`0700` directories; files must be operator-owned and mode `0600`. Backup age is at most 7 days and restore verification at most 30 days.
4. Exactly one administrator in the local allowlist, an existing account, an active authenticator, a fresh one-time TOTP, and an interactive terminal.
5. An explicit typed phrase bound to the preview count and SHA-256 manifest digest. The digest binds each candidate type, opaque record fingerprint/UUID, and persisted retention trigger.

After the typed phrase, the CLI asks for TOTP immediately before execution. Inside a serializable transaction it takes a transaction-scoped advisory lock, row-locks the expired sessions and drafts, re-reads database time, the register, holds, dependencies, and backup attestation, and recomputes the manifest. Any difference aborts before deleting. Deletes include their expiry predicates, then verify exact per-category counts, absence of the reviewed candidates, and before/after totals for session and post tables. The audit contains only category, counts, digest, timestamps, run ID, target, and a sanitized reason code. It is stored in a local owner-only JSONL journal outside the repository, not in a new database table. An unresolved or uncertain run blocks reuse of the same manifest.

The apply gate is explicitly `false` in `.env.example` and was not enabled by this implementation; a missing value also means disabled. This phase did not invoke apply mode, connect to the database, or delete any existing record. No migration was needed. Synthetic tests exercise the transaction adapter and backup-attestation validator without a live database.

#### Backup and recovery prerequisite

The CLI validates the existence, permissions, freshness, target label, and SHA-256 digest of the backup named in the local attestation. It cannot independently prove that a file is encrypted or that a restore test succeeded. Before any non-synthetic cleanup, the single operator must create an encrypted backup using a reviewed local procedure, restore it to an isolated local PostgreSQL instance, verify that the restored database opens and expected tables/counts are present, then create the attestation. Record no credentials or personal data in the attestation. This remains an operational assertion, not cryptographic proof of encryption or recoverability; no backup creation, restore, or real cleanup was performed in this step.

The local attestation format is:

```json
{
  "schemaVersion": 1,
  "target": "werks-c3-dev/neondb",
  "encryptedBackupPath": "/absolute/private/path/retention-backup.enc",
  "backupSha256": "<sha256-of-encrypted-file>",
  "backupCreatedAt": "<UTC timestamp>",
  "restoreVerifiedAt": "<UTC timestamp>",
  "operatorConfirmed": true
}
```

Keep it at `~/Library/Application Support/WERKS/retention-backup-attestation.json` with mode `0600` inside the existing `0700` WERKS directory. `WERKS_RETENTION_BACKUP_ATTESTATION_PATH` can select another absolute, private location outside the repository. The `operatorConfirmed` field is an explicit single-operator attestation that the backup is encrypted and a restore was verified; the CLI does not treat it as independently verified evidence.

#### Step 5 synthetic backup/restore smoke-test UAT

Completed locally on 2026-11-30 using Postgres.app PostgreSQL 18.7 and synthetic data only. No Neon endpoint was contacted, no WERKS database backup was created, and no backup attestation was generated.

- A local AES-256 encrypted sparse image was created in the owner-only retention backup lab directory. Its passphrase was entered interactively, never shared in chat or command arguments, and removed from Google Password Manager after the test. The image file was mode `0600`; the containing lab directory was mode `0700`.
- Two temporary PostgreSQL 18.7 clusters were initialized inside the encrypted image. Both used `listen_addresses=''`, private Unix sockets with mode `0700`, and separate ports. They were started and stopped manually with `pg_ctl`; no persistent service, automatic startup, or global PATH change was used.
- The source database contained exactly three synthetic rows: `SYNTHETIC_ALPHA`, `SYNTHETIC_BRAVO`, and `SYNTHETIC_CHARLIE`. `pg_dump` created a custom-format archive inside the encrypted image. The file was a regular file with mode `0600` and owner `admin`.
- The reported archive SHA-256 was `c85057b90ea89449ba6273dad60538f2bb1dd95927d220f398eccc60dadee6dc`. After detaching and reopening the encrypted image, the operator verified `sha256_match=YES` and `archive_read=YES` using `pg_restore --list`.
- The archive restored successfully into a separate empty local PostgreSQL 18.7 database. The restored row check returned `3|3` (three rows, all matching the synthetic label prefix), and the ordered labels exactly matched the three source fixtures.
- The source and restore clusters both reported `server stopped`. The image was ejected, both image containers were removed, and the operator confirmed the test passphrase was removed from Google Password Manager. A local post-test check found no mounted test image, no listener on the two UAT TCP ports, and no open UAT Unix socket. Process listing was restricted by macOS permissions; cluster shutdown was confirmed through `pg_ctl` output instead.
- Follow-up local housekeeping verification reported temporary PostgreSQL test containers, processes, sockets, mount points, and artifacts removed; the synthetic passphrase was removed from Google Password Manager. The earlier observation that empty mount/socket directories remained was superseded by that cleanup verification. Removing encrypted container files is not secure overwrite on APFS/SSD; deletion of the containers plus disposal of the unique passphrase is the applicable crypto-erasure measure for this synthetic test.

This UAT verifies the local tools, encrypted-container handling, archive readability, and synthetic restore path only. It does not verify a Neon backup, production configuration, actual WERKS data, the proposed seven-day backup-retention operation, or the CLI's protected backup attestation. Do not create an attestation based on this synthetic test.

#### Step 5 actual development backup and restore verification

Completed locally on 2026-11-30 for the isolated `werks-c3-dev/neondb` development branch, using the direct connection in read-only mode. No production endpoint was accessed, no database records were modified, and no migrations were run.

- Preflight confirmed PostgreSQL 18.7, database `neondb`, and the expected development target. Source aggregates recorded before backup were 24 `public` tables with 166 rows and one `drizzle` table with 23 rows; the source had 268 constraints, including 40 foreign keys and 33 check constraints. The only installed extension was `plpgsql` 1.0.
- A unique AES-256 encrypted sparse image was mounted at the private retention backup lab path. The custom-format `pg_dump` used the direct development connection with read-only settings. The temporary `.pgpass` file was inside the encrypted mount and was removed immediately after the dump. The dump and image were owner-only files (mode `0600`); the local containing directories were owner-only (mode `0700`). The dump archive was readable and its SHA-256 matched the protected checksum stored inside the image.
- The archive contained 188 entries, including 25 table-data entries. It restored successfully with `pg_restore --exit-on-error` to a local PostgreSQL 18.7 cluster inside the encrypted volume, bound only to a private Unix socket; no TCP listener or persistent service was used.
- Restore verification found schemas `drizzle` and `public`; 24 `public` tables/166 aggregate rows and one `drizzle` table/23 aggregate rows; 268 constraints, 40 foreign keys, 33 check constraints; and `plpgsql` 1.0. These values matched the read-only source preflight. The comparison was aggregate by schema, not a row-by-row comparison.
- The restore cluster stopped successfully. Its data directory, temporary restore logs, and socket directory were removed. The encrypted backup and its checksum remain in the encrypted image. The image was detached before hashing. The protected local attestation was created with mode `0600` under the owner-only WERKS directory and passed the actual `verifyRetentionBackupAttestation` validator, including image digest validation.
- `backupCreatedAt` uses the encrypted image's creation timestamp, earlier than the dump write, as a conservative age reference. `restoreVerifiedAt` records the completed local restore verification. The attestation's `operatorConfirmed` field is an operator assertion; the validator verifies file permissions, timestamps, target, and SHA-256 but cannot independently prove AES-256 encryption or restore quality.

The checksum sidecar contains only a bare SHA-256 hex string. Validate it by recomputing `shasum -a 256` and comparing the first field with the sidecar contents; do not use `shasum -c` unless the sidecar is changed to the standard hash-plus-filename format.

**Recovery safeguards:** keep the image detached and protected when not in use; deliver its passphrase through a separate secure channel and never store it beside the image. Retain for no more than seven days, measured conservatively from the attested image creation time, then remove the image and any passphrase copy according to the operator's secure-storage procedure. A restored database may reintroduce personal data deleted after the backup was made. Restore only into an isolated, network-restricted cluster; before any recovered database is considered for service, reconcile all subsequent account deletions, privacy resolutions, and moderation restrictions against authoritative audit/request records, reapply required removals through an independently reviewed recovery procedure, and rerun integrity checks. Do not replace or overwrite any live database as part of this SOP; any such operation requires separate approval and a dedicated recovery plan.

This UAT verifies one development backup and isolated restore only. It does not verify production connectivity or recovery, individual row identity, external storage objects, a restore to Neon, or actual retention cleanup. No cleanup or destructive feature gate was enabled. The encrypted image is subject to the provisional seven-day maximum retention period.

Apply audit records are written to `~/Library/Application Support/WERKS/retention-cleanup-audit.jsonl` (mode `0600`). Do not delete or edit this journal to clear an unresolved run. If a database commit succeeds but the completion audit write fails, the CLI records `outcome_unknown` where possible and stops; inspect the database through a separate read-only review before any recovery action. If a transaction aborts before commit, the journal records a sanitized rollback event. Local audit loss or tampering is an operational risk for a single-operator workflow.

Monthly cleanup review is separate from daily privacy inbox and moderation monitoring. Continue checking new privacy requests and urgent/high-priority reports daily; monthly cleanup must never delay a response, correction, complaint review, appeal, or takedown.

## Manual Legal Hold and Appeal Register

### Register format

Keep one JSON file in the secure local path described above. The only accepted top-level and hold fields are shown here; this is a format example with synthetic references, not an active register:

```json
{
  "schemaVersion": 1,
  "reviewedAt": "2026-11-29T00:00:00.000Z",
  "confirmedNoUnlistedHolds": true,
  "holds": [
    {
      "reference": "account:00000000-0000-4000-8000-000000000001",
      "category": "appeal",
      "status": "active",
      "createdAt": "2026-11-29T00:00:00.000Z",
      "lastReviewedAt": "2026-11-29T00:00:00.000Z",
      "resolvedAt": null,
      "resolutionReason": null
    }
  ]
}
```

Allowed categories are `appeal` and `legal_hold`; statuses are `active` and `released`. References use only the preview category plus UUID/fingerprint or an internal alias such as `account:<uuid>`, `post:<uuid>`, `report:<uuid>`, `privacy_request:<uuid>`, or `deletion_operation:<uuid>`. No email, name, free-text case description, legal advice, or evidence is accepted. An active hold has null resolution fields and a review timestamp no older than 31 days. A released hold must include `resolvedAt` and one controlled code: `appeal_decided`, `legal_hold_released`, `case_closed`, `entered_in_error`, or `other_reviewed`.

`confirmedNoUnlistedHolds: true` is the operator's explicit monthly attestation that the listed entries are complete, including when `holds` is empty. The CLI never creates or assumes an empty reviewed register. A missing file, stale global review, stale active-hold review, invalid field/reference/status, duplicate category/reference, insecure permissions, or missing explicit confirmation aborts preview eligibility. Released entries remain as minimal local history; remove them only during a separate reviewed local-record housekeeping decision, not through database cleanup.

### Create, review, resolve, and release

1. **Create secure storage once:** create `~/Library/Application Support/WERKS` with owner-only access (`0700`), then create the JSON file with `0600` permissions and a restrictive `umask 077`. Keep it in the operator's local home directory, not in the repository or a synced folder; verify macOS disk encryption is enabled as an operational prerequisite. Do not run account-data SQL or put evidence in this file.
2. **Appeal intake:** check `werks.indonesia@gmail.com` during daily privacy/moderation inbox review. Verify the appellant through the existing manual process. Store evidence and correspondence only in the existing restricted email channel; the register gets only the relevant account/post/report reference and category `appeal`. Never make report volume alone a penalty.
3. **Add a hold:** add an `active` entry with UTC creation/review dates and null resolution fields. For a person/account-wide case, use `account:<internal user UUID>`; for a post case use `post:<post UUID>`. Before saving, confirm references against the admin workflow without copying personal details. Replace the file atomically from a same-directory `0600` temporary file.
4. **Monthly review:** at the start of each monthly retention review, inspect the restricted appeal/legal-hold inbox/material, verify every active hold still applies, update each active hold's `lastReviewedAt`, update global `reviewedAt`, and explicitly attest `confirmedNoUnlistedHolds: true`. If this review is incomplete, leave the old timestamp/attestation unchanged so the preview fails closed. Daily inbox monitoring continues separately.
5. **Resolve/release:** after a documented decision, update the entry to `released`, set UTC `resolvedAt`, choose the controlled `resolutionReason`, and update global review fields. For an appeal, record the manual decision through the existing WERKS admin moderation path where applicable; the register does not replace its audit event. Do not remove account restrictions automatically when an appeal hold is released.
6. **Preview:** run `npm run privacy:retention:preview`. Confirm target label, fresh register timestamp, active hold counts, category counts, date ranges, dependencies, and digest. Any uncertainty means stop and keep the hold active. The preview remains read-only.

The register is not a legally sufficient evidence archive or a second-person approval system. As a single operator, retain the underlying restricted correspondence under the existing email/provider controls, record only decision codes locally, review file permissions monthly, and document any device loss/security incident through the existing incident process. Final retention and appeal-handling periods require legal review.

### Operational setup and preview UAT

Development UAT was completed on 2026-11-30 (Asia/Jakarta), using the operator-reported macOS checks and CLI output:

- FileVault status: `On` (reported by the operator).
- Register directory: permission `0700`, owner `admin` (reported by the operator).
- Register file: created exclusively, permission `0600` (reported by the operator); an empty hold list was initialized only after the operator reviewed the available inbox, moderation dashboard, privacy requests, and operational records and explicitly confirmed no unresolved or unclear cases were identified.
- Read-only preview target: `werks-c3-dev/neondb`; database clock: `2026-11-29T17:09:26.746Z`.
- Register review timestamp: `2026-11-29T17:08:27.361Z`; active legal holds: 0; active appeal holds: 0.
- All seven scanned categories returned zero eligible and zero held rows. This means the preview found no rows past the applicable retention triggers in those categories at that database time; it does not prove that no cases exist outside the reviewed sources or that excluded/ambiguous data is absent.
- CLI reported `readOnlyTransaction: true` and `destructiveMode: false`. The command returned aggregate counts and a digest only; no personal identifiers, credentials, post content, or connection strings appeared in the supplied output. No records were deleted or changed by this preview.

Continue daily inbox and moderation monitoring independently. Before each monthly preview, repeat the source review, refresh the global and active-hold review timestamps only after the review is complete, inspect local file ownership/permissions, and keep uncertain cases active. The local register and monthly preview are operator controls, not a substitute for legal review or a structured appeal system.

## Step 4 implementation scope and readiness

Completed locally: the `--apply` path, explicit false-by-default gate, exact development endpoint and database guards, administrator allowlist and fresh TOTP, final interactive confirmation, candidate digest binding, transaction-scoped lock, serializable transaction, row locks, register/dependency/eligibility revalidation, exact-count and table-total checks, local minimized audit journal, backup/restore attestation validation, and sanitized failure codes. Tests use only synthetic in-memory fixtures and synthetic encrypted-file bytes.

At implementation completion, the remaining prerequisites for manual apply UAT were an actual encrypted `werks-c3-dev` backup, restore verification, a private local attestation, a current register/preview review, and a controlled apply UAT with the gate disabled afterward. Those development prerequisites were subsequently completed on 2026-11-30 as recorded in the Step 5 and Step 6 results below. This section is retained as the implementation-time readiness record. Non-synthetic production cleanup remains prohibited until production safeguards and recovery procedures are independently verified.

## Step 6 apply UAT: identity verification note

The controlled synthetic apply UAT completed on `werks-c3-dev/neondb` (internal run reference omitted). Its approved manifest digest was `81c8d66981111098359d2205108a567442f5e78ed2875042759877bdead77a84`. Read-only checks confirmed the eligible synthetic session and draft were absent, while the two noneligible and three held fixtures remained. Table counts matched the protected baseline counts adjusted for the explicitly approved synthetic fixtures and two deletions. The completed local audit event matched the run, candidate count, per-category counts, target, and digest. The operational register remained unchanged; the UAT register and encrypted-backup attestation still validated.

The fixture setup generator was removed after setup, and the retained fixture manifest contains baseline counts and digest values but no canonicalization descriptor. A first comparison also mistakenly compared calculated digest strings with the full `{count,digest}` objects; after correcting that comparison, the calculated identity digests still did not match. Therefore the original stored digests do not verify unrelated-record identity preservation on their own. They were preserved unchanged. Matching aggregate counts is useful but does not prove that the same records remain; do not overwrite or regenerate the protected baseline to make a comparison pass. An independent comparison against the restore-verified backup is recorded below.

For a future UAT, record this explicit canonical format at fixture creation and retain its version with the protected baseline:

1. Select only identity values: user `id`; session `md5("sessionToken")` computed inside PostgreSQL (never export the token); post `id::text`; bookmark composite `post_id::text || ':' || user_id`.
2. Exclude only exact approved synthetic identities, using the signed-off fixture identity manifest. Do not filter by name, prefix, date, or pattern.
3. Normalize each identity as UTF-8 text, sort strings by bytewise ascending order, serialize as compact JSON array with no added whitespace, and compute lowercase SHA-256 over the UTF-8 serialized bytes. Store the count separately with the digest. Version this algorithm (for example, `werks-identity-set-v1`).
4. Never print identity values or row content; report only per-table counts and digest match results.

This v1 format is a documented standard for future baselines; it is **not claimed to be the method used by the removed setup generator**. For this UAT, the approved alternative was applied: a read-only identity comparison against the restore-verified encrypted backup, which predates fixture setup. Only the approved synthetic fixture identities were excluded from the current development sets. This verifies identity preservation, not row-level content integrity. A content-integrity check would require a separately defined and approved canonical row projection; it must not include credentials or tokens.

### Backup-based identity preservation UAT (2026-11-30)

The original encrypted development backup was mounted read-only and its archive checksum/readability were verified before restore. It was restored into a separate AES-256 encrypted scratch image using PostgreSQL 18.7 with a private Unix socket and no network listener. The current `werks-c3-dev/neondb` identity queries ran in read-only transactions against the pinned direct endpoint. Endpoint and destructive-gate guards passed; no row identities or personal data were printed.

Both datasets used `werks-identity-set-v1`: UTF-8 identity strings sorted bytewise, serialized as a compact JSON array, then SHA-256 hashed. Session identities were `md5("sessionToken")` computed within each database; bookmark identities were `post_id:user_id`. Only the exact synthetic user IDs, session fingerprints, and post IDs from the protected fixture manifest were excluded. The one synthetic bookmark pair was identified by requiring both of its component IDs to be in those approved sets and verifying exactly one such pair, consistent with the protected setup count delta. No pattern, name, date, or prefix filtering was used.

| Identity set | Backup count | Current unrelated count | Missing | Unexpected | Digest match |
| --- | ---: | ---: | ---: | ---: | --- |
| Users | 3 | 3 | 0 | 0 | Yes |
| Sessions (token fingerprints only) | 2 | 2 | 0 | 0 | Yes |
| Community posts | 7 | 7 | 0 | 0 | Yes |
| Bookmarks (composite identities) | 1 | 1 | 0 | 0 | Yes |

All four identity sets matched. This is evidence that unrelated identities in these four tables were preserved. It is not a row-content integrity audit and does not cover other tables or external storage.

After verification, the local PostgreSQL cluster, its encrypted scratch image, temporary socket, and both image mount points were removed. The source backup remained intact and unmounted. Its SHA-256 still matched the existing protected attestation; encryption and `0600` file permissions were confirmed, as were the attestation target/digest and `0600` permissions. The attestation was not modified. During troubleshooting, `hdiutil isencrypted` returned `Resource temporarily unavailable` while the scratch image was mounted; mounted-image encryption was instead confirmed by `hdiutil info` reporting `image-encrypted: TRUE`. No production access, migrations, database writes, or feature-gate changes occurred.

### Final synthetic fixture cleanup and closure (2026-11-30)

The remaining Phase 3B.2 retention UAT fixtures were removed from `werks-c3-dev/neondb` in one serializable transaction protected by a transaction-scoped advisory lock and row locks. Immediately before deletion, the procedure revalidated the pinned direct and pooled development endpoints, database name, exact fixture identities, expected remaining counts, foreign-key dependencies, operational and temporary register hashes, encrypted-backup attestation, and disabled feature gates. The only synthetic dependencies found were two session-to-user references, three post-author references, and one bookmark joining the approved synthetic post/account identities. The transaction removed two remaining sessions, that one bookmark, three remaining posts, and four synthetic accounts in dependency-safe order. It aborted on any mismatch and verified counts and identity digests before commit.

One preliminary transaction attempt safely rolled back before any `DELETE`: a preflight helper had assumed the bookmark paired the dependency post with the dependency-draft account. The protected identity manifest showed the actual approved pair was the dependency post and the eligible account. The relationship was then revalidated by matching the exact stored synthetic post/user identity sets; the corrected preflight and cleanup completed. No temporary gate was enabled.

| Check | Result |
| --- | --- |
| Development target and database guard | Passed: `werks-c3-dev/neondb` |
| Deleted synthetic records | 2 sessions, 1 bookmark dependency, 3 posts, 4 accounts |
| Final baseline counts | 3 users, 2 sessions, 7 community posts, 1 bookmark |
| Remaining approved synthetic identities | 0 across users, sessions, posts, and bookmark pair |
| Unrelated identity sets | Matched the pre-cleanup protected baseline for all four tables |
| Minimized retention apply audit | Preserved and matched the prior successful two-candidate UAT run and digest |
| Operational register | Unchanged |
| Encrypted backup and protected attestation | Hash, target, encryption, and owner-only permissions revalidated; original backup retained |
| Final read-only retention preview | Passed using the operational register; 0 eligible and 0 held candidates at the preview time |
| Destructive feature gates | All disabled after cleanup |

The synthetic identities and temporary UAT hold register were removed only after database verification. A minimized evidence record remains in the protected local UAT directory; the previous minimized apply audit remains unchanged. The original encrypted development backup must remain until its seven-day retention deadline, 2026-12-07 02:27:44 UTC, and should then be removed securely unless a separately reviewed recovery need justifies a new authorized retention period. No production data or non-synthetic database rows were deleted. This UAT verifies record identity preservation for the four checked tables, not full row-content integrity, other tables, external storage, production backup recovery, or production operational readiness.

After this UAT, cleanup apply remains restricted to the implemented expired-session and dependency-free database-only draft categories. A zero-row preview is a point-in-time result, not evidence that no external appeals or legal holds exist. Continue daily privacy-inbox and moderation review separately from the monthly retention preview. Production cleanup remains out of scope until production target guards, backup/recovery, legal retention decisions, and operational controls are independently reviewed.
