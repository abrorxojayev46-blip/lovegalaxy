export type ColorMode = "pastel" | "original" | "golden" | "moonlight" | "rose";
export const COLOR_MODES: readonly ColorMode[] = ["pastel", "original", "golden", "moonlight", "rose"];

export type QualityTier = "low" | "medium" | "high" | "ultra";
export const QUALITY_TIERS: readonly QualityTier[] = ["low", "medium", "high", "ultra"];
export type QualityMode = "auto" | QualityTier;

/** Settings that change WHERE particles are placed (require re-sampling). */
export interface SamplingSettings {
  /** Particle count multiplier on top of the device tier (0.4 – 1.5). */
  density: number;
  /** How much of the detected background stays visible (0 = hidden, 1 = fully kept). */
  backgroundVisibility: number;
  /** Concentrates particles around the detected subject (0 = even, 1 = strong focus). */
  subjectFocus: number;
  /** Weight of edges / facial contours vs. pure brightness (0 – 1). */
  edgeDetail: number;
  /** Contrast of the brightness → density curve (0 = flat, 1 = strong). */
  brightnessResponse: number;
}

/** Settings that only change HOW particles look (instant, GPU uniforms). */
export interface VisualSettings {
  size: number; // 0.5 – 2
  glow: number; // 0 – 2
  speed: number; // 0.25 – 2
  twinkle: number; // 0 – 1
  colorMode: ColorMode;
  /** Touch / mouse influence strength (0 – 1.5). */
  interaction: number;
}

export interface ParticleSettings {
  version: 1;
  sampling: SamplingSettings;
  visual: VisualSettings;
}

export const PARTICLE_KIND = { core: 0, bright: 1, dust: 2 } as const;

/**
 * Flat, transferable particle buffers (structure of arrays).
 * World space: portrait height spans y ∈ [-1, 1]; x ∈ [-aspect, aspect].
 */
export interface ParticleData {
  count: number;
  coreCount: number;
  /** xyz per particle — final portrait position. */
  target: Float32Array;
  /** rgb per particle, 0 – 1 (sRGB) — colour in the portrait. */
  color: Float32Array;
  /** rgba per particle — pastel tint (rgb) and its strength (a) for the "pastel" colour mode. */
  tint: Float32Array;
  /** relative size per particle. */
  size: Float32Array;
  /** phase, twinkle frequency, formation delay (0 – 1), kind. */
  params: Float32Array;
  /** image width / height. */
  aspect: number;
  /** mean spacing between core particles, in world units. */
  spacing: number;
  /** Subject centre in world units (formation starts here). */
  focus: [number, number];
  stats: SamplingStats;
}

export interface SamplingStats {
  analysisWidth: number;
  analysisHeight: number;
  requested: number;
  produced: number;
  poissonAttempts: number;
  poissonRuns: number;
  analysisMs: number;
  samplingMs: number;
  totalMs: number;
  /** Fraction of the image classified as background (0 – 1). */
  backgroundFraction: number;
}

/** The shapes the same stars can take, in experience order. */
export type ShapeName = "galaxy" | "envelope" | "letter" | "portrait";

/**
 * One arrangement of ALL particles (same count and index order as every other set).
 * Galaxy positions are unit-disk coordinates transformed in the shader; all
 * other positions are world coordinates.
 */
export interface ShapeSet {
  name: ShapeName;
  positions: Float32Array; // xyz
  colors: Float32Array; // rgb
  sizes: Float32Array;
  delays: Float32Array; // arrival stagger 0–1
  kinds: Float32Array; // PARTICLE_KIND
  /** Positions are galaxy unit-disk coordinates (rotated + fitted to the screen on the GPU). */
  galaxy: boolean;
  /** Colours pass through the selected colour mode (photo portrait only). */
  graded: boolean;
}

/** A shape sampled from a drawn mask, in normalised coordinates of that mask (0–1). */
export interface ShapeSample {
  count: number;
  uv: Float32Array; // u, v per particle (dust may lie slightly outside 0–1)
  colors: Float32Array;
  sizes: Float32Array;
  delays: Float32Array;
  kinds: Float32Array;
  /** Mean spacing between core stars in mask pixels (for size balancing). */
  spacingPx: number;
  maskWidth: number;
  maskHeight: number;
}

export type SamplerRequest =
  | {
      type: "portrait";
      id: number;
      width: number;
      height: number;
      pixels: Uint8ClampedArray;
      count: number;
      seed: number;
      settings: SamplingSettings;
    }
  | {
      type: "shape";
      id: number;
      width: number;
      height: number;
      pixels: Uint8ClampedArray;
      count: number;
      seed: number;
    };
