import type { ShapeName, ShapeSet, VisualSettings } from "./types";

/** Per-frame scene values computed by the engine (shared by the WebGL and Canvas renderers). */
export interface SceneState {
  /** Cinematic push-in factor applied to star positions and the nebula. */
  zoom: number;
  nebulaOpacity: number;
  hazeOpacity: number;
  nebulaRotation: number;
  /** Global star opacity (crossfades with the DOM envelope / letter). */
  opacity: number;
}

export interface FrameState {
  time: number;
  /** Progress of the current morph (from → to), 0–1. */
  form: number;
  pointer: [number, number, number];
  pointerRadius: number;
  tilt: [number, number];
  visual: VisualSettings;
  reducedMotion: boolean;
  scene: SceneState;
}

export interface ParticleRenderer {
  readonly kind: "webgl" | "canvas2d";
  readonly canvas: HTMLCanvasElement;
  /** Fit the view to a portrait of this aspect; `spacing` is the reference star spacing in world units. */
  setView(aspect: number, spacing: number): void;
  /** Field-wide per-star data: twinkle phase/frequency (2n) and portrait tint (4n). */
  setField(count: number, phaseFreq: Float32Array, tint: Float32Array): void;
  setTint(tint: Float32Array): void;
  /** Bind the two shapes the stars currently move between (world-space sets). */
  bindShapes(from: ShapeSet, to: ShapeSet): void;
  /** Draw only the first n particles (buffers are pre-shuffled, so any prefix is an even subsample). */
  setDrawCount(n: number): void;
  resize(cssW: number, cssH: number, dpr: number): void;
  setBloom(enabled: boolean): Promise<void>;
  render(state: FrameState): void;
  dispose(): void;
}

export const COLOR_MODE_INDEX = { pastel: 0, original: 1, golden: 2, moonlight: 3, rose: 4 } as const;

/** Ambient look of each shape: how strong the nebula and haze are, and the camera push-in. */
export const SHAPE_AMBIENCE: Record<ShapeName, { nebula: number; haze: number; zoom: number }> = {
  galaxy: { nebula: 1, haze: 0.85, zoom: 1.12 },
  envelope: { nebula: 0.4, haze: 0.7, zoom: 1 },
  letter: { nebula: 0.28, haze: 0.62, zoom: 1 },
  portrait: { nebula: 0.08, haze: 0.4, zoom: 1 },
};

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
