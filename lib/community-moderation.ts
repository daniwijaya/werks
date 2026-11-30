import { createHash } from "node:crypto";

export const COMMUNITY_MODERATION_POLICY_VERSION = "c4-1.0";
export const OPENAI_MODERATION_MODEL = "omni-moderation-latest";
export const MAX_MODERATION_ATTEMPTS = 3;
export const MODERATION_TIMEOUT_MS = 8_000;

export type ModerationOutcome = "approved" | "revision_required" | "rejected" | "pending";
export type RuleAssessment = { outcome: "candidate" | "revision_required" | "rejected"; code?: string };
export type ProviderAssessment =
  | { outcome: "clean"; provider: string; model: string; flags: string[] }
  | { outcome: "flagged"; provider: string; model: string; flags: string[]; severe: boolean }
  | { outcome: "unavailable"; provider: string; model: string; code: string };

/** Only previously recorded, narrow high-confidence signals may temporarily hide an already published post. */
export function hasHighConfidenceSafetySignal(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || !Array.isArray((metadata as { providers?: unknown }).providers)) return false;
  const providers = (metadata as { providers: Array<{ provider?: unknown; outcome?: unknown; flags?: unknown }> }).providers;
  return providers.some((provider) => {
    if (provider.outcome !== "flagged" || !Array.isArray(provider.flags)) return false;
    if (provider.provider === "google_web_risk") return provider.flags.some((flag) => ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"].includes(String(flag)));
    if (provider.provider === "openai") return provider.flags.some((flag) => /sexual\/minors|hate|violence|self-harm|illicit|terrorism/i.test(String(flag)));
    return false;
  });
}

export function getPostRateLimitCode(dailyCount: number, shortWindowCount: number, dailyLimit = 5, shortWindowLimit = 3) {
  if (dailyCount >= dailyLimit) return "POST_RATE_LIMIT_DAILY" as const;
  if (shortWindowCount >= shortWindowLimit) return "POST_RATE_LIMIT_SHORT" as const;
  return null;
}

const creativeRolePattern = /\b(product|ux|ui\/?ux|user experience|graphic|visual|brand|motion|interaction|service|communication|content|copy|art|illustrat\w*|photograph\w*|video|creative)\s+(designer|design(?:er)?|researcher|writer|director|artist|illustrator|photographer|videographer|creator|producer|strategist)\b|\b(copywriter|art director|ux researcher|product designer|graphic designer|visual designer|brand designer|motion designer|content creator|photographer|videographer)\b/i;
const jobSignalPattern = /\b(hir(?:e|ing)|job|role|position|vacan(?:cy|cies)|opening|opportunit(?:y|ies)|recruit(?:ment|ing)?|freelance|intern(?:ship)?|contract|full[ -]?time|part[ -]?time|project[ -]?based|apply|career|careers|lowongan|loker|karier|pekerjaan|dicari|dibutuhkan|mencari|buka posisi|kesempatan|lamaran|gabung(?:lah)? tim|bergabung)\b/i;
const upfrontFeePattern = /\b(?:pay|transfer|send|deposit|bayar|kirim|setor)\b.{0,90}\b(?:application|registration|training|interview|placement|admin(?:istration)?|processing)?\s*(?:fee|deposit|charge|payment|biaya|uang pendaftaran|uang muka|ongkos)\b|\b(?:fee|deposit|biaya pendaftaran|uang pendaftaran|biaya admin)\b.{0,90}\b(?:required|must|wajib|harus|bayar|transfer|kirim)\b/i;
const credentialRequestPattern = /\b(?:send|share|provide|give|kirim|berikan|bagikan|masukkan)\b.{0,90}\b(?:password|passcode|one.time password|\botp\b|\bpin\b|bank login|banking credentials|cvv|security code|data kartu|kredensial bank)\b/i;
const obviousAdPattern = /\b(buy now|shop now|order now|discount code|promo code|checkout|flash sale|jual sekarang|beli sekarang|kode promo|diskon besar|pesan sekarang)\b/i;
const negatedSafetyPattern = /\b(?:never|don't|do not|not|no|jangan|tidak|bukan|tanpa)\b.{0,50}\b(?:pay|transfer|send|share|provide|fee|deposit|password|passcode|otp|pin|bayar|kirim|bagikan|berikan|biaya|uang pendaftaran|kata sandi|rekening)\b/i;

export function fingerprintCommunityPost(input: { content: string; externalUrl: string | null; category: string | null }) {
  const content = input.content.normalize("NFC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
  let url = "";
  if (input.externalUrl) {
    try {
      const parsed = new URL(input.externalUrl);
      parsed.hash = "";
      parsed.hostname = parsed.hostname.toLocaleLowerCase("en");
      if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/$/, "");
      url = parsed.toString();
    } catch { url = input.externalUrl.trim().toLocaleLowerCase("en"); }
  }
  return createHash("sha256").update(`${content}\n${url}`).digest("hex");
}

export function assessCommunityRules(input: { content: string; externalUrl: string | null; category: string | null }): RuleAssessment {
  const content = input.content.normalize("NFC").trim();
  const lowered = content.toLocaleLowerCase("id");

  if ((upfrontFeePattern.test(lowered) || credentialRequestPattern.test(lowered)) && !negatedSafetyPattern.test(lowered)) {
    return { outcome: "rejected", code: credentialRequestPattern.test(lowered) ? "credential_request" : "upfront_fee_request" };
  }

  if (input.externalUrl) {
    const linkAssessment = assessExternalUrl(input.externalUrl);
    if (linkAssessment === "blocked") return { outcome: "rejected", code: "unsafe_url" };
    if (linkAssessment === "review") return { outcome: "revision_required", code: "suspicious_url" };
  }

  const hasCreativeRole = creativeRolePattern.test(content);
  const hasJobSignal = jobSignalPattern.test(content);
  const hasJobContext = hasJobSignal || Boolean(input.externalUrl && hasCreativeRole);
  const isCreative = hasCreativeRole || Boolean(input.category);

  if (obviousAdPattern.test(lowered) && !hasCreativeRole) return { outcome: "rejected", code: "unrelated_advertising" };
  if (!hasJobContext || !isCreative) return { outcome: "revision_required", code: !hasJobContext ? "clarify_opportunity" : "creative_relevance_unclear" };
  return { outcome: "candidate" };
}

export function assessExternalUrl(value: string): "safe_format" | "review" | "blocked" {
  let url: URL;
  try { url = new URL(value); } catch { return "blocked"; }
  if (!new Set(["http:", "https:"]).has(url.protocol) || !url.hostname || url.username || url.password) return "blocked";
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test")) return "blocked";
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")) return "blocked";
  if (!host.includes(".") || host.startsWith("xn--")) return "review";
  if (new Set(["bit.ly", "tinyurl.com", "t.co", "shorturl.at", "cutt.ly", "rebrand.ly"]).has(host)) return "review";
  return "safe_format";
}

export async function moderateWithOpenAI(
  text: string,
  options: { apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ProviderAssessment> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) return { outcome: "unavailable", provider: "openai", model: OPENAI_MODERATION_MODEL, code: "not_configured" };
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: OPENAI_MODERATION_MODEL, input: text.slice(0, 6_000) }),
      signal: AbortSignal.timeout(options.timeoutMs ?? MODERATION_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return { outcome: "unavailable", provider: "openai", model: OPENAI_MODERATION_MODEL, code: response.status === 429 ? "rate_limited" : "provider_error" };
    const body = await response.json() as { results?: Array<{ flagged?: boolean; categories?: Record<string, boolean> }> };
    const result = body.results?.[0];
    if (!result || typeof result.flagged !== "boolean") return { outcome: "unavailable", provider: "openai", model: OPENAI_MODERATION_MODEL, code: "invalid_response" };
    const flags = Object.entries(result.categories ?? {}).filter(([, flagged]) => flagged).map(([name]) => name).slice(0, 20);
    if (!result.flagged) return { outcome: "clean", provider: "openai", model: OPENAI_MODERATION_MODEL, flags };
    const severe = flags.some((name) => /sexual\/minors|hate|violence|self-harm|illicit|terrorism/i.test(name));
    return { outcome: "flagged", provider: "openai", model: OPENAI_MODERATION_MODEL, flags, severe };
  } catch {
    return { outcome: "unavailable", provider: "openai", model: OPENAI_MODERATION_MODEL, code: "timeout_or_network_error" };
  }
}

export async function checkUrlWithWebRisk(
  value: string,
  options: { apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ProviderAssessment | { outcome: "not_configured"; provider: "google_web_risk" }> {
  const apiKey = options.apiKey ?? process.env.GOOGLE_WEB_RISK_API_KEY;
  if (!apiKey) return { outcome: "not_configured", provider: "google_web_risk" };
  const endpoint = new URL("https://webrisk.googleapis.com/v1/uris:search");
  endpoint.searchParams.set("threatTypes", "MALWARE");
  endpoint.searchParams.append("threatTypes", "SOCIAL_ENGINEERING");
  endpoint.searchParams.append("threatTypes", "UNWANTED_SOFTWARE");
  endpoint.searchParams.set("uri", value);
  endpoint.searchParams.set("key", apiKey);
  try {
    const response = await (options.fetchImpl ?? fetch)(endpoint, { signal: AbortSignal.timeout(options.timeoutMs ?? MODERATION_TIMEOUT_MS), cache: "no-store" });
    if (!response.ok) return { outcome: "unavailable", provider: "google_web_risk", model: "uris.search", code: response.status === 429 ? "rate_limited" : "provider_error" };
    const body = await response.json() as { threat?: { threatTypes?: string[] } };
    const flags = body.threat?.threatTypes ?? [];
    return flags.length
      ? { outcome: "flagged", provider: "google_web_risk", model: "uris.search", flags, severe: true }
      : { outcome: "clean", provider: "google_web_risk", model: "uris.search", flags: [] };
  } catch {
    return { outcome: "unavailable", provider: "google_web_risk", model: "uris.search", code: "timeout_or_network_error" };
  }
}

export function getUserFacingModerationMessage(outcome: ModerationOutcome, code?: string) {
  if (outcome === "approved") return "Your post is live in the community feed.";
  if (outcome === "pending") return "Your post is saved privately while a required safety check is unavailable. Try again shortly.";
  if (outcome === "rejected") {
    if (code === "upfront_fee_request") return "Posts asking applicants to pay fees or deposits cannot be shared. Remove that request and submit again.";
    if (code === "credential_request") return "Posts requesting passwords, one-time codes, or banking credentials cannot be shared.";
    if (code === "unsafe_url") return "This link cannot be shared safely. Remove it or use a standard public job link.";
    if (code === "unrelated_advertising") return "This feed is for creative-industry opportunities, not product or service advertisements.";
    return "This post did not pass the community safety checks. Revise it and try again.";
  }
  if (code === "suspicious_url") return "This shortened or unusual link needs a direct public job URL before it can be shared.";
  if (code === "duplicate_submission") return "This looks like an opportunity you already submitted. Update the existing post instead.";
  if (code === "creative_relevance_unclear") return "Add a creative role, discipline, or tag so people can see how this opportunity relates to the community.";
  return "Add a little more detail about the job or opportunity, then submit it again.";
}
