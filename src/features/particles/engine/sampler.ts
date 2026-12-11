import { analyzeImage, clamp01 } from "./analysis";
import { galaxyColorAt, PASTEL } from "./nebula";

import { variablePoissonDisk } from "./poisson";
import { createRng, gaussian, shuffleIndices } from "./rng";
import { PARTICLE_KIND, type ParticleData, type SamplingSettings } from "./types";

/** Share of particles that are decorative "cosmic dust" instead of portrait stars. */
export const DUST_FRACTION = 0.06;
/** Share of portrait stars promoted to bright, flaring stars. */
export const BRIGHT_FRACTION = 0.012;

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

function bilinear(map: Float32Array, w: number, h: number, x: number, y: number): number {
  const fx = Math.min(w - 1.001, Math.max(0, x - 0.5));
  const fy = Math.min(h - 1.001, Math.max(0, y - 0.5));
  const x0 = fx | 0, y0 = fy | 0;
  const tx = fx - x0, ty = fy - y0;
  const i = y0 * w + x0;
  const a = map[i]!, b = map[i + 1]!, c = map[i + w]!, d = map[i + w + 1]!;
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/**
 * Converts RGBA pixels into portrait particles.
 * Pure function: runs in a Web Worker, on the main thread as a fallback, or in Node for tests.
 */
export function samplePortrait(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  requestedCount: number,
  settings: SamplingSettings,
  seed: number,
): ParticleData {
  const t0 = now();
  const rng = createRng(seed);
  const maps = analyzeImage(pixels, width, height, settings);
  const t1 = now();

  const count = Math.max(200, Math.round(requestedCount));
  const coreTarget = Math.round(count * (1 - DUST_FRACTION));
  const poisson = variablePoissonDisk({
    width,
    height,
    importance: maps.importance,
    targetCount: coreTarget,
    rng,
  });

  // EXACT count (all shapes share one star index): keep a random subset if Poisson
  // produced more, reuse random points with a tiny jitter if it produced fewer.
  const available = Math.max(1, poisson.count);
  const order = new Uint32Array(available);
  for (let i = 0; i < order.length; i++) order[i] = i;
  shuffleIndices(order, rng);
  const coreCount = coreTarget;
  const dustCount = Math.max(0, count - coreTarget);
  const total = coreCount + dustCount;

  const target = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  const tint = new Float32Array(total * 4);
  const size = new Float32Array(total);
  const params = new Float32Array(total * 4);

  const aspect = width / height;
  const toWorldX = (px: number) => (px / width - 0.5) * 2 * aspect;
  const toWorldY = (py: number) => -(py / height - 0.5) * 2;
  const focusX = toWorldX(maps.center[0]);
  const focusY = toWorldY(maps.center[1]);
  const maxDist = Math.hypot(aspect + Math.abs(focusX), 1 + Math.abs(focusY));

  // Colour straight from the photo (bilinear) — blurring here softened fine detail.
  const rB = maps.r;
  const gB = maps.g;
  const bB = maps.b;

  // Soft fade towards the photo's edges so no rectangular border is visible.
  const feather = (px: number, py: number) => {
    const d = Math.min(px / width, 1 - px / width, py / height, 1 - py / height);
    const t = clamp01(d / 0.09);
    return t * t * (3 - 2 * t);
  };

  const brightScore = new Float32Array(coreCount);
  for (let n = 0; n < coreCount; n++) {
    const padded = n >= poisson.count;
    const src = padded ? order[Math.floor(rng() * available)]! : order[n]!;
    const px = poisson.count ? Math.min(width - 0.01, Math.max(0, poisson.x[src]! + (padded ? gaussian(rng) * 0.6 : 0))) : rng() * width;
    const py = poisson.count ? Math.min(height - 0.01, Math.max(0, poisson.y[src]! + (padded ? gaussian(rng) * 0.6 : 0))) : rng() * height;
    const lum = clamp01(bilinear(maps.lum, width, height, px, py));
    const tone = clamp01(bilinear(maps.tone, width, height, px, py));

    target[n * 3] = toWorldX(px);
    target[n * 3 + 1] = toWorldY(py);
    // Subtle relief: brighter areas sit slightly closer → parallax depth.
    target[n * 3 + 2] = (tone - 0.5) * 0.12 + gaussian(rng) * 0.01;

    // Colour: keep the photo's real hue and brightness. Only very dark tones are
    // lifted a little so hair and shadows stay visible as dim stars; skin tones
    // stay faithful for every person.
    let cr = bilinear(rB, width, height, px, py);
    let cg = bilinear(gB, width, height, px, py);
    let cb = bilinear(bB, width, height, px, py);
    const l = Math.max(0.2126 * cr + 0.7152 * cg + 0.0722 * cb, 0.02);
    // Minimum visible brightness (lets tints glow in hair/shadows) — almost none on skin,
    // so darker skin tones are never lightened.
    const skinHere = clamp01(bilinear(maps.skin, width, height, px, py));
    const floorLum = (0.16 + 0.1 * tone) * (1 - 0.75 * skinHere);
    let targetLum = l < floorLum ? l + (floorLum - l) * 0.85 : l + (Math.min(1, l * 1.08) - l) * 0.5;
    // Soft highlight knee: very bright areas are denser too, so tame them to avoid washing out.
    if (targetLum > 0.7) targetLum = 0.7 + (targetLum - 0.7) * 0.45;
    // Background stars are dimmed by the same visibility setting that thins them.
    const bg = clamp01(bilinear(maps.background, width, height, px, py));
    const bgDim = 1 - bg * (1 - settings.backgroundVisibility) * 0.85;
    // Real starfields vary in brightness; uniform dots read as a print filter.
    const intensity = (0.86 + 0.24 * rng()) * bgDim * feather(px, py);
    // Density compensation: bright areas already get MORE stars, so each star there is
    // a little dimmer. Without this, light skin and highlights add up to flat white.
    const impHere = Math.max(bilinear(maps.importance, width, height, px, py), 0.08);
    const densityComp = Math.min(2.2, Math.max(0.45, Math.pow(0.4 / impHere, 0.6)));
    const k = (targetLum / l) * intensity * densityComp;
    cr *= k;
    cg *= k;
    cb *= k;
    // Scale (never clip) so the hue cannot shift towards orange or yellow.
    const peak = Math.max(cr, cg, cb);
    if (peak > 1) {
      cr /= peak;
      cg /= peak;
      cb /= peak;
    }
    color[n * 3] = cr;
    color[n * 3 + 1] = cg;
    color[n * 3 + 2] = cb;

    // Mostly small stars (detail) with ~15 % medium ones (sparkle), never large blobs.
    const magnitude = rng() < 0.15 ? 1.15 + rng() * 0.35 : 0.72 + rng() * 0.33;
    size[n] = (0.68 + 0.42 * tone) * magnitude * (0.75 + 0.25 * feather(px, py));

    // Pastel tint by tone band: shadows → lavender/purple/blue, mid-tones → pink/lavender/
    // light blue/cyan, highlights → cyan/blush. Gentle on skin so it stays faithful.
    const skin = skinHere;
    const pick = rng();
    const tc =
      tone < 0.33
        ? pick < 0.45 ? PASTEL.lavender : pick < 0.8 ? PASTEL.lightPurple : PASTEL.lightBlue
        : tone < 0.7
          ? pick < 0.35 ? PASTEL.pink : pick < 0.6 ? PASTEL.lavender : pick < 0.82 ? PASTEL.lightBlue : PASTEL.cyan
          : pick < 0.45 ? PASTEL.cyan : pick < 0.75 ? PASTEL.blush : PASTEL.lightBlue;
    tint[n * 4] = tc[0];
    tint[n * 4 + 1] = tc[1];
    tint[n * 4 + 2] = tc[2];
    // Strong photo colours (a red hat, lips, a blue dress) carry identity: tint them less.
    const pr = bilinear(maps.r, width, height, px, py), pg = bilinear(maps.g, width, height, px, py), pb = bilinear(maps.b, width, height, px, py);
    const pmax = Math.max(pr, pg, pb), pmin = Math.min(pr, pg, pb);
    const photoSat = pmax > 0.05 ? (pmax - pmin) / pmax : 0;
    tint[n * 4 + 3] = clamp01((0.75 - 0.57 * skin) * (1 - 0.75 * photoSat) * (0.8 + 0.4 * rng()));

    const dx = target[n * 3]! - focusX;
    const dy = target[n * 3 + 1]! - focusY;
    const delay = clamp01((Math.hypot(dx, dy) / maxDist) * 0.8 + rng() * 0.2);
    params[n * 4] = rng() * Math.PI * 2;
    params[n * 4 + 1] = 0.55 + rng() * 1.7;
    params[n * 4 + 2] = delay;
    params[n * 4 + 3] = PARTICLE_KIND.core;
    brightScore[n] = lum * (0.45 + 0.55 * rng());
  }

  // Promote the brightest few portrait stars to flaring "bright stars".
  const brightCount = Math.round(coreCount * BRIGHT_FRACTION);
  if (brightCount > 0) {
    const idx = Array.from({ length: coreCount }, (_, i) => i);
    idx.sort((a, b) => brightScore[b]! - brightScore[a]!);
    for (let i = 0; i < brightCount; i++) {
      const n = idx[i]!;
      params[n * 4 + 3] = PARTICLE_KIND.bright;
      size[n] = size[n]! * 1.8;
    }
  }

  // Cosmic dust: faint stars around the portrait for atmosphere.
  for (let d = 0; d < dustCount; d++) {
    const n = coreCount + d;
    target[n * 3] = (rng() * 2 - 1) * (aspect * 1.35 + 0.25);
    target[n * 3 + 1] = (rng() * 2 - 1) * 1.3;
    target[n * 3 + 2] = gaussian(rng) * 0.25;
    const [dr, dg, db] = galaxyColorAt(0.3 + rng() * 0.7, rng());
    const dim = 0.55 + rng() * 0.35;
    color[n * 3] = dr * dim;
    color[n * 3 + 1] = dg * dim;
    color[n * 3 + 2] = db * dim;
    tint[n * 4 + 3] = 0;
    size[n] = 0.35 + rng() * 0.45;
    params[n * 4] = rng() * Math.PI * 2;
    params[n * 4 + 1] = 0.4 + rng() * 1.6;
    params[n * 4 + 2] = rng();
    params[n * 4 + 3] = PARTICLE_KIND.dust;
  }

  // Shuffle so that ANY prefix of the buffers is an even subsample of the whole
  // portrait — lets the renderer drop quality instantly via its draw range.
  const perm = new Uint32Array(total);
  for (let i = 0; i < total; i++) perm[i] = i;
  shuffleIndices(perm, rng);
  const reorder = (src: Float32Array, stride: number) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < total; i++) {
      const s = perm[i]! * stride;
      for (let c = 0; c < stride; c++) out[i * stride + c] = src[s + c]!;
    }
    return out;
  };

  const worldArea = 2 * aspect * 2;
  const t2 = now();
  return {
    count: total,
    coreCount,
    target: reorder(target, 3),
    color: reorder(color, 3),
    tint: reorder(tint, 4),
    size: reorder(size, 1),
    params: reorder(params, 4),
    aspect,
    spacing: Math.sqrt(worldArea / Math.max(coreCount, 1)),
    focus: [focusX, focusY],
    stats: {
      analysisWidth: width,
      analysisHeight: height,
      requested: count,
      produced: total,
      poissonAttempts: poisson.attempts,
      poissonRuns: poisson.runs,
      analysisMs: Math.round(t1 - t0),
      samplingMs: Math.round(t2 - t1),
      totalMs: Math.round(t2 - t0),
      backgroundFraction: maps.backgroundFraction,
    },
  };
}
