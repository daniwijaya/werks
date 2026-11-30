# Phase 3B.1 Infrastructure & Configuration Fact Sheet

Secret-free snapshot of code and owner-reported dashboard checks. This is an operational inventory, not a compliance determination. Provider settings can change; recheck them before launch.

## Hosting and database

| Area | Finding | Evidence / status |
| --- | --- | --- |
| Vercel plan and Function Region | Hobby; `iad1` (Washington, D.C.); one region allowed. Singapore `sin1` is proposed for launch, pending verification against the actual production database connection. | Owner-verified dashboard; no changes made. |
| Vercel Build Logs and Source Protection | Enabled. | Owner-verified dashboard; no changes made. |
| Vercel build-log retention | Actual project retention not verified. | Requires dashboard/provider verification. |
| Vercel runtime logs | Provider documentation lists one-hour retention for Hobby; project-specific behavior not independently verified. | Provider policy; verify current plan/settings. |
| Neon project | WERKS, Free Plan, AWS Singapore (`ap-southeast-1`), PostgreSQL 18; two branches, `production` (default) and `werks-c3-dev`; history retention 6 hours; default compute 0.25–2 CU; object storage 0 kB; no IP restrictions. | Owner-verified Neon Console. Both branches are in the same project. |
| Live database connection | Actual database endpoint used by the live Vercel deployment remains unverified. | Launch check; do not infer it from the Neon project region. |
| Neon recovery | Console reports 6-hour history retention. A no-cost manual recovery procedure should document who can restore/branch, the recovery-point window, validation, and how to avoid overwriting production. | Owner-verified retention; recovery drill/capabilities beyond this remain unverified. |

## Identity and moderation providers

| Area | Finding | Evidence / status |
| --- | --- | --- |
| Google OAuth scopes | Google Auth Platform showed no sensitive or restricted scopes. This is separate from standard OIDC scopes requested by Auth.js at runtime. | Owner-verified Data Access dashboard. |
| OAuth audience and publishing | External; Testing; cap 100; one registered tester (identity omitted); publish button disabled until Branding is complete. | Owner-verified Audience dashboard. |
| OAuth Branding and domains | App name and support/developer contacts are set. Logo, home page, privacy URL, terms URL, and authorized domains are not configured. Verification is not currently required while Testing. | Owner-verified dashboard. Pre-launch configuration required. |
| OAuth redirect URIs | `http://localhost:3003/api/auth/callback/google` registered. Production callback and `www` callback are absent. Confirm the actual production canonical hostname before registering the production URI. | Owner-verified dashboard. |
| Vercel project environment variables | Inspected Project tab lists `DATABASE_URL` for Production only. `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, and `OPENAI_API_KEY` were not listed there. Values were not viewed. Shared variables and effective deployment configuration remain unverified. | Owner-verified; production auth/moderation configuration is a launch blocker to verify. |
| OpenAI Moderation | Used by application moderation code. Dashboard Data Controls: per-call API call logging enabled; organization audit logging disabled; no visible ZDR/Modified Abuse Monitoring. Sharing model feedback, evaluation/fine-tuning data, and API inputs/outputs are all disabled. | Owner-verified dashboard. Confirm effective production project/configuration and endpoint-specific retention before launch. |
| Cloudflare R2 | No R2 variables were listed in the inspected Vercel project variables; image posting remains disabled for MVP. | Not configured in inspected project scope; keep disabled. |
| Google Web Risk | `GOOGLE_WEB_RISK_API_KEY` absent from the inspected Vercel project variables. | Not configured in inspected project scope; keep disabled. |

## Logs, analytics, contributions, and legacy jobs

| Area | Finding | Evidence / status |
| --- | --- | --- |
| Application logging | Code uses sanitized logging helpers; Auth.js callback request logging is excluded in `next.config.ts`. Build Logs and Source Protection are enabled in Vercel. Actual build-log retention remains unknown. | Code inspection plus owner-verified Vercel setting. |
| Analytics and cookies | Not established by the provider checks recorded here; verify code and effective deployment configuration before making public policy claims. | Requires local/configuration review. |
| Voluntary contributions | WERKS links directly to SociaBuzz TRIBE at `https://sociabuzz.com/werks/tribe`; no WERKS payment callback or direct payment processing is present in the inspected code. Owner verified the public page and support form without login. Recipient is “Werks Indonesia”; currency is IDR. | [`app/donate/page.tsx`](../app/donate/page.tsx) plus owner-verified public form. |
| SociaBuzz privacy disclosures | Its public privacy policy says it may collect email, name, phone number, and usage data (including IP/device/browser data), uses cookies/tracking technologies, and may transfer data across jurisdictions. It gives a general retention basis (“as long as necessary”) without a specific period in the reviewed text. | [SociaBuzz Privacy Policy](https://www.sociabuzz.com/i/privacy), reviewed 2026-11-29; page says last updated 2022-03-01. |
| SociaBuzz terms | Terms describe TRIBE as facilitating support transactions between giver and recipient; state a 5% service fee and generally non-refundable support, subject to the terms. Public docs reviewed do not identify which payment processor is selected for WERKS or what exact payer fields the WERKS TRIBE page requests. | [SociaBuzz Terms of Use](https://www.sociabuzz.com/i/terms), reviewed 2026-11-29; page says last updated 2022-03-01. |
| Supporter information visible to WERKS | Form fields include contribution amount, message, name, email, and optional audio media. Anonymous name is available, and supporters may choose to hide their email from Werks Indonesia. Therefore some submitted supporter information may be made available to WERKS; do not state that WERKS receives no supporter information. No data was entered and no transaction occurred. | Owner-verified public form. |
| Support form disclosures | Transaction terms acceptance and minimum-age (18+) confirmation are present; SociaBuzz Terms link is visible. Cloudflare bot protection is present. | Owner-verified public form. |
| Payment processing facts | WERKS does not directly process payments through its own application code, but exact payment processor(s), subsequent checkout fields, payment-data retention, and the active operator/legal entity handling a particular transaction remain unverified. The Privacy Policy should distinguish external payment processing by SociaBuzz/payment providers from supporter information that may be shared with or visible to Werks Indonesia, subject to the supporter’s choices. Do not collect or submit payment data during verification. | Payment methods and checkout remain unverified. |
| WERKS privacy contact UI | Local `/privacy` and `/contact` both consistently display `werks.indonesia@gmail.com` as a mail link and describe manual access, correction, export, and deletion requests, identity verification, and access for suspended/banned users. Local UI verification passed; no email sent. | Owner-verified local UI. Inbox delivery, link behavior, monitoring cadence, operational ownership, and production page availability remain pre-launch checks. |
| Legacy aggregation | GitHub owner verification: **WERKS job aggregation is explicitly “disabled manually”** on `main`. Dashboard showed 16 runs; #11–#16 completed successfully; latest #16 was scheduled Nov 26, 2026 at 15:37 GMT+7. No queued or in-progress runs were visible. Earlier dashboard snapshots showed runs #12 queued and #11 in progress, but those have since completed. | Owner-verified GitHub Actions dashboard; no additional changes made during verification. Aggregation is no longer required by current community-platform direction. Successful historical workflow runs do not prove that database records were changed. |

## Minimum viable launch checks still open

1. Verify the effective Vercel production environment and canonical host/callback without revealing variable values.
2. Complete Google OAuth Branding and authorized domains; register the verified production redirect URI; determine whether OAuth Testing restrictions are acceptable for launch.
3. Verify production database endpoint and recovery procedure; assess whether Vercel and Neon regions are appropriately aligned.
4. Confirm effective OpenAI Moderation project settings and applicable endpoint retention.
5. Verify Sociabuzz's payment methods/processors and subsequent checkout requirements without initiating a contribution; reconcile the Privacy Policy wording with supporter information potentially visible to WERKS.
6. Verify analytics/cookie behavior and ensure aggregation workflow consistency on release branches; do not infer database writes from workflow success alone.
7. Establish build/runtime log retention facts and an operator procedure for access and incident review.

## SociaBuzz public-page verification — completed scope and remaining check

The owner inspected the public form without signing in, entering personal/payment information, or submitting a transaction. Recipient, fields, anonymous-name option, email-visibility choice, IDR currency, age/terms acknowledgements, and visible Terms link are recorded above. Payment methods and later checkout requirements remain unverified. If these must be checked, stop before entering any personal/payment data or submitting a contribution.

## Privacy contact email — local verification passed

Owner verified that local `/privacy` and `/contact` consistently show `werks.indonesia@gmail.com`, explain the manual privacy request channel and identity verification, and say sign-in is not required (including for suspended/banned users). No code change was made and no email was sent. Email inbox deliverability, actual `mailto:` handling, monitoring cadence, operational ownership, and production page availability remain launch checks.

## Legacy GitHub Actions — audit complete for main-branch scope

The only workflow file found locally is `.github/workflows/aggregation-sync.yml`. In the working tree it has `on: {}`. This is an uncommitted local change; committed `HEAD` still has `workflow_dispatch` and cron `23 */6 * * *`, invoking legacy Greenhouse, Jobicy, Remote OK, and career-page sync scripts and passing `DATABASE_URL` from GitHub Actions secrets. The owner later verified that GitHub marks this workflow **disabled manually** on `main`; the dashboard then showed 16 total runs, #11–#16 completed successfully, latest #16 scheduled Nov 26, 2026 at 15:37 GMT+7, and no active runs. The difference between local uncommitted content and hosted main is recorded. Run success alone is not evidence of database changes. Release-branch consistency is still a pre-launch check. No workflow was triggered or edited during this audit.

## Phase 3B.1 closure

**Phase 3B.1 Infrastructure & Configuration Verification is closed for the audited scope.** Provider checks were performed from local source and owner-reported dashboards without inspecting secret values or changing settings. Sociabuzz public form fields and privacy choices, local privacy-contact UI, Vercel log/source protection, and the manually disabled main-branch aggregation workflow are recorded above. No production database access, deployment, workflow dispatch, payment, or transaction occurred.

The closure is scoped to checks actually evidenced here. It does not establish production deployment values, inbox delivery/ownership, actual payment processor or checkout behavior, build-log retention, release-branch workflow consistency, or database effects from historic aggregation runs.
