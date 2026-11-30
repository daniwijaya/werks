import sharp from "sharp";

const FORMAT_TO_MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
const MAX_PIXELS = 40_000_000;

export async function normalizeCommunityImage(input: Buffer, declaredMime: string) {
  const image = sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS });
  const metadata = await image.metadata();
  if (!metadata.format || !(metadata.format in FORMAT_TO_MIME) || FORMAT_TO_MIME[metadata.format as keyof typeof FORMAT_TO_MIME] !== declaredMime) {
    throw new Error("Image content does not match its declared image type.");
  }
  if (!metadata.width || !metadata.height || metadata.width > 8000 || metadata.height > 8000 || metadata.width * metadata.height > MAX_PIXELS) {
    throw new Error("Image dimensions are outside the supported range.");
  }
  const normalized = await image.rotate().webp({ quality: 84, effort: 4 }).toBuffer({ resolveWithObject: true });
  if (normalized.data.length > 5 * 1024 * 1024) throw new Error("Processed image exceeds the allowed size.");
  return { data: normalized.data, width: normalized.info.width, height: normalized.info.height, contentType: "image/webp" as const };
}
