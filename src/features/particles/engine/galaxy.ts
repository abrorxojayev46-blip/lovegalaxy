import { galaxyColorAt } from "./nebula";
import { createRng, gaussian } from "./rng";
import { PARTICLE_KIND, type ShapeSet } from "./types";

/**
 * The pastel spiral galaxy — the first scene and the "dispersed" state of every
 * shape. Generated on the main thread in a few ms, so it can appear immediately,
 * before any photo has been analysed.
 *
 * Also returns the per-star twinkle phase/frequency shared by all shapes.
 */
export function generateGalaxy(count: number, seed: number): { set: ShapeSet; phaseFreq: Float32Array } {
  const rng = createRng(seed ^ 0x9e3779b9);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const delays = new Float32Array(count);
  const kinds = new Float32Array(count);
  const phaseFreq = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    let r: number;
    if (rng() < 0.1) {
      // Soft central bulge.
      r = Math.abs(gaussian(rng)) * 0.12;
      const a = rng() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = Math.sin(a) * r;
      positions[i * 3 + 2] = gaussian(rng) * 0.05;
    } else {
      r = 0.06 + 0.94 * Math.pow(rng(), 0.8);
      const arm = Math.floor(rng() * 3);
      const theta = (arm * Math.PI * 2) / 3 + r * 4.2 + (gaussian(rng) * 0.28) / (0.4 + r * 1.2);
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(theta) * r;
      positions[i * 3 + 2] = gaussian(rng) * 0.08;
    }
    const [gr, gg, gb] = galaxyColorAt(r, rng());
    // Dim enough that thousands of overlapping stars keep their pastel colour.
    const bright = ((r < 0.15 ? 0.32 : 0.38) + 0.5 * Math.pow(rng(), 2)) * 0.5;
    colors[i * 3] = gr * bright;
    colors[i * 3 + 1] = gg * bright;
    colors[i * 3 + 2] = gb * bright;
    const bright2 = rng() < 0.02;
    kinds[i] = bright2 ? PARTICLE_KIND.bright : PARTICLE_KIND.core;
    sizes[i] = (bright2 ? 1.5 : 0.62) + rng() * 0.45;
    delays[i] = rng();
    phaseFreq[i * 2] = rng() * Math.PI * 2;
    phaseFreq[i * 2 + 1] = 0.55 + rng() * 1.7;
  }
  return {
    set: { name: "galaxy", positions, colors, sizes, delays, kinds, galaxy: true, graded: false },
    phaseFreq,
  };
}
