/**
 * Decode recent-auth claims from an ID token returned by Auth.js's verified
 * Google OIDC callback. This helper does not verify JWT signatures; callers
 * must only pass the id_token supplied by that callback, never browser input
 * or a token loaded from a client request.
 */
export type GoogleAuthTimeCheck =
  | "valid"
  | "token_missing"
  | "token_payload_missing"
  | "token_payload_invalid"
  | "subject_mismatch"
  | "audience_mismatch"
  | "issuer_mismatch"
  | "auth_time_missing_or_invalid"
  | "auth_time_in_future"
  | "auth_time_stale"
  | "expiration_invalid_or_expired";

export function inspectRecentGoogleAuthToken(
  idToken: string,
  providerAccountId: string,
  clientId: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxAgeSeconds = 5 * 60,
) : GoogleAuthTimeCheck {
  if (!idToken) return "token_missing";
  if (!providerAccountId || !clientId) return "token_payload_invalid";
  try {
    const payloadPart = idToken.split(".")[1];
    if (!payloadPart) return "token_payload_missing";
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as {
      sub?: string; aud?: string | string[]; iss?: string; auth_time?: number; exp?: number;
    };
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (payload.sub !== providerAccountId) return "subject_mismatch";
    if (!audiences.includes(clientId)) return "audience_mismatch";
    if (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") return "issuer_mismatch";
    if (!Number.isSafeInteger(payload.auth_time)) return "auth_time_missing_or_invalid";
    if (nowSeconds < payload.auth_time!) return "auth_time_in_future";
    if (nowSeconds - payload.auth_time! > maxAgeSeconds) return "auth_time_stale";
    if (!Number.isSafeInteger(payload.exp) || payload.exp! <= nowSeconds) return "expiration_invalid_or_expired";
    return "valid";
  } catch { return "token_payload_invalid"; }
}

export function isRecentGoogleAuthToken(
  idToken: string,
  providerAccountId: string,
  clientId: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxAgeSeconds = 5 * 60,
) {
  return inspectRecentGoogleAuthToken(idToken, providerAccountId, clientId, nowSeconds, maxAgeSeconds) === "valid";
}

export function googleReauthAuthorizationParams() {
  return {
    prompt: "select_account",
    max_age: "0",
    claims: JSON.stringify({ id_token: { auth_time: { essential: true } } }),
  };
}
