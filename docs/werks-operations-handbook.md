# WERKS Operations Handbook

**Internal operating guide · Minimum Viable Launch · Single operator**

This handbook is a practical index to the current procedures, not authorization to use production tools. Development UAT does not authorize production processing. Confirm legal and production blockers in [the pre-launch checklist](phase-3b-privacy-policy-prelaunch-checklist.md) before launch. Do not copy secrets, identity evidence, export contents, backup files, or the protected retention register into this repository.

## Operating rules

- Check the actual environment and current gate state before any sensitive operation. Development-only tools are pinned to `werks-c3-dev/neondb`; that does not make them production-authorized.
- Keep self-service deletion, deletion workflow/CLI/execution, TOTP enrollment, export CLI, and retention apply gates off except during a separately approved, narrowly scoped development UAT. Restore them to off immediately after that UAT. Never enable a gate to diagnose an unexplained failure.
- Use the existing administrator allowlist and fresh TOTP where the relevant CLI requires them. Keep OTPs, recovery codes, Keychain material, OAuth tokens, database URLs, and passwords out of shell history, command arguments, logs, screenshots, chat, and request notes.
- Verify identity and account linkage before disclosing data or acting on a request. Record the verification outcome, not identity documents or excess evidence.
- Keep unresolved requests, appeals, active restrictions, legal holds, and blocked deletion operations open and protected. Unknown or inconsistent state means stop and investigate.
- A preview is not approval to delete. A successful development UAT is not production authorization.

## Daily checklist

- [ ] Check `werks.indonesia@gmail.com` and the Admin Privacy Requests queue for new requests, replies, identity-verification needs, and approaching deadlines. The application does not guarantee an alert or response SLA.
- [ ] Review new reports and moderation cases; promptly assess urgent safety, phishing, malware, exposed personal information, or unlawful-content reports. Do not wait for the monthly retention review.
- [ ] Review active warnings, suspensions, bans, and appeals for the next required action. Keep unresolved appeal evidence represented in the protected external register; avoid sensitive free text in moderation notes.
- [ ] Check for deletion operations in waiting, processing, blocked, or partial states. Maintain account restrictions until the documented recovery or completion checks support changing them.
- [ ] Record receipt time, request/case reference, verification state, owner (currently the founder), next action, and applicable deadline in the existing system. Do not mark work completed before the action and verification are complete.

## Weekly checklist

- [ ] Review aging privacy requests, unverified or unlinked cases, requester follow-ups, incomplete exports, and blocked/partial deletion operations.
- [ ] Reconcile unresolved appeals and active moderation restrictions against the external Legal Hold and Appeal Register. Resolve mismatches before any cleanup.
- [ ] Confirm that any export pending delivery has a verified recipient channel, separately verified decryption-key channel, and cleanup date. Remove temporary encrypted/plaintext files when no longer required; do not promise forensic erasure on SSD/APFS.
- [ ] Confirm the privacy contact remains reachable using an appropriate non-sensitive check. Inbox deliverability and production monitoring remain launch verification items, not established by local page checks.

## Privacy inbox operating procedure

**Contact:** `werks.indonesia@gmail.com`. Local source review confirms the Privacy Policy and Contact page use this address; the Contact page and Privacy Policy render it as a `mailto:` link without a sign-in guard. The Community Guidelines direct users to Contact, and Terms of Service refer to WERKS's official contact channels, but neither repeats the address. Relevant internal procedures use the same address or identify it as the verified privacy contact.

**Owner-confirmed local verification:** on 2026-11-30, the operator reported successful receipt of a synthetic inbound test and receipt of a synthetic reply in a personal Gmail Inbox. The operator confirmed mailbox ownership, access to recovery options, and Google 2-Step Verification is **On**. No real request or personal data was used. These checks do not establish ongoing monitoring or production delivery.

### Suggested labels (manual Gmail labels; no filters required)

- `WERKS/Privacy Requests` — all privacy request conversations.
- `WERKS/Pending Verification` — identity or account-linking checks not complete.
- `WERKS/Moderation Appeals` — appeal conversations and follow-up.
- `WERKS/Security Incidents` — incident-related contact; keep evidence minimal and use the restricted incident record for the timeline.
- `WERKS/Completed` — resolved conversations retained only as needed under the approved retention policy.

Labels can overlap (for example, a privacy request awaiting identity verification). Labels organize work; they do not restrict mailbox access or replace the Admin Privacy Requests record, Legal Hold and Appeal Register, or incident record. Do not create automatic filters that could archive or hide urgent messages without a separately reviewed need.

### Daily inbox routine and deadline tracking

1. Check Inbox, Spam, and relevant labels at least once each operating day; this is a manual routine, not continuous monitoring or an SLA. Review safety reports and suspected incidents promptly when discovered.
2. For each request, record received timestamp and timezone, request type, opaque dashboard reference, identity status, next action, and a due/review timestamp. Do not copy whole email threads or identity documents into dashboard notes.
3. Verify identity and account linkage before disclosure or account action. If unclear, send the identity-check template below and keep the request pending. Do not request passwords, OTPs, recovery codes, or full identity documents by email.
4. Enter the applicable due date in the existing Admin Privacy Requests deadline field when available; keep the email label in sync. Check upcoming and overdue items daily. If a statutory clock may apply, start an internal clock at receipt and obtain legal advice promptly; do not assume an identity check resets it.
5. Mark a conversation completed only after the request action and verification are complete. Keep any legal hold or unresolved appeal active in the protected register.

The exact deadline, exceptions, controller status, and trigger must be confirmed with Indonesian counsel. UU No. 27/2022 Article 46 includes a written 3 × 24-hour breach-notice requirement in applicable cases; the authority/channel and application to WERKS remain unresolved. See the [Security Incident Response SOP](werks-security-incident-response.md) and legal checklist.

### Reusable email templates

**Acknowledgment**

> Subject: We received your message to WERKS
>
> Hello [name],
>
> We received your message on [date]. We have recorded it for review under reference [reference, if appropriate]. If we need to verify account ownership or clarify the request, we will contact you through this email conversation. Please do not send passwords, sign-in codes, recovery codes, payment details, or identity documents by email.
>
> We will review the request and follow up when we have an update. This acknowledgment does not mean the request has been completed.
>
> WERKS

**Identity verification**

> Subject: A quick check before we handle your WERKS request
>
> Hello [name],
>
> Before we can act on your request about a WERKS account, we need to confirm that you control the relevant account or contact channel. Please reply from [the email address already associated with the account / another previously verified channel] and confirm [minimal non-sensitive account context]. Do not send your password, one-time code, recovery code, or identity document.
>
> We will keep the request pending while we review this. If you cannot use that channel, tell us a safe way to continue without sending sensitive documents by email.
>
> WERKS

Adapt the templates to the case; do not promise a response deadline until the legally applicable period and operational capacity are confirmed. For a breach notice, use the separate legally reviewed templates in the incident SOP.

### Ownership, account recovery, and operator absence

The operator confirmed ownership and access to the mailbox's configured recovery options and that Google 2-Step Verification is on. Do not record recovery addresses, phone numbers, codes, or screenshots here. Recheck account access and recovery readiness periodically through Google Account Security. If mailbox access is suspected compromised, follow the incident SOP from a trusted device and do not send from the affected account until secured.

There is no verified deputy or shared administrator credential. If the operator is unavailable, no one should be given the founder's password, TOTP, recovery codes, Keychain item, or database access as an informal workaround. Preserve receipt times and keep cases open; urgent safety or legal matters should go to a previously verified counsel/provider channel. Establishing a lawful contingency contact and coverage plan remains a launch blocker.

## Monthly checklist

- [ ] Review the protected local register against the privacy inbox, moderation dashboard, unresolved cases, appeals, restrictions, and legal instructions. An empty register is valid only after explicit operator review and attestation; never infer “no holds” from an empty file.
- [ ] Run the read-only retention preview using the intended register and pinned development target. Review counts, ranges, holds, dependencies, and candidate digest. Stop on ambiguous candidates, stale register, or any non-synthetic candidate during UAT.
- [ ] Retention apply is limited to expired sessions and eligible database-only drafts. Apply requires a separate approval, current verified backup/restore attestation, administrator authorization, fresh TOTP, exact manifest confirmation, and immediate eligibility/hold revalidation. It is not a production procedure today.
- [ ] Review backup age and the seven-day maximum for the encrypted development backup. Verify the protected attestation and checksum when required; remove an expired backup only after confirming recovery obligations no longer require it. Keep backup and attestation outside Git with owner-only permissions.
- [ ] Keep monthly cleanup separate from daily privacy inbox, safety report, moderation, appeal, and legal-notice monitoring.

## Event-driven procedures

### Privacy request intake, identity, and response

1. Log the request in the existing dashboard with the received date and type. Keep it pending while identity or account linkage is uncertain.
2. Verify control of an appropriate channel and link only the correct WERKS account. Ask for the minimum information needed; do not retain identity documents unless counsel-approved handling requires it.
3. Determine the request scope and applicable legal deadline. Track the deadline from receipt and escalate uncertainty; identity checks must not be used casually to reset a clock.
4. For access/export, correction, deletion, or other requests, follow the relevant SOP below. Record only a concise outcome and material limitation. Complete the request only after the action and its checks succeed; use the supported partial/in-progress status when unresolved.

UU No. 27/2022 contains 3×24-hour requirements for certain actions, including specified breach notifications and certain correction, access, withdrawal, and restriction duties. Applicability, start time, exceptions, recipients, and authority procedure require Indonesian legal review. Treat a potentially applicable deadline as urgent and obtain advice rather than assuming a generic period. See [official JDIH text](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022).

### Moderation, restrictions, and appeals

- Review reports promptly, especially urgent cases. Record a proportionate decision and minimal reason; avoid unnecessary sensitive data. Do not promise a response time the service does not provide.
- For warnings, suspension, or bans, verify the target and policy basis, use administrator controls, confirm the resulting account/session restriction, and provide the published appeal route. Appeals are handled manually by email; there is no in-app appeal case system or automatic notification.
- Keep a restriction or appeal hold while review is unresolved. Record only opaque internal references and status/dates in the protected register; retain detailed evidence only in the approved restricted operational channel.

### Account deletion

- Intake, verify, link, and review the request; protect administrator accounts. Use the separate 24-hour wait, fresh administrator TOTP, exact manifest, single-use grant, operation lock, explicit confirmation, and recovery checkpoints as documented.
- Development testing used `werks-c3-dev/neondb`. **No production deletion is authorized by this handbook.** Do not enable execution gates or run a deletion without separate explicit approval and verified production readiness.
- If OAuth status is ambiguous, use only the documented provider/manual-review resolution. A manual Google Account removal attestation is not provider-confirmed revocation. Keep the account restricted and operation blocked until the supported recovery path establishes the next safe state.
- If a stage or checkpoint fails, do not reset the operation, reuse a consumed grant, or create a replacement operation. Preserve restrictions and locks as required, inspect sanitized status, and follow the recovery SOP.

Reference: [Manual Account Deletion SOP](account-deletion-manual-workflow.md). Its final dated status section governs; its earlier enrollment and UAT instructions are historical, superseded guidance and are not authorization to repeat those steps.

### Data export

- Verify and link the request before export. Scope data to the verified requester and exclude credentials, tokens, secrets, and unrelated third-party data.
- The development-tested local CLI requires its gate, allowlisted administrator, fresh TOTP, and interactive confirmation. It creates an encrypted local file; it does not deliver it. Send the package and decryption key over separate verified channels, confirm receipt, then remove temporary files.
- No production export is authorized or verified. If delivery or decryption is uncertain, leave the request open and record a minimal operational status.

Reference: [Manual Data Export SOP](manual-data-export-sop.md).

### Legal hold and retention cleanup

- A legal hold, unresolved appeal, active case/restriction, privacy request, or deletion operation blocks applicable cleanup. Maintain the owner-only register outside the repository; review it explicitly before preview/apply.
- Preview is read-only and development-pinned. Apply currently supports only eligible expired sessions and database-only drafts. Do not treat public post expiry as physical deletion or infer that unsupported categories are automatically removed.
- Stop on missing/stale/unreviewed register data, changed manifest, unexpected non-synthetic candidates, dependency, backup, target, authorization, or audit failure.

Reference: [Phase 3B.2 Retention Policy and UAT](phase-3b-retention-policy.md). Proposed retention durations remain provisional pending legal review.

### Backup, recovery, and deleted-data reconciliation

- The verified encrypted backup/restore evidence is for `werks-c3-dev/neondb`, not production. Development evidence used a local AES-256 encrypted image and isolated PostgreSQL 18.7 restore. It does not establish production recoverability.
- Keep credentials and passphrases in approved secure local storage; use hidden interactive prompts. Never place database credentials in command arguments or logs. The temporary `.pgpass` approach is documented only for the approved backup process, inside verified encrypted storage, and must be removed immediately afterward.
- Before a permitted cleanup, require a recent verified backup and protected attestation. Retain the development backup for no more than seven days unless an unresolved recovery need requires escalation and legal review.
- Before restoring any backup, isolate it and reconcile post-backup account deletions, privacy resolutions, restrictions, OAuth outcomes, and other removals. Do not reconnect or serve restored data until this reconciliation is complete; restoration can otherwise resurrect personal data that was later deleted.
- Stop temporary database processes, remove temporary sockets/clusters, and verify cleanup after restore testing.

Reference: [Phase 3B.2 Retention Policy](phase-3b-retention-policy.md). Neon’s reported six-hour recovery history is not a substitute for a verified backup/restore.

### Suspected personal-data breach or security incident

Follow the dedicated [Security Incident Response SOP](werks-security-incident-response.md) for severity, containment, legal assessment, provider contacts, notification templates, and recovery.

1. Treat suspected exposure, unauthorized access, lost credentials/devices, or accidental disclosure as an incident; do not wait for proof before containing obvious ongoing access.
2. Preserve relevant minimal logs and timestamps; avoid copying secrets or unnecessary personal data. Rotate/revoke affected credentials through the approved provider process where appropriate, and restrict affected accounts or systems without destroying evidence.
3. Record what is known, affected data/systems, discovery time, containment, providers involved, and open questions in a restricted incident record. Do not use public issue trackers or ordinary request notes for evidence.
4. Promptly assess statutory notification duties with Indonesian counsel and relevant providers. The law includes a written notice within 3×24 hours for specified personal-data protection failures; this is not a blanket promise or a substitute for confirming the applicable trigger and recipients.
5. Document the notification decision, communications, remediation, and recovery. If the founder is unavailable, the current process has no verified delegate; do not transfer secrets informally. Keep sensitive workflows paused and direct urgent legal/security matters to a pre-arranged qualified contact once one is established.

**Incident-response readiness remains a launch blocker:** confirm counsel/provider contacts, decision ownership, secure evidence location, and notification workflow before public launch.

## Operator unavailability and unresolved work

WERKS currently operates with one founder and has no verified backup operator or automated alerting. Before launch, establish a lawful and secure contingency contact/coverage plan and document who can receive urgent privacy or safety reports. Do not share administrator credentials, TOTP secrets, recovery codes, or Keychain access as a workaround. If no authorized operator is available, preserve intake timestamps, avoid claiming resolution, keep restrictions/holds in force, and escalate time-sensitive legal or safety issues through an independently verified professional/provider channel.

## Documentation precedence and superseded guidance

- **Current operational index:** this handbook. Detailed steps remain in the linked SOPs; do not duplicate or improvise their command sequences here.
- **Final Phase 3A status:** the dated closure section in [the Phase 3A report](phase-3a-implementation-report.md) supersedes earlier snapshots that say migration 0022, export UAT, OAuth review, or deletion UAT were still pending. Those earlier passages are retained as historical evidence, not current instructions.
- **Deletion SOP:** its opening final status and later historical labels govern over its old enrollment/UAT preparation steps. Migration and enrollment instructions in those sections are not current approval.
- **Retention:** the Phase 3B.2 document records development UAT and the limited supported apply scope. Its provisional matrix does not mean every listed category has an automated cleanup path.
- **Privacy policy:** the revised policy remains a pre-launch draft until the legal and production publication blockers in the checklist are resolved.

When evidence conflicts, stop and verify against the latest dated final status and owner approval. Preserve historical UAT records; do not silently rewrite them to imply production verification.

## Launch blockers to close

- Confirm controller/legal identity, processing bases, retention/legal obligations, international processing/transfer treatment, children’s-data position, and DPO/DPIA applicability with qualified Indonesian counsel.
- Verify effective production provider configuration, OAuth publishing/redirect setup, hosting/database target, feature gates, logs, backups, recovery, and retention behavior.
- Confirm privacy inbox deliverability, monitoring ownership, deadline tracking, incident contacts, and operator-unavailability coverage.
- Approve a production backup/recovery and post-deletion reconciliation procedure; development restore evidence is insufficient.
- Review and version the approved code/documentation through a scoped, explicit path list. Never stage the entire worktree: unrelated changes and local operational artifacts must remain untouched.
