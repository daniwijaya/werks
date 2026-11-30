import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

type PrivacyTokenPurpose = "reauth-intent" | "deletion-proof";
const TOKEN_TTL_SECONDS = 5 * 60;

function tokenSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET is unavailable for privacy verification.");
  return secret;
}

function signature(payload: string) {
  return createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
}

export function createPrivacyToken(purpose: PrivacyTokenPurpose, userId: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ purpose, userId, issuedAt: now, nonce: randomBytes(16).toString("base64url") })).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function verifyPrivacyToken(token: string | undefined, purpose: PrivacyTokenPurpose, userId: string, now = Date.now()) {
  if (!token || token.length > 2048) return false;
  const [payload, supplied, ...extra] = token.split(".");
  if (!payload || !supplied || extra.length) return false;
  let expected: string;
  try { expected = signature(payload); } catch { return false; }
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { purpose?: string; userId?: string; issuedAt?: number; nonce?: string };
    return data.purpose === purpose && data.userId === userId && Number.isFinite(data.issuedAt)
      && now >= data.issuedAt! && now - data.issuedAt! <= TOKEN_TTL_SECONDS * 1000 && Boolean(data.nonce);
  } catch { return false; }
}

export function isSelfServiceDeletionEnabled() {
  return process.env.SELF_SERVICE_ACCOUNT_DELETION_ENABLED === "true";
}

export function isPrivacyRequestsEnabled() {
  return process.env.PRIVACY_REQUESTS_ENABLED === "true";
}

export function isPrivacyDeletionWorkflowEnabled() {
  return process.env.PRIVACY_DELETION_WORKFLOW_ENABLED === "true";
}

export const PRIVACY_TOKEN_MAX_AGE_SECONDS = TOKEN_TTL_SECONDS;
