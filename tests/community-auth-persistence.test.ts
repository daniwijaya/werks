import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import sharp from "sharp";

const nativeRequire = createRequire(import.meta.url);
function loadTs<T>(relativePath: string, mocks: Record<string, unknown>): T {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", output)((name: string) => name in mocks ? mocks[name] : nativeRequire(name), exports);
  return exports as T;
}

const categories = ["Product Design", "UI/UX Design", "UX Research", "Graphic Design", "Brand Design", "Motion Design", "Illustration", "Others"];
const { parseCommunityPostInput } = loadTs<{ parseCommunityPostInput: (value: unknown) => unknown }>(
  "../lib/community-input.ts",
  {
    "@/types/community-post": { communityCategories: categories },
    "@/lib/community-feed": { COMMUNITY_POST_CHAR_LIMIT: 1000 },
  },
);

const { normalizeCommunityImage } = loadTs<{ normalizeCommunityImage: (input: Buffer, mime: string) => Promise<{ data: Buffer; contentType: string; width: number; height: number }> }>(
  "../lib/community-image-validation.ts",
  { sharp: { default: sharp } },
);

test("private post input accepts safe text, categories and HTTP(S) links", () => {
  assert.deepEqual(parseCommunityPostInput({ content: "  Halo  ", externalUrl: "https://example.com/jobs/1", category: "Product Design" }), {
    content: "Halo", externalUrl: "https://example.com/jobs/1", externalLinkText: null, category: "Product Design", uploadId: null,
  });
});

test("private post input rejects script URLs, credential URLs, invalid categories and overlong text", () => {
  assert.equal(parseCommunityPostInput({ content: "Hi", externalUrl: "javascript:alert(1)" }), null);
  assert.equal(parseCommunityPostInput({ content: "Hi", externalUrl: "https://synthetic-user:synthetic-pass@fixture.invalid" }), null);
  assert.equal(parseCommunityPostInput({ content: "Hi", category: "Admin" }), null);
  assert.equal(parseCommunityPostInput({ content: "x".repeat(1001) }), null);
});

test("image validation decodes and re-encodes valid images, and rejects MIME mismatches", async () => {
  const png = await sharp({ create: { width: 12, height: 8, channels: 3, background: "#8b5cf6" } }).png().toBuffer();
  const normalized = await normalizeCommunityImage(png, "image/png");
  assert.equal(normalized.contentType, "image/webp");
  assert.equal(normalized.width, 12);
  assert.equal(normalized.height, 8);
  await assert.rejects(normalizeCommunityImage(png, "image/jpeg"));
  await assert.rejects(normalizeCommunityImage(Buffer.from("not an image"), "image/png"));
});

test("database draft endpoints derive ownership from the authenticated user and only write draft state", () => {
  const create = readFileSync(new URL("../app/api/community/drafts/route.ts", import.meta.url), "utf8");
  const update = readFileSync(new URL("../app/api/community/drafts/[id]/route.ts", import.meta.url), "utf8");
  assert.match(create, /const userId = \(await auth\(\)\)\?\.user\?\.id/);
  assert.match(create, /status: "draft", moderationStatus: "unreviewed"/);
  assert.match(update, /eq\(communityPosts\.authorId, userId\)/);
  assert.match(update, /status} IN \('draft', 'revision_required'\)/);
  assert.doesNotMatch(create + update, /status:\s*"published"/);
});

test("public post loader requires approved publication and excludes expired or deleted rows", () => {
  const loader = readFileSync(new URL("../lib/community-posts.ts", import.meta.url), "utf8");
  assert.match(loader, /eq\(communityPosts\.status, "published"\)/);
  assert.match(loader, /eq\(communityPosts\.moderationStatus, "approved"\)/);
  assert.match(loader, /isNull\(communityPosts\.deletedAt\)/);
  assert.match(loader, /communityPosts\.expiresAt, now/);
  assert.doesNotMatch(loader, /email:\s*users\.email/);
});

test("composer drafts are scoped to their owner and cleared locally after an account mismatch", () => {
  const composer = readFileSync(new URL("../components/community-post-composer.tsx", import.meta.url), "utf8");
  const imageStorage = readFileSync(new URL("../lib/community-draft-storage.ts", import.meta.url), "utf8");
  assert.match(composer, /ownerId\?: string \| null/);
  assert.match(composer, /localDraft\?\.ownerId && localDraft\.ownerId !== currentOwnerId/);
  assert.match(composer, /sessionStorage\.removeItem\(DRAFT_KEY\)/);
  assert.match(composer, /getLocalDraftImage\(currentOwnerId\)/);
  assert.match(imageStorage, /\$\{LEGACY_DRAFT_KEY\}:\$\{ownerId\}/);
});
