import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { getVisibleSupportPolicySections, isSupportUsEnabled } from "../lib/support-us.ts";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

test("Support Us is disabled by default and only enabled by the exact true value", () => {
  assert.equal(isSupportUsEnabled(undefined), false);
  assert.equal(isSupportUsEnabled("false"), false);
  assert.equal(isSupportUsEnabled("1"), false);
  assert.equal(isSupportUsEnabled("true"), true);
});

test("disabled state removes financial-support disclosures and enabled state preserves them", () => {
  const privacy = [
    { heading: "3. Moderation", paragraphs: ["Moderation information."] },
    { heading: "4. Service Providers and Voluntary Support", paragraphs: ["Provider details.", "Sociabuzz and contributions."] },
    { heading: "5. Cookies and Sessions", paragraphs: ["Cookie information."] },
  ];
  const terms = [
    { heading: "7. Moderation", paragraphs: ["Moderation terms."] },
    { heading: "8. Voluntary External Support", paragraphs: ["Sociabuzz contribution terms."] },
    { heading: "9. Intellectual Property", paragraphs: ["IP terms."] },
  ];

  const privacyOff = getVisibleSupportPolicySections("privacy", privacy, false);
  assert.deepEqual(privacyOff[1], {
    heading: "4. Service Providers",
    paragraphs: ["WERKS uses Google for sign-in, Vercel for hosting, Neon for its database, and OpenAI for automated post screening. Provider roles, exact production processing locations, retention, and contractual safeguards are still being verified; this draft makes no provider guarantee."],
  });
  assert.equal(getVisibleSupportPolicySections("privacy", privacy, true)[1], privacy[1]);

  const termsOff = getVisibleSupportPolicySections("terms-of-service", terms, false);
  assert.deepEqual(termsOff.map((section) => section.heading), ["1. Moderation", "2. Intellectual Property"]);
  assert.deepEqual(getVisibleSupportPolicySections("terms-of-service", terms, true), terms);
});

test("navigation and route access are guarded; no app sitemap exposes the paused page", () => {
  const shell = read("components/site-shell.tsx");
  const layout = read("app/layout.tsx");
  const page = read("app/donate/page.tsx");
  assert.match(layout, /supportUsEnabled=\{isSupportUsEnabled\(\)\}/);
  assert.match(shell, /supportUsEnabled && <Link className="donate-nav" href="\/donate"/);
  assert.match(page, /if \(!isSupportUsEnabled\(\)\) notFound\(\)/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.equal(existsSync(resolve(process.cwd(), "app/sitemap.ts")), false);
});

test("the disabled feature leaves no public copy advertising financial support", () => {
  const about = read("app/[info]/page.tsx");
  const donate = read("app/donate/page.tsx");
  assert.match(about, /getVisibleSupportPolicySections\(info, policyPage\.sections, supportUsEnabled\)/);
  assert.match(about, /someone who cares about the creative community/);
  assert.doesNotMatch(about, /simply someone who wants to support the creative community/);
  assert.match(donate, /if \(!isSupportUsEnabled\(\)\) notFound\(\)/);
});
