/** Long side of the analysis copy. Sampling cost depends on this, never on the original photo size. */
export const ANALYSIS_MAX_SIDE = 720;

export type ImageSource = Blob | string;

/**
 * Loads a URL through an <img> element.
 *
 * We deliberately do NOT use fetch(): strict hosts (e.g. sandboxed viewers with a
 * Content-Security-Policy whose connect-src excludes data:/blob:) block fetch of
 * data: URLs, while image loading (img-src) is allowed. Mobile regression found
 * on a physical Android phone, 2026-12-11.
 */
function loadViaImg(url: string, crossOrigin: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin && !url.startsWith("data:") && !url.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be loaded"));
    img.src = url;
  });
}

/** Decodes a photo with correct EXIF orientation. */
export async function decodeImage(source: ImageSource): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof source === "string") {
    // Browsers apply EXIF orientation to <img> by default (image-orientation: from-image).
    return loadViaImg(source, true);
  }
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(source, { imageOrientation: "from-image" });
    } catch {
      /* fall through to <img> decoding (older Safari / unusual encodings) */
    }
  }
  const url = URL.createObjectURL(source);
  try {
    return await loadViaImg(url, false);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function imageSize(img: ImageBitmap | HTMLImageElement): { width: number; height: number } {
  return "naturalWidth" in img ? { width: img.naturalWidth, height: img.naturalHeight } : { width: img.width, height: img.height };
}

/** Draws the photo into a small canvas and returns its pixels for analysis. */
export function toAnalysisImageData(img: ImageBitmap | HTMLImageElement, maxSide = ANALYSIS_MAX_SIDE): ImageData {
  const { width, height } = imageSize(img);
  if (!width || !height) throw new Error("Image has no size");
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}
