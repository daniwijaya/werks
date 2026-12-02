# WERKS — Phase C5.1: Security Remediation & Integration Validation

**Date:** November 25, 2026\
**Branch:** `feature/community-feed`\
**Environment:** Neon development branch `werks-c3-dev`; local application on `http://localhost:3003`\
**Production, Vercel, deployment, push, source activation, and R2:** untouched

> **Current-source clarification (2026-12-02):** The report retry endpoint exercised in this historical development test has since been retired. The current endpoint returns `409` without provider calls. The test below records behavior at the time and is not evidence that report retries remain available. Current report submission accepts anonymous and signed-in visitors; the historical `401` checks below do not verify the current anonymous flow. Separately, post publication checks fail closed: an unavailable required provider leaves the candidate post private as `pending_moderation`. There is an administrator report queue, but no administrator queue for all pending publication checks.

## 1. Credential exposure and remediation

- **Root cause:** a prior terminal search used `rg` against `.env.local`. `rg` prints the matching line by default, including the assigned value. This was a shell diagnostic mistake; no application logger printed the OpenAI key.
- The replacement `OPENAI_API_KEY` was present locally and was validated with one minimal request to `POST /v1/moderations`. The provider returned HTTP 200, a valid `omni-moderation-latest` result, and `flagged: false`. Neither the key nor request authorization header was printed or saved.
- `.env.local` is ignored by `.gitignore` (`.env*`) and is not tracked by Git.
- Credential checks covered tracked and untracked project files, generated build artifacts, diffs, available log files, and reachable Git history. No current environment credential values, common provider-key patterns, or credential-like tokens were found there. Git history and the working tree had no matches. The earlier terminal output itself cannot be recalled or changed; the old key has been revoked.
- Project error handling has been hardened: CLI scripts now log only a validated error class/code, never an exception message or stack that could contain a URL or credential. `safeErrorSummary` has a regression test proving messages containing a PostgreSQL URL or key-like string are omitted. Moderation provider errors already return status codes rather than response bodies; community API handlers return generic client errors.
- Database and Google credentials are read from server-side environment variables. No source directly serializes `process.env`; storage credentials are only used by the server-side storage adapter. R2 and Web Risk remain unconfigured.

## 2. Development migration

Before migration, the Git branch was `feature/community-feed`. Read-only checks showed that pooled `DATABASE_URL` and direct `DIRECT_URL` resolve to the same Neon project, database `neondb`, branch ID, and endpoint ID previously verified for `werks-c3-dev`. Both connections succeeded after allowing network DNS from the execution environment.

The project/branch/endpoint identifiers matched on both connections. The migration ledger had 11 records; all hashes matched local migrations `0000`–`0010`, and `0011_community_c5_interactions.sql` was the only pending migration. The SQL was reviewed: it adds one enum, three community-only tables, foreign keys and indexes. It contains no destructive statements and does not alter job or source tables.

`npm run db:migrate` completed successfully against the development endpoint. Post-migration verification found 12 migration records, all 12 local hashes applied, and the expected tables:

- `community_post_appreciations`
- `community_post_bookmarks`
- `community_post_reports`

The expected primary key, uniqueness, and lookup indexes were present. No production migration was run.

## 3. Real interaction and report integration

`scripts/validate-community-c51.mjs` used the verified development-branch guard and temporary Auth.js database sessions. It created clearly tagged test users/posts, called the local HTTP routes, then deleted the test users; foreign-key cascades removed their sessions, posts, interactions, reports, and audit rows. A final read-only check found **zero** `c51-` test users, tagged test posts, or test reports.

All 24 checks passed:

- Anonymous appreciation and report requests were rejected (401).
- Authenticated post submission was moderated by the real OpenAI endpoint and published (`approved`).
- Appreciation count changed 0 → 1 → 0; repeated enable did not duplicate the relationship; the stored relationship remained after a new request/session.
- Bookmarking and removal worked; Saved Posts were private to the owner and persisted across sessions. An expired post was omitted from Saved Posts and its permalink returned 404.
- A public permalink returned 200 without authentication. A removed post returned 404.
- A report was reassessed and retained as `insufficient_evidence`; a matching active fingerprint was recorded as a signal without removal. Duplicate report returned 409 and a temporary test limit of two reports returned 429 on the next distinct report.
- A rule-confirmed request for a bank password and application fee resulted in `confirmed_violation` and the post became unavailable.
- A non-admin could not remove a post. A temporary test-only allowlisted admin could remove and restore it; removal created an audit event, and restoration reran moderation.
- A different user could not edit or delete the post; owner edit reran moderation and owner deletion succeeded.

The default report limit remains five per account per 24 hours. The temporary server used two only to exercise the configurable rate-limit path; that override was removed before leaving port 3003 running.

### Provider outage and retry

**Historical UAT evidence; workflow retired.** The steps and outcomes below describe the report-retry implementation that existed during this test. They must not be used as a current recovery procedure. Current source disables automated report retries. The result also does not establish that an administrator can inspect every post left pending by unavailable publication checks.

`scripts/validate-c51-retry.mjs` tested the outage route using a separate temporary local server on port 3004 with a deliberately invalid **test-only** key. It did not use or expose the replacement key on that server. The report entered `retry_pending`; retry while the provider remained unavailable returned `service_unavailable`; the third attempt through the normal server and valid replacement key completed as `insufficient_evidence`. The database recorded three attempts. The test users, post, report, and session were removed afterward. Port 3004 was stopped.

The separate minimal key check and the route integration used the existing free Moderation endpoint. No paid service was enabled. Google Web Risk is not configured, so link format validation still does not provide reputation verification.

## 4. Authentication and administration

Route integration used temporary Auth.js database sessions created solely for test users. It verified server-side session identity handling, but did **not** perform Google OAuth in a browser. Sign-in, sign-out, cookie persistence through a real OAuth redirect, native `navigator.share`, clipboard permissions, and responsive visual behavior still need a browser check by the project owner.

The owner’s `COMMUNITY_ADMIN_USER_IDS` value was not added. The integration server temporarily allowlisted only a synthetic test account, then was restarted without that override. To configure the real owner locally:

1. On the `werks-c3-dev` Neon SQL Editor, run privately:

   ```sql
   SELECT id FROM users WHERE lower(email) = lower('<the Google account email>');
   ```

2. Add the returned internal `id`—not the email—to `.env.local`:

   ```env
   COMMUNITY_ADMIN_USER_IDS=<internal-user-id>
   ```

3. Restart the local Next.js process. Do not send the ID or email to chat. Authorization stays server-side; client-supplied IDs and public email addresses are not used as admin checks.

The app is currently running at `http://localhost:3003` with `AUTH_URL=http://localhost:3003` supplied only to the local process; the final homepage health check returned HTTP 200. There is no persisted admin allowlist.

## 5. Regression checks and limitations

| Check | Result |
|---|---|
| Community tests | **33 passed** |
| Aggregation tests | **61 passed** |
| TypeScript typecheck | Passed |
| ESLint | Passed |
| Drizzle migration check | Passed |
| Production build | Passed |
| `git diff --check` | Passed |
| Development DB test-data cleanup | Passed; zero test records remain |
| OpenAI Moderation key check | Passed; HTTP 200, valid clean result |
| `npm audit --audit-level=moderate` | 4 moderate findings; 0 high/critical |

The audit findings are in the development-only `drizzle-kit` → `@esbuild-kit` → `esbuild <=0.24.2` dependency chain. npm offers a forced breaking downgrade of Drizzle Kit to `0.18.1`; no forced change was made.

Automated post/API checks and a production build passed. Manual browser/device visual checks were not performed. Google OAuth sign-in/out and actual browser saved-post interactions require the owner to sign in through the browser. No live Google Web Risk check occurred because that integration is not configured. Existing aggregation tests passed; no source status or job record was modified.

## 6. Browser smoke test for the owner

1. Open `http://localhost:3003` and sign in with Google.
2. Create one clearly labeled test post, e.g. `[WERKS C5.1 BROWSER TEST]`, and confirm it is published after moderation.
3. Appreciate/unappreciate and bookmark/unbookmark it; refresh and confirm the count and saved state persist.
4. Open **Saved Posts**, then sign out/in and confirm the bookmark remains private to that account.
5. Open the post’s share link in a private window; test Copy Link and native share on a device that supports it.
6. Submit a report on the test post and confirm the confirmation copy. Do not use a real contributor’s post for destructive admin tests.
7. Afterward remove the browser-created test post from the signed-in account. The automated integration records were already cleaned up.

## 7. Phase C6 readiness

The database and server-side C5 interaction paths are ready for owner-led browser verification on development. **Production beta readiness remains conditional** on Google OAuth browser verification, owner admin allowlist setup, responsive/device review, a decision on whether Web Risk is needed before launch, and review of the moderate dev-tooling audit findings. R2 remains disabled; image publication remains unavailable. No push or deployment was performed.
