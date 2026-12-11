import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES, MIN_IMAGE_DIMENSION, type AcceptedImageType } from "@/config/limits";

export type ImageValidationError = "invalidType" | "tooLarge" | "tooSmall" | "decodeFailed" | "empty";

export type ImageValidationResult =
  | { ok: true; type: AcceptedImageType }
  | { ok: false; error: ImageValidationError };

/** Detects the real image type from the first bytes — never trusts the file extension or browser MIME. */
export function sniffImageType(bytes: Uint8Array): AcceptedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Size + type checks. Dimension check happens after decoding (see checkDimensions). */
export async function validateImageFile(file: Blob): Promise<ImageValidationResult> {
  if (file.size === 0) return { ok: false, error: "empty" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "tooLarge" };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = sniffImageType(head);
  if (!type || !ACCEPTED_IMAGE_TYPES.includes(type)) return { ok: false, error: "invalidType" };
  return { ok: true, type };
}

export function checkDimensions(width: number, height: number): ImageValidationError | null {
  return Math.min(width, height) < MIN_IMAGE_DIMENSION ? "tooSmall" : null;
}
