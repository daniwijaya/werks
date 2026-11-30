# WERKS Community Feed — Phase C4 Report

**Date:** 2026-11-25\
**Branch:** `feature/community-feed`\
**Local URL:** `http://localhost:3003`\
**Database:** Neon development endpoint for `werks-c3-dev`; C4 migration `0010` is prepared but not applied.

## Implementation summary

- The existing composer now submits text, optional external job links, and optional category tags to authenticated server routes. User-provided moderation/status fields are rejected by input validation.
- New submissions are first written as private `pending_moderation` records. The server publishes a record only after the rule checks, OpenAI moderation, and any configured URL reputation check return clean results. The public feed still selects only `published` + `approved` rows and excludes removed, deleted, and expired posts.
- Revision-required and rejected results remain private and return contributor-facing guidance. Provider timeouts, rate limits, missing credentials, or malformed responses leave the post pending. A pending item can be retried at most three times. Content changes to a published post immediately take the previous version out of the public feed while re-moderation runs.
- Same-author duplicate matching uses normalized text and URL fingerprints over a 90-day window. PostgreSQL advisory locks serialize account submissions. Defaults are five new submissions per 24 hours, three per 10 minutes, and six edit/retry requests per 10 minutes; the post limits are configurable through environment variables.
- Owners can edit and remove their own published posts. Edits are re-moderated, and removals are soft-deleted so they disappear from the public feed. A separate emergency removal route accepts only user IDs listed in `COMMUNITY_ADMIN_USER_IDS` and records an audit event. The feed's report link opens a WERKS support email; there is no routine moderation dashboard or in-app report queue.
- Development fixtures now require `COMMUNITY_USE_FIXTURES=true`. Normal development and production requests load real published records from Neon; database errors do not fall back to fixtures.
- Text, link, and category posts can be published after checks pass. Image publication is disabled. Images remain local unless the existing private draft upload path has R2 configuration; the publication route will not attach or expose images before image moderation exists.
- Privacy copy now explains public display name/avatar, automated text moderation, optional URL checks, third-party links, and the fact that WERKS does not verify employers or job legitimacy.

## Moderation and link safety

The rule checks cover empty/unclear opportunities, Indonesian and English creative-role/job terms, obvious unrelated ads, explicit requests for applicant fees/deposits, and requests for passwords/OTPs/banking credentials. Clear safety warnings such as “never pay a fee” are exempted from the fee-request rule. These heuristics are deliberately limited; they cannot determine whether an employer or vacancy is authentic.

The server adapter calls `omni-moderation-latest` with post text and limited link context, has an 8-second timeout, and stores only the provider/model, flagged category names, outcome, policy version, retry count, and timestamps. It does not persist raw provider responses or expose thresholds. The official OpenAI moderation guide says the endpoint supports text and images and is free to use; its supported safety categories do not include job relevance or recruitment scam verification ([OpenAI Moderation guide](https://developers.openai.com/api/docs/guides/moderation)).

URLs are parsed server-side, limited to HTTP(S), and rejected when they contain credentials, local/private-style hosts, or unsafe schemes. Common shorteners and unusual host formats require a direct link. The application never fetches submitted job websites, so this path does not perform previews or arbitrary server-side requests. When `GOOGLE_WEB_RISK_API_KEY` is configured, Web Risk Lookup becomes mandatory for URL posts; threats are rejected and an unavailable configured service holds the post pending. No Web Risk key is currently configured. Google's current Lookup pricing includes up to 100,000 `uris.search` calls/month at no charge, then $0.50 per 1,000 calls; Google Cloud setup and billing configuration are still required ([Web Risk pricing](https://cloud.google.com/web-risk/pricing), [Lookup API](https://docs.cloud.google.com/web-risk/docs/lookup-api)).

## Database changes

Migration `drizzle/0010_community_c4_moderation.sql` is additive. It adds moderation fingerprint/metadata/attempt/timestamp fields and `community_post_audit_events`, with supporting indexes. It contains no `DROP` statements or changes to job/source tables. `drizzle-kit check` passes.

The confirmed development database currently contains migrations `0000`–`0009` (10 migration rows). **Migration `0010` has not been applied.** The new create/edit/admin routes reference its columns/table and cannot work against Neon until it is applied. No C4 records were written. The migration must be reviewed and explicitly approved before running `npm run db:migrate` against the development branch. Do not apply it to production.

## Configuration

Added blank server-only entries to `.env.example`:

- `OPENAI_API_KEY` — required for automatic safety approval; absent from the current `.env.local`.
- `GOOGLE_WEB_RISK_API_KEY` — optional URL-reputation service; absent. If configured, service failure keeps linked posts private.
- `COMMUNITY_ADMIN_USER_IDS` — comma-separated Auth.js user IDs permitted to use emergency removal; absent. It is not an email list.
- `COMMUNITY_MAX_POSTS_PER_DAY=5`
- `COMMUNITY_MAX_POSTS_PER_10_MINUTES=3`
- `COMMUNITY_USE_FIXTURES=false`

No keys or credentials were added to the repository. No R2 credentials were found/configured, and image publication remains off. Since `OPENAI_API_KEY` is absent, ordinary new submissions will currently remain private/pending after migration until the owner adds a key and restarts the local app.

## Tests and validation

- Community suite: **26 passed, 0 failed**. Includes mocked OpenAI/Web Risk responses, Indonesian/English rule checks, scam/credential cases, unsafe links, duplicate normalization, rate limits, fail-closed provider behavior, server-side ownership/publication checks, and public feed privacy.
- Aggregation suite: **61 passed, 0 failed**.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npx drizzle-kit check`: passed.
- `npm run build`: passed.
- `npm audit`: completed with **4 moderate development-dependency advisories** in the nested `esbuild@0.18.20` brought by `@esbuild-kit` under Drizzle Kit. npm proposed a forced Drizzle Kit downgrade to `0.18.1`; no breaking dependency downgrade was applied.
- Provider integration: mocked only. No OpenAI or Web Risk request was made; no post was submitted or published. The owner reported successful Google Sign-in, but this phase did not independently retest OAuth, sign-out, session persistence, or draft restoration.
- Production Neon, Vercel environment values, source activation, GitHub, and deployments were not changed.

## Cost and operational estimate

- **OpenAI Moderation:** current official documentation lists the moderation endpoint as free. It still requires an API account/key, and it does not confirm job validity, relevance, or scam status.
- **Google Web Risk:** Lookup is free for the first 100,000 URL lookups per month, then $0.50 per 1,000 calls at the documented tier. It is optional and not enabled.
- **Cloudflare R2:** not enabled. Current Standard storage allowance is 10 GB-month, 1 million Class A operations, 10 million Class B operations monthly, with free egress; beyond that, published prices are $0.015/GB-month, $4.50/million Class A, and $0.36/million Class B ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)). Image storage and moderation remain disabled, so this implementation adds no R2 cost.
- **Neon/hosting:** existing services are reused; exact incremental cost depends on the owner's current plan and usage. No new paid service was activated.

## Remaining requirements before local end-to-end publication

1. Review and approve additive migration `0010`, then apply it only to `werks-c3-dev` with `npm run db:migrate`.
2. Add `OPENAI_API_KEY` to `.env.local` and restart `npm run dev -- --port 3003`. Without this key, publication correctly stays pending.
3. Optionally set up Google Web Risk and add `GOOGLE_WEB_RISK_API_KEY` only if its Cloud project/billing configuration is approved. It is not required for current syntax/heuristic link checks.
4. After the migration and OpenAI key are configured, test a text-only creative opportunity, an external-link opportunity, an unrelated post, a fee/credential request, a failed moderation response, editing, and removal on the development branch. Confirm only the clean approved post appears publicly.
5. Set `COMMUNITY_ADMIN_USER_IDS` to the trusted owner's Auth.js `users.id` before relying on the emergency removal endpoint. Keep the database as the audited fallback for exceptional takedowns until this is configured.
6. Review the privacy wording and support/takedown process before public launch. Current rules are heuristics and must not be represented as employer verification.
7. Investigate the four moderate `esbuild` development dependency advisories. Do not apply npm's suggested breaking downgrade without testing a supported upgrade/override path.

## Known limitations

- Rate limits are per account and advisory-lock protected. There is no independent IP limit because no verified trusted-proxy IP integration is configured.
- No background worker retries pending moderation; a contributor can retry a pending submission up to the configured bound.
- Rule-based relevance and scam detection can produce false positives/negatives. OpenAI moderation only handles its documented safety categories.
- URL reputation is not checked unless the optional Web Risk key is configured. URL syntax validation does not establish that a URL is safe or still active.
- Image posts cannot be published; the private upload implementation has no configured R2 credentials and images are not included in text-only moderation.
- Post reporting is support-email based; appreciation, bookmark, share tracking, and an in-app report workflow remain outside C4.
- Migration `0010` remains approval-blocked and has not been applied to any Neon database.
