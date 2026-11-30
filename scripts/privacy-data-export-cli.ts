import dotenv from "dotenv";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { rmdir, unlink } from "node:fs/promises";
import { stdin, stdout } from "node:process";
import { and, eq } from "drizzle-orm";
import { getDatabase } from "../db/client.ts";
import { privacyAdminAuthenticators, users } from "../db/schema.ts";
import { consumeTotpStep, isAuthenticatorLocked, recordTotpFailure } from "../lib/privacy-admin-authenticator.ts";
import { decryptTotpSecret, verifyTotp } from "../lib/privacy-totp.ts";
import { isPrivacyAdminAllowed } from "../lib/privacy-deletion-policy.ts";
import { isPrivacyExportCliEnabled, resolvePrivacyExportAdministrator, writeEncryptedPrivacyExport } from "../lib/privacy-data-export.ts";
import { appendPrivacyExportAudit, collectPrivacyExport } from "../lib/privacy-data-export-store.ts";

dotenv.config({ path: [".env.local", ".env"] });

const directHost = "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech";
const pooledHost = "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech";
const keychainService = "com.werks.account-deletion.totp-key";
const keychainAccount = "werks-account-deletion-key";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertDevelopmentExportEnabled() {
  if (!isPrivacyExportCliEnabled(process.env)) throw new Error("export_cli_disabled_or_deletion_gate_enabled");
  let direct: URL;
  let pooled: URL;
  try {
    if (!process.env.DIRECT_URL || !process.env.DATABASE_URL) throw new Error();
    direct = new URL(process.env.DIRECT_URL);
    pooled = new URL(process.env.DATABASE_URL);
  } catch { throw new Error("development_database_target_required"); }
  if (direct.hostname !== directHost || pooled.hostname !== pooledHost || direct.pathname !== "/neondb" || pooled.pathname !== "/neondb"
      || !["postgres:", "postgresql:"].includes(direct.protocol) || !["postgres:", "postgresql:"].includes(pooled.protocol)) {
    throw new Error("development_database_target_required");
  }
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== "function") throw new Error("interactive_terminal_required");
}

function keychainKey() {
  if (process.platform !== "darwin") throw new Error("macos_keychain_required");
  let value: string;
  try {
    value = execFileSync("/usr/bin/security", ["find-generic-password", "-a", keychainAccount, "-s", keychainService, "-w"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch { throw new Error("admin_keychain_key_unavailable"); }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) {
    key.fill(0);
    throw new Error("admin_keychain_key_invalid");
  }
  return key;
}

async function hiddenPrompt(label: string, echoInput = false) {
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise<string>((resolveValue, reject) => {
    let value = "";
    const cleanup = () => { stdin.off("data", onData); stdin.setRawMode(false); };
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); reject(new Error("cancelled")); return; }
        if (byte === 13 || byte === 10) { cleanup(); stdout.write("\n"); resolveValue(value); return; }
        if (byte === 127 || byte === 8) {
          value = value.slice(0, -1);
          if (echoInput) stdout.write("\b \b");
        } else if (byte >= 32 && byte <= 126 && value.length < 256) {
          const character = String.fromCharCode(byte);
          value += character;
          if (echoInput) stdout.write(character);
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function verifyAdministratorTotp(db: ReturnType<typeof getDatabase>["db"], adminUserId: string) {
  const [record] = await db.select().from(privacyAdminAuthenticators).where(and(
    eq(privacyAdminAuthenticators.userId, adminUserId), eq(privacyAdminAuthenticators.status, "active"),
  )).limit(1);
  if (!record) throw new Error("active_admin_authenticator_required");
  const now = new Date();
  if (isAuthenticatorLocked(record.lockedUntil, now)) throw new Error("admin_authenticator_locked");
  const key = keychainKey();
  let secret: string | undefined;
  try {
    secret = decryptTotpSecret(record.encryptedSecret, record.nonce, key);
  } finally {
    key.fill(0);
  }
  try {
    const code = await hiddenPrompt("Administrator authenticator code (hidden): ");
    const step = verifyTotp(secret, code, now.getTime(), record.lastAcceptedStep, 1);
    if (step === null) {
      const matchedStep = verifyTotp(secret, code, now.getTime(), null, 1);
      const reasonCode = matchedStep !== null && record.lastAcceptedStep !== null && matchedStep <= record.lastAcceptedStep
        ? "totp_replay"
        : "totp_invalid";
      await recordTotpFailure(db, adminUserId, now, reasonCode);
      throw new Error("admin_authentication_failed");
    }
    if (!await consumeTotpStep(db, adminUserId, step, now)) throw new Error("admin_authentication_failed");
  } finally {
    secret = undefined;
  }
}

async function runExport(requestId: string) {
  assertDevelopmentExportEnabled();
  if (!uuidPattern.test(requestId)) throw new Error("invalid_cli_arguments");
  let adminAllowlist: string | undefined;
  try {
    adminAllowlist = dotenv.parse(readFileSync(".env.local", "utf8")).COMMUNITY_ADMIN_USER_IDS;
  } catch {
    throw new Error("privacy_export_admin_allowlist_unavailable");
  }
  const adminUserId = resolvePrivacyExportAdministrator(adminAllowlist);
  if (!isPrivacyAdminAllowed(adminUserId, adminAllowlist)) throw new Error("administrator_not_authorized");
  const { db, client } = getDatabase();
  let file: { directory: string; outputPath: string } | undefined;
  let passphrase: Buffer | undefined;
  try {
    const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.id, adminUserId)).limit(1);
    if (!admin) throw new Error("administrator_not_found");
    await verifyAdministratorTotp(db, adminUserId);
    const { payload, requestReference, targetUserId } = await collectPrivacyExport(db, requestId);
    stdout.write(`Verified export request: ${requestReference}\nTarget WERKS account ID: ${targetUserId}\n`);
    const confirmation = await hiddenPrompt(`Type EXPORT ${requestReference} ${targetUserId} to create the encrypted file: `, true);
    if (confirmation !== `EXPORT ${requestReference} ${targetUserId}`) throw new Error("confirmation_mismatch");
    const first = await hiddenPrompt("Export passphrase from your password manager (hidden): ");
    const second = await hiddenPrompt("Confirm export passphrase (hidden): ");
    if (first !== second) throw new Error("passphrase_mismatch");
    passphrase = Buffer.from(first, "utf8");
    if (passphrase.length < 32) throw new Error("passphrase_too_short");
    file = await writeEncryptedPrivacyExport(payload, passphrase);
    await appendPrivacyExportAudit(db, requestId, targetUserId, adminUserId);
    stdout.write(`Encrypted JSON export created: ${file.outputPath}\nTemporary directory: ${file.directory}\nDelivery is not automated; do not send the passphrase with the file.\n`);
  } catch (error) {
    if (file) {
      await unlink(file.outputPath).catch(() => undefined);
      await rmdir(file.directory).catch(() => undefined);
    }
    const code = error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message) ? error.message : "export_failed";
    throw new Error(code);
  } finally {
    passphrase?.fill(0);
    await client.end({ timeout: 2 }).catch(() => undefined);
  }
}

async function main() {
  const [command, arg1, arg2] = process.argv.slice(2);
  if (command === "export" && arg1 && !arg2) return runExport(arg1);
  if (command === "help") {
    stdout.write("WERKS local privacy data export utility\nCommand: export <privacyRequestId>\nThe export command requires exactly one administrator in .env.local, local gates, the verified development target, active TOTP, and a verified linked export request.\nRecipient decryption uses the standalone scripts/privacy-export-decrypt.mjs helper.\n");
    return;
  }
  throw new Error("usage: use help for supported commands");
}

main().catch((error: unknown) => {
  const code = error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message) ? error.message : "export_failed";
  console.error(`Privacy data export failed [${code}]. No export data or secret was logged.`);
  process.exitCode = 1;
});
