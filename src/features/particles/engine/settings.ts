import { z } from "zod";
import { COLOR_MODES, type ParticleSettings, type SamplingSettings, type VisualSettings } from "./types";

export const DEFAULT_SAMPLING: SamplingSettings = {
  density: 1,
  backgroundVisibility: 0.4,
  subjectFocus: 0.45,
  edgeDetail: 0.62,
  brightnessResponse: 0.5,
};

export const DEFAULT_VISUAL: VisualSettings = {
  size: 1,
  glow: 0.9,
  speed: 1,
  twinkle: 0.6,
  colorMode: "pastel",
  interaction: 1,
};

export const DEFAULT_PARTICLE_SETTINGS: ParticleSettings = {
  version: 1,
  sampling: DEFAULT_SAMPLING,
  visual: DEFAULT_VISUAL,
};

export type PresetId = "classic" | "softDream" | "starburst";

export const PRESETS: Record<PresetId, { visual: Partial<VisualSettings>; sampling: Partial<SamplingSettings> }> = {
  classic: { visual: { size: 1, glow: 0.9, speed: 1, twinkle: 0.6, colorMode: "pastel" }, sampling: {} },
  softDream: {
    visual: { size: 1.3, glow: 1.35, speed: 0.7, twinkle: 0.4, colorMode: "rose" },
    sampling: { edgeDetail: 0.4 },
  },
  starburst: {
    visual: { size: 0.85, glow: 1.5, speed: 1.25, twinkle: 1, colorMode: "golden" },
    sampling: { edgeDetail: 0.7 },
  },
};

/**
 * Validation schema for settings that will be stored in the database (step 3+).
 * Out-of-range values are rejected server-side; the engine additionally clamps.
 */
export const particleSettingsSchema = z.object({
  version: z.literal(1),
  sampling: z.object({
    density: z.number().min(0.4).max(1.5),
    backgroundVisibility: z.number().min(0).max(1),
    subjectFocus: z.number().min(0).max(1),
    edgeDetail: z.number().min(0).max(1),
    brightnessResponse: z.number().min(0).max(1),
  }),
  visual: z.object({
    size: z.number().min(0.5).max(2),
    glow: z.number().min(0).max(2),
    speed: z.number().min(0.25).max(2),
    twinkle: z.number().min(0).max(1),
    colorMode: z.enum(COLOR_MODES as [string, ...string[]]).transform((v) => v as VisualSettings["colorMode"]),
    interaction: z.number().min(0).max(1.5),
  }),
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function clampSampling(s: SamplingSettings): SamplingSettings {
  return {
    density: clamp(s.density, 0.4, 1.5),
    backgroundVisibility: clamp(s.backgroundVisibility, 0, 1),
    subjectFocus: clamp(s.subjectFocus, 0, 1),
    edgeDetail: clamp(s.edgeDetail, 0, 1),
    brightnessResponse: clamp(s.brightnessResponse, 0, 1),
  };
}

export function clampVisual(v: VisualSettings): VisualSettings {
  return {
    size: clamp(v.size, 0.5, 2),
    glow: clamp(v.glow, 0, 2),
    speed: clamp(v.speed, 0.25, 2),
    twinkle: clamp(v.twinkle, 0, 1),
    colorMode: COLOR_MODES.includes(v.colorMode) ? v.colorMode : "pastel",
    interaction: clamp(v.interaction, 0, 1.5),
  };
}
