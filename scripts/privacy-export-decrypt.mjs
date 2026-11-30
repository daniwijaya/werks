import { createDecipheriv, scryptSync } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { stdin, stdout } from "node:process";

const FORMAT = "werks-personal-data-export-v1";
const OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hiddenPrompt(label) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") throw new Error("interactive_terminal_required");
  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise((resolveValue, reject) => {
    let value = "";
    const cleanup = () => { stdin.off("data", onData); stdin.setRawMode(false); };
    const onData = (chunk) => {
      for (const byte of chunk) {
        if (byte === 3) { cleanup(); reject(new Error("cancelled")); return; }
        if (byte === 13 || byte === 10) { cleanup(); stdout.write("\n"); resolveValue(value); return; }
        if (byte === 127 || byte === 8) value = value.slice(0, -1);
        else if (byte >= 32 && byte <= 126 && value.length < 256) value += String.fromCharCode(byte);
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const [inputArg, outputArg, ...extra] = process.argv.slice(2);
  if (!inputArg || !outputArg || extra.length) throw new Error("usage: node scripts/privacy-export-decrypt.mjs <encrypted-file> <new-output-file>");
  const inputPath = resolve(inputArg);
  const outputPath = resolve(outputArg);
  if (inputPath === outputPath) throw new Error("invalid_output_path");
  const passphrase = Buffer.from(await hiddenPrompt("Export passphrase (hidden): "), "utf8");
  let key;
  let plaintext;
  try {
    if (passphrase.length < 32) throw new Error("invalid_export_envelope");
    const envelope = JSON.parse((await readFile(inputPath)).toString("utf8"));
    if (envelope.format !== FORMAT || envelope.cipher !== "aes-256-gcm" || envelope.kdf !== "scrypt") throw new Error("unsupported_export_format");
    const salt = Buffer.from(envelope.salt, "base64");
    const iv = Buffer.from(envelope.iv, "base64");
    const tag = Buffer.from(envelope.tag, "base64");
    const ciphertext = Buffer.from(envelope.ciphertext, "base64");
    if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error("invalid_export_envelope");
    key = scryptSync(passphrase, salt, 32, OPTIONS);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(plaintext.toString("utf8"));
    const handle = await open(outputPath, "wx", 0o600);
    try { await handle.writeFile(`${JSON.stringify(parsed, null, 2)}\n`, "utf8"); } finally { await handle.close(); }
    stdout.write(`Decrypted export written locally: ${outputPath}\nProtect and remove this plaintext file after use.\n`);
  } finally {
    passphrase.fill(0);
    key?.fill(0);
    plaintext?.fill(0);
  }
}

main().catch((error) => {
  const code = error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message) ? error.message : "decryption_failed";
  console.error(`Privacy export decryption failed [${code}]. No export data or secret was logged.`);
  process.exitCode = 1;
});
