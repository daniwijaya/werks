# WERKS Manual Personal Data Export SOP

> **Historical development UAT procedure.** This document records the implementation and synthetic UAT process; it is not authorization to export live data or a production runbook. For current operational safeguards and approval boundaries, use [the WERKS Operations Handbook](werks-operations-handbook.md). Production readiness remains unverified.

> **Current status — 2026-11-29:** Synthetic Secure Data Export integration and owner-guided manual UAT passed on `werks-c3-dev`, including recipient-side decryption and temporary-file cleanup. No real user data was exported or delivered. `PRIVACY_DATA_EXPORT_CLI_ENABLED=false`; all deletion and authenticator-enrollment gates are also off. Production use is not verified or authorized. The procedure below remains manual and requires a separate independently verified delivery channel for the decryption key.

**Status:** Internal operating procedure for Minimum Viable Launch. This is a proposed manual process, not a self-service feature or a statement of legal compliance. Apply the relevant legal review before using it for a live request.

## Current capability and limits

WERKS has an administrator-only Privacy Requests dashboard and request history. It can record an `export` request, identity-verification status, a linked WERKS user, status changes, a short resolution summary, and audit events. A local-only export CLI now reads a verified, linked export request, requires an allowlisted administrator and the existing TOTP authenticator, writes an allowlisted JSON package encrypted with AES-256-GCM, and records that the encrypted file was created. Its local feature gate defaults to `false`.

There is no self-service export endpoint, secure download area, or automated delivery workflow. The CLI is development-endpoint-pinned and is not an export for arbitrary production use. The deletion dry-run is read-only and must not be repurposed as a data export. No real user data was exported or delivered while implementing this SOP.

## 1. Intake and identity verification

1. Receive the request through the existing privacy contact channel, `werks.indonesia@gmail.com`, or another channel already published by WERKS.
2. In the administrator-only Privacy Requests dashboard, create a request with type **export**. Record only the reference and operational details needed to handle it; do not paste identity documents, passwords, tokens, or exported personal data into request notes.
3. Keep the request in `pending_verification` until the requester’s identity is verified. For a signed-in WERKS account, compare the account linked to the request with the verified account identity and confirm the request through the established contact channel. For an unlinked or anonymous requester, verify control of the original contact channel and establish that it maps to the relevant WERKS account before linking it.
4. Do not rely on display name alone. Request only information needed to resolve ambiguity. If a document is exceptionally necessary, avoid retaining a copy; record a minimal verification outcome and date instead.
5. Mark the request **verified** and link the account only after the checks succeed. If identity cannot be established, leave it pending or reject it with a minimal reason; do not export data.

Identity verification is an operator decision today. The existing dashboard records its outcome but does not implement a dedicated proofing service or prescribe an automated challenge.

## 2. Inventory and export scope

Use the verified WERKS user ID as the sole subject key. Query only the development or production environment appropriate to the request; production access requires the operator’s normal separate authorization and safeguards. Export only records that can be reliably associated with that account.

The initial scope to review is:

- **Account profile:** name, email address, profile image URL if present, and account creation/update dates.
- **Authentication summary:** that Google is linked and relevant account/session dates where available. Do not include session tokens, provider access or refresh tokens, ID tokens, OAuth secrets, or raw provider identifiers.
- **Community posts:** the requester’s authored post text, link URL and label, category, publication/status fields, and relevant dates. Include non-public authored records only when they are the requester’s own data and the requester is entitled to receive them.
- **Interactions:** the requester’s own appreciations and saved-post/bookmark relationships, represented with post references and dates. Do not expose another user’s private account data.
- **Reports and moderation:** reports submitted by the requester and account-specific moderation outcomes that directly concern them, after review. Redact reporter identities, unrelated report text, internal security signals, private third-party details, and automated risk metadata where disclosure would expose another person or create a safety risk.
- **Privacy requests:** the requester’s own request references, types, statuses, and dates. Review notes individually and omit internal operational notes or third-party data that are not appropriate for disclosure.
- **Stored post attachments:** include only if the requester has an associated attachment that is actually retained and in scope. Image posting is currently disabled in the product, though storage code exists for future use.

The CLI’s initial field allowlist includes profile fields, linked provider names/types, authored post fields, appreciations and bookmarks given, report references/reasons submitted, account-specific moderation outcomes and restrictions, and summaries/events for the requester’s privacy requests. It intentionally omits session dates/tokens, provider identifiers, report explanations, attachment bytes/object keys, internal notes, and third-party actor/reporter identities. The encrypted payload includes an exclusions list. Requests involving attachment contents or data not in this allowlist need separate manual review; do not imply the CLI includes them.

Do not include unrelated users’ posts, reports, moderation notes, account data, or contact details. If records are mixed or cannot be separated safely, provide a redacted representation and record the limitation. Do not infer that every database field is exportable merely because it exists.

### Data not held in the server export

Community composer drafts are stored in the user’s browser session storage; draft images may be stored in browser IndexedDB. They are not available to the server-side account export. Explain this limitation and direct the requester to the browser/device where the draft was created. Do not access the requester’s device or browser storage.

## 3. Build the export

1. Prepare a compact JSON export as the primary format, organized by the categories above. Use CSV only for simple tabular records and include a small JSON index/README that explains fields, dates, and exclusions.
2. Use parameterized, read-only database queries scoped to the verified user ID. Do not use the deletion manifest as export content; it contains record identities for deletion integrity, not a user-facing data package.
3. Review the package manually for secrets, tokens, credentials, unrelated third-party data, internal moderation material, and accidental rows for other users. Remove or redact before delivery.
4. Avoid copying query results into shell history, logs, issue trackers, chat, or the Privacy Requests dashboard. Do not create multiple working copies.

## 4. Secure temporary handling and delivery

The MVP has no secure file-delivery product. Until one exists, use a local operator-controlled process:

1. Work on the operator’s encrypted Mac, in the private temporary directory created by the CLI with owner-only permissions. Do not move the file to a shared folder, cloud-synced desktop, repository, or production log directory.
2. The CLI encrypts the JSON package locally using Node’s built-in `crypto` module, scrypt key derivation, AES-256-GCM, a random salt and nonce, and a passphrase entered twice through hidden interactive prompts. Use a password manager to generate a random passphrase of at least 32 characters. Do not put it in command arguments, environment dumps, filenames, or logs. The CLI does not print or persist the passphrase.
3. Send the encrypted package only to the requester’s identity-verified email/contact. Communicate the decryption secret through a separate, independently verified channel. Do not send the secret in the same email as the attachment. If there is no suitable second channel, pause delivery and agree on a safe method with the requester; do not treat an unverified channel as sufficient.
4. Ask the requester to confirm receipt and successful opening. Do not request that they return the export or its contents.
5. The CLI creates only encrypted output and never writes a plaintext export. Remove the encrypted temporary copy after delivery confirmation or the agreed short delivery window. Keep no export attachment in the application database or audit notes. If the process is interrupted, inspect and remove any orphaned encrypted file under the CLI’s `werks-data-export-*` temporary directory after confirming it is no longer needed.
6. Use an encrypted, non-synced disk location and minimize the file’s lifetime. File deletion on SSD/APFS is not a guarantee of forensic erasure; do not promise secure wiping. If the file may have entered backups or sync, document that limitation and follow the operator’s incident process.

## 5. Completion and audit history

After successful delivery and the requester’s receipt confirmation, update the request in the Privacy Requests dashboard:

- Set status to **completed** only when the package was delivered to the verified requester.
- Add a short resolution code such as `export_delivered` and a minimal summary containing the completion date, broad categories supplied, and any material exclusions. Do not include exported values, passphrases, file contents, or unnecessary personal information.
- Confirm that the dashboard records the status/resolution change in request history. If delivery failed or the recipient could not decrypt the package, leave the request open (for example, `awaiting_user` or `in_progress`) and record only the operational issue needed for follow-up.

The existing request event history is appropriate for recording process events and decisions, not for storing the export itself. Retention and deletion of request/audit records remain subject to separate privacy and legal review; this SOP does not set a new retention period.

## Simplest secure implementation proposal

For Minimum Viable Launch, keep intake and case tracking in the existing admin dashboard, and use the local-only CLI for extraction. It has no public endpoint, self-service UI, migration, paid provider, or new storage service. The CLI:

1. Requires an authorized operator and an already verified, linked `export` request.
2. Reads a fixed allowlist of approved fields in a read-only transaction and writes a schema-versioned JSON package.
3. Rejects token, credential, and unrelated third-party fields by construction.
4. Encrypts the package locally using Node built-in authenticated encryption and a secret entered interactively.
5. Emits only the private file path and sanitized completion/error code, never data or secret values.
6. Writes a minimal request-history event after file creation; it does not mark the request complete.
7. Requires human review and separate-channel delivery; it does not email or publish files automatically.

The standalone `scripts/privacy-export-decrypt.mjs` helper can decrypt a delivered file on the recipient’s device; it requires the passphrase interactively and writes a new plaintext file with owner-only permissions. Provide the decrypt helper/source separately from the encrypted data package. The operator still handles human review and delivery. No additional paid infrastructure is required.

The CLI uses an explicit `PRIVACY_DATA_EXPORT_CLI_ENABLED` gate, which defaults to `false` in `.env.example` and was returned to `false` in `.env.local` after the approved final development UAT passed. It refuses to run if any account-deletion gate is enabled, and refuses any database target except the verified `werks-c3-dev` branch. The CLI reads `COMMUNITY_ADMIN_USER_IDS` directly from `.env.local` and refuses to start unless exactly one administrator ID is configured; that ID is not a command-line argument or printed by the CLI. Example command after separately approved local gate activation:

```sh
npm run privacy:export -- export <verified-export-request-id>
```

The CLI prompts for the administrator TOTP, a request-bound confirmation phrase, and a passphrase entered twice through hidden prompts. Generate a random passphrase of at least 32 characters in a password manager. It writes only encrypted output in an owner-only OS temporary directory, prints the local path, and appends `data_export_file_created` to the request history. It does not send the file, disclose the passphrase, or mark the request complete. It blocks export when the target has an active deletion operation and rechecks that condition under the same account lock before writing the audit event, to avoid changing a scheduled deletion manifest.

Send the encrypted file only through the verified requester channel. Send the passphrase over a separate independently verified channel; if unavailable, pause delivery. Provide the standalone `scripts/privacy-export-decrypt.mjs` helper as code separately. The recipient runs `node scripts/privacy-export-decrypt.mjs <encrypted-file> <new-plaintext-file>` in an interactive terminal and enters the passphrase at the hidden prompt. The helper uses only Node built-ins, refuses to overwrite an existing file, and creates plaintext with owner-only permissions. The recipient should open the JSON locally and remove the plaintext file after use.

## Operator checklist

- [ ] Export request logged with a reference.
- [ ] Identity verified; correct WERKS account linked.
- [ ] Scope limited to the verified requester; third-party data reviewed/redacted.
- [ ] Tokens, credentials, and unrelated internal data excluded.
- [ ] JSON/CSV reviewed and encrypted locally.
- [ ] Encrypted file sent to verified requester; decryption secret sent separately.
- [ ] Receipt/opening confirmed.
- [ ] Temporary plaintext and encrypted copies removed promptly; backup caveat considered.
- [ ] Request marked completed only after delivery; minimal audit history recorded.
- [ ] No export content or secret retained in logs, chat, email notes, or request history.
