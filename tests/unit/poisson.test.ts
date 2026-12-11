import { describe, expect, it } from "vitest";
import { variablePoissonDisk } from "@/features/particles/engine/poisson";
import { createRng } from "@/features/particles/engine/rng";

function nearestNeighbourDistances(x: Float32Array, y: Float32Array, cell: number, w: number, h: number) {
  const gw = Math.ceil(w / cell) + 1;
  const gh = Math.ceil(h / cell) + 1;
  const buckets: number[][] = Array.from({ length: gw * gh }, () => []);
  for (let i = 0; i < x.length; i++) buckets[Math.floor(y[i]! / cell) * gw + Math.floor(x[i]! / cell)]!.push(i);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const gx = Math.floor(x[i]! / cell), gy = Math.floor(y[i]! / cell);
    let best = Infinity;
    for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2); yy++)
      for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++)
        for (const j of buckets[yy * gw + xx]!) {
          if (j === i) continue;
          best = Math.min(best, Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!));
        }
    out[i] = best;
  }
  return out;
}

function cv(values: Float64Array): number {
  const finite = Array.from(values).filter(Number.isFinite);
  const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
  const sd = Math.sqrt(finite.reduce((a, b) => a + (b - mean) ** 2, 0) / finite.length);
  return sd / mean;
}

describe("variable-radius Poisson-disk sampling", () => {
  it("hits the requested count on a uniform field", () => {
    for (const target of [2_000, 20_000]) {
      const w = 300, h = 400;
      const res = variablePoissonDisk({ width: w, height: h, importance: new Float32Array(w * h).fill(1), targetCount: target, rng: createRng(1) });
      expect(res.count / target).toBeGreaterThan(0.97);
      expect(res.count / target).toBeLessThan(1.21);
    }
  });

  it("never places two points closer than the disk radius (uniform field)", () => {
    const w = 300, h = 300;
    const res = variablePoissonDisk({ width: w, height: h, importance: new Float32Array(w * h).fill(1), targetCount: 5_000, rng: createRng(7) });
    const nn = nearestNeighbourDistances(res.x, res.y, res.radiusScale * 2, w, h);
    const min = Math.min(...Array.from(nn));
    expect(min).toBeGreaterThanOrEqual(res.radiusScale * 0.999);
  });

  it("is blue noise: nearest-neighbour spacing is far more regular than random points", () => {
    const w = 300, h = 300, n = 5_000;
    const res = variablePoissonDisk({ width: w, height: h, importance: new Float32Array(w * h).fill(1), targetCount: n, rng: createRng(3) });
    const rng = createRng(3);
    const rx = new Float32Array(res.count), ry = new Float32Array(res.count);
    for (let i = 0; i < res.count; i++) {
      rx[i] = rng() * w;
      ry[i] = rng() * h;
    }
    const cvPoisson = cv(nearestNeighbourDistances(res.x, res.y, res.radiusScale * 2, w, h));
    const cvRandom = cv(nearestNeighbourDistances(rx, ry, res.radiusScale * 2, w, h));
    // Random (white-noise) points: CV ≈ 0.52. Poisson-disk: typically < 0.2.
    expect(cvRandom).toBeGreaterThan(0.45);
    expect(cvPoisson).toBeLessThan(0.22);
  });

  it("follows the importance map (density ∝ importance)", () => {
    const w = 400, h = 300;
    const imp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) imp[y * w + x] = x < w / 2 ? 1 : 0.25;
    const res = variablePoissonDisk({ width: w, height: h, importance: imp, targetCount: 12_000, rng: createRng(5) });
    let left = 0, right = 0;
    for (let i = 0; i < res.count; i++) {
      if (res.x[i]! < w / 2) left++;
      else right++;
    }
    const ratio = left / right;
    expect(ratio).toBeGreaterThan(3);
    expect(ratio).toBeLessThan(5.2);
  });

  it("keeps spacing ≥ the smaller of the two radii with a varying field", () => {
    const w = 300, h = 300;
    const imp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) imp[y * w + x] = 0.1 + 0.9 * (x / w);
    const res = variablePoissonDisk({ width: w, height: h, importance: imp, targetCount: 6_000, rng: createRng(11) });
    const nn = nearestNeighbourDistances(res.x, res.y, res.radiusScale * 2, w, h);
    // Smallest possible radius anywhere is c (importance 1).
    expect(Math.min(...Array.from(nn))).toBeGreaterThanOrEqual(res.radiusScale * 0.999);
  });

  it("leaves zero-importance regions (hidden background) almost empty", () => {
    const w = 300, h = 300;
    const imp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) imp[y * w + x] = y < h / 2 ? 1 : 0;
    const res = variablePoissonDisk({ width: w, height: h, importance: imp, targetCount: 8_000, rng: createRng(9) });
    let bottom = 0;
    for (let i = 0; i < res.count; i++) if (res.y[i]! >= h / 2 + 2) bottom++;
    expect(bottom / res.count).toBeLessThan(0.01);
  });
});
