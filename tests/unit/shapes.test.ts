import { describe, expect, it } from "vitest";
import { generateGalaxy } from "@/features/particles/engine/galaxy";
import { samplePortrait } from "@/features/particles/engine/sampler";
import { DEFAULT_SAMPLING } from "@/features/particles/engine/settings";
import { sampleShape, SHAPE_DUST_FRACTION } from "@/features/particles/engine/shapes";
import { PARTICLE_KIND } from "@/features/particles/engine/types";
import { loadFixture, synthetic } from "./fixtures";

/** A white envelope outline + V-flap on black, like the mask drawn for the experience. */
function envelopeMask(w = 300, h = 200) {
  return synthetic(w, h, (x, y) => {
    const border = x < 6 || x > w - 7 || y < 6 || y > h - 7;
    const flap = Math.abs(y - (x < w / 2 ? (x / (w / 2)) * (h * 0.55) : ((w - x) / (w / 2)) * (h * 0.55))) < 3;
    return border || flap ? [230, 200, 255] : [0, 0, 0];
  });
}

describe("every shape uses exactly the same number of stars", () => {
  it("portrait, galaxy and mask shapes all return the requested count", () => {
    const p = loadFixture("portrait");
    for (const n of [5_000, 20_001, 30_000]) {
      expect(samplePortrait(p.pixels, p.width, p.height, n, DEFAULT_SAMPLING, 3).count).toBe(n);
      expect(generateGalaxy(n, 3).set.positions.length).toBe(n * 3);
      const m = envelopeMask();
      expect(sampleShape(m.pixels, m.width, m.height, n, 3).count).toBe(n);
    }
  });

  it("pads correctly even when the mask has very little area", () => {
    const tiny = synthetic(100, 100, (x, y) => (Math.hypot(x - 50, y - 50) < 4 ? [255, 255, 255] : [0, 0, 0]));
    const s = sampleShape(tiny.pixels, 100, 100, 5_000, 1);
    expect(s.count).toBe(5_000);
    let inside = 0;
    for (let i = 0; i < s.count; i++) {
      if (s.kinds[i] === PARTICLE_KIND.dust) continue;
      if (Math.hypot(s.uv[i * 2]! * 100 - 50, s.uv[i * 2 + 1]! * 100 - 50) < 6) inside++;
    }
    expect(inside / (s.count * (1 - SHAPE_DUST_FRACTION))).toBeGreaterThan(0.98);
  });
});

describe("shape sampling follows the drawn mask", () => {
  it("places core stars on the bright strokes, none in the empty interior", () => {
    const m = envelopeMask();
    const s = sampleShape(m.pixels, m.width, m.height, 8_000, 9);
    let onStroke = 0, core = 0;
    for (let i = 0; i < s.count; i++) {
      if (s.kinds[i] === PARTICLE_KIND.dust) continue;
      core++;
      const x = Math.min(m.width - 1, Math.floor(s.uv[i * 2]! * m.width));
      const y = Math.min(m.height - 1, Math.floor(s.uv[i * 2 + 1]! * m.height));
      if (m.pixels[(y * m.width + x) * 4]! > 0) onStroke++;
    }
    expect(onStroke / core).toBeGreaterThan(0.9);
  });

  it("takes the mask's colours", () => {
    const m = envelopeMask();
    const s = sampleShape(m.pixels, m.width, m.height, 4_000, 2);
    const i = Array.from(s.kinds).findIndex((k) => k === PARTICLE_KIND.core);
    expect(s.colors[i * 3 + 2]!).toBeGreaterThan(s.colors[i * 3 + 1]!); // lavender: blue > green
  });

  it("galaxy is deterministic per seed and stays in the unit disk", () => {
    const a = generateGalaxy(3_000, 5).set, b = generateGalaxy(3_000, 5).set;
    expect(Array.from(a.positions.subarray(0, 30))).toEqual(Array.from(b.positions.subarray(0, 30)));
    for (let i = 0; i < 3_000; i++) expect(Math.hypot(a.positions[i * 3]!, a.positions[i * 3 + 1]!)).toBeLessThan(1.6);
  });
});
