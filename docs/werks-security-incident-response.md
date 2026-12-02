# WERKS Security Incident and Personal Data Breach Response

**Internal SOP · Minimum Viable Launch · Single operator**

This is a response checklist, not a legal opinion or a claim that production incident response is ready. Development UAT did not exercise a real incident. Keep this document outside public-facing policy materials.

## 1. What to treat as an incident

Start a case for suspected or confirmed:

- Compromised administrator, WERKS, Google, Vercel, Neon, OpenAI, or SociaBuzz account; exposed password, API key, OAuth credential, TOTP/recovery material, or database credential.
- Unauthorized production or development database access, unexpected database changes, data loss, or access-control failure.
- Personal data sent to the wrong recipient, made public, lost, altered, accessed without authorization, or included in an exposed backup/export/log.
- Lost or stolen device or backup that may contain credentials, personal data, or an active session.
- Malware, account takeover, suspicious deployment, or provider notice that could affect WERKS data or availability.

### Severity guide

- **SEV 1 — Critical:** confirmed/credible exposure of personal data at scale or sensitive data; active unauthorized admin/database access; attacker controls a production account; incident still spreading. Contain immediately and begin the legal-notification assessment without waiting for full scope.
- **SEV 2 — High:** likely exposure or unauthorized access affecting a limited set of accounts; compromised provider credential with potential WERKS access; lost device with accessible data. Contain promptly; assess Article 46 applicability and deadlines the same day.
- **SEV 3 — Moderate:** suspicious activity or a contained misconfiguration with no confirmed data access; isolated account compromise with no evidence of WERKS data access. Preserve evidence and investigate; reassess severity as facts change.
- **SEV 4 — Low / near miss:** blocked attempt, suspected phishing without credential entry, or control failure with no evidence of access or disclosure. Record and review; raise severity if evidence changes.

Severity is an operational triage label, not a legal conclusion. If uncertain, use the higher plausible severity until assessed.

## 2. First response and assessment

1. **Start the clock.** Record when the issue was first noticed, when it may have begun, and the source of each time. Use local time with timezone and UTC where available. Do not delay the record while investigating.
2. **Open a restricted incident record.** Assign an opaque incident reference, severity, current status, operator, and next review time. Store it on the FileVault-protected Mac in a private owner-only location outside Git and cloud-synced folders. Do not put secrets, raw tokens, identity documents, full database rows, or unnecessary personal data in it.
3. **Triage:** identify affected system/provider/environment, suspected data categories and people, exposure window, access path, whether the event is ongoing, and evidence already available. Mark every point confirmed, suspected, or unknown.
4. **Contain ongoing harm** using the relevant checklist below. Preserve timestamps and sanitized evidence first where safe, but do not leave active access open just to collect more evidence.
5. **Assess legal and contractual duties.** For any possible personal data protection failure, promptly contact Indonesian counsel and determine whether Article 46 applies, who must be notified, the required authority/channel, and whether public notice is required in the circumstances. Do not wait for a final forensic report to begin the clock assessment.
6. **Set the next review time** and keep the incident open until containment, scope, required communication, recovery, and follow-up are recorded.

## 3. Immediate containment by incident type

### Compromised administrator or provider account

- From a known-clean device and official provider site, secure the affected sign-in account, revoke unfamiliar sessions, and reset its password or recovery methods as appropriate. Do not share codes or recovery material with support.
- If WERKS administrator access may be compromised, stop sensitive operations. Do not enable any feature gate. Preserve deletion restrictions and holds; do not run export, cleanup, or deletion commands.
- Review recent sign-ins, deployments, access events, and provider activity available to the owner. Record only relevant event references/times and sanitized outcomes.
- If the founder's Google account may be compromised, follow [Google's account recovery and security steps](https://support.google.com/accounts/answer/6294825), including review of recent security events, devices, and connected apps.

### Exposed credentials, tokens, or keys

- Identify the credential type and affected environment without copying its value into the case record.
- Revoke/rotate it through the official provider console from a trusted device. Update the appropriate local/deployment secret store only after provider revocation; verify the new credential works through a non-sensitive health check. Never put it in a command argument, chat, ticket attachment, or log.
- Revoke related sessions where supported. Review use since the earliest plausible exposure. If the credential is a TOTP encryption key or recovery code, stop and use the documented authenticator recovery procedure; do not regenerate or overwrite Keychain items during triage.

### Unauthorized database access or suspected data breach

- If safe, stop affected application access or deployment through the provider's supported controls. Do not make ad hoc database edits or run migrations.
- Revoke the exposed database credential and sessions/connections as the provider supports; update application configuration only through the approved secret manager/deployment workflow. Preserve the incident's account restrictions and deletion-operation recovery state.
- Ask the database provider through an available private support channel for relevant access/security evidence. Do not submit credentials, raw personal rows, or a full dump.
- Determine data categories, approximate affected people, access/alteration/exfiltration evidence, and time window. Avoid claiming “no access” merely because logs are incomplete.

### Accidental disclosure or misdelivery

- Restrict or remove public access immediately where possible, stop further sends, and contact the unintended recipient through a verified channel to request deletion and non-disclosure. Preserve a minimal copy of the message/file metadata and response, not an unnecessary copy of exposed contents.
- Revoke a mistakenly shared link/key and determine whether the data was accessed or downloaded. Treat deletion requests from a recipient as unverified until confirmed.

### Lost or stolen device

- Use the platform's official lost-device controls to lock, locate, or erase it where available. Revoke sessions and rotate credentials accessible from that device, starting with email, provider consoles, database access, and administrator accounts.
- Assess FileVault status, whether the device was unlocked, what local files/caches/backups were present, and whether Keychain was accessible. Do not assume encryption alone proves no exposure.
- If TOTP device or recovery codes may be lost, use the documented secure authenticator recovery process; never bypass TOTP or share the remaining codes.

## 4. Sessions, credentials, and evidence

- Revoke application sessions through the supported account/provider workflow where available. For a WERKS user account, use existing administrator controls; for the administrator, secure the identity provider and provider consoles first. Verify the revocation outcome without recording session tokens.
- Rotate secrets only in the credential's authoritative provider and approved secret store. Verify the affected integration after rotation; do not modify `.env.local`, deployment variables, Keychain, or provider settings casually during an uncertain investigation.
- Preserve original provider notifications, timestamps, sanitized log extracts, deployment/event IDs, and support case references in the restricted incident folder. Keep an evidence inventory and note who collected it and when. Do not alter originals; make working copies only when necessary.
- Avoid HAR files, screenshots, database dumps, or full logs unless required. They may contain cookies, authorization headers, personal data, or connection details; sanitize locally and inspect before sending to a provider.

## 5. Timeline and decision log

Use one chronological record. Each entry should have timestamp/timezone, operator, action or observation, source, confidence (`confirmed`, `suspected`, `unknown`), decision/reason, and next action/owner. Record:

- First discovery and estimated start/end window.
- Severity changes, containment and credential/session actions, and verification results.
- Data categories/people potentially affected, evidence gaps, provider contacts and case references.
- Legal advice received, Article 46 assessment, notification decision, recipient/channel, approval, and send time.
- Recovery steps, integrity checks, user communications, and closure approval.

Do not record passwords, OTP/recovery codes, tokens, database URLs, full personal records, or speculative blame. Keep only the minimum incident evidence needed for investigation, legal duties, and defensible follow-up; retention period and any legal hold must be reviewed with counsel.

## 6. Indonesia PDP Law: Article 46

**Text of the law:** Article 46(1) of Law No. 27 of 2022 requires a Personal Data Controller, in the event of a personal data protection failure, to give written notice **no later than 3 × 24 hours** to the affected Personal Data Subject and the “institution” (*lembaga*). Article 46(2) says the written notice must at least state the personal data disclosed, when and how it was disclosed, and the controller's handling and recovery efforts. Article 46(3) requires public notice in certain circumstances. The official text defines a failure broadly to include intentional or unintentional security failures affecting confidentiality, integrity, or availability, including destruction, loss, alteration, disclosure, or unauthorized access.

**Legal review required:** The statute alone does not resolve WERKS's controller identity/status, the precise trigger and clock commencement in a particular incident, the proper current authority and submission channel, treatment of uncertainty/partial scope, whether and when public notice is required, exceptions, or any sector/provider-specific duties. Counsel must confirm these before launch and for each material incident. Do not assume that notifying users alone satisfies the “institution” notice, or that a provider's investigation pauses the period. Start the internal clock at discovery as a conservative control while counsel determines the legal trigger.

If Article 46 may apply, immediately prepare both written notice paths while seeking counsel. Do not wait for exact counts: state what is known, distinguish estimates and unknowns, and update recipients as appropriate under counsel's advice. No authority portal/channel has been verified in this SOP; that is a launch blocker.

## 7. Notification templates

Use only after verifying recipients and getting legal review where practicable. Fill only facts that are confirmed; label estimates and unknowns. Send securely and retain the sent version and timestamp in the restricted incident record.

### Affected person

**Subject:** Important notice about a personal data security incident

Hello [name / account holder],

We are contacting you about a security incident involving WERKS. We discovered it on [date and time with timezone]. Based on our investigation so far, [describe the personal data involved, or clearly state that scope is still being confirmed]. The information may have been [accessed / disclosed / altered / lost] during [known or estimated period]. [State what is confirmed and what remains unknown; do not speculate.]

We have [brief containment and recovery actions]. We recommend [specific practical protective steps, if applicable]. We are continuing to investigate and will provide an update through [verified channel] if material information changes.

For questions, contact [verified WERKS privacy contact]. Do not send passwords, one-time codes, or identity documents by reply.

WERKS operator: [approved controller/contact identity] · Incident reference: [opaque reference]

### Relevant authority / institution

**Subject:** Personal data protection failure notice — [controller identity] — [date]

To [authority/institution confirmed by counsel],

WERKS is providing notice concerning a suspected/confirmed personal data protection failure identified at [discovery timestamp and timezone]. The affected personal data is [categories, with confirmed/estimated scope identified]. The event occurred or may have occurred [when and how, including known uncertainty].

Actions taken: [containment, investigation, recovery]. Current status and remaining risks: [facts and unknowns]. Contact for follow-up: [verified legal/controller contact]. Incident reference: [opaque reference].

Attachments: [only counsel-approved, necessary, sanitized material].

Do not send this template to an unverified address or assume it is an accepted statutory submission channel. Confirm the correct authority, recipient, format, and delivery proof with counsel.

## 8. Provider contact routes

Use authenticated provider pages and verify the destination before sending. Share the minimum sanitized facts and case references; never send secrets or unnecessary user data. Availability and response times depend on provider plan and issue type.

| Provider | Official route and practical limitation |
|---|---|
| Vercel | Team dashboard **Support** / [Support Center](https://vercel.com/docs/support-center). On the verified Hobby plan, formal ticket access is limited under Vercel's [Support Terms](https://vercel.com/legal/support-terms); suspected platform issues are directed to the [community forum](https://community.vercel.com/). Do not post personal data or incident evidence publicly. |
| Neon | Neon Console → organization menu → **Help → Get help**; see [Neon Support](https://neon.com/docs/introduction/support). The verified Free plan provides documentation/AI/community options, not technical support tickets. Neon states Discord and AI chat are not official support channels. Do not post incident details publicly; a private technical ticket requires an eligible plan. |
| Google | For a compromised Google identity, use [Google Account recovery/security help](https://support.google.com/accounts/answer/6294825). For a Cloud project/OAuth issue, use the authenticated [Google Cloud support/contact options](https://support.google.com/cloud/troubleshooter/9664343); case availability depends on support entitlement. WERKS's OAuth app configuration does not itself establish a support entitlement. |
| OpenAI | Use the [OpenAI Help Center support chat](https://help.openai.com/en/articles/6614161-how-can-i-contact-support). For an exposed API key, revoke/delete it in the API platform first, review usage, then contact support. Do not send the key. |
| SociaBuzz | Use the official [SociaBuzz contact/support route](https://sociabuzz.com/blog/info/official-accounts/) or the contact details linked from [SociaBuzz's site](https://sociabuzz.com/). Independently verify the address/domain before sending incident details. The exact WERKS payment processor and any incident escalation SLA remain unverified. |

These are starting routes, not guarantees of 24/7 incident response. Record the selected route, case reference, and response time. Provider support does not replace WERKS's own legal assessment or user/authority notifications.

## 9. Recovery, verification, and closure

1. Recover only from a known-good source using the existing approved backup procedure. Isolate restored data; reconcile all post-backup deletions, privacy resolutions, restrictions, and other changes before reconnecting service. Current restore verification is development-only.
2. From a trusted environment, verify access controls, administrator sign-in, affected credentials/sessions, relevant database integrity, and the specific service paths affected. Use aggregate or synthetic checks where possible; do not expose user rows in reports.
3. Confirm no unauthorized access remains, required notices were sent or the reason for no notice was documented with counsel's advice, and affected users have a verified contact route.
4. Keep the case open for provider follow-up, legal hold, or unresolved exposure. Close only when containment, recovery, notification decisions, evidence handling, and corrective actions are recorded.
5. Conduct a short post-incident review: cause, impact, what worked, gaps, action owner/date, and whether policy or training needs revision. Do not add a new service or monitoring feature as an incident reaction without separate approval.

## 10. Operator unavailability

WERKS has one operator and no verified deputy or alerting service. Before launch, nominate a lawful, trusted contingency contact for urgent legal/security coordination and verify their contact method. This does **not** authorize sharing administrator credentials, TOTP, recovery codes, Keychain items, or unrestricted database access. If the operator is unavailable, a contact may preserve a received timestamp and seek counsel/provider help, but should not perform privileged operations unless separately authorized and safely equipped. Keep sensitive workflows paused; do not claim the inbox or incident is monitored continuously.

## 11. Tabletop exercise (no live incident)

Run on paper or in a restricted local document; use invented facts only. Do not change gates, credentials, sessions, providers, or database records. The 2026-12-02 exercise was guided conversationally with synthetic details only; no real notice, provider contact, or system action occurred.

- [x] Scenario: a public link accidentally exposes an export; note discovery time and provisional severity.
- [x] Identify first containment steps and authorized role.
- [x] Separate confirmed, suspected, and unknown facts in a timeline.
- [x] Identify relevant data categories and provider evidence limitations.
- [x] Review Article 46's 3×24-hour language and list counsel questions about applicability, trigger, authority, and public notice.
- [x] Review official provider support routes and limitations on the verified plans.
- [x] Decide to prepare, but not send, user and authority notices; no filled notice was sent or retained as an actual case record.
- [x] Decide whether restoration is warranted and identify the risk of reintroducing deleted data.
- [x] Exercise operator-unavailability boundaries without sharing secrets or granting access.
- [x] Record exercise gaps and launch blockers; assign completion evidence before public launch.

### Tabletop record — 2026-12-02 (completed exercise; hypothetical only)

**Scenario:** a synthetic tester reports that a temporary JSON export link was accessible without sign-in. Whether the file ever contained real personal data, who accessed it, and whether it was downloaded are unknown. No actual incident or operational action occurred.

**Operator decisions:** provisional SEV 2 because unauthorized access is reported and real personal data cannot yet be ruled out; raise to SEV 1 if evidence meets the SOP's critical threshold. Start the internal timeline at the 09:15 WIB report. Confirmed: report time and the tester's assertion of unauthenticated access. Suspected: public exposure and possible personal data. Unknown: actual contents, affected people, duration, accessors, and downloads. Proposed first actions: restrict public access without altering the original evidence, pause affected export creation/distribution, and preserve sanitized access/configuration metadata and a timestamped decision log in protected storage.

**Step 2 decisions:** after hypothetical revocation, the share service reports three successful anonymous requests, without identifying visitors or confirming download. The export is encrypted; whether real personal data was present, whether a key was exposed/shared through the same channel, and whether anyone could read the contents remain unknown. The operator would preserve sanitized access logs, file metadata, checksum, access-setting history, and timeline in restricted storage. Do not infer downloads or unique people from request count. Check encryption method and key-delivery separation/recipient verification without recording the key. Maintain provisional SEV 2; reassess if evidence confirms serious personal-data exposure or key compromise. The free provider plan has no private technical ticket; use official documentation and any verified private security/privacy route, and keep community questions general and sanitized. No actual provider contact or operational change occurred.

**Step 3 decisions:** the operator set a conservative internal target of 72 hours from 09:15 WIB (the report time), while recognizing that this is not a definitive legal-clock determination. Provisional SEV 2 remains. Two unsent draft notices would be prepared in parallel for potentially affected people and the competent institution, using confirmed facts, explicit unknowns, chronology, containment, and recovery actions; drafts must not claim a confirmed breach without evidence. Counsel questions include whether Article 46 applies, the legal trigger, recipient and official channel, notice when scope is incomplete, effect of encryption/key uncertainty, any public-notice duty, and evidence retention. No notice was sent, provider contacted, or counsel consulted. In a real incident, review must not cause a legal deadline to be missed.

**Step 4 decisions:** in the hypothetical 18-hour operator outage, a trusted contact may receive a general emergency message, attempt the agreed alternate contact route, track/remind about the already-running deadline, and use a pre-authorized legal-counsel contact if necessary. The contact has no WERKS system or incident-record access and cannot make technical or statutory-notification decisions. No passwords, database credentials, API keys, TOTP, recovery codes, session tokens, or sensitive incident notes are delegated. The internal target continues to run; at the stated return time, 50 hours 15 minutes remain. Provisional SEV 2 remains. No actual delegation or contact occurred.

**Step 5 decisions:** keep export delivery paused until the sharing cause is fixed, other links are checked, recipient verification and separate key delivery are reviewed, revocation/deletion and access controls pass synthetic tests, residual risk is documented, and the operator explicitly approves resumption. Do not restore the database without an integrity/availability reason; an unnecessary restore could reintroduce deleted data. Preserve only necessary encrypted evidence (timeline, relevant logs, metadata/checksum, access-revocation and delivery-verification records, investigation/notice decisions). Apply a scoped, reviewed legal hold when justified and remove retained copies when the hold and investigative need end. Close only after containment, cause, scope, residual uncertainty, legal notice assessment, evidence/hold disposition, and operator approval are recorded. Proposed follow-ups: identify an approved delivery method and host-specific access/log procedures; verify revocation and recipient controls with synthetic data; establish provider and counsel escalation routes; complete the operator-unavailability plan; define evidence/hold review and release tracking. No service was reactivated, database restored, file deleted, provider contacted, or notice sent.

**Exercise outcome and open blockers:** the operator maintained provisional SEV 2 throughout; no conclusion that personal data was or was not accessed was made. The exercise covered identification, triage, containment, evidence, provider limitations, Article 46 assessment, notification planning, operator unavailability, recovery, closure, and post-incident actions. Public-launch blockers remain: (1) name the export host and establish its access-log/evidence-retention capabilities; (2) verify a private provider escalation route where available; (3) establish a reachable Indonesian legal adviser and confirm the competent authority and submission channel; and (4) define an alternate contact route and deadline reminder/continuity plan without privileged access. Proposed owner: sole platform operator; completion dates and evidence are not yet recorded in a launch tracker. These items are not satisfied merely by completing this tabletop.

## Legal and official provider references

- [UU No. 27 Tahun 2022, official JDIH Kemkomdigi](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022), Article 46 and the statutory explanation of personal data protection failure.
- [Vercel Support Center](https://vercel.com/docs/support-center) and [Support Terms](https://vercel.com/legal/support-terms).
- [Neon Support](https://neon.com/docs/introduction/support).
- [Google Account compromised-account guidance](https://support.google.com/accounts/answer/6294825) and [Google Cloud support contact options](https://support.google.com/cloud/troubleshooter/9664343).
- [OpenAI Support contact](https://help.openai.com/en/articles/6614161-how-can-i-contact-support) and [account/API-key compromise guidance](https://help.openai.com/en/articles/8304786-keeping-your-openai-account-secure).
- [SociaBuzz official contact accounts](https://sociabuzz.com/blog/info/official-accounts/).
