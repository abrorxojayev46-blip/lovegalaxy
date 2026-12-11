import { describe, expect, it } from "vitest";
import { analyzeImage } from "@/features/particles/engine/analysis";
import { samplePortrait, DUST_FRACTION } from "@/features/particles/engine/sampler";
import { DEFAULT_SAMPLING } from "@/features/particles/engine/settings";
import { PARTICLE_KIND } from "@/features/particles/engine/types";
import { loadFixture, synthetic } from "./fixtures";

const portrait = loadFixture("portrait");

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

describe("samplePortrait on a real photograph", () => {
  const COUNT = 40_000;
  const data = samplePortrait(portrait.pixels, portrait.width, portrait.height, COUNT, DEFAULT_SAMPLING, 42);

  it("produces the requested number of particles", () => {
    expect(data.count / COUNT).toBeGreaterThan(0.97);
    expect(data.count).toBeLessThanOrEqual(COUNT);
    expect(data.target.length).toBe(data.count * 3);
    expect(data.params.length).toBe(data.count * 4);
  });

  it("is deterministic for a seed and varies across seeds", () => {
    const again = samplePortrait(portrait.pixels, portrait.width, portrait.height, COUNT, DEFAULT_SAMPLING, 42);
    const other = samplePortrait(portrait.pixels, portrait.width, portrait.height, COUNT, DEFAULT_SAMPLING, 43);
    expect(Array.from(again.target.subarray(0, 300))).toEqual(Array.from(data.target.subarray(0, 300)));
    expect(Array.from(other.target.subarray(0, 300))).not.toEqual(Array.from(data.target.subarray(0, 300)));
  });

  it("keeps all values in range", () => {
    for (let i = 0; i < data.count; i++) {
      const kind = data.params[i * 4 + 3]!;
      if (kind !== PARTICLE_KIND.dust) {
        expect(Math.abs(data.target[i * 3]!)).toBeLessThanOrEqual(data.aspect + 1e-3);
        expect(Math.abs(data.target[i * 3 + 1]!)).toBeLessThanOrEqual(1 + 1e-3);
      }
      const delay = data.params[i * 4 + 2]!;
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThanOrEqual(1);
    }
    for (const c of data.color) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });

  it("has the expected layer mix (portrait stars, bright stars, dust)", () => {
    let dust = 0, bright = 0;
    for (let i = 0; i < data.count; i++) {
      const k = data.params[i * 4 + 3]!;
      if (k === PARTICLE_KIND.dust) dust++;
      if (k === PARTICLE_KIND.bright) bright++;
    }
    expect(dust / data.count).toBeCloseTo(DUST_FRACTION, 2);
    expect(bright).toBeGreaterThan(100);
  });

  it("particle density reconstructs the image structure (correlates with importance)", () => {
    const maps = analyzeImage(portrait.pixels, portrait.width, portrait.height, DEFAULT_SAMPLING);
    const gx = 18, gy = 27;
    const counts = new Array<number>(gx * gy).fill(0);
    const imp = new Array<number>(gx * gy).fill(0);
    const area = new Array<number>(gx * gy).fill(0);
    for (let i = 0; i < data.count; i++) {
      if (data.params[i * 4 + 3] === PARTICLE_KIND.dust) continue;
      const u = (data.target[i * 3]! / data.aspect + 1) / 2;
      const v = (1 - data.target[i * 3 + 1]!) / 2;
      const cx = Math.min(gx - 1, Math.floor(u * gx));
      const cy = Math.min(gy - 1, Math.floor(v * gy));
      counts[cy * gx + cx]!++;
    }
    for (let y = 0; y < portrait.height; y++)
      for (let x = 0; x < portrait.width; x++) {
        const c = Math.min(gy - 1, Math.floor((y / portrait.height) * gy)) * gx + Math.min(gx - 1, Math.floor((x / portrait.width) * gx));
        imp[c]! += maps.importance[y * portrait.width + x]!;
        area[c]!++;
      }
    const r = pearson(counts, imp.map((v, i) => v / area[i]!));
    expect(r).toBeGreaterThan(0.9);
  });

  it("does not form a grid: sub-pixel positions are evenly spread", () => {
    const bins = new Array<number>(10).fill(0);
    let n = 0;
    for (let i = 0; i < data.count; i++) {
      if (data.params[i * 4 + 3] === PARTICLE_KIND.dust) continue;
      const px = ((data.target[i * 3]! / data.aspect + 1) / 2) * portrait.width;
      bins[Math.floor((px - Math.floor(px)) * 10)]!++;
      n++;
    }
    for (const b of bins) expect(Math.abs(b / (n / 10) - 1)).toBeLessThan(0.15);
  });

  it("samples 40k particles quickly enough for a worker", () => {
    expect(data.stats.totalMs).toBeLessThan(4_000);
  });
});

describe("background control", () => {
  const full = loadFixture("full-length");

  function backgroundShare(backgroundVisibility: number): number {
    const settings = { ...DEFAULT_SAMPLING, backgroundVisibility };
    const maps = analyzeImage(full.pixels, full.width, full.height, settings);
    const data = samplePortrait(full.pixels, full.width, full.height, 20_000, settings, 1);
    let inBg = 0, core = 0;
    for (let i = 0; i < data.count; i++) {
      if (data.params[i * 4 + 3] === PARTICLE_KIND.dust) continue;
      const px = Math.min(full.width - 1, Math.floor(((data.target[i * 3]! / data.aspect + 1) / 2) * full.width));
      const py = Math.min(full.height - 1, Math.floor(((1 - data.target[i * 3 + 1]!) / 2) * full.height));
      if (maps.background[py * full.width + px]! > 0.6) inBg++;
      core++;
    }
    return inBg / core;
  }

  it("background visibility 0 puts far fewer particles on the background than 1", () => {
    const hidden = backgroundShare(0);
    const shown = backgroundShare(1);
    expect(hidden).toBeLessThan(shown * 0.5);
  });

  it("detects a plain backdrop as background and the subject as foreground", () => {
    // Dark-blue backdrop with a bright disc "face" in the middle.
    const img = synthetic(200, 260, (x, y) => (Math.hypot(x - 100, y - 110) < 60 ? [220, 180, 160] : [20, 30, 70]));
    const maps = analyzeImage(img.pixels, img.width, img.height, DEFAULT_SAMPLING);
    expect(maps.background[5 * 200 + 5]!).toBeGreaterThan(0.8);
    expect(maps.background[110 * 200 + 100]!).toBeLessThan(0.05);
  });

  it("does not treat a red feature inside the face as background just because the backdrop is red", () => {
    const img = synthetic(200, 260, (x, y) => {
      if (Math.hypot(x - 100, y - 150) < 10) return [200, 30, 40]; // "lips"
      if (Math.hypot(x - 100, y - 130) < 60) return [230, 190, 170]; // face
      return [200, 30, 40]; // red backdrop
    });
    const maps = analyzeImage(img.pixels, img.width, img.height, DEFAULT_SAMPLING);
    expect(maps.background[150 * 200 + 100]!).toBeLessThan(0.1);
  });
});
