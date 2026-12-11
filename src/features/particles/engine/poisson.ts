import type { Rng } from "./rng";

/**
 * Variable-radius Poisson-disk sampling (Bridson's algorithm generalised to a
 * spatially varying radius).
 *
 * Every accepted point p carries a radius r(p) = c / sqrt(I(p)), where I is the
 * importance (density) map. A candidate q is accepted only if no existing point
 * lies within r(q). This gives a genuine blue-noise distribution: no clumps,
 * no grid, but locally the density follows the photo (≈ I / c²).
 *
 * Very-low-importance regions use the radius at `minImportance` and are then
 * thinned stochastically, so empty backgrounds really become empty while the
 * remaining points keep their spacing.
 */
export interface PoissonOptions {
  width: number;
  height: number;
  importance: Float32Array;
  targetCount: number;
  rng: Rng;
  /** Candidates tried around each active point (Bridson's k). */
  attempts?: number;
  minImportance?: number;
  /** Packing constant: expected density ≈ KAPPA · I / c². Calibrated by tests. */
  kappa?: number;
}

export interface PoissonResult {
  x: Float32Array;
  y: Float32Array;
  count: number;
  attempts: number;
  runs: number;
  /** Final radius constant c (pixels at importance 1). */
  radiusScale: number;
}

export const POISSON_KAPPA = 0.62;

interface RunOutput {
  x: Float32Array;
  y: Float32Array;
  count: number;
  attempts: number;
}

function runOnce(opts: Required<PoissonOptions>, c: number): RunOutput {
  const { width: w, height: h, importance, rng, attempts: k, minImportance } = opts;
  const rMin = c; // importance is normalised to max 1
  const cell = rMin / Math.SQRT2;
  const gw = Math.ceil(w / cell) + 1;
  const gh = Math.ceil(h / cell) + 1;
  const grid = new Int32Array(gw * gh).fill(-1);

  const capacity = Math.ceil(opts.targetCount * 2.2) + 64;
  const px = new Float32Array(capacity);
  const py = new Float32Array(capacity);
  const active = new Int32Array(capacity);
  let activeLen = 0;
  let count = 0;
  let tries = 0;

  const radiusAt = (x: number, y: number): number => {
    const ix = Math.min(w - 1, Math.max(0, x | 0));
    const iy = Math.min(h - 1, Math.max(0, y | 0));
    const imp = importance[iy * w + ix]!;
    return c / Math.sqrt(imp > minImportance ? imp : minImportance);
  };

  const fits = (x: number, y: number, r: number): boolean => {
    const gx = (x / cell) | 0;
    const gy = (y / cell) | 0;
    const span = Math.ceil(r / cell);
    const x0 = Math.max(0, gx - span), x1 = Math.min(gw - 1, gx + span);
    const y0 = Math.max(0, gy - span), y1 = Math.min(gh - 1, gy + span);
    const r2 = r * r;
    for (let yy = y0; yy <= y1; yy++) {
      const row = yy * gw;
      for (let xx = x0; xx <= x1; xx++) {
        const idx = grid[row + xx]!;
        if (idx >= 0) {
          const dx = px[idx]! - x;
          const dy = py[idx]! - y;
          if (dx * dx + dy * dy < r2) return false;
        }
      }
    }
    return true;
  };

  const insert = (x: number, y: number): boolean => {
    if (count >= capacity) return false;
    px[count] = x;
    py[count] = y;
    grid[((y / cell) | 0) * gw + ((x / cell) | 0)] = count;
    active[activeLen++] = count;
    count++;
    return true;
  };

  // Several seeds so disconnected bright regions all get covered.
  const seeds = 48;
  for (let s = 0; s < seeds; s++) {
    const x = rng() * w;
    const y = rng() * h;
    if (fits(x, y, radiusAt(x, y))) insert(x, y);
  }

  while (activeLen > 0 && count < capacity) {
    const ai = (rng() * activeLen) | 0;
    const pi = active[ai]!;
    const ox = px[pi]!;
    const oy = py[pi]!;
    const rp = radiusAt(ox, oy);
    let placed = false;
    for (let t = 0; t < k; t++) {
      tries++;
      // Uniform in the annulus [r, 2r] by area.
      const rr = rp * Math.sqrt(1 + 3 * rng());
      const a = rng() * Math.PI * 2;
      const x = ox + Math.cos(a) * rr;
      const y = oy + Math.sin(a) * rr;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (fits(x, y, radiusAt(x, y))) {
        insert(x, y);
        placed = true;
        break;
      }
    }
    if (!placed) active[ai] = active[--activeLen]!;
  }

  // Stochastic thinning of the low-importance floor.
  let kept = 0;
  for (let i = 0; i < count; i++) {
    const ix = Math.min(w - 1, px[i]! | 0);
    const iy = Math.min(h - 1, py[i]! | 0);
    const imp = importance[iy * w + ix]!;
    if (imp >= minImportance || rng() < imp / minImportance) {
      px[kept] = px[i]!;
      py[kept] = py[i]!;
      kept++;
    }
  }
  return { x: px.subarray(0, kept), y: py.subarray(0, kept), count: kept, attempts: tries };
}

export function variablePoissonDisk(options: PoissonOptions): PoissonResult {
  const opts: Required<PoissonOptions> = {
    attempts: 20,
    minImportance: 0.035,
    kappa: POISSON_KAPPA,
    ...options,
  };
  let sumI = 0;
  for (let i = 0; i < opts.importance.length; i++) sumI += opts.importance[i]!;
  const target = Math.max(1, opts.targetCount);
  // Aim slightly high; any excess is trimmed by the caller with a random subset.
  let c = Math.sqrt((opts.kappa * Math.max(sumI, 1)) / (target * 1.04));

  let best: RunOutput | null = null;
  let usedC = c;
  let runs = 0;
  let totalAttempts = 0;
  for (let i = 0; i < 3; i++) {
    runs++;
    const out = runOnce(opts, c);
    totalAttempts += out.attempts;
    best = out;
    usedC = c;
    const ratio = out.count / target;
    if (ratio >= 0.97 && ratio <= 1.2) break;
    // density ∝ 1/c² → correct c by the square root of the miss.
    c *= Math.sqrt(Math.max(ratio, 0.05) / 1.06);
  }
  const result = best!;
  return {
    x: result.x,
    y: result.y,
    count: result.count,
    attempts: totalAttempts,
    runs,
    radiusScale: usedC,
  };
}
