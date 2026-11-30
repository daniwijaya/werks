import { communityCategories } from "@/types/community-post";
import { COMMUNITY_POST_CHAR_LIMIT } from "@/lib/community-feed";

export type CommunityPostInput = {
  content: string;
  externalUrl: string | null;
  externalLinkText: string | null;
  category: typeof communityCategories[number] | null;
  uploadId: string | null;
};

export function parseCommunityPostInput(value: unknown): CommunityPostInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const acceptedKeys = new Set(["content", "externalUrl", "externalLinkText", "category", "uploadId", "removeImage"]);
  if (Object.keys(input).some((key) => !acceptedKeys.has(key))) return null;
  if (input.removeImage !== undefined && typeof input.removeImage !== "boolean") return null;
  if (input.content !== undefined && typeof input.content !== "string") return null;
  if (input.externalUrl !== undefined && input.externalUrl !== null && typeof input.externalUrl !== "string") return null;
  if (input.externalLinkText !== undefined && input.externalLinkText !== null && typeof input.externalLinkText !== "string") return null;
  if (input.category !== undefined && input.category !== null && (typeof input.category !== "string" || !communityCategories.includes(input.category as typeof communityCategories[number]))) return null;
  if (input.uploadId !== undefined && input.uploadId !== null && (typeof input.uploadId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.uploadId))) return null;

  const content = (typeof input.content === "string" ? input.content : "").normalize("NFC").trim();
  if (content.length > COMMUNITY_POST_CHAR_LIMIT || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(content)) return null;
  const rawUrl = typeof input.externalUrl === "string" ? input.externalUrl.trim() : "";
  let externalUrl: string | null = null;
  if (rawUrl) {
    if (rawUrl.length > 2048) return null;
    try {
      const parsed = new URL(rawUrl);
      if (!(parsed.protocol === "https:" || parsed.protocol === "http:") || !parsed.hostname || parsed.username || parsed.password) return null;
      externalUrl = parsed.toString();
    } catch { return null; }
  }
  const externalLinkText = typeof input.externalLinkText === "string" ? input.externalLinkText.normalize("NFC").trim().slice(0, 160) || null : null;
  const uploadId = typeof input.uploadId === "string" ? input.uploadId : null;
  if (!content && !externalUrl && !uploadId) return null;
  return {
    content,
    externalUrl,
    externalLinkText,
    category: typeof input.category === "string" ? input.category as typeof communityCategories[number] : null,
    uploadId,
  };
}
