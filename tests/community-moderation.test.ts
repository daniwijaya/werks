import assert from "node:assert/strict";
import test from "node:test";
import {
  assessCommunityRules,
  assessExternalUrl,
  checkUrlWithWebRisk,
  fingerprintCommunityPost,
  getPostRateLimitCode,
  hasHighConfidenceSafetySignal,
  moderateWithOpenAI,
} from "../lib/community-moderation.ts";

test("only cached severe content or specified Web Risk flags qualify for temporary hiding", () => {
  assert.equal(hasHighConfidenceSafetySignal({ providers: [{ provider: "google_web_risk", outcome: "flagged", flags: ["SOCIAL_ENGINEERING"] }] }), true);
  assert.equal(hasHighConfidenceSafetySignal({ providers: [{ provider: "google_web_risk", outcome: "flagged", flags: ["OTHER"] }] }), false);
  assert.equal(hasHighConfidenceSafetySignal({ providers: [{ provider: "openai", outcome: "flagged", flags: ["violence"] }] }), true);
  assert.equal(hasHighConfidenceSafetySignal({ providers: [{ provider: "openai", outcome: "unavailable", flags: ["violence"] }] }), false);
  assert.equal(hasHighConfidenceSafetySignal({ providers: [{ provider: "werks-rules", outcome: "rejected", flags: ["credential_request"] }] }), false);
});

test("rule checks accept informal Indonesian and English creative job shares", () => {
  assert.deepEqual(assessCommunityRules({ content: "Kami mencari Product Designer untuk bergabung dengan tim kami.", externalUrl: null, category: null }), { outcome: "candidate" });
  assert.deepEqual(assessCommunityRules({ content: "Hiring a UX Researcher for a contract role. Apply here.", externalUrl: "https://example.com/jobs/uxr", category: null }), { outcome: "candidate" });
  assert.deepEqual(assessCommunityRules({ content: "Open role for a visual designer.", externalUrl: null, category: "Graphic Design" }), { outcome: "candidate" });
});

test("rule checks ask for clarification on irrelevant content without rejecting common job language", () => {
  assert.equal(assessCommunityRules({ content: "Aku suka desain dan warna ungu.", externalUrl: null, category: null }).outcome, "revision_required");
  assert.equal(assessCommunityRules({ content: "We are hiring a product designer. Salary and WhatsApp contact are in the link.", externalUrl: "https://example.com/role", category: null }).outcome, "candidate");
  assert.equal(assessCommunityRules({ content: "Beli sekarang, diskon besar untuk semua paket desain!", externalUrl: null, category: null }).outcome, "rejected");
});

test("rule checks catch explicit fee and credential requests but allow safety warnings", () => {
  assert.equal(assessCommunityRules({ content: "Please transfer the registration fee before your interview for this design role.", externalUrl: null, category: null }).outcome, "rejected");
  assert.equal(assessCommunityRules({ content: "Kirim OTP dan password untuk memproses lamaran Product Designer.", externalUrl: null, category: null }).outcome, "rejected");
  assert.equal(assessCommunityRules({ content: "Never pay a registration fee or share your OTP. We are hiring a Graphic Designer.", externalUrl: null, category: null }).outcome, "candidate");
});

test("external URL checks reject unsafe formats and flag shorteners without fetching them", () => {
  assert.equal(assessExternalUrl("javascript:alert(1)"), "blocked");
  assert.equal(assessExternalUrl("http://127.0.0.1/admin"), "blocked");
  assert.equal(assessExternalUrl("https://bit.ly/creative-role"), "review");
  assert.equal(assessExternalUrl("https://company.example/jobs/designer"), "safe_format");
  assert.equal(assessCommunityRules({ content: "Hiring a Product Designer", externalUrl: "https://bit.ly/role", category: null }).outcome, "revision_required");
});

test("fingerprints normalize whitespace, URL fragments, and trailing slashes", () => {
  const first = fingerprintCommunityPost({ content: " Hiring a designer ", externalUrl: "https://example.com/jobs/1/#apply", category: null });
  const second = fingerprintCommunityPost({ content: "hiring  a designer", externalUrl: "https://EXAMPLE.com/jobs/1", category: "Others" });
  assert.equal(first, second);
});

test("account rate limits enforce daily and short-window caps", () => {
  assert.equal(getPostRateLimitCode(5, 0), "POST_RATE_LIMIT_DAILY");
  assert.equal(getPostRateLimitCode(4, 3), "POST_RATE_LIMIT_SHORT");
  assert.equal(getPostRateLimitCode(4, 2), null);
});

test("OpenAI moderation uses omni-moderation-latest, timeout handling, and minimal output", async () => {
  let requestBody: Record<string, unknown> | undefined;
  const clean = await moderateWithOpenAI("Hiring a Product Designer", {
    apiKey: "test-key",
    fetchImpl: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: "moderation-id", results: [{ flagged: false, categories: { violence: false } }] }), { status: 200 });
    },
  });
  assert.equal(requestBody?.model, "omni-moderation-latest");
  assert.deepEqual(clean, { outcome: "clean", provider: "openai", model: "omni-moderation-latest", flags: [] });

  const flagged = await moderateWithOpenAI("threat", { apiKey: "test-key", fetchImpl: async () => new Response(JSON.stringify({ results: [{ flagged: true, categories: { violence: true, harassment: false } }] }), { status: 200 }) });
  assert.deepEqual(flagged, { outcome: "flagged", provider: "openai", model: "omni-moderation-latest", flags: ["violence"], severe: true });
  const unavailable = await moderateWithOpenAI("text", { apiKey: "test-key", fetchImpl: async () => new Response("", { status: 429 }) });
  assert.equal(unavailable.outcome, "unavailable");
  assert.equal((await moderateWithOpenAI("text", { apiKey: "" })).outcome, "unavailable");
});

test("Web Risk lookup flags malicious URLs and fails closed when configured service is unavailable", async () => {
  let lookup: URL | undefined;
  const flagged = await checkUrlWithWebRisk("https://malicious.example", {
    apiKey: "mock-key",
    fetchImpl: async (input) => {
      lookup = new URL(String(input));
      return new Response(JSON.stringify({ threat: { threatTypes: ["SOCIAL_ENGINEERING"] } }), { status: 200 });
    },
  });
  assert.equal(lookup?.pathname, "/v1/uris:search");
  assert.equal(flagged.outcome, "flagged");
  const unavailable = await checkUrlWithWebRisk("https://example.com", { apiKey: "mock-key", fetchImpl: async () => new Response("", { status: 503 }) });
  assert.equal(unavailable.outcome, "unavailable");
  assert.deepEqual(await checkUrlWithWebRisk("https://example.com", { apiKey: "" }), { outcome: "not_configured", provider: "google_web_risk" });
});
