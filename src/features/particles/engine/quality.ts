import type { QualityTier } from "./types";

export interface TierConfig {
  count: number;
  dprCap: number;
  bloom: boolean;
}

export const TIER_CONFIG: Record<QualityTier, TierConfig> = {
  // More stars at the same total glow area = finer detail and less grain. GPU fill
  // cost stays roughly constant because star size shrinks with spacing.
  low: { count: 30_000, dprCap: 1.5, bloom: false },
  medium: { count: 60_000, dprCap: 2, bloom: false },
  high: { count: 100_000, dprCap: 2, bloom: true },
  ultra: { count: 140_000, dprCap: 2, bloom: true },
};

/** Particle count for the Canvas 2D fallback (no WebGL). */
export const CANVAS_FALLBACK_COUNT = 3_500;

const ORDER: QualityTier[] = ["low", "medium", "high", "ultra"];

export function lowerTier(t: QualityTier): QualityTier | null {
  const i = ORDER.indexOf(t);
  return i > 0 ? ORDER[i - 1]! : null;
}

export interface DeviceInfo {
  coarsePointer: boolean;
  shortSide: number;
  cores: number;
  memoryGb: number | undefined;
  gpu: string;
}

const SOFTWARE_GPU = /swiftshader|llvmpipe|software|basic render/i;
const STRONG_GPU = /nvidia|geforce|rtx|radeon|amd|apple m\d|apple gpu/i;

/** First guess from device capabilities; the runtime monitor corrects it from real frame times. */
export function initialTier(d: DeviceInfo): QualityTier {
  if (SOFTWARE_GPU.test(d.gpu)) return "low";
  const mobile = d.coarsePointer && d.shortSide < 820;
  if (mobile) {
    if (d.memoryGb !== undefined && d.memoryGb <= 3) return "low";
    if (d.cores <= 4) return "low";
    return "medium";
  }
  if (d.cores >= 8 && STRONG_GPU.test(d.gpu)) return "ultra";
  return "high";
}

export function readDeviceInfo(gl: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceInfo {
  let gpu = "";
  if (gl) {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
    shortSide: Math.min(window.screen?.width ?? window.innerWidth, window.screen?.height ?? window.innerHeight),
    cores: nav.hardwareConcurrency ?? 4,
    memoryGb: nav.deviceMemory,
    gpu,
  };
}

/**
 * Watches real frame times. If the median frame takes longer than the budget
 * (≈ below 45 fps) over a measurement window, it asks for a lower tier.
 * Windows are measured in TIME, not frames, so a very slow device reacts
 * within ~2.5 s instead of waiting for hundreds of slow frames.
 * It never upgrades: on 60 Hz screens rAF timing cannot reveal spare headroom,
 * and oscillating quality looks worse than a stable, slightly lower tier.
 */
export class FrameMonitor {
  private samples: number[] = [];
  private elapsed = 0;
  private warmupLeft: number;
  private cooldownLeft = 0;

  constructor(
    private readonly budgetMs = 22,
    private readonly windowMs = 1500,
    private readonly warmupMs = 1000,
    private readonly minFrames = 12,
  ) {
    this.warmupLeft = warmupMs;
  }

  reset(): void {
    this.samples = [];
    this.elapsed = 0;
    this.warmupLeft = this.warmupMs;
  }

  /** Returns true when the device is too slow for the current tier. */
  push(dtMs: number): boolean {
    if (dtMs <= 0 || dtMs > 1000) return false; // tab switch / debugger pause
    if (this.warmupLeft > 0) {
      this.warmupLeft -= dtMs;
      return false;
    }
    if (this.cooldownLeft > 0) {
      this.cooldownLeft -= dtMs;
      return false;
    }
    this.samples.push(dtMs);
    this.elapsed += dtMs;
    if (this.elapsed < this.windowMs || this.samples.length < this.minFrames) return false;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    this.samples = [];
    this.elapsed = 0;
    if (median > this.budgetMs) {
      // Give the new tier (and its background re-sample) time to settle.
      this.cooldownLeft = 1500;
      return true;
    }
    return false;
  }
}
