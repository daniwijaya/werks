# WERKS — Phase C3.1 Integration Setup & Security Validation

**Date:** November 25, 2026\
**Branch:** `feature/community-feed`\
**Scope:** C3 integration readiness; no production services or data changed.

## 1. Summary and readiness

The C3 Auth.js, Drizzle, and private R2 code compiles and the local test suites pass. This is **not yet a real integration**: no Neon migration was run, no Google OAuth login was completed, and no R2 account, bucket, or upload was configured. Those steps need owner-managed accounts and a positively identified nonproduction Neon branch.

The repository was already on `feature/community-feed`; it contains uncommitted C2/C3 files and edits. They were preserved. Production Neon, Google Cloud, Cloudflare, Vercel settings, push, and deployment were not touched.

## 2. Neon development database setup

### Create an isolated branch

1. Sign in to Neon and open the **WERKS** project.
2. Open **Branches** and select **Create branch**. Name it `werks-c3-dev` and select the intended parent. A branch based on production may inherit a point-in-time copy of its data, so do not treat it as empty; check its tables and data before using it for test posts.
3. Select the new branch and confirm its name and branch ID in the dashboard. Keep the production branch page separate while copying connection details.
4. Select **Connect** on the `werks-c3-dev` branch. Choose database `neondb` and the application role. Copy the **pooled** URL for runtime as `DATABASE_URL`. Turn connection pooling off and copy the **direct** URL as `DIRECT_URL` for Drizzle migrations.
5. Confirm both URLs name the newly created branch's endpoint. The hostname should have the same endpoint identifier for the development branch; it must not be the production endpoint. Do not put credentials in chat, screenshots, logs, source control, or the report.

### Configure local environment and confirm target

1. In the project folder, open the existing `.env.local` without printing it to the terminal. Preserve other values and replace only `DATABASE_URL` and `DIRECT_URL` with the two URLs copied from `werks-c3-dev`.
2. Ensure `.env.local` remains ignored by Git (`.gitignore` ignores `.env*`, except `.env.example`). Do not change Vercel or production secrets for this local phase.
3. Before migrating, open the Neon SQL Editor while explicitly on `werks-c3-dev` and run:

   ```sql
   SELECT current_database() AS database_name,
          current_user AS database_role,
          current_schema() AS schema_name,
          inet_server_addr() AS server_address;
   ```

   Confirm the database is `neondb` and the Neon dashboard still identifies the selected branch as `werks-c3-dev`. SQL identity alone does not prove which Neon branch is selected; verify the branch endpoint in the dashboard too.
4. Inspect applied Drizzle migrations:

   ```sql
   SELECT id, hash, created_at
   FROM drizzle.__drizzle_migrations
   ORDER BY created_at;
   ```

   Compare these entries with `drizzle/meta/_journal.json` and the local migration files. This repository has migrations `0000` through `0009`; migrations `0008_large_madame_masque` and `0009_new_kabuki` add Auth.js and community tables. If the migration table is absent, hashes/timestamps do not match the expected history, or older migrations are pending, stop and reconcile the dev branch before running the command.

### Apply and verify migrations

Only after the selected branch, pooled/direct endpoint pair, database name, and existing migration history have been positively confirmed as nonproduction:

```bash
cd "/Users/admin/Documents/Werk!"
npm run db:migrate
```

`drizzle.config.ts` loads `.env.local` and chooses `DIRECT_URL` first. `db:client.ts` uses `DATABASE_URL` for application connections. The migration runner applies **all pending** migrations, not a single named file; proceed only if `0008` and `0009` are the expected pending entries and any earlier entries are already present and consistent.

Verify the required tables in the same Neon branch:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'users', 'accounts', 'sessions',
    'community_posts', 'community_post_attachments', 'community_uploads'
  )
ORDER BY table_name;
```

Expected result: six rows. Also rerun the Drizzle migration-history query and check that two entries for `0008` and `0009` were recorded. Do not use `db:seed` for C3 integration; it is unrelated to these tables.

**Execution status:** not run. No nonproduction Neon branch was positively identified from this workspace. `.env.local` was not printed or changed, and no database query or migration was run.

## 3. Google OAuth setup

The implementation uses Auth.js v5 with the Google provider and database sessions. The callback path is `/api/auth/callback/google`. This server-side OAuth flow does not need Google JavaScript origins; add one only if Google asks for it for a separate browser-side integration.

1. In Google Cloud Console, create or select a project for WERKS.
2. Open **Google Auth Platform** and configure **Branding** with the application name, support email, and owner contact information.
3. Set the audience to **External** for public sign-in. While the app is in Testing, add the owner’s Google account under **Test users**. Google’s current guidance limits testing access to the listed users in that mode; see the official app-state overview.
4. Open **Clients**, create an OAuth client of type **Web application**, and give it a local-development name.
5. Add the exact local redirect URI below. Do not add production until a separate production rollout is authorized:

   ```text
   http://localhost:3000/api/auth/callback/google
   ```

   If Next.js actually starts on port `3001`, set `AUTH_URL=http://localhost:3001` and register `http://localhost:3001/api/auth/callback/google` instead. The scheme, host, port, and path must match exactly.
6. Put the OAuth client values in local `.env.local` only. Generate a separate random Auth.js secret locally with `openssl rand -base64 32`; do not send it to anyone or commit it:

   ```dotenv
   AUTH_GOOGLE_ID=your-local-web-client-id
   AUTH_GOOGLE_SECRET=your-local-web-client-secret
   AUTH_SECRET=your-random-local-secret
   AUTH_URL=http://localhost:3000
   ```

   Keep the previously configured nonproduction `DATABASE_URL` and `DIRECT_URL` in the same file. None of these variables should use a `NEXT_PUBLIC_` prefix.
7. Start the app on the matching port and verify, using the development Neon branch: anonymous access; first sign-in/user row; returning sign-in; session row persistence; sign-out/session removal; public author name/avatar without email in the browser session; and restoration of the guest composer text/link/category/image after OAuth.

**Execution status:** not run. No Google client ID/secret was configured and no real login was attempted; OAuth functionality is therefore not claimed as verified.

## 4. Cloudflare R2 setup

The storage adapter uses S3-compatible R2 API credentials scoped to one bucket. It creates a short-lived signed **POST** upload, then the server reads and verifies the image, re-encodes it to WebP, and keeps both originals and processed files private. There is no public bucket or public image-serving route.

1. In Cloudflare Dashboard, open **Storage & databases → R2 → Overview** and create a dedicated bucket, for example `werks-community-dev`. Leave public access disabled and do not connect `r2.dev` or a public custom domain.
2. The application requires read, write, and delete object actions for upload verification, normalization, and cleanup. Create an R2 token with **Object Read & Write**, scoped to this single development bucket. Keep its Access Key ID and Secret Access Key only in the local secret store / `.env.local`.
3. Current Cloudflare instructions say an R2 purchase/activation is required before generating R2 API tokens. The published Standard tier includes monthly free allowances (10 GB-month storage, 1 million Class A and 10 million Class B requests, free egress), with charges above those allowances. Since account billing/activation would be an external paid-service decision, do not activate it until the owner approves. See current [R2 token instructions](https://developers.cloudflare.com/r2/api/tokens/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/).
4. If R2 is approved and activated, configure only the local origins actually used. The browser uploads a `FormData` POST to the presigned R2 URL, so a narrowly scoped policy for localhost can be:

   ```json
   [
     {
       "AllowedOrigins": ["http://localhost:3000"],
       "AllowedMethods": ["POST"],
       "AllowedHeaders": ["Content-Type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   Add `http://localhost:3001` only if that is the actual local origin. Do not use `*`. Add a production origin only in an approved production setup. Cloudflare confirms that browser-based presigned requests need a matching CORS origin and method; no public bucket is needed.
5. Configure local server-only variables:

   ```dotenv
   R2_ACCOUNT_ID=your-account-id
   R2_ACCESS_KEY_ID=your-bucket-scoped-access-key-id
   R2_SECRET_ACCESS_KEY=your-bucket-scoped-secret
   R2_BUCKET_NAME=werks-community-dev
   ```

6. With only test content and the dev database, check valid upload, invalid MIME/file data, over-5-MB rejection, dimension limits, WebP re-encoding/metadata removal, ownership checks, rejection of another user’s upload ID, and absence of any public image access. The cleanup wording in this historical UAT plan is superseded: `npm run community:cleanup-drafts` is retired and unsupported, and its script is excluded from the release allowlists. Do not execute it. The current supported database retention procedure is documented in [the retention policy](phase-3b-retention-policy.md) and [Operations Handbook](werks-operations-handbook.md); it does not remove external storage objects. No R2 cleanup procedure is authorized by this report.

**Execution status:** not run. R2 has not been purchased/activated; no bucket, token, CORS rule, upload, or cleanup run was created.

## 5. Environment variables

| Variable | Required for | Status |
| --- | --- | --- |
| `DATABASE_URL` | Neon pooled application runtime | Needs nonproduction branch URL |
| `DIRECT_URL` | Drizzle migration connection; selected first by `drizzle.config.ts` | Needs direct URL for same nonproduction branch |
| `AUTH_SECRET` | Auth.js session encryption/signing | Generate locally; not configured here |
| `AUTH_GOOGLE_ID` | Google OAuth Web client ID | Create locally in Google Cloud |
| `AUTH_GOOGLE_SECRET` | Google OAuth client secret | Create locally in Google Cloud |
| `AUTH_URL` | Auth.js base URL | Local origin/port, e.g. `http://localhost:3000` |
| `R2_ACCOUNT_ID` | R2 endpoint | Optional; requires approved R2 setup |
| `R2_ACCESS_KEY_ID` | R2 server-side S3 authentication | Optional; bucket-scoped |
| `R2_SECRET_ACCESS_KEY` | R2 server-side S3 authentication | Optional; bucket-scoped |
| `R2_BUCKET_NAME` | Private development bucket | Optional; requires approved R2 setup |

Do not paste values into issues/chat or print `.env.local`. `.env.example` contains placeholders only and remains safe to commit.

## 6. Dependency security assessment

### Changes made

- Updated `next` and `eslint-config-next` from `15.5.28` to the compatible `15.5.29` patch line.
- Added a scoped npm override so Next 15 resolves `postcss@8.5.23`, above the audited vulnerable range (`<=8.5.22`). This closes the high-severity PostCSS path without a major Next.js upgrade.
- Ran non-forced `npm audit fix`: it updated `@typescript-eslint/*` from `8.72.1` to `8.74.0` and `minimatch` from `10.2.6` to `11.0.9`, resolving that lint-tool advisory.
- No forced fix or major package upgrade was used.

### Remaining findings after updates

The live registry audit now reports **4 moderate package findings, 0 high, 0 critical**. These four findings are one advisory propagated through four package nodes; all are on the development database-tooling path:

| Package/path | Installed version | Severity and advisory | Dependency scope / reachability | Remediation and risk |
| --- | --- | --- | --- | --- |
| `drizzle-kit` → `@esbuild-kit/esm-loader` | `drizzle-kit 0.31.11`; loader `2.6.5` | Moderate, via vulnerable esbuild | `drizzle-kit` is a devDependency. Used by `db:migrate`, `db:generate`, and migration checks; not part of the public request runtime. | npm offers `drizzle-kit@0.18.1` only via `--force`, which is a major downgrade and may break current Drizzle config/migrations. Not applied. Upgrade/replace tooling should be separately evaluated and regression-tested. |
| `@esbuild-kit/core-utils` | `3.3.2` | Moderate, same advisory | Transitive dev-only dependency of Drizzle Kit. | Same tooling change; no safe npm semver fix is available in the current dependency graph. |
| Nested `esbuild` under core-utils | `0.18.20` | Moderate, [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) | Dev-only. The advisory affects the esbuild development server; WERKS does not call esbuild's serve API itself, but the package is reachable when the tooling dependency is installed/run. | Requires replacing/upgrading the outdated Drizzle Kit dependency graph; forced downgrade is unsafe. The other installed esbuild copies (`0.25.12`, `0.28.2`) are outside the advisory range. |
| `@esbuild-kit/esm-loader` | `2.6.5` | Moderate, inherited from core-utils/esbuild | Dev-only transitive path under Drizzle Kit. | Same as above. |

Earlier in the audit, npm also reported `minimatch`, `@typescript-eslint/*`, Next.js, and PostCSS findings. The compatible updates above removed the minimatch/lint findings and the Next/PostCSS findings. The audit does not indicate a remaining high-severity package.

The direct registry audit was run after changes. `npm audit fix` exits nonzero while reporting the remaining four moderate findings because npm refuses to apply the breaking downgrade; this is not a test failure. Do not run `npm audit fix --force`.

### Deferred development-tooling technical debt (reviewed 30 November 2026)

The four npm findings are one moderate advisory propagated through the development-only Drizzle Kit dependency chain, ending in nested `esbuild@0.18.20`. The advisory concerns the esbuild development server and requires a reachable vulnerable server plus a user visiting attacker-controlled web content. WERKS does not call esbuild's `serve` API, and the affected packages are not in the production dependency set; this review found no production request-runtime exposure. The remaining risk is to a developer who runs affected tooling/server components in an environment where an untrusted site can reach the server.

Until a compatible toolchain remediation is separately approved, keep development servers bound to loopback and do not expose them to untrusted networks; avoid browsing untrusted sites while a development server is reachable. Do not apply npm's suggested breaking Drizzle Kit downgrade. Track a compatible Drizzle Kit/esbuild upgrade or replacement as deferred technical debt, then rerun migration consistency, typecheck, tests, and build checks. These safeguards reduce development exposure; they do not remove the advisory.

## 7. Integration test status

| Check | Result |
| --- | --- |
| Actual Neon migration `0008`/`0009` and schema query | Not run; no verified dev Neon endpoint |
| Google sign-in, first registration, session, returning login, sign-out | Not run; no OAuth credentials/test user |
| Real private R2 upload, rejection, ownership, cleanup | Not run; no activated R2 bucket/credentials |
| Private draft persistence across real OAuth + database | Mocked/local tests only; real flow pending |
| Public feed hides unmoderated posts/attachments | Local tests pass; public query implementation was not pointed at a real DB |

No production data or unmoderated content was created or published.

## 8. Final local verification

Run after the dependency updates:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test:community-ui` — passed, 13 tests.
- `npm run test:aggregation` — passed, 61 tests.
- `npx drizzle-kit check` — passed; this checks local migration files, not a live database.
- `npm run build` — passed on Next.js `15.5.29`.
- `git diff --check` — passed.
- `npm audit fix --dry-run` — previewed; the remaining esbuild fix is a breaking Drizzle Kit downgrade.
- `npm audit fix` — applied nonbreaking lint dependency updates; registry reports 4 moderate, 0 high findings remaining.

Warnings about Node's typeless ESM package parsing remain informational and unrelated to these security findings.

## 9. Remaining blockers and Phase C4 recommendation

1. Owner creates and verifies an isolated Neon branch, configures local pooled/direct URLs, checks migration history, then runs `npm run db:migrate` only when `0008`/`0009` are the expected pending migrations.
2. Owner configures the local Google OAuth Web client and test user, then performs and confirms a real sign-in/session/draft-restoration run.
3. Owner decides whether to approve Cloudflare R2 account activation/billing. If approved, create the bucket-scoped token and private bucket, configure local CORS, and run the image tests.
4. Resolve or explicitly accept the dev-only Drizzle Kit/esbuild moderate advisory before treating the dependency audit as clean.
5. Phase C4 should not start real user-content moderation or publication until the dev database, OAuth, and (if image submissions are in scope) private R2 integration tests pass. Automated moderation and public image serving were not implemented here.

## 10. Official setup references

- [Google OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server) — redirect URI must match the registered URI exactly.
- [Google OAuth app testing/production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) — external app testing user restrictions.
- [Cloudflare R2 authentication and tokens](https://developers.cloudflare.com/r2/api/tokens/) — R2 token creation, permissions, endpoint, and purchase prerequisite.
- [Cloudflare R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/) — CORS for browser requests using presigned URLs.
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) — current included usage and overage prices.
