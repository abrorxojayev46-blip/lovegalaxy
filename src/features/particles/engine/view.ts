import type { VisualSettings } from "./types";

export interface ViewFit {
  /** Half extents of the visible world rectangle. */
  halfW: number;
  halfH: number;
  /** CSS pixels per world unit. */
  cssPerWorld: number;
}

/** Fit the portrait (y ∈ [-1, 1], x ∈ [-aspect, aspect]) into the viewport with a small margin. */
export function fitView(cssW: number, cssH: number, aspect: number, margin = 1.06): ViewFit {
  const container = cssW / Math.max(cssH, 1);
  let halfW: number, halfH: number;
  if (container < aspect) {
    halfW = aspect * margin;
    halfH = halfW / container;
  } else {
    halfH = margin;
    halfW = halfH * container;
  }
  return { halfW, halfH, cssPerWorld: cssH / (2 * halfH) };
}

/** Star size in CSS px for a size-1 particle, derived from the mean spacing so density and size stay balanced. */
export function baseStarCssPx(spacingWorld: number, cssPerWorld: number): number {
  // Smaller sprites (pinpoint core + soft halo) keep facial detail crisp; more stars fill the tone.
  return Math.max(1.3, spacingWorld * cssPerWorld * 2.05);
}

/**
 * Overall brightness compensation: bigger / glowier stars overlap more under
 * additive blending, so exposure is reduced (partially) to avoid washing out.
 */
export function exposureFor(v: VisualSettings): number {
  const coverage = v.size * v.size * (0.2 + 0.25 * v.glow);
  return 2.45 / Math.pow(Math.max(coverage, 0.05), 0.55);
}

/** Galaxy (dispersed state) half-size: a tilted ellipse that fits inside the viewport. */
export function galaxyScale(fit: ViewFit): [number, number] {
  // 0.8 leaves room for the 1.12× push-in and the nebula halo on narrow phones.
  const r = Math.min(fit.halfW, fit.halfH * 1.3) * 0.86;
  return [r, r * 0.62];
}

export function screenToWorld(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  fit: ViewFit,
): [number, number] {
  const nx = (clientX - rect.left) / rect.width;
  const ny = (clientY - rect.top) / rect.height;
  return [(nx * 2 - 1) * fit.halfW, -(ny * 2 - 1) * fit.halfH];
}
