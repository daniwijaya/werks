import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import dotenv from "dotenv";
import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { privacyAdminAuthenticators, users } from "../db/schema.ts";
import { isDeletionCliEnabled, isPrivacyAdminAllowed, isTotpEnrollmentEnabled } from "../lib/privacy-deletion-policy.ts";

dotenv.config({ path: [".env.local", ".env"] });

const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const deletionGates = [
  "SELF_SERVICE_ACCOUNT_DELETION_ENABLED",
  "PRIVACY_DELETION_WORKFLOW_ENABLED",
  "PRIVACY_MANUAL_DELETION_CLI_ENABLED",
  "PRIVACY_DELETION_EXECUTION_ENABLED",
];
let currentStage = "development target and feature-gate preflight";

function assertDevAndClosedGates() {
  const direct = new URL(process.env.DIRECT_URL ?? "");
  const pooled = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(direct.hostname, directHost, "direct connection must target werks-c3-dev");
  assert.equal(pooled.hostname, pooledHost, "pooled connection must target werks-c3-dev");
  assert.equal(direct.pathname, "/neondb");
  assert.equal(pooled.pathname, "/neondb");
  assert.equal(process.env.PRIVACY_REQUESTS_ENABLED, "true");
  assert.equal(isTotpEnrollmentEnabled(process.env), false, "authenticator enrollment gate must remain closed");
  assert.equal(isDeletionCliEnabled(process.env), false, "destructive CLI gates must remain closed");
  for (const gate of deletionGates) assert.notEqual(process.env[gate], "true", `${gate} must remain closed`);
}

async function main() {
  assertDevAndClosedGates();

  const client = postgres(process.env.DIRECT_URL!, { max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false, ssl: "require" });
  const db = drizzle(client, { schema: { users, privacyAdminAuthenticators } });
  const fixtureIds = [randomUUID(), randomUUID()];
  let fixturesCreated = false;
  let mainFailed = false;
  try {
    currentStage = "development database identity";
    const [identity] = await client`select current_database() as name`;
    assert.equal(identity?.name, "neondb");
    currentStage = "synthetic allowlist checks";
    assert.equal(isPrivacyAdminAllowed("ordinary-synthetic", "synthetic-admin"), false);
    assert.equal(isPrivacyAdminAllowed("synthetic-admin", "synthetic-admin"), true);
    assert.equal(isPrivacyAdminAllowed("synthetic-admin", ""), false, "allowlist removal revokes authorization");
    assert.equal(isPrivacyAdminAllowed("synthetic-admin", undefined), false, "missing allowlist fails closed");
    console.log("PASS: synthetic non-admin, removed-admin, and absent-allowlist checks");

    currentStage = "synthetic authenticator fixture creation";
    await db.insert(users).values(fixtureIds.map((id) => ({ id, name: "Synthetic privacy authorization UAT fixture" })));
    fixturesCreated = true;
    await db.insert(privacyAdminAuthenticators).values({
      userId: fixtureIds[1], encryptedSecret: "synthetic-fixture-only", nonce: "synthetic-fixture-only", status: "revoked", revokedAt: new Date(),
    });

    currentStage = "missing and revoked authenticator lookup";
    const [missingActive] = await db.select({ userId: privacyAdminAuthenticators.userId }).from(privacyAdminAuthenticators).where(and(
      eq(privacyAdminAuthenticators.userId, fixtureIds[0]), eq(privacyAdminAuthenticators.status, "active"),
    )).limit(1);
    const [revokedActive] = await db.select({ userId: privacyAdminAuthenticators.userId }).from(privacyAdminAuthenticators).where(and(
      eq(privacyAdminAuthenticators.userId, fixtureIds[1]), eq(privacyAdminAuthenticators.status, "active"),
    )).limit(1);
    assert.equal(missingActive, undefined);
    assert.equal(revokedActive, undefined);
    console.log("PASS: missing and revoked synthetic authenticators fail the CLI active-enrollment lookup");

    currentStage = "disabled-gate CLI rejection";
    const childEnv = { ...process.env,
      PRIVACY_ADMIN_TOTP_ENROLLMENT_ENABLED: "false",
      PRIVACY_DELETION_WORKFLOW_ENABLED: "false",
      PRIVACY_MANUAL_DELETION_CLI_ENABLED: "false",
      PRIVACY_DELETION_EXECUTION_ENABLED: "false",
      SELF_SERVICE_ACCOUNT_DELETION_ENABLED: "false",
    };
    const cli = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/privacy-deletion-cli.ts", "recover", "synthetic-unauthorized-fixture"], {
      cwd: process.cwd(), env: childEnv, encoding: "utf8", timeout: 20_000,
    });
    const output = `${cli.stdout ?? ""}${cli.stderr ?? ""}`;
    assert.equal(cli.status, 1, "unauthorized local CLI operation must fail");
    assert.match(output, /Operation failed\. Sensitive diagnostic details are intentionally not logged/u);
    assert.doesNotMatch(output, /Keychain|Authenticator code|recovery code|database connection/u);
    const cliSource = readFileSync("scripts/privacy-deletion-cli.ts", "utf8");
    assert.match(cliSource, /if \(!isDeletionCliEnabled\(\)\) throw new Error\("Blocked: workflow and CLI feature flags are disabled\."\);\s*if \(command === "recover"/u);
    console.log("PASS: actual local CLI rejects an operation before database access or secret prompts while gates are disabled");
  } catch (error) {
    mainFailed = true;
    throw error;
  } finally {
    if (!mainFailed) currentStage = "synthetic fixture cleanup";
    if (fixturesCreated) {
      for (const id of fixtureIds) await db.delete(privacyAdminAuthenticators).where(eq(privacyAdminAuthenticators.userId, id));
      const removed = await db.delete(users).where(eq(users.id, fixtureIds[0])).returning({ id: users.id });
      const removedSecond = await db.delete(users).where(eq(users.id, fixtureIds[1])).returning({ id: users.id });
      assert.equal(removed.length + removedSecond.length, 2, "both synthetic users should be removed");
      console.log("PASS: isolated synthetic user/authenticator fixtures removed");
    }
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  const assertion = error instanceof assert.AssertionError;
  console.error(`Scenario 8 UAT ${assertion ? "failed an assertion" : "stopped"} at ${currentStage}; sensitive details suppressed.`);
  process.exitCode = 1;
});
