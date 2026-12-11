import { NEBULA_EXTENT, paintGalaxyNebula, paintSkyHaze } from "../engine/nebula";
import { easeInOutCubic, type FrameState, type ParticleRenderer } from "../engine/renderer";
import type { ShapeSet } from "../engine/types";
import { baseStarCssPx, exposureFor, fitView, galaxyScale, type ViewFit } from "../engine/view";


function grade(
  mode: FrameState["visual"]["colorMode"],
  r: number,
  g: number,
  b: number,
  tint?: [number, number, number, number],
): [number, number, number] {
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (a: number, c: number, t: number) => a * (1 - t) + c * t;
  switch (mode) {
    case "pastel": {
      if (!tint) return [r, g, b];
      const tl = Math.max(0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2], 1e-3);
      const k = l / tl;
      const m = [mix(r, tint[0] * k, tint[3]), mix(g, tint[1] * k, tint[3]), mix(b, tint[2] * k, tint[3])];
      const ml = 0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!;
      const sat = 1 + 0.75 * Math.min(1, Math.max(0, (tint[3] - 0.2) / 0.55));
      return [Math.max(0, ml + (m[0]! - ml) * sat), Math.max(0, ml + (m[1]! - ml) * sat), Math.max(0, ml + (m[2]! - ml) * sat)];
    }
    case "golden":
      return [mix(1 * l * 1.25, r, 0.2), mix(0.8 * l * 1.25, g, 0.2), mix(0.5 * l * 1.25, b, 0.2)];
    case "moonlight":
      return [mix(0.78 * l * 1.2, r, 0.12), mix(0.87 * l * 1.2, g, 0.12), mix(1 * l * 1.2, b, 0.12)];
    case "rose":
      return [mix(1 * l * 1.25, r, 0.22), mix(0.64 * l * 1.25, g, 0.22), mix(0.76 * l * 1.25, b, 0.22)];
    default:
      return [r, g, b];
  }
}

/**
 * Canvas 2D fallback for devices without WebGL. Same motion model as the
 * shader (see shaders.ts), computed on the CPU for a few thousand stars.
 */
export class Canvas2DParticleRenderer implements ParticleRenderer {
  readonly kind = "canvas2d" as const;
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private count = 0;
  private drawCount = 0;
  private phaseFreq: Float32Array | null = null;
  private tint: Float32Array | null = null;
  private from: ShapeSet | null = null;
  private to: ShapeSet | null = null;
  private aspect = 0.75;
  private spacing = 0.02;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private fit: ViewFit = { halfW: 1, halfH: 1, cssPerWorld: 1 };
  private nebula = paintGalaxyNebula(256);
  private haze = paintSkyHaze(128);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
  }

  setView(aspect: number, spacing: number): void {
    this.aspect = aspect;
    this.spacing = spacing;
    this.fit = fitView(this.cssW, this.cssH, aspect);
  }

  setField(count: number, phaseFreq: Float32Array, tint: Float32Array): void {
    this.count = count;
    this.drawCount = count;
    this.phaseFreq = phaseFreq;
    this.tint = tint;
  }

  setTint(tint: Float32Array): void {
    this.tint = tint;
  }

  bindShapes(from: ShapeSet, to: ShapeSet): void {
    this.from = from;
    this.to = to;
  }

  setDrawCount(n: number): void {
    this.drawCount = Math.min(n, this.count);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = Math.min(dpr, 1.5);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.fit = fitView(this.cssW, this.cssH, this.aspect);
  }

  async setBloom(): Promise<void> {
    /* not supported in 2D */
  }

  render(s: FrameState): void {
    const { ctx } = this;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#02030a";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.globalCompositeOperation = "lighter";
    const pxPerWorld = this.fit.cssPerWorld * this.dpr;
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height / 2;
    const sc = s.scene;
    ctx.globalAlpha = sc.hazeOpacity;
    ctx.drawImage(this.haze, -this.canvas.width * 0.12, -this.canvas.height * 0.12, this.canvas.width * 1.24, this.canvas.height * 1.24);
    const [gx, gy] = galaxyScale(this.fit);
    ctx.save();
    ctx.globalAlpha = sc.nebulaOpacity;
    ctx.translate(cx, cy);
    ctx.scale(gx * sc.zoom * pxPerWorld, gy * sc.zoom * pxPerWorld);
    ctx.rotate(-sc.nebulaRotation);
    ctx.drawImage(this.nebula, -NEBULA_EXTENT, -NEBULA_EXTENT, NEBULA_EXTENT * 2, NEBULA_EXTENT * 2);
    ctx.restore();
    ctx.globalAlpha = 1;
    const A = this.from, B = this.to, pf = this.phaseFreq, tint = this.tint;
    if (!A || !B || !pf || !tint || sc.opacity <= 0.001) return;

    const fill = Math.sqrt(this.count / Math.max(1, this.drawCount));
    const base = baseStarCssPx(this.spacing * fill, this.fit.cssPerWorld) * this.dpr;
    const exposure = exposureFor(s.visual);
    const spread = 0.85;
    const reduced = s.reducedMotion ? 1 : 0;
    const t = s.time;
    const galaxyAt = (set: ShapeSet, i: number): [number, number, number] => {
      let x = set.positions[i * 3]!, y = set.positions[i * 3 + 1]!;
      const z = set.positions[i * 3 + 2]!;
      if (!set.galaxy) return [x, y, z];
      const rr = Math.hypot(x, y);
      const rot = (t * 0.09) / (0.25 + rr);
      [x, y] = [(x * Math.cos(rot) - y * Math.sin(rot)) * gx, (x * Math.sin(rot) + y * Math.cos(rot)) * gy];
      return [x, y, z];
    };
    const colourOf = (set: ShapeSet, i: number): [number, number, number] => {
      const r = set.colors[i * 3]!, g = set.colors[i * 3 + 1]!, b = set.colors[i * 3 + 2]!;
      return set.graded
        ? grade(s.visual.colorMode, r, g, b, [tint[i * 4]!, tint[i * 4 + 1]!, tint[i * 4 + 2]!, tint[i * 4 + 3]!])
        : [r, g, b];
    };
    for (let i = 0; i < this.drawCount; i++) {
      const phase = pf[i * 2]!, freq = pf[i * 2 + 1]!;
      const local = Math.min(1, Math.max(0, s.form * (1 + spread) - B.delays[i]! * spread));
      const e = reduced ? 1 : easeInOutCubic(local);
      const travel = 4 * e * (1 - e);
      const [ax, ay, az] = galaxyAt(A, i);
      const [bx, by, bz] = galaxyAt(B, i);
      let x = ax + (bx - ax) * e;
      let y = ay + (by - ay) * e;
      const z = az + (bz - az) * e;
      const swirlAmt = A.galaxy ? (1 - e) * (1 - e) : B.galaxy ? e * e : travel * 0.55;
      const swirl = swirlAmt * (1.6 + ((phase * 7.13) % 1) * 1.4) * (1 - reduced);
      [x, y] = [x * Math.cos(swirl) - y * Math.sin(swirl), x * Math.sin(swirl) + y * Math.cos(swirl)];
      const inGalaxy = (A.galaxy ? 1 : 0) * (1 - e) + (B.galaxy ? 1 : 0) * e;
      const amp = (0.0028 + (0.008 - 0.0028) * inGalaxy) * (1 - 0.75 * reduced);
      x += Math.sin(t * 0.45 * freq + phase) * amp;
      y += Math.cos(t * 0.37 * freq + phase * 1.7) * amp;
      x *= sc.zoom;
      y *= sc.zoom;
      x += s.tilt[0] * z;
      y += s.tilt[1] * z;
      const dx = x - s.pointer[0], dy = y - s.pointer[1];
      const infl = s.pointer[2] * Math.exp(-(dx * dx + dy * dy) / (s.pointerRadius * s.pointerRadius));
      x += (dx * 0.95 - dy * 0.35) * infl;
      y += (dy * 0.95 + dx * 0.35) * infl;

      const kind = e < 0.5 ? A.kinds[i]! : B.kinds[i]!;
      const tw = 0.5 + 0.5 * Math.sin(t * freq * 2.2 + phase);
      const twinkle = 1 - s.visual.twinkle * (reduced ? 0.25 : 1) * 0.45 * tw * tw;
      const dust = (A.kinds[i]! > 1.5 ? 0.25 : 1) * (1 - e) + (B.kinds[i]! > 1.5 ? 0.25 : 1) * e;
      const alpha = Math.min(1, twinkle * dust * (1 - 0.4 * travel) * exposure * sc.opacity);
      const [ar, ag, ab] = colourOf(A, i);
      const [br, bg, bb] = colourOf(B, i);
      const cm = Math.min(1, Math.max(0, (e - 0.15) / 0.8));
      const ck = cm * cm * (3 - 2 * cm);
      const r = ar + (br - ar) * ck, g = ag + (bg - ag) * ck, b = ab + (bb - ab) * ck;
      const size = A.sizes[i]! + (B.sizes[i]! - A.sizes[i]!) * e;
      const radius = Math.max(0.6, (base * s.visual.size * size * (1 - 0.15 * travel)) / 2) * 0.4;
      const px = cx + x * pxPerWorld;
      const py = cy - y * pxPerWorld;
      ctx.fillStyle = `rgba(${Math.min(255, (r * 255) | 0)},${Math.min(255, (g * 255) | 0)},${Math.min(255, (b * 255) | 0)},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
      if (kind > 0.5 && kind < 1.5 && s.visual.glow > 0) {
        ctx.fillStyle = `rgba(${Math.min(255, (r * 255) | 0)},${Math.min(255, (g * 255) | 0)},${Math.min(255, (b * 255) | 0)},${(alpha * 0.18 * s.visual.glow).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, radius * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  getFit(): ViewFit {
    return this.fit;
  }

  dispose(): void {
    this.from = this.to = null;
  }
}
