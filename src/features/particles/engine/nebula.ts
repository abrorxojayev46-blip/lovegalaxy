import { createRng, gaussian } from "./rng";

/**
 * Painted nebula layers for the galaxy scene.
 *
 * Drawn ONCE into small canvases (≈20–40 ms) and then shown as two textured
 * quads that rotate/scale on the GPU, so the rich, layered sky costs almost
 * nothing per frame on phones.
 */

/** LoveGalaxy pastel palette (sRGB 0–1). */
export const PASTEL = {
  lavender: [0.79, 0.71, 1.0],
  lightPurple: [0.71, 0.6, 1.0],
  pink: [1.0, 0.7, 0.86],
  lightBlue: [0.66, 0.82, 1.0],
  cyan: [0.56, 0.93, 1.0],
  blush: [1.0, 0.86, 0.94],
} as const;

type RGB = readonly [number, number, number] | readonly number[];

/** Push a colour away from grey (additive overlap of many stars desaturates towards white). */
export function saturate(c: readonly number[], amount: number): [number, number, number] {
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  const f = (v: number) => Math.min(1, Math.max(0, l + (v - l) * amount));
  return [f(c[0]!), f(c[1]!), f(c[2]!)];
}

/** Galaxy colour by radius (0 = core, 1 = rim): blush/pink core → lavender → blue/cyan rim. */
export function galaxyColorAt(r: number, rand: number, sat = 1.9): [number, number, number] {
  return saturate(galaxyBase(r, rand), sat);
}

function galaxyBase(r: number, rand: number): [number, number, number] {
  const stops: RGB[] = [PASTEL.blush, PASTEL.pink, PASTEL.lavender, PASTEL.lightPurple, PASTEL.lightBlue, PASTEL.cyan];
  const t = Math.min(0.999, Math.max(0, r * 0.85 + (rand - 0.5) * 0.45));
  const f = t * (stops.length - 1);
  const i = Math.floor(f);
  const a = stops[i]!, b = stops[Math.min(stops.length - 1, i + 1)]!;
  const k = f - i;
  return [a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k, a[2]! + (b[2]! - a[2]!) * k];
}

const css = (c: RGB, a: number) =>
  `rgba(${Math.round(c[0]! * 255)},${Math.round(c[1]! * 255)},${Math.round(c[2]! * 255)},${a.toFixed(3)})`;

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: RGB, a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(c, a));
  g.addColorStop(0.45, css(c, a * 0.45));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Texture extent in galaxy units: the quad spans [-NEBULA_EXTENT, NEBULA_EXTENT]. */
export const NEBULA_EXTENT = 1.3;

/** Spiral nebula aligned with the star arms (same spiral formula as the sampler). */
export function paintGalaxyNebula(size = 512, seed = 7): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rng = createRng(seed);
  const R = size / 2 / NEBULA_EXTENT;
  const cx = size / 2, cy = size / 2;
  // Opaque black base: the texture's RGB is then exactly the light that gets added
  // to the sky (transparent canvases get their colours amplified on GPU upload).
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";

  // Wide soft halo.
  blob(ctx, cx, cy, R * 1.25, saturate(PASTEL.lightPurple, 1.8), 0.12);
  blob(ctx, cx, cy, R * 0.7, saturate(PASTEL.pink, 1.8), 0.12);

  // Cloud lanes along the three arms.
  for (let arm = 0; arm < 3; arm++) {
    for (let s = 0; s < 150; s++) {
      const t = s / 150;
      const r = 0.08 + 0.95 * t;
      const theta = (arm * Math.PI * 2) / 3 + r * 4.2 + gaussian(rng) * 0.22;
      const x = cx + Math.cos(theta) * r * R + gaussian(rng) * R * 0.03;
      const y = cy - Math.sin(theta) * r * R + gaussian(rng) * R * 0.03; // canvas y points down
      const col = galaxyColorAt(r, rng(), 2.3);
      blob(ctx, x, y, R * (0.07 + 0.16 * t) * (0.6 + rng() * 0.8), col, 0.07 + 0.09 * (1 - 0.5 * t) * rng());
    }
  }
  // Faint inter-arm haze.
  for (let i = 0; i < 160; i++) {
    const r = Math.sqrt(rng()) * 1.1;
    const a = rng() * Math.PI * 2;
    blob(ctx, cx + Math.cos(a) * r * R, cy - Math.sin(a) * r * R, R * (0.1 + rng() * 0.2), galaxyColorAt(r, rng(), 2.2), 0.025);
  }

  // Dark dust lanes give the clouds depth and texture.
  ctx.globalCompositeOperation = "source-over";
  for (let arm = 0; arm < 3; arm++) {
    for (let s = 0; s < 40; s++) {
      const r = 0.2 + 0.8 * (s / 40);
      const theta = (arm * Math.PI * 2) / 3 + r * 4.2 - 0.3 + gaussian(rng) * 0.06;
      const x = cx + Math.cos(theta) * r * R, y = cy - Math.sin(theta) * r * R;
      const rad = R * (0.08 + 0.06 * r);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, "rgba(0,0,0,0.16)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  // Bright core and glowing dust specks.
  ctx.globalCompositeOperation = "lighter";
  blob(ctx, cx, cy, R * 0.24, saturate(PASTEL.pink, 1.6), 0.3);
  blob(ctx, cx, cy, R * 0.09, PASTEL.blush, 0.32);
  for (let i = 0; i < 900; i++) {
    const r = Math.pow(rng(), 0.7) * 1.1;
    const arm = Math.floor(rng() * 3);
    const theta = (arm * Math.PI * 2) / 3 + r * 4.2 + gaussian(rng) * 0.35;
    const x = cx + Math.cos(theta) * r * R, y = cy - Math.sin(theta) * r * R;
    ctx.fillStyle = css(galaxyColorAt(r, rng(), 2), 0.3 + rng() * 0.4);
    const d = 0.6 + rng() * 1.1;
    ctx.fillRect(x, y, d, d);
  }
  return canvas;
}

/** Screen-wide background haze: soft pastel light so the sky is never a flat black. */
export function paintSkyHaze(size = 256, seed = 11): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rng = createRng(seed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";
  const cols: RGB[] = [PASTEL.lavender, PASTEL.lightBlue, PASTEL.pink, PASTEL.lightPurple, PASTEL.cyan];
  for (let i = 0; i < 22; i++) {
    const c = saturate(cols[i % cols.length]!, 2.2);
    blob(ctx, rng() * size, rng() * size, size * (0.2 + rng() * 0.35), c, 0.035 + rng() * 0.04);
  }
  return canvas;
}
