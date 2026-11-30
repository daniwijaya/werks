import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function createTotpSecret(bytes = randomBytes(20)) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += base32Alphabet[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value: string) {
  let bits = 0;
  let buffer = 0;
  const output: number[] = [];
  for (const character of value.toUpperCase().replace(/=+$/u, "")) {
    const index = base32Alphabet.indexOf(character);
    if (index < 0) throw new Error("Invalid authenticator secret format.");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (output.length < 20) throw new Error("Authenticator secret is too short.");
  return Buffer.from(output);
}

export function totpForStep(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Returns the matched counter so callers can persist it atomically and reject replay. */
export function verifyTotp(secret: string, suppliedCode: string, now = Date.now(), lastAcceptedStep: number | null = null, window = 1) {
  if (!/^\d{6}$/u.test(suppliedCode) || !Number.isFinite(now) || !Number.isInteger(window) || window < 0 || window > 1) return null;
  const current = Math.floor(now / 30_000);
  const supplied = Buffer.from(suppliedCode);
  let matched: number | null = null;
  for (let step = current - window; step <= current + window; step += 1) {
    if (step < 0 || (lastAcceptedStep !== null && step <= lastAcceptedStep)) continue;
    const expected = Buffer.from(totpForStep(secret, step));
    if (timingSafeEqual(expected, supplied)) matched = Math.max(matched ?? step, step);
  }
  return matched;
}

export function encryptTotpSecret(secret: string, key: Buffer, nonce = randomBytes(12)) {
  if (key.length !== 32 || nonce.length !== 12) throw new Error("Invalid TOTP encryption key material.");
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: ciphertext.toString("base64url"), nonce: nonce.toString("base64url") };
}

export function decryptTotpSecret(ciphertext: string, nonceText: string, key: Buffer) {
  if (key.length !== 32) throw new Error("Invalid TOTP encryption key material.");
  const nonce = Buffer.from(nonceText, "base64url");
  const bytes = Buffer.from(ciphertext, "base64url");
  if (nonce.length !== 12 || bytes.length < 17) throw new Error("Invalid encrypted TOTP record.");
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(bytes.subarray(bytes.length - 16));
  return Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString("utf8");
}

export function createRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => randomBytes(20).toString("base64url").toUpperCase());
}

export function hashRecoveryCode(code: string) {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

export function hashOneTimeGrant(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
