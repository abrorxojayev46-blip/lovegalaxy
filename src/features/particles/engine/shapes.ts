import { variablePoissonDisk } from "./poisson";
import { createRng, gaussian, shuffleIndices } from "./rng";
import { PARTICLE_KIND, type ShapeSample } from "./types";

/** Share of a shape's stars used as faint sparkle around it. */
export const SHAPE_DUST_FRACTION = 0.06;

/**
 * Samples EXACTLY `count` stars from a drawn mask (e.g. the envelope or the letter
 * drawn in light on black). Brighter mask pixels get more stars (same blue-noise
 * Poisson-disk sampler as the portrait) and the stars take the mask's colours.
 * Pure function: runs in the Web Worker or in Node for tests.
 */
export function sampleShape(pixels: Uint8ClampedArray, width: number, height: number, count: number, seed: number): ShapeSample {
  const rng = createRng(seed);
  const n = width * height;
  const importance = new Float32Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    const a = pixels[i * 4 + 3]! / 255;
    const v = ((pixels[i * 4]! + pixels[i * 4 + 1]! + pixels[i * 4 + 2]!) / 765) * a;
    importance[i] = v;
    if (v > max) max = v;
  }
  if (max > 0) for (let i = 0; i < n; i++) importance[i] = importance[i]! / max;

  const total = Math.max(50, Math.round(count));
  const coreTarget = Math.round(total * (1 - SHAPE_DUST_FRACTION));
  // Low floor: empty mask background gets (almost) no sampling budget.
  const poisson = variablePoissonDisk({ width, height, importance, targetCount: coreTarget, rng, minImportance: 0.004 });

  // Shortfall (thin strokes, tiny shapes): fill with brightness-weighted random points ON the mask.
  const extraX: number[] = [], extraY: number[] = [];
  if (poisson.count < coreTarget && max > 0) {
    const cdf = new Float64Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      acc += importance[i]! > 0.035 ? importance[i]! : 0;
      cdf[i] = acc;
    }
    for (let k = poisson.count; k < coreTarget && acc > 0; k++) {
      const r = rng() * acc;
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid]! < r) lo = mid + 1;
        else hi = mid;
      }
      extraX.push((lo % width) + rng());
      extraY.push(Math.floor(lo / width) + rng());
    }
  }
  const available = Math.max(1, poisson.count);

  const uv = new Float32Array(total * 2);
  const colors = new Float32Array(total * 3);
  const sizes = new Float32Array(total);
  const delays = new Float32Array(total);
  const kinds = new Float32Array(total);

  const order = new Uint32Array(available);
  for (let i = 0; i < available; i++) order[i] = i;
  shuffleIndices(order, rng);
  const score = new Float32Array(coreTarget);

  for (let k = 0; k < coreTarget; k++) {
    // Exact count: Poisson points first, then the weighted fill, then (last resort) jittered reuse.
    let x: number, y: number;
    if (k < poisson.count) {
      const src = order[k]!;
      x = poisson.x[src]!;
      y = poisson.y[src]!;
    } else if (k - poisson.count < extraX.length) {
      x = extraX[k - poisson.count]!;
      y = extraY[k - poisson.count]!;
    } else if (poisson.count) {
      const src = order[Math.floor(rng() * available)]!;
      x = poisson.x[src]! + gaussian(rng) * 0.6;
      y = poisson.y[src]! + gaussian(rng) * 0.6;
    } else {
      x = rng() * width;
      y = rng() * height;
    }
    x = Math.min(width - 0.01, Math.max(0, x));
    y = Math.min(height - 0.01, Math.max(0, y));
    const px = Math.min(width - 1, Math.max(0, x | 0));
    const py = Math.min(height - 1, Math.max(0, y | 0));
    const i = py * width + px;
    const a = pixels[i * 4 + 3]! / 255;
    uv[k * 2] = x / width;
    uv[k * 2 + 1] = y / height;
    colors[k * 3] = (pixels[i * 4]! / 255) * a;
    colors[k * 3 + 1] = (pixels[i * 4 + 1]! / 255) * a;
    colors[k * 3 + 2] = (pixels[i * 4 + 2]! / 255) * a;
    sizes[k] = rng() < 0.12 ? 1.15 + rng() * 0.3 : 0.72 + rng() * 0.33;
    // Gather from the centre outwards.
    const dx = x / width - 0.5, dy = y / height - 0.5;
    delays[k] = Math.min(1, Math.hypot(dx, dy) * 1.2 + rng() * 0.25);
    kinds[k] = PARTICLE_KIND.core;
    score[k] = importance[i]! * (0.5 + 0.5 * rng());
  }
  // A few flaring bright stars on the brightest strokes.
  const brightCount = Math.round(coreTarget * 0.012);
  const idx = Array.from({ length: coreTarget }, (_, i) => i).sort((p, q) => score[q]! - score[p]!);
  for (let b = 0; b < brightCount; b++) {
    const k = idx[b]!;
    kinds[k] = PARTICLE_KIND.bright;
    sizes[k] = sizes[k]! * 1.6;
  }
  // Faint sparkle around the shape.
  for (let k = coreTarget; k < total; k++) {
    uv[k * 2] = -0.12 + rng() * 1.24;
    uv[k * 2 + 1] = -0.12 + rng() * 1.24;
    const t = rng();
    colors[k * 3] = 0.3 + 0.15 * t;
    colors[k * 3 + 1] = 0.28 + 0.1 * t;
    colors[k * 3 + 2] = 0.45;
    sizes[k] = 0.4 + rng() * 0.4;
    delays[k] = rng();
    kinds[k] = PARTICLE_KIND.dust;
  }

  // Shuffle so any prefix is an even subsample (quality downgrades draw a prefix).
  const perm = new Uint32Array(total);
  for (let i = 0; i < total; i++) perm[i] = i;
  shuffleIndices(perm, rng);
  const re = (src: Float32Array, stride: number) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < total; i++) for (let c = 0; c < stride; c++) out[i * stride + c] = src[perm[i]! * stride + c]!;
    return out;
  };
  let sumI = 0;
  for (let i = 0; i < n; i++) sumI += importance[i]! > 0.035 ? 1 : 0;
  return {
    count: total,
    uv: re(uv, 2),
    colors: re(colors, 3),
    sizes: re(sizes, 1),
    delays: re(delays, 1),
    kinds: re(kinds, 1),
    spacingPx: Math.sqrt(Math.max(sumI, 1) / Math.max(coreTarget, 1)),
    maskWidth: width,
    maskHeight: height,
  };
}
