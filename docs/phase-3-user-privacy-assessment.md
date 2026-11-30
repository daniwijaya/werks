# WERKS Phase 3 — User Privacy Assessment & Implementation Plan

**Status:** Read-only codebase assessment and proposal. No application code, database schema, data, or provider settings were changed. No production database was accessed.\
**Assessment date:** 27 November 2026\
**Branch inspected:** `feature/community-feed`\
**Product scope:** Independent, community-driven sharing of design job opportunities in Indonesia. WERKS is not a job aggregator or recruitment intermediary and has no comments, chat, or messaging features.

This report describes what the inspected local code does and proposes next steps. It is not legal advice, a legal-compliance determination, or confirmation of production provider configuration. Provider consoles, production environment settings, and actual backup/log retention were not inspected.

## 1. Executive assessment

WERKS has functional Google sign-in, server-side database sessions, community posts, private drafts, bookmarks, appreciations, public reports, moderation events, account restrictions, and a public contact email. It does **not** have account deletion, account data export, structured privacy-request intake/management, verified identity handling for privacy requests, a deletion/anonymization workflow, or a retention cleanup system for most records.

The database has useful deletion relationships, but their behavior is not a complete privacy lifecycle. Deleting a user row would cascade-delete some records, cascade-delete authored posts (and their reports), null some other user references, and leave moderation-event text/metadata. OAuth account records cascade with the user. Stored provider tokens are not shown being revoked at Google. No user-facing action currently orchestrates these effects.

The most consequential gaps before publishing stronger privacy promises are:

1. The live Privacy page contains broad claims about collection, payment data, privacy rights, and request channels that are not all demonstrated by the implementation. A separate internal draft is more cautious, but provider and retention facts still need verification.
2. Personal data access, correction, deletion, and request handling have no structured end-to-end workflow. The Contact page’s email link is only a communication channel.
3. Retention is mostly implicit or absent. A published post’s 30-day expiry removes it from public results; it does **not** delete the row. A cleanup script exists for expired drafts and image uploads, but it has no dry-run mode, requires storage configuration, and no invocation was found in the inspected package/workflow configuration.
4. Deleting an account while retaining anti-abuse restrictions creates a genuine tension: retaining an identifier to prevent a banned person from re-registering is still personal-data processing and cannot be assumed justified indefinitely. This is a policy/legal decision, not a database-only fix.
5. Neon, Google, OpenAI, Web Risk, Vercel, and SociaBuzz production locations, terms, retention, and cross-border safeguards require account-owner verification.

## 2. Evidence reviewed

- Auth.js Google provider, Drizzle adapter, database sessions, sign-in restriction checks, and session callback: [`auth.ts`](../auth.ts), [`lib/auth-configuration.ts`](../lib/auth-configuration.ts).
- User, OAuth account, session, post, interaction, report, moderation, and restriction schema including foreign-key actions: [`db/schema.ts`](../db/schema.ts).
- Database client uses `DATABASE_URL`: [`db/client.ts`](../db/client.ts).
- Post moderation inputs and provider calls: [`lib/community-publication.ts`](../lib/community-publication.ts), [`lib/community-moderation.ts`](../lib/community-moderation.ts).
- Anonymous reporting token hashing and report identity fields: [`lib/community-interactions.ts`](../lib/community-interactions.ts), [`app/api/community/posts/[id]/report/route.ts`](../app/api/community/posts/%5Bid%5D/report/route.ts).
- Account moderation, access guard, warning history, and admin user route: [`lib/community-account-moderation.ts`](../lib/community-account-moderation.ts), [`lib/community-account-access.ts`](../lib/community-account-access.ts), [`app/api/community/admin/users/route.ts`](../app/api/community/admin/users/route.ts), [`app/api/community/admin/history/route.ts`](../app/api/community/admin/history/route.ts).
- Draft persistence and cleanup implementation evidence: [`app/api/community/drafts/route.ts`](../app/api/community/drafts/route.ts), [`app/api/community/drafts/[id]/route.ts`](../app/api/community/drafts/%5Bid%5D/route.ts), [`lib/community-draft-storage.ts`](../lib/community-draft-storage.ts), [`scripts/cleanup-community-drafts.ts`](../scripts/cleanup-community-drafts.ts). The legacy cleanup script is excluded from the release allowlists and is not an authorized operational procedure. Use only the current, reviewed database retention process in [the retention policy](phase-3b-retention-policy.md), as indexed by the [Operations Handbook](werks-operations-handbook.md); it does not perform external storage cleanup.
- Current public policy content: [`app/[info]/page.tsx`](../app/%5Binfo%5D/page.tsx). Existing internal, unpublished privacy draft and its provider-verification checklist: [`docs/phase-1-product-alignment-privacy-draft.md`](phase-1-product-alignment-privacy-draft.md).
- Contact and external support links: [`app/contact/page.tsx`](../app/contact/page.tsx), [`app/donate/page.tsx`](../app/donate/page.tsx).
- Environment-file ignore pattern: [`.gitignore`](../.gitignore) ignores `.env*` except `.env.example`. This is repository hygiene evidence, not a review of production secret handling or provider dashboards.

No production records, credentials, personal account values, or provider console settings were inspected for this report.

## 3. Legal reference framing

The [Indonesian Personal Data Protection Law, Law No. 27 of 2022](https://peraturan.bpk.go.id/Details/229798/uu-no-27-tahun-2022) is the primary preliminary reference. The official listing records the law as in force and notes Constitutional Court Decision No. 151/PUU-XXII/2024 affecting the wording of Article 53(1)(b). Relevant provisions include data-subject information, correction, access/copy, erasure, portability, recorded requests, processing principles, processing records, security, end-of-purpose/retention, erasure/destruction and notice, and breach notice. For example, the law states a three-by-24-hour period for certain access and correction duties and for breach notification; exact application, start points, exceptions, recipient obligations, and operational procedure require counsel’s review.

The [official JDIH text of Minister of Communication and Informatics Regulation No. 5 of 2020](https://jdih.komdigi.go.id/produk_hukum/view/id/759/t/peraturan%2Bmenteri%2Bkomunikasi%2Bdan%2Binformatika%2Bnomor%2B5%2Btahun%2B2020) includes private electronic-system registration, UGC governance, a publicly accessible reporting facility, and content takedown provisions. The [2021 amendment](https://www.peraturan.go.id/files/bn544-2021.pdf) changes Article 47’s registration timing; it does not replace the UGC provisions reviewed here. Counsel should confirm all applicable amendments, implementing rules, classification/registration obligations, and WERKS’s status before any legal conclusion.

In this document, **statutory reference** means a requirement appearing in the cited legal text, subject to interpretation and applicability. **Recommended practice** means a risk-reduction design proposal. **Proposed product decision** means a choice WERKS must approve. No status below means WERKS is legally compliant.

## 4. Current implementation assessment

| Area | Status | Evidence and gap |
|---|---|---|
| Google sign-in and account records | Partially implemented | Auth.js Google provider with Drizzle adapter. `users` stores name, email, email verification and image. `accounts` can store Google access, refresh, ID tokens, scopes and provider account ID. Production OAuth scopes, token issuance, storage protections, revocation, and provider settings are unverified. |
| Session lifecycle | Partially implemented | Database session strategy has a 30-day maximum age and deletes sessions during suspension/ban. Sign-out uses Auth.js. No account-deletion flow or dedicated expired-session retention job is present. |
| User access/correction/export/deletion | Not implemented | No self-service endpoints, structured privacy request records, or export package generation were found. Contact email is available, but does not itself provide verification, tracking, or fulfillment. |
| Published content | Partially implemented | Post text, links, category and moderation data are stored. Published posts receive an `expires_at` 30 days after approval and are omitted from public reads after expiry. This is visibility expiry, not deletion. User removal is soft removal; account-row deletion cascades authored posts. |
| Drafts | Partially implemented | Private drafts are stored in PostgreSQL and also in session storage; image draft support exists in browser IndexedDB behind a feature flag. Server drafts receive 30-day expiry. A cleanup script hard-deletes expired drafts but has no dry-run/explicit execute gate and requires configured storage; production scheduling is unverified. |
| Saved posts and appreciations | Implemented for feature use; deletion lifecycle absent | Composite primary keys prevent duplicate user/post records; rows cascade on user or post deletion. No separate retention policy exists. |
| Reports and anonymous reporting | Partially implemented | Signed-in reports refer to users with `ON DELETE SET NULL`; anonymous reports use a random HttpOnly cookie token and daily HMAC hashes, not a directly stored IP address in the inspected route. Reports have no defined purge period; explanation text can include extra personal information. Post deletion cascades reports. |
| Moderation and account history | Partially implemented | Moderation events keep human/automated decisions. User/post/report references can be nulled, but notes and JSON metadata are not automatically redacted. Current restriction row cascades with user deletion. Warning display uses a 365-day query window; this is not a general retention cleanup. |
| Admin access | Partially implemented | Admin authorization is an ID allowlist and is checked in server routes. There is no privacy-request area or separate privacy role. The user listing includes account information for moderation; privacy processing should be separately scoped. |
| External providers and cross-border processing | Requires verification | Code shows Neon, Google OAuth, OpenAI Moderation, optional Google Web Risk and an external SociaBuzz link. Regions, agreements, sub-processors, retention controls, and deployed feature configuration are not derivable from this repo. Vercel runtime/log settings are also not verified. |
| Privacy transparency | Partially implemented | The current Privacy page lists technical and voluntary-support information and broad rights/request language. The code does not establish every collection/use described or provide the asserted request fulfillment. The internal privacy draft is marked unpublished and calls out verification tasks. |
| Breach response and retention governance | Not implemented in application | No incident case workflow, breach clock/notice tracking, global retention schedule, or backup deletion/reconciliation procedure was found. Operational policies and provider settings may exist outside the repository and require owner verification. |

## 5. Personal-data inventory and lifecycle

Retention periods below are **proposals for review**, not current behavior, law-mandated defaults, or approved commitments. “Legal basis” names a candidate rationale only; WERKS must document and have counsel validate the specific basis for each purpose. Where a necessity/interest basis is proposed, perform an appropriate necessity and balancing assessment rather than assuming it applies.

| Data category / current location | Purpose and candidate basis (review required) | Current behavior and relationships | Proposed lifecycle, deletion method, and key risk |
|---|---|---|---|
| User account (`users`: name, email, image, provider-derived identity) | Sign-in, ownership, account support; potentially contract/service delivery or consent for optional fields | Stored until manual database deletion; there is no product deletion route. `accounts`, `sessions`, posts, bookmarks, appreciations, uploads and restrictions reference the user, mostly with cascade. Some event/report user references use `SET NULL`. | Keep while account is active; on verified deletion promptly disable access, remove profile/email/image and account association. Keep only minimal case metadata if a separately approved basis and period exists. Risk: a hard delete triggers mixed cascades and leaves event text/metadata. |
| Google OAuth association and provider tokens (`accounts`) | Authenticate and maintain/reconnect identity; service delivery and provider security | Schema can store provider account ID, access/refresh/ID token, scope, expiry and session state. Cascades on user-row deletion. Code does not show token revocation at Google. | Revoke provider token when possible, then delete local token/association on account deletion; document failures and retry without blocking removal of unnecessary local data. Do not include tokens in user export. Risk: token exposure from database compromise; validate provider scopes and token retention. |
| Authentication sessions (`sessions`, browser cookie) | Maintain sign-in and prevent repeated authentication | Database sessions have 30-day `maxAge`; suspension/ban deletes rows. FK cascades with user. No independent cleanup schedule found. | Revoke immediately at account deletion and after restriction; periodically remove expired sessions, with a short and justified operational retention. Browser cookies expire/clear on sign-out. Never export session tokens. |
| Published posts, external links, author identity, moderation metadata (`community_posts`) | Operate public community feed, prevent abuse, moderate content; service delivery; legal obligations may apply to specific records | Publicly visible until the 30-day expiry query boundary or removal. Expiry does not purge. Author FK cascades on hard user deletion. Soft removal sets status/deleted timestamp. Moderation metadata keeps provider results/flags, not the provider input body in the shown path. | Proposed: public visibility only through the configured 30 days; then keep a short, approved moderation/report window (e.g. 90 days after expiry as a planning option), then erase content/link or irreversibly anonymize if no report/legal hold. Must distinguish expiry from deletion. Account deletion should remove authored content from public immediately and then apply a user-facing, reviewed disposition. |
| Expired posts | No longer public; possible limited abuse/report resolution | Remain in `community_posts`; there is no expired-post hard-delete routine in the inspected code. | Give expired rows a defined disposition distinct from public expiry. Exclude legal holds; purge or anonymize content after an approved interval, then document backup aging. Risk: content remains queryable internally indefinitely if no lifecycle job exists. |
| Drafts (`community_posts`, sessionStorage; optional image in IndexedDB) | Let users prepare content privately | Server draft expires after 30 days; cleanup script can delete draft/revision rows. Browser draft text is sessionStorage; image draft is IndexedDB keyed by owner or anonymous scope. Sign-out behavior is client-side and does not erase the database draft. | Server: purge after 30 days, with a new dry-run-first, idempotent worker and counts-only logs. Browser: clear on explicit “clear draft” and document browser/session lifecycle; offer deletion on account closure. Risk: users may expect logout to remove local/session content, or shared-device state may persist for the browser session. |
| Saved posts (`community_post_bookmarks`) | User’s private shortlist; service delivery | User and post composite key; cascades on user or post deletion. No retention period. | Delete on account closure; remove rows for posts that are deleted under the post lifecycle. Avoid exposing another user’s bookmark state in exports/admin. |
| Appreciations (`community_post_appreciations`) | Interaction/counts; service delivery | User and post composite key; cascades on either deletion. Public output uses counts; row ties an account to a post. | Delete on account closure; aggregate counts should be recalculated or retained only as genuinely non-identifying aggregates if approved. |
| Authenticated reports (`community_post_reports.reporter_user_id`) | Report abuse or policy concerns; safety/legal obligations | Reporter FK is `SET NULL` on user delete; report FK to post is cascade. Status, reason, explanation, severity, priority, assignment and resolution fields persist without a retention rule. | Proposed planning value: retain necessary case data until resolution plus a counsel-approved period (e.g. 365 days as a provisional option), then delete or anonymize reporter linkage and unnecessary explanation. Exclude reporter identity and confidential notes from a requester’s export unless counsel approves disclosure. |
| Anonymous report identifiers (`anonymous_reporter_hash`, cookie) | Duplicate/rate-limit control | Random token is held in an HttpOnly, SameSite=Lax, one-day cookie; server stores daily HMAC hashes and a lock hash is used for concurrency. A stable identifier is not directly stored, but hashes remain pseudonymous/correlatable within their designed windows. Hosting logs are separate/unverified. | Keep only hashes needed for short duplicate/rate-limit window; define and enforce short expiration. Do not collect identity documents or IP in app tables for ordinary anonymous reports. Avoid including hashes in admin exports. |
| Report explanation and report reference | Triage/report receipt | User-supplied explanation max 500 chars; public reference is a random ID. No email is sent by the app. Post deletion cascades report; moderation event relation becomes null. | Store minimum necessary explanation and avoid sensitive free-text; purge/anonymize on the report lifecycle. Reference must not become an unauthenticated status lookup secret unless designed as a high-entropy capability. |
| Account restrictions (`community_account_restrictions`) | Enforce suspension/ban and abuse prevention | One current row/user; active permanent ban has no expiry; suspension has expiry. FK cascades on user deletion. Warning history is in events. | Keep active restriction only while justified and review permanent bans periodically. Do not automatically keep direct identifiers forever to prevent re-registration. A pseudonymous matching token is still personal data and needs a stated basis, narrow access, deletion date/review, and clear transparency. |
| Moderation events, post audit events, warning acknowledgment/revocation | Accountability, safety, appeal/review | Moderation event actor/subject/post/report references use `SET NULL`; post audit events cascade on post deletion and store untyped JSON metadata. Notes/metadata have no automatic redaction or retention. | Provisional planning values from prior work: warning history 365 days; suspension history 365 days after expiry; moderation audit 365 days; active ban record only while restriction remains active; appeal record 180 days after resolution. All require privacy/legal review. Retain only coded decision, actor/subject pseudonym where justified, time, and status transitions; redact free-text before closure. |
| Uploads/attachments (`community_uploads`, `community_post_attachments`, external object storage) | Image attachment pipeline; currently disabled by feature flag | Database tracks owner/object keys and expiry. User FK cascades, but object storage has no relational cascade. Cleanup script tries storage deletion before DB cleanup; image infrastructure is present, but production R2 activation/settings are unverified. | If image service remains disabled, do not create new uploads. On closure/cleanup, delete storage objects first or enqueue idempotent object deletion; record only opaque object IDs in operational logs. Confirm no live objects before asserting deletion. |
| Database backups and provider/application logs | Disaster recovery, operational security | Not represented by app tables. Neon/Vercel retention, regions, log fields, access and deletion behavior are unknown. | Obtain provider-specific retention/region/access evidence. Document backup aging and restore re-scrub steps; live-row deletion cannot instantly remove immutable/provider snapshots. Minimize logs and set expiration; do not put raw content, tokens, report explanations, email or full links in logs. |
| Legacy aggregation records | Legacy platform functionality and historical records | Job/source/sync tables remain in schema and workflows. They are not core community-feed author data, but job descriptions/URLs can contain personal information and imported source data has its own license restrictions. | Confirm aggregation deactivation and separately assess retention/source terms before cleanup. Do not merge legacy job retention with user post expiry. |

## 6. Account deletion impact and anti-abuse decision

### Current schema effects

If a user row were deleted directly today:

- `accounts` and `sessions` cascade, but the code does not show Google token revocation.
- Authored `community_posts` cascade. Their post audit records and reports also cascade through post relationships; moderation events can survive with nullable actor/subject/post/report references set to `NULL`.
- Bookmarks, appreciations, uploads, and the current account restriction cascade.
- Report reporter identity, assigned-admin identity, and moderation event identities can be nulled. Free-text notes/metadata are not automatically scrubbed.
- The behavior is uncontrolled because no account deletion endpoint or transaction/workflow is implemented.

### Recommended deletion behavior

1. Verify the request using the signed-in account plus recent Google re-authentication where feasible. Do not request identity documents by default. For email-only requests, use a controlled manual identity check and avoid disclosing whether an account exists to an unverified sender.
2. Explain the effect before confirmation: posts become unavailable publicly; private interactions are removed; limited records may be retained only when a valid, documented exception applies.
3. Mark deletion in progress, block new sessions/writes, revoke database sessions, remove local OAuth tokens and attempt provider revocation, and delete/anonymize data in an idempotent process. Revoke failure must be logged as a non-secret operational outcome and retried; it must not silently preserve avoidable local tokens.
4. Immediately remove public authored content when deletion is accepted. For normal deletion, prefer deleting the user’s post text/links and attachments instead of retaining a post under an anonymous author without a separate, clear product/legal rationale. Maintain only non-identifying audit facts that are actually needed.
5. Explicitly process reports and moderation history before relying on FK cascades. Preserve an event only where justified, strip direct identity and unneeded notes/metadata, and document why/for how long. Delete private bookmarks, appreciations, drafts and upload records; also clean external objects.
6. Close the request with a minimal resolution event and tell the user what was deleted, what was retained and why, and any backup limitation, subject to legal review.

### Active suspension/ban and new-account abuse

Account deletion currently destroys the restriction row because it is user-owned and cascades. Keeping a direct email or provider ID forever to detect re-registration is not an acceptable default. Options requiring explicit policy and counsel review:

- **Privacy-first:** delete/anonymize the account and restriction identity; accept that a determined person may create a new account. Continue general rate limits and content/report controls.
- **Narrow prevention record:** retain a keyed digest of a specific stable provider identifier only for a defined period tied to the restriction/review window, segregate it from ordinary admin search, restrict access, document a balancing/necessity assessment, explain it in the policy, and delete it on expiry/review. The digest is still potentially personal data; hashing does not make it anonymous.
- **No account deletion bypass guarantee:** do not promise that deletion automatically lifts an active penalty, but also do not block a valid privacy request by retaining a full account indefinitely. Decide case-by-case whether a lawful, necessary minimum record remains.

For permanent bans, “while active” can become indefinite. A permanent ban record therefore needs scheduled necessity review and an explicit maximum/review policy; if a minimal re-registration prevention identifier is not supportable, retain only an anonymized moderation outcome or accept residual circumvention risk. Do not retain reports of alleged wrongdoing as a “fraud list” absent a verified legal basis and procedural safeguards.

## 7. Phase 3A proposal — Account and data management

### User flow

- Add a Privacy section in account controls with “Request a copy,” “Correct account details,” “Request deletion,” and a link to the Privacy Policy. Until a self-service UI exists, label the email channel as a manual request path.
- For account deletion, require a clear consequence summary, a deliberate confirmation, recent Google re-authentication, and confirmation that the user controls the account. Do not require sign-in to send a privacy question; an unauthenticated contact route remains available.
- For access/export, generate an owner-scoped JSON package. Include account profile fields, user posts/drafts, the user’s own saved posts/reactions and relevant account events. Exclude session tokens, OAuth credentials, other users’ data, private report identities, confidential admin notes, and raw anti-abuse hashes. Clearly explain exclusions.
- Provide a privacy request reference and status confirmation through the same verified channel. The reference should be random and not usable as a bearer link to expose personal data.

### Admin flow

Add a restricted “Privacy Requests” area to the existing moderation admin only if scope remains small. Use server authorization on every read/write route, no-store responses, and a least-privilege query that does not load the full user list. Show the minimum: random reference, type, received time, verification state, status, due/review date, and a short resolution summary. Require step-up/re-auth for export/deletion completion; hide OAuth tokens and full report details by default.

Suggested status flow: `received → verifying → in_progress → awaiting_user → completed` or `declined/partially_completed`. Store reason codes for partial/refused requests and an internal note limit. No automatic email should be promised unless an email provider is separately approved; founder can reply manually from the verified contact channel.

### Additive schema plan (not implemented)

One reviewed migration may add:

- `privacy_requests`: UUID, high-entropy random public reference, request type, status, received/verified/closed timestamps, nullable requester user FK (`SET NULL`), verification method/result code, minimal due/review fields, created/updated timestamps. Do not store identity documents, copies of email threads, OAuth tokens, or arbitrary profile snapshots.
- `privacy_request_events`: append-only status/action history, actor FK (`SET NULL`), request FK (`SET NULL` if a request must be purged), timestamp, reason code and bounded note. Avoid duplicating personal information in metadata.
- Optionally a short-lived deletion-work queue if external token/object deletion requires retries. It must be idempotent, contain only the minimum subject reference while active, have explicit expiration, and be erased/anonymized after completion. Confirm the exact need before adding it.
- No persistent export archive by default. Generate on demand, private, short-lived, owner-scoped; add an export job table only if synchronous generation proves impractical.

Use indexes on status/received date and requester ID. Keep request reference non-sequential; never implement public lookup solely by a guessable reference. Define FK behavior in the migration and test deletion/anonymization with real relationship fixtures on development only.

## 8. Phase 3B proposal — Retention and cleanup

### Proposed cleanup design

Use the existing Node/TypeScript and database infrastructure. Build a separate cleanup command/worker; do not couple it to aggregation or moderation. It should:

1. Default to **dry-run** and report counts by data category and age bucket only—no content, emails, IDs, tokens, URLs, hashes or notes.
2. Require an explicit execution flag plus a second environment confirmation and a fail-closed environment guard. Exclude production during development/UAT. Production execution needs a separate approval and reviewed deployment/runbook.
3. Select bounded batches by retention cutoff, status and non-hold condition; lock or use stable cursors; make every operation idempotent. Never delete a parent row until child effects and external object deletion are known.
4. Keep a small operational run record with run ID, category, cutoff, counts, start/end, result and non-sensitive error code. Do not store row values or payloads in logs.
5. For object storage, use a deletion queue with retries/backoff and reconcile orphan objects. Database transactions cannot atomically commit remote storage deletion; design for idempotent retries and report incomplete object cleanup.
6. Alert the operator on failure using existing CI logs/manual checks; no paid notification provider is required. Retain records for retry without copying personal content into diagnostics.
7. Treat backups separately: confirm Neon snapshot/PITR windows. Maintain a restore checklist that re-applies completed deletion/anonymization outcomes after restore without retaining a long-lived identity list unless counsel approves it.

### Expiry versus deletion

Published post expiry is currently a **public visibility rule**: a row can stay in PostgreSQL with status/content/moderation data after `expires_at`. Draft expiry is a 30-day deletion candidate that the current script can hard-delete, but only if someone runs it and storage is configured. Those are distinct behaviors. The cleanup proposal must define when each expired row is actually erased, how reports/legal holds affect it, and when backups age out.

Suggested starting retention options for approval—not commitments:

- Active account and OAuth link: while the account remains active; delete local identifiers/tokens on completed account deletion.
- Sessions: revoke on sign-out/restriction/deletion; purge expired session rows within a short operational window, e.g. 30 days after expiry.
- Drafts: current 30-day expiry, then delete after a short operational grace period (e.g. 7 days) if no open support/legal hold.
- Published posts: public for up to the current 30 days; remove from public immediately when user requests deletion; after expiry retain only for a short moderation/report window (90 days is a planning candidate), then delete content or anonymize.
- Reports and notes: resolution plus 365 days as a provisional planning value; minimize/free-text scrub sooner where feasible.
- Warning history: 365 days as a provisional planning value.
- Suspension history: 365 days after suspension expiry as a provisional planning value.
- Moderation audit history: 365 days as a provisional planning value, subject to recordkeeping/legal hold needs.
- Active bans: review on a defined cycle; keep no direct identity indefinitely by default. Decide whether a limited keyed prevention record is justified and set its own maximum lifetime.
- Privacy request records: 180 days after resolution as a planning candidate; hold only minimal reference/status/reason needed to evidence handling.
- Appeals: 180 days after resolution as a provisional value from earlier Phase 2 planning.
- Backups: provider-configured aging window only, to be verified; do not claim immediate backup erasure.

## 9. Phase 3C proposal — Transparency and third parties

### Processing visible from code

- **Google/Auth.js:** Google provider, identity fields and possible OAuth token columns; database sessions. Actual scope, provider token availability, OAuth app disclosure, deletion/revocation behavior, and Google processing/transfer terms must be verified in Google Cloud Console and production.
- **Neon:** PostgreSQL application store. The development endpoint previously identified as AWS ap-southeast-1 is not evidence of production region, backups, subprocessors, or retention. Confirm production branch/region and backup/PITR settings in Neon Console; do not query production as part of this assessment.
- **OpenAI Moderation:** code sends a bounded text input assembled from post text, optional link label, and link hostname (up to 6,000 characters) to the Moderations endpoint. Provider result flags/outcome are persisted as moderation metadata. Confirm production model, account data controls, retention/abuse-monitoring terms, processing region, and any applicable DPA from the provider account. Do not imply provider data is never retained.
- **Google Web Risk:** optional. If configured, code sends the full submitted URL to `webrisk.googleapis.com` using the `uri` query parameter; this can include path and query-string data. Confirm production enablement, billing/quota, key restrictions, region and retention. Consider stripping or rejecting URLs with credentials or sensitive query parameters before calling the API; do not log the raw request URL or API key.
- **Vercel:** hosting/runtime logs and request metadata are outside the repository. Confirm runtime region, log retention/access, environment scopes, Analytics/Speed Insights settings and error-reporting integrations in the project dashboard.
- **SociaBuzz:** a direct external Support Us link; no WERKS payment callback or integration was found. The user chooses to leave WERKS. Confirm current provider policy, entity, data/payment collection, terms and processing locations before describing them as verified.
- **Application/browser storage:** authentication cookie, sessionStorage draft text, and optional IndexedDB image draft. Explain shared-device/browser behavior and clear-data controls.

### Historical policy revision proposal (superseded)

The current Privacy page in `app/[info]/page.tsx` includes generic technical/device information, voluntary-support transaction language, broad rights (including deletion/export/objection) and generic provider categories. Those statements should be reconciled with verified implementation and should not imply that WERKS currently provides a self-service export/deletion or a managed request queue.

The following proposal is retained as historical assessment evidence. Its recommendation to start from `docs/phase-1-product-alignment-privacy-draft.md` is superseded; that Phase 1 draft is not a current source and is excluded from the release. The current approved pre-launch Privacy Policy draft is the Privacy page in [`app/[info]/page.tsx`](../app/%5Binfo%5D/page.tsx), with unresolved publication items tracked in the [pre-launch checklist](phase-3b-privacy-policy-prelaunch-checklist.md). Keep that policy marked as a pre-launch draft until its legal and production blockers are resolved.

The original assessment proposal below is preserved for historical context:

- controller/operator identity and contact; purposes, actual data categories, source, candidate/legal bases reviewed by counsel, retention and rights/request channel;
- public content visibility, author profile fields rendered, post and draft lifecycles;
- Auth.js/Google account/session/token handling without promising token revocation until implemented;
- specific OpenAI Moderation and conditional Web Risk fields sent and their purposes;
- Neon, Vercel and other processors, verified locations/transfer safeguards and provider terms;
- SociaBuzz as an external destination, clearly stating whether WERKS receives any data;
- how to submit access/correction/deletion/restriction requests, identity checks, how WERKS handles partial refusal/retention exceptions, and no response-time promise until an operational/legal deadline is adopted;
- backup aging and the difference between removal from public view and erasure from active systems/backups;
- no comments/chat/messaging, no analytics or payment processing claims unless verified.

Do not publish the current policy update until production facts and a legal review are complete. The proposed contact is **werks.indonesia@gmail.com**; verify it is actively monitored and assign an owner first.

### Lightweight founder SOP (manual, until workflow exists)

1. Receive request at the published privacy address; assign a random case reference in a restricted log. Do not copy full identity documents or message threads into the database.
2. Acknowledge receipt without promising an unsupported deadline. Avoid confirming account existence to an unverified sender.
3. Classify: access/copy, correction, deletion, restriction/objection, consent withdrawal, or other. Note statutory timing questions for counsel immediately.
4. Verify identity proportionately: preferably recent sign-in to the matching Google account or a reply from the account email plus a minimal challenge. Do not request government ID by default.
5. Map relevant records from a written inventory; export only the requester’s data and screen out other people’s private data, OAuth/session secrets, reporter identities and moderator notes.
6. For deletion, assess open reports, active restriction and legal hold; remove public content first, revoke sessions, remove provider association/tokens and process interaction/report/audit data as the approved retention policy directs. Record a reason code, not unnecessary personal details.
7. Mark the request completed or partially completed; explain the result and retained categories/reasons. Track pending provider-object and backup expiry actions.
8. Restrict the case log to named admins, keep a minimal history, and delete/anonymize the case after its approved retention. Escalate suspected breach or urgent unlawful-content notice through the incident/takedown process, not ordinary queue handling.

This is an interim operational proposal; it does not claim current statutory or legal compliance.

## 10. Security and abuse prevention

- Identity verification must be proportionate and resistant to account takeover. Require recent Google re-authentication before export/deletion; do not rely on a public reference alone.
- Authorize every admin endpoint server-side; add a distinct privacy capability or narrowly defined allowlist rather than making all moderators see/export all account data. Re-authenticate sensitive actions and record actor, case, action and timestamp.
- Use private no-store downloads with short-lived server-side authorization; avoid public object URLs and long-lived export files. Audit downloads without logging the exported data.
- Make deletion/export idempotent and serialize against account writes. Lock the subject account before freezing it and revoke sessions in the same transaction where possible.
- Strip secrets and personal data from logs, provider errors, request metadata and analytics. Redact query strings from full links; provider API keys must never appear in output or URLs written to logs.
- Minimize request free text, set body bounds, protect against CSRF, duplicate requests, enumeration, replay and admin account misuse. Apply rate limits to request intake and export/download.
- Keep reports anonymous without collecting unnecessary identity; treat token hashes as pseudonymous data and expire them deliberately.
- For cleanup, require dry-run default, exact record-count previews, small batches, explicit environment allowlist, legal-hold exclusions, transaction/backup safeguards, and an operator confirmation separate from scheduling.
- Maintain an incident playbook with detection, containment, evidence preservation, regulator/data-subject notification decision and communication ownership. The PDP law includes a written notification requirement within 3×24 hours for a personal-data protection failure; applicability and process must be validated with counsel and current authority procedure.

## 11. Infrastructure and cost

The proposed baseline reuses Next.js routes/components, Auth.js, Drizzle, Neon, and the current host. A few small request/event tables, indexes, and bounded queries should fit existing infrastructure; exact Neon storage/compute impact depends on volume and plan quota. A manual inbox/SOP, on-demand export, and dry-run cleanup command add no new vendor charge. Scheduled cleanup can use an already-available GitHub Actions or Vercel mechanism only after settings and quota are checked; a new paid service is not recommended. Existing Neon backup retention, Vercel log retention, provider API usage/billing, and Cloudflare R2 object deletion are not verified; Web Risk may have provider quota/billing implications if enabled. Human verification and case handling remain the primary operational cost.

## 12. Implementation roadmap and testing/UAT

### Recommended order

1. **Decisions and evidence:** settle deletion policy, legal basis, retention periods, permanent-ban/re-registration treatment, production provider facts, contact ownership, and any legal holds. Update policy draft only after these decisions.
2. **Phase 3A request handling:** add request/event tables and admin queue with least-privilege access; add manual process and request-reference workflow; test authorization and identity verification.
3. **Phase 3A access/export:** create owner-scoped JSON export; verify exclusion of other users’ records, credentials, tokens, private reporter data and admin notes; verify access logging and ephemeral delivery.
4. **Phase 3A deletion:** implement a documented account closure service with transaction boundary, session revocation, provider token revocation attempt, user-content handling, interaction cleanup, audit anonymization, and object cleanup retries. Add migration only after separate explicit approval.
5. **Phase 3B lifecycle:** implement dry-run-first retention jobs for each approved category, legal-hold exclusions, bounded idempotent batches, sanitized run logs, failure/retry behavior, and restore/reconciliation procedure. Do not schedule production execution until a separate approval.
6. **Phase 3C transparency:** verify provider facts, revise the public policy, record version/effective date and acceptance only if counsel/product decides acceptance tracking is needed, and publish after legal review.

### Automated tests

- Export identity scoping and exclusion of secrets/other users’ data.
- Request creation, reference entropy, duplicate handling, status transitions, authorization, CSRF, enumeration resistance and rate limits.
- Deletion transaction and FK consequences for every table; idempotent retry after partial external-token/object failure.
- Active suspension/ban deletion decision branches and the chosen anti-re-registration policy; no automatic privilege or moderation-history reset.
- Public posts disappear immediately on approved deletion; no accidental resurrection by a later query, restoration, sync, or account re-registration.
- Audit history is minimized and retained according to approved policy; no personal text is copied into logs.
- Retention dry-run matches eligible categories/counts and has no writes; execute mode respects cutoff, legal hold, allowlist and batch ceiling.
- Backup restore reconciliation and object deletion retry behavior in isolated development.
- Privacy request UI and exports are keyboard-accessible, responsive, no-store, and understandable on desktop/mobile.

### Manual UAT

Use synthetic non-admin accounts and content on `werks-c3-dev` only. Verify Google re-authentication; submit access/correction/deletion requests; confirm reference/acknowledgment; verify non-admin and anonymous access is denied; review the scoped export; verify no credential, other-user bookmark, reporter identity, or moderator note leaks; delete a test account; confirm sessions stop working, user tokens/records are removed or queued as designed, posts disappear, backup limitation is explained, interactions are cleaned, and history is appropriately anonymized; retry failed object/token operations; test a legal-hold/active-ban case and the approved retention treatment; run cleanup dry-run and compare counts without writes; only then execute a separately approved development cleanup. Repeat responsive/accessibility checks and verify existing reporting/moderation/community flows remain intact.

## 13. Decisions and verification required before implementation

1. Should the first release be a manual privacy-request workflow, with account deletion completed by an admin, or user self-service deletion? Recommendation: manual, verified workflow first; self-service can follow after deletion effects are proven.
2. What happens to authored public posts on account deletion: delete immediately, or anonymize and retain a subset? Recommendation: remove public content immediately and delete content unless a separately approved lawful hold applies.
3. What is the anti-ban-re-registration policy? Choose privacy-first deletion, a narrowly scoped/time-limited keyed prevention record subject to legal review, or accept some circumvention risk. Do not make an indefinite retention promise.
4. Approve or replace each provisional retention value in Section 8, including the proposed 90-day expired-post moderation window and backup/log periods.
5. Confirm whether report/moderation events may be retained after deletion, what fields must be scrubbed, and which legal holds are permitted.
6. Confirm Google OAuth scopes, token retention/revocation, OpenAI retention controls/model, Web Risk production enablement, Neon production region/backups, Vercel logs/analytics/regions, and SociaBuzz terms/processing from the respective owner dashboards. These facts were not checked here.
7. Confirm the privacy inbox is monitored and assign a request owner and backup. Decide internal escalation and counsel contact.
8. Have Indonesian privacy counsel confirm legal bases, request timing and identity checks, cross-border transfer safeguards, PSE registration/UGC obligations, policy wording, and whether any DPO/impact-assessment duties apply.
9. Decide whether policy-version acceptance records are necessary. No consent/acceptance-history table was found; adding one should follow a specific legal/product need, not be assumed.

## 14. Scope boundary

This is assessment and planning only. No application changes, migration files, migrations, data deletion/anonymization, cleanup execution, production access, provider-setting changes, paid services, or deployment occurred. Implementation remains pending your explicit approval of the decisions and plan above.
