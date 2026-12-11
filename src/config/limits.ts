/**
 * Single source of truth for upload limits.
 *
 * The SAME constant is used by:
 *  - client validation of the picked file (before resizing),
 *  - the signed-upload API route (step 4),
 *  - the Supabase Storage bucket `file_size_limit` (migration in step 3 is
 *    generated from this value and checked by a unit test).
 *
 * The client also resizes/re-encodes photos (≤ 1600 px, WebP/JPEG), so real
 * uploads are typically well under 1 MB — but no layer ever accepts more than this.
 */
export const MAX_UPLOAD_MB = 10;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

/** Shortest side of an accepted photo, in pixels. */
export const MIN_IMAGE_DIMENSION = 300;
/** Long side after client/server re-encoding, in pixels. */
export const STORED_IMAGE_MAX_DIMENSION = 1600;
