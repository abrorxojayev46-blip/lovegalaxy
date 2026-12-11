import type { SamplingSettings } from "./types";

/**
 * Image analysis for the particle portrait.
 *
 * Produces per-pixel maps on a small analysis copy of the photo (≤ ~640 px):
 *  - luminance (contrast-stretched on the SUBJECT, so dark skin / dark photos stay visible)
 *  - edge magnitude (Sobel on a blurred image → facial contours, eyes, lips, hairline)
 *  - background probability (border-colour clusters + connectivity to the border)
 *  - subject focus (soft ellipse around the detected subject)
 *  - importance = the density field the Poisson-disk sampler follows
 */

export interface AnalysisMaps {
  width: number;
  height: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  /** Raw luminance, 0 – 1. */
  lum: Float32Array;
  /** Contrast-stretched, detail-enhanced luminance, 0 – 1. */
  tone: Float32Array;
  /** Skin likelihood, 0 – 1 (keeps skin tones faithful when tinting). */
  skin: Float32Array;
  edge: Float32Array;
  background: Float32Array;
  focus: Float32Array;
  importance: Float32Array;
  /** Subject centre in pixels. */
  center: [number, number];
  backgroundFraction: number;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Separable box blur (running sums), O(n) regardless of radius. Applied twice ≈ gaussian. */
export function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const r = Math.round(radius);
  // Horizontal
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[row + Math.min(w - 1, Math.max(0, i))]!;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      const add = Math.min(w - 1, x + r + 1);
      const sub = Math.max(0, x - r);
      acc += src[row + add]! - src[row + sub]!;
    }
  }
  // Vertical
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[Math.min(h - 1, Math.max(0, i)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      const add = Math.min(h - 1, y + r + 1);
      const sub = Math.max(0, y - r);
      acc += tmp[add * w + x]! - tmp[sub * w + x]!;
    }
  }
  return out;
}

export function gaussianBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  return boxBlur(boxBlur(src, w, h, radius), w, h, radius);
}

/** Weighted percentile of values in [0, 1] using a 1024-bin histogram. */
export function percentile(values: Float32Array, p: number, weights?: Float32Array): number {
  const bins = new Float64Array(1024);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const wgt = weights ? weights[i]! : 1;
    if (wgt <= 0) continue;
    const idx = Math.min(1023, Math.max(0, Math.floor(values[i]! * 1023)));
    bins[idx]! += wgt;
    total += wgt;
  }
  if (total === 0) return 0;
  const goal = total * p;
  let acc = 0;
  for (let i = 0; i < 1024; i++) {
    acc += bins[i]!;
    if (acc >= goal) return i / 1023;
  }
  return 1;
}

/** Sobel gradient magnitude, normalised by its 98th percentile and clamped to [0, 1]. */
export function sobel(lum: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(lum.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = lum[i - w - 1]!, t = lum[i - w]!, tr = lum[i - w + 1]!;
      const l = lum[i - 1]!, r = lum[i + 1]!;
      const bl = lum[i + w - 1]!, b = lum[i + w]!, br = lum[i + w + 1]!;
      const gx = tr + 2 * r + br - tl - 2 * l - bl;
      const gy = bl + 2 * b + br - tl - 2 * t - tr;
      out[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  let max = 0;
  for (let i = 0; i < out.length; i++) if (out[i]! > max) max = out[i]!;
  if (max === 0) return out;
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / max;
  const p98 = Math.max(percentile(out, 0.98), 1e-4);
  for (let i = 0; i < out.length; i++) out[i] = clamp01(out[i]! / p98);
  return out;
}

const BINS = 16; // per channel → 4096 colour bins
const binOf = (r: number, g: number, b: number): number => {
  const q = (v: number) => Math.min(BINS - 1, (v * BINS) | 0);
  return (q(r) * BINS + q(g)) * BINS + q(b);
};

/** Blur a 3-D colour histogram so similar colours share evidence. */
function smoothHistogram(hist: Float32Array): Float32Array {
  let cur = hist;
  for (let axis = 0; axis < 3; axis++) {
    const out = new Float32Array(cur.length);
    const stride = axis === 0 ? BINS * BINS : axis === 1 ? BINS : 1;
    for (let i = 0; i < cur.length; i++) {
      const coord = Math.floor(i / stride) % BINS;
      let v = cur[i]! * 0.5;
      v += (coord > 0 ? cur[i - stride]! : cur[i]!) * 0.25;
      v += (coord < BINS - 1 ? cur[i + stride]! : cur[i]!) * 0.25;
      out[i] = v;
    }
    cur = out;
  }
  return cur;
}

/**
 * Background probability per pixel — a light, GrabCut-style colour model.
 *
 * 1. Seeds: background = top/left/right border band (the bottom is skipped:
 *    the body usually touches it). Foreground = a central ellipse.
 * 2. Build smoothed colour histograms for both and classify every pixel by
 *    likelihood ratio, combined with a spatial prior (centre → subject).
 * 3. Re-estimate both colour models from the soft result and repeat.
 * 4. Keep only background regions CONNECTED to the border, so a red lip inside
 *    a face is never removed just because the backdrop is also red.
 */
export function estimateBackground(
  r: Float32Array,
  g: Float32Array,
  b: Float32Array,
  w: number,
  h: number,
): Float32Array {
  const n = w * h;
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const bins = new Uint16Array(n);
  for (let i = 0; i < n; i++) bins[i] = binOf(r[i]!, g[i]!, b[i]!);

  // Spatial prior: 0 at centre (subject), → 1 towards the top/left/right edges.
  const prior = new Float32Array(n);
  const seedBg = new Uint8Array(n);
  const seedFg = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = (x - w * 0.5) / (w * 0.5);
      const dy = (y - h * 0.46) / (h * 0.62);
      const d = Math.sqrt(dx * dx + (dy < 0 ? dy * dy : dy * dy * 0.35));
      prior[i] = smoothstep(0.35, 1.05, d);
      if (y < band || x < band || x >= w - band) seedBg[i] = 1;
      const ex = (x - w * 0.5) / (w * 0.26);
      const ey = (y - h * 0.47) / (h * 0.3);
      if (ex * ex + ey * ey < 1) seedFg[i] = 1;
    }

  let pBg: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) pBg[i] = seedBg[i] ? 1 : seedFg[i] ? 0 : 0.5;

  for (let iter = 0; iter < 3; iter++) {
    const hb = new Float32Array(BINS * BINS * BINS);
    const hf = new Float32Array(BINS * BINS * BINS);
    let sb = 0, sf = 0;
    for (let i = 0; i < n; i++) {
      // First pass: only the seeds. Later passes: soft weights from the last result.
      const wb = iter === 0 ? seedBg[i]! : pBg[i]! * pBg[i]!;
      const wf = iter === 0 ? seedFg[i]! : (1 - pBg[i]!) * (1 - pBg[i]!);
      hb[bins[i]!]! += wb;
      hf[bins[i]!]! += wf;
      sb += wb;
      sf += wf;
    }
    const HB = smoothHistogram(hb);
    const HF = smoothHistogram(hf);
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const lb = HB[bins[i]!]! / Math.max(sb, 1) + 1e-6;
      const lf = HF[bins[i]!]! / Math.max(sf, 1) + 1e-6;
      const colourBg = lb / (lb + lf);
      // Combine colour evidence with the spatial prior (log-odds sum).
      const pr = 0.15 + 0.7 * prior[i]!;
      const odds = (colourBg / (1 - colourBg + 1e-6)) * (pr / (1 - pr));
      let v = odds / (1 + odds);
      if (seedBg[i]) v = Math.max(v, 0.85);
      next[i] = v;
    }
    pBg = gaussianBlur(next, w, h, 2);
  }
  const simBlur = pBg;

  // Flood fill from the top/left/right borders through background-like pixels.
  const connected = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const seed = (i: number) => {
    if (!connected[i] && simBlur[i]! > 0.5) {
      connected[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) seed(x);
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (sp > 0) {
    const i = stack[--sp]!;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  const bg = new Float32Array(w * h);
  for (let i = 0; i < bg.length; i++) bg[i] = connected[i] ? simBlur[i]! : 0;
  return gaussianBlur(bg, w, h, 2);
}

/** Soft elliptical focus around the subject's mass, biased toward the upper part (faces). */
export function subjectFocusMap(
  subject: Float32Array,
  w: number,
  h: number,
): { focus: Float32Array; center: [number, number] } {
  let sw = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = subject[y * w + x]!;
      sw += v;
      sx += v * x;
      sy += v * y;
    }
  const cx = sw > 0 ? sx / sw : w / 2;
  const cyMass = sw > 0 ? sy / sw : h / 2;
  let vx = 0, vy = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = subject[y * w + x]!;
      vx += v * (x - cx) ** 2;
      vy += v * (y - cyMass) ** 2;
    }
  const sdx = Math.max(w * 0.12, Math.sqrt(sw > 0 ? vx / sw : (w * w) / 12));
  const sdy = Math.max(h * 0.12, Math.sqrt(sw > 0 ? vy / sw : (h * h) / 12));
  const cy = Math.max(h * 0.2, cyMass - sdy * 0.35);
  const rx = sdx * 1.5;
  const ry = sdy * 1.5;
  const focus = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      focus[y * w + x] = Math.exp(-0.5 * (dx * dx + dy * dy));
    }
  return { focus, center: [cx, cy] };
}

export function analyzeImage(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  settings: SamplingSettings,
): AnalysisMaps {
  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = pixels[i * 4]! / 255, G = pixels[i * 4 + 1]! / 255, B = pixels[i * 4 + 2]! / 255;
    r[i] = R;
    g[i] = G;
    b[i] = B;
    lum[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  }

  const background = estimateBackground(r, g, b, w, h);
  const subject = new Float32Array(n);
  let bgSum = 0;
  for (let i = 0; i < n; i++) {
    subject[i] = 1 - background[i]!;
    bgSum += background[i]!;
  }

  // Contrast stretch measured on the subject only.
  const lo = percentile(lum, 0.02, subject);
  const hi = Math.max(lo + 0.05, percentile(lum, 0.985, subject));
  const stretched = new Float32Array(n);
  for (let i = 0; i < n; i++) stretched[i] = clamp01((lum[i]! - lo) / (hi - lo));
  // Local-contrast boost (unsharp mask): eyes, lips, nostrils and hair strands keep
  // their definition once the image is made of discrete stars.
  const soft = gaussianBlur(stretched, w, h, 3);
  const tone = new Float32Array(n);
  for (let i = 0; i < n; i++) tone[i] = clamp01(stretched[i]! + 0.9 * (stretched[i]! - soft[i]!));

  // Skin likelihood (YCbCr box with soft edges, then smoothed).
  const skinRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = r[i]! * 255, G = g[i]! * 255, B = b[i]! * 255;
    const Y = 0.299 * R + 0.587 * G + 0.114 * B;
    const cb = 128 - 0.168736 * R - 0.331264 * G + 0.5 * B;
    const cr = 128 + 0.5 * R - 0.418688 * G - 0.081312 * B;
    const inCb = smoothstep(72, 80, cb) * (1 - smoothstep(124, 132, cb));
    const inCr = smoothstep(128, 136, cr) * (1 - smoothstep(170, 178, cr));
    skinRaw[i] = inCb * inCr * smoothstep(25, 45, Y);
  }
  const skin = gaussianBlur(skinRaw, w, h, 2);

  const blurredLum = gaussianBlur(lum, w, h, 1);
  const edge = sobel(blurredLum, w, h);
  const { focus, center } = subjectFocusMap(subject, w, h);

  const gamma = 0.55 + settings.brightnessResponse * 1.05;
  const edgeW = clamp01(settings.edgeDetail) * 0.75;
  const bgKeep = clamp01(settings.backgroundVisibility);
  const focusAmt = clamp01(settings.subjectFocus);
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const tt = tone[i]!;
    // Soft knee: the brightest highlights get a little less density than linear.
    const t = Math.pow(tt > 0.8 ? 0.8 + (tt - 0.8) * 0.5 : tt, gamma);
    let v = (0.1 + 0.9 * t) * (1 - edgeW) + edge[i]! * edgeW;
    v *= 1 - background[i]! * (1 - bgKeep);
    v *= 1 - focusAmt * (1 - (0.22 + 0.78 * focus[i]!));
    // Faces deserve the most stars: extra density on skin keeps eyes, nose and lips
    // defined and avoids grain on darker skin tones.
    v *= 1 + 0.6 * skin[i]!;
    // Thin out towards the photo edges (no hard rectangle).
    const x = i % w, y = (i - x) / w;
    const d = Math.min(x / w, 1 - x / w, y / h, 1 - y / h);
    v *= 0.15 + 0.85 * smoothstep(0, 0.08, d);
    raw[i] = v;
  }
  // Light smoothing only — heavier blur here is what made portraits look soft.
  const importance = boxBlur(raw, w, h, 1);
  const top = Math.max(percentile(importance, 0.995), 1e-4);
  for (let i = 0; i < n; i++) importance[i] = clamp01(importance[i]! / top);

  return {
    width: w,
    height: h,
    r,
    g,
    b,
    lum,
    tone,
    skin,
    edge,
    background,
    focus,
    importance,
    center,
    backgroundFraction: bgSum / n,
  };
}
