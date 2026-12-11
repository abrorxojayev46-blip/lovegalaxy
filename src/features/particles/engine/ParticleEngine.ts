import { Canvas2DParticleRenderer } from "../fallback/canvas2dRenderer";
import { generateGalaxy } from "./galaxy";
import { decodeImage, imageSize, toAnalysisImageData, type ImageSource } from "./imageLoader";
import { CANVAS_FALLBACK_COUNT, FrameMonitor, initialTier, lowerTier, readDeviceInfo, TIER_CONFIG } from "./quality";
import { easeInOutCubic, SHAPE_AMBIENCE, smooth, type FrameState, type ParticleRenderer, type SceneState } from "./renderer";
import { SamplerClient } from "./samplerClient";
import { clampSampling, clampVisual, DEFAULT_SAMPLING, DEFAULT_VISUAL } from "./settings";
import type {
  ParticleData,
  QualityMode,
  QualityTier,
  SamplingSettings,
  ShapeName,
  ShapeSample,
  ShapeSet,
  VisualSettings,
} from "./types";
import { fitView, screenToWorld } from "./view";
import { WebGLParticleRenderer } from "./webglRenderer";

export type EnginePhase = "idle" | "analyzing" | "forming" | "formed" | "dispersing" | "dispersed" | "error";
/** Shapes drawn from a mask on the page (the DOM envelope / letter). */
export type MaskShapeName = "envelope" | "letter";

export interface EngineStats {
  /** Measured frames per second; null when no real frames are being drawn (paused, hidden, manual clock). */
  fps: number | null;
  drawn: number;
  total: number;
  tier: QualityTier;
  qualityMode: QualityMode;
  renderer: "webgl" | "canvas2d";
  bloom: boolean;
  dpr: number;
  samplingMs: number;
  downgrades: number;
  gpu: string;
  samplerMode: "worker" | "main" | null;
}

export interface EngineOptions {
  quality?: QualityMode;
  visual?: Partial<VisualSettings>;
  sampling?: Partial<SamplingSettings>;
  seed?: number;
  /** Start forming the portrait automatically once the photo is analysed (lab). Default true. */
  autoForm?: boolean;
  /** Tests: drive time manually with advance() instead of requestAnimationFrame. */
  manualClock?: boolean;
  /** Tests: keep the WebGL drawing buffer readable. */
  preserveDrawingBuffer?: boolean;
  /** Supply the sampling worker yourself (single-file builds). Default: bundler-resolved worker. */
  createWorker?: () => Worker;
  /** Testing: start the automatic mode at this tier instead of the detected one. */
  startTier?: QualityTier;
  /** Force the Canvas 2D fallback (testing / unsupported devices). */
  forceCanvas?: boolean;
  /** Disable the built-in double-tap toggle (the experience controls the scenes itself). */
  disableDoubleTap?: boolean;
  onPhase?: (phase: EnginePhase) => void;
  onStats?: (stats: EngineStats) => void;
  onError?: (error: Error) => void;
}

/** Default morph durations (seconds) by destination shape. */
const MORPH_SECONDS: Record<ShapeName, number> = { galaxy: 2.4, envelope: 3.2, letter: 1.2, portrait: 4.2 };
const DOUBLE_TAP_MS = 320;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Particle engine: ONE set of stars that can take four shapes — galaxy, envelope,
 * letter and the photo portrait — and morph between any two of them on the GPU.
 */
export class ParticleEngine {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private renderer: ParticleRenderer;
  private sampler: SamplerClient;
  private opts: EngineOptions;
  private visual: VisualSettings;
  private sampling: SamplingSettings;
  private qualityMode: QualityMode;
  private tier: QualityTier;
  private maxTier: QualityTier;
  private gpu = "";
  private seed: number;

  // Field (all shapes share count + star index order)
  private count = 0;
  private phaseFreq: Float32Array = new Float32Array(0);
  private tint: Float32Array = new Float32Array(0);
  private galaxy: ShapeSet | null = null;
  private portrait: ParticleData | null = null;
  private portraitSet: ShapeSet | null = null;
  private masks = new Map<MaskShapeName, { image: ImageData; rect: Rect; sample: ShapeSample }>();
  private aspect = 0.75;
  private imageData: ImageData | null = null;

  // Morph state
  private from: ShapeName = "galaxy";
  private to: ShapeName = "galaxy";
  private form = 1;
  private morphSeconds = MORPH_SECONDS.galaxy;
  private morphDone: Array<() => void> = [];
  private opacity = 1;
  private opacityTarget = 1;
  private opacityRate = 1;
  private opacityDone: Array<() => void> = [];

  private phase: EnginePhase = "idle";
  private time = 0;
  private pointerTarget: [number, number] = [0, 0];
  private pointer: [number, number] = [0, 0];
  private pointerStrength = 0;
  private pointerStrengthTarget = 0;
  private tilt: [number, number] = [0, 0];
  private tiltTarget: [number, number] = [0, 0];
  private activePointers = new Set<number>();
  private lastTap = { t: 0, x: 0, y: 0 };
  private reducedMotion = false;

  private raf = 0;
  private lastFrame = 0;
  private visible = true;
  private onScreen = true;
  private running = false;
  private disposed = false;
  private monitor = new FrameMonitor();
  private fpsEma = 60;
  private framesMeasured = 0;
  private lastStatsEmit = 0;
  private downgrades = 0;
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSamplingMs = 0;
  private sampleVersion = 0;
  private cleanup: Array<() => void> = [];

  constructor(container: HTMLElement, opts: EngineOptions = {}) {
    this.container = container;
    this.opts = opts;
    this.sampler = new SamplerClient(opts.createWorker);
    this.visual = clampVisual({ ...DEFAULT_VISUAL, ...opts.visual });
    this.sampling = clampSampling({ ...DEFAULT_SAMPLING, ...opts.sampling });
    this.qualityMode = opts.quality ?? "auto";
    this.seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);

    this.canvas = document.createElement("canvas");
    Object.assign(this.canvas.style, { width: "100%", height: "100%", display: "block", touchAction: "none" });
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);

    let renderer: ParticleRenderer | null = null;
    if (!opts.forceCanvas && webglAvailable()) {
      try {
        const gl = new WebGLParticleRenderer(this.canvas, {
          preserveDrawingBuffer: opts.preserveDrawingBuffer,
          onContextLost: () => this.stopLoop(),
          onContextRestored: () => this.startLoop(),
        });
        this.gpu = readDeviceInfo(gl.gl).gpu;
        renderer = gl;
        this.maxTier =
          this.qualityMode === "auto" ? (opts.startTier ?? initialTier(readDeviceInfo(gl.gl))) : this.qualityMode;
      } catch {
        renderer = null;
        this.maxTier = "low";
      }
    } else {
      this.maxTier = "low";
    }
    if (!renderer) {
      // A fresh canvas: a failed WebGL attempt may have claimed the first one.
      this.canvas.remove();
      this.canvas = this.canvas.cloneNode() as HTMLCanvasElement;
      container.appendChild(this.canvas);
      renderer = new Canvas2DParticleRenderer(this.canvas);
    }
    this.renderer = renderer;
    this.tier = this.maxTier;

    this.reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.bindEvents();
    this.handleResize();
    void this.applyBloom();

    // The galaxy is available immediately, before any photo is analysed.
    this.initField(this.targetCount());
    this.bindCurrent();
    this.startLoop();
  }

  // ───────────────────────────── public API ─────────────────────────────

  /**
   * Analyse a photo and prepare the portrait shape in the worker. The portrait is
   * only DRAWN when something morphs to it (lab: automatically; experience: after
   * the letter), never before.
   */
  async setImage(source: ImageSource): Promise<void> {
    this.setPhase("analyzing");
    try {
      const img = await decodeImage(source);
      const { width, height } = imageSize(img);
      this.imageData = toAnalysisImageData(img);
      if ("close" in img) img.close();
      this.aspect = width / height;
      this.updateView();
      this.bindCurrent(); // envelope / letter stars depend on the view fit
      await this.samplePortrait();
      const showing = this.from === "portrait" || this.to === "portrait";
      if (showing) this.bindCurrent();
      if (this.opts.autoForm !== false && !showing) {
        this.jumpTo("galaxy");
        void this.morphTo("portrait");
      } else {
        this.setPhase(this.to === "portrait" && this.form >= 1 ? "formed" : "dispersed");
      }
      this.startLoop();
    } catch (err) {
      this.fail(err);
      throw err;
    }
  }

  /** True once the photo has been analysed and the portrait shape is ready (not necessarily shown). */
  hasPortrait(): boolean {
    return !!this.portraitSet;
  }

  /**
   * Sample a shape from a mask drawn to match an element on the page.
   * `rect` is the element's box in CSS pixels relative to the engine's container.
   */
  async setShapeMask(name: MaskShapeName, mask: ImageData, rect: Rect): Promise<void> {
    const sample = await this.sampler.sampleShape(name, mask, this.count, this.seed + (name === "envelope" ? 11 : 23));
    if (this.disposed) return;
    this.masks.set(name, { image: mask, rect, sample });
    if (this.from === name || this.to === name) this.bindCurrent();
  }

  /** Move every star from its current shape to `name`. Resolves when they have arrived. */
  morphTo(name: ShapeName, seconds?: number): Promise<void> {
    if (!this.shapeSet(name)) return Promise.reject(new Error(`Shape "${name}" is not ready`));
    const current = this.form >= 0.5 ? this.to : this.from;
    // Resolve any previous morph's waiters: it has been superseded.
    this.flushMorphWaiters();
    this.from = current;
    this.to = name;
    this.form = current === name ? 1 : 0;
    this.morphSeconds = seconds ?? MORPH_SECONDS[name];
    this.bindCurrent();
    this.setPhase(this.form >= 1 ? (name === "galaxy" ? "dispersed" : "formed") : name === "galaxy" ? "dispersing" : "forming");
    this.startLoop();
    if (this.form >= 1) return Promise.resolve();
    return new Promise((resolve) => this.morphDone.push(resolve));
  }

  /** Put every star on `name` instantly (no animation). */
  jumpTo(name: ShapeName): void {
    if (!this.shapeSet(name)) return;
    this.flushMorphWaiters();
    this.from = this.to = name;
    this.form = 1;
    this.bindCurrent();
    this.setPhase(name === "galaxy" ? "dispersed" : "formed");
    this.renderOnce();
  }

  /** Fade all stars to `opacity` (0–1) over `seconds`. */
  fadeStars(opacity: number, seconds: number): Promise<void> {
    this.opacityTarget = Math.min(1, Math.max(0, opacity));
    this.opacityRate = seconds > 0 ? 1 / seconds : Infinity;
    for (const r of this.opacityDone.splice(0)) r();
    if (seconds <= 0 || this.opacity === this.opacityTarget) {
      this.opacity = this.opacityTarget;
      this.renderOnce();
      return Promise.resolve();
    }
    this.startLoop();
    return new Promise((resolve) => this.opacityDone.push(resolve));
  }

  currentShape(): { from: ShapeName; to: ShapeName; form: number } {
    return { from: this.from, to: this.to, form: this.form };
  }

  /** Enable / disable the double-tap toggle (off while the experience controls the scenes). */
  setDoubleTapEnabled(enabled: boolean): void {
    this.opts.disableDoubleTap = !enabled;
  }

  /** Lab: assemble the portrait. */
  formPortrait(): void {
    if (this.portraitSet) void this.morphTo("portrait");
  }

  /** Lab: scatter back into the galaxy. */
  disperse(): void {
    void this.morphTo("galaxy");
  }

  toggle(): void {
    const target = this.to;
    if (target === "galaxy") this.formPortrait();
    else this.disperse();
  }

  /** Restart the full formation from the galaxy. */
  replay(): void {
    if (!this.portraitSet) return;
    this.jumpTo("galaxy");
    void this.morphTo("portrait");
  }

  setVisual(partial: Partial<VisualSettings>): void {
    this.visual = clampVisual({ ...this.visual, ...partial });
    this.renderOnce();
  }

  setSampling(partial: Partial<SamplingSettings>): void {
    const before = this.sampling.density;
    this.sampling = clampSampling({ ...this.sampling, ...partial });
    this.scheduleRebuild(250, this.sampling.density !== before);
  }

  setQuality(mode: QualityMode): void {
    this.qualityMode = mode;
    if (this.renderer.kind === "webgl") {
      const gl = (this.renderer as WebGLParticleRenderer).gl;
      this.maxTier = mode === "auto" ? initialTier(readDeviceInfo(gl)) : mode;
    }
    this.tier = this.maxTier;
    this.downgrades = 0;
    this.monitor.reset();
    this.handleResize();
    void this.applyBloom();
    this.scheduleRebuild(0, true);
  }

  getState() {
    return {
      phase: this.phase,
      form: this.form,
      shape: { from: this.from, to: this.to },
      opacity: this.opacity,
      portraitReady: !!this.portraitSet,
      time: this.time,
      visual: { ...this.visual },
      sampling: { ...this.sampling },
      stats: this.stats(),
      sampleStats: this.portrait?.stats ?? null,
      sampleVersion: this.sampleVersion,
    };
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Test helper: advance the clock by `ms` in 1/60 s steps and render once. */
  advance(ms: number): void {
    const step = 1000 / 60;
    let left = ms;
    while (left > 0) {
      const dt = Math.min(step, left);
      this.update(dt);
      left -= dt;
    }
    this.renderOnce();
  }

  /** Test helper: simulate pointer input in CSS pixels relative to the viewport. */
  pointerAt(clientX: number, clientY: number, strength: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const fit = fitView(rect.width, rect.height, this.aspect);
    this.pointerTarget = screenToWorld(clientX, clientY, rect, fit);
    this.pointerStrengthTarget = strength * this.visual.interaction;
  }

  dispose(): void {
    this.disposed = true;
    this.stopLoop();
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    for (const fn of this.cleanup) fn();
    this.flushMorphWaiters();
    for (const r of this.opacityDone.splice(0)) r();
    this.sampler.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  // ───────────────────────────── internals ─────────────────────────────

  private targetCount(): number {
    if (this.renderer.kind === "canvas2d") return CANVAS_FALLBACK_COUNT;
    return Math.round(TIER_CONFIG[this.tier].count * this.sampling.density);
  }

  private refSpacing(): number {
    return Math.sqrt((4 * this.aspect) / Math.max(1, this.count * 0.94));
  }

  private initField(count: number): void {
    this.count = count;
    const g = generateGalaxy(count, this.seed);
    this.galaxy = g.set;
    this.phaseFreq = g.phaseFreq;
    this.tint = new Float32Array(count * 4);
    this.renderer.setField(count, this.phaseFreq, this.tint);
    this.updateView();
  }

  private updateView(): void {
    this.renderer.setView(this.aspect, this.refSpacing());
  }

  private portraitToSet(d: ParticleData): ShapeSet {
    const n = d.count;
    const delays = new Float32Array(n);
    const kinds = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      delays[i] = d.params[i * 4 + 2]!;
      kinds[i] = d.params[i * 4 + 3]!;
    }
    return { name: "portrait", positions: d.target, colors: d.color, sizes: d.size, delays, kinds, galaxy: false, graded: true };
  }

  /** World-space set for a mask shape, placed on its element's current box. */
  private maskToSet(name: MaskShapeName): ShapeSet | null {
    const m = this.masks.get(name);
    if (!m || m.sample.count !== this.count) return null;
    const rect = this.container.getBoundingClientRect();
    const fit = fitView(rect.width, rect.height, this.aspect);
    const n = this.count;
    const positions = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    // Balance star size with this shape's density relative to the portrait's.
    const worldPerPx = (2 * fit.halfW) / Math.max(1, rect.width);
    const setSpacing = m.sample.spacingPx * (m.rect.width / m.sample.maskWidth) * worldPerPx;
    const k = Math.min(1.35, Math.max(0.55, setSpacing / this.refSpacing()));
    for (let i = 0; i < n; i++) {
      const sx = m.rect.left + m.sample.uv[i * 2]! * m.rect.width;
      const sy = m.rect.top + m.sample.uv[i * 2 + 1]! * m.rect.height;
      positions[i * 3] = (sx / rect.width) * 2 * fit.halfW - fit.halfW;
      positions[i * 3 + 1] = fit.halfH - (sy / rect.height) * 2 * fit.halfH;
      positions[i * 3 + 2] = ((i * 2654435761) % 1000) / 1000 * 0.04 - 0.02;
      sizes[i] = m.sample.sizes[i]! * k;
    }
    return { name, positions, colors: m.sample.colors, sizes, delays: m.sample.delays, kinds: m.sample.kinds, galaxy: false, graded: false };
  }

  private shapeSet(name: ShapeName): ShapeSet | null {
    if (name === "galaxy") return this.galaxy;
    if (name === "portrait") return this.portraitSet;
    return this.maskToSet(name);
  }

  private bindCurrent(): void {
    const a = this.shapeSet(this.from);
    const b = this.shapeSet(this.to);
    if (a && b) this.renderer.bindShapes(a, b);
  }

  private async samplePortrait(): Promise<void> {
    if (!this.imageData) return;
    const t0 = performance.now();
    const data = await this.sampler.sample(this.imageData, this.count, this.sampling, this.seed);
    if (this.disposed || data.count !== this.count) return;
    this.lastSamplingMs = Math.round(performance.now() - t0);
    this.sampleVersion++;
    this.portrait = data;
    this.portraitSet = this.portraitToSet(data);
    this.tint = data.tint;
    this.renderer.setTint(this.tint);
    this.renderer.setField(this.count, this.phaseFreq, this.tint);
    this.monitor.reset();
    this.emitStats(true);
  }

  /**
   * Re-sample after a settings / quality change. When the star count changes, every
   * shape is rebuilt at the new count and swapped in together, so they stay aligned.
   */
  private async rebuild(countChanged: boolean): Promise<void> {
    const n = this.targetCount();
    try {
      if (!countChanged || n === this.count) {
        await this.samplePortrait();
        if (this.from === "portrait" || this.to === "portrait") this.bindCurrent();
        this.renderOnce();
        return;
      }
      const prevCount = this.count;
      this.count = n; // new requests use the new count
      const jobs: Array<Promise<unknown>> = [];
      let portrait: ParticleData | null = null;
      if (this.imageData) jobs.push(this.sampler.sample(this.imageData, n, this.sampling, this.seed).then((d) => (portrait = d)));
      const newMasks = new Map<MaskShapeName, { image: ImageData; rect: Rect; sample: ShapeSample }>();
      for (const [name, m] of this.masks)
        jobs.push(this.sampler.sampleShape(name, m.image, n, this.seed + (name === "envelope" ? 11 : 23)).then((sample) => newMasks.set(name, { ...m, sample })));
      await Promise.all(jobs);
      if (this.disposed) return;
      void prevCount;
      this.initField(n);
      this.masks = newMasks;
      if (portrait) {
        const p = portrait as ParticleData;
        this.portrait = p;
        this.portraitSet = this.portraitToSet(p);
        this.tint = p.tint;
        this.renderer.setField(n, this.phaseFreq, this.tint);
        this.sampleVersion++;
      }
      this.bindCurrent();
      this.monitor.reset();
      this.renderOnce();
      this.emitStats(true);
    } catch (err) {
      if (err instanceof Error && (err.message === "superseded" || err.message === "disposed")) return;
      this.fail(err);
    }
  }

  private scheduleRebuild(delay: number, countChanged: boolean): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = null;
      void this.rebuild(countChanged);
    }, delay);
  }

  private async applyBloom(): Promise<void> {
    const want = this.renderer.kind === "webgl" && TIER_CONFIG[this.tier].bloom && !this.reducedMotion;
    try {
      await this.renderer.setBloom(want);
    } catch {
      /* bloom is optional */
    }
  }

  private setPhase(p: EnginePhase): void {
    if (this.phase === p) return;
    this.phase = p;
    this.opts.onPhase?.(p);
  }

  private fail(err: unknown): void {
    this.setPhase("error");
    this.opts.onError?.(err instanceof Error ? err : new Error(String(err)));
  }

  private flushMorphWaiters(): void {
    for (const r of this.morphDone.splice(0)) r();
  }

  private update(dt: number): void {
    const speed = this.visual.speed;
    this.time += (dt / 1000) * speed;

    if (this.form < 1) {
      this.form = Math.min(1, this.form + dt / 1000 / (this.morphSeconds / speed));
      if (this.form >= 1) {
        this.setPhase(this.to === "galaxy" ? "dispersed" : "formed");
        this.flushMorphWaiters();
      }
    }
    if (this.opacity !== this.opacityTarget) {
      const step = (dt / 1000) * this.opacityRate;
      this.opacity =
        this.opacity < this.opacityTarget ? Math.min(this.opacityTarget, this.opacity + step) : Math.max(this.opacityTarget, this.opacity - step);
      if (this.opacity === this.opacityTarget) for (const r of this.opacityDone.splice(0)) r();
    }

    // Smooth pointer + parallax (frame-rate independent exponential smoothing).
    const kp = 1 - Math.exp(-dt / 55);
    const ks = 1 - Math.exp(-dt / (this.pointerStrengthTarget > this.pointerStrength ? 90 : 420));
    const kt = 1 - Math.exp(-dt / 260);
    this.pointer[0] += (this.pointerTarget[0] - this.pointer[0]) * kp;
    this.pointer[1] += (this.pointerTarget[1] - this.pointer[1]) * kp;
    this.pointerStrength += (this.pointerStrengthTarget - this.pointerStrength) * ks;
    this.tilt[0] += (this.tiltTarget[0] - this.tilt[0]) * kt;
    this.tilt[1] += (this.tiltTarget[1] - this.tilt[1]) * kt;
  }

  private sceneState(): SceneState {
    const a = SHAPE_AMBIENCE[this.from];
    const b = SHAPE_AMBIENCE[this.to];
    const f = this.form;
    const cam = this.reducedMotion ? 1 : easeInOutCubic(f);
    const n = smooth(0, 0.85, f);
    const h = smooth(0, 1, f);
    return {
      zoom: this.reducedMotion ? 1 : a.zoom + (b.zoom - a.zoom) * cam,
      nebulaOpacity: a.nebula + (b.nebula - a.nebula) * n,
      hazeOpacity: a.haze + (b.haze - a.haze) * h,
      nebulaRotation: this.reducedMotion ? 0 : this.time * 0.105,
      opacity: this.opacity,
    };
  }

  private frameState(): FrameState {
    return {
      time: this.time,
      form: this.form,
      pointer: [this.pointer[0], this.pointer[1], this.pointerStrength],
      pointerRadius: 0.22,
      tilt: this.reducedMotion ? [0, 0] : this.tilt,
      visual: this.visual,
      reducedMotion: this.reducedMotion,
      scene: this.sceneState(),
    };
  }

  private renderOnce(): void {
    if (this.disposed) return;
    this.renderer.render(this.frameState());
  }

  private loop = (now: number) => {
    if (!this.running) return;
    const dt = this.lastFrame ? now - this.lastFrame : 16.7;
    this.lastFrame = now;
    this.update(Math.min(dt, 100));
    this.renderOnce();

    this.fpsEma += (1000 / Math.max(dt, 1) - this.fpsEma) * 0.05;
    this.framesMeasured++;
    if (this.qualityMode === "auto" && this.monitor.push(dt)) this.downgrade();
    if (now - this.lastStatsEmit > 500) this.emitStats();
    this.raf = requestAnimationFrame(this.loop);
  };

  private startLoop(): void {
    if (this.opts.manualClock || this.running || this.disposed || !this.visible || !this.onScreen) return;
    this.running = true;
    this.lastFrame = 0;
    this.framesMeasured = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  private stopLoop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Too slow: draw fewer stars immediately, then rebuild every shape at the new tier in the background. */
  private downgrade(): void {
    const next = lowerTier(this.tier);
    if (!next || this.renderer.kind !== "webgl") return;
    this.tier = next;
    this.downgrades++;
    this.renderer.setDrawCount(Math.round(TIER_CONFIG[next].count * this.sampling.density));
    this.handleResize();
    void this.applyBloom();
    this.scheduleRebuild(600, true);
    this.emitStats(true);
  }

  private stats(): EngineStats {
    return {
      fps: this.running && this.framesMeasured > 30 ? Math.round(this.fpsEma) : null,
      drawn: Math.min(this.count, this.targetCount()),
      total: this.count,
      tier: this.tier,
      qualityMode: this.qualityMode,
      renderer: this.renderer.kind,
      bloom: this.renderer.kind === "webgl" && TIER_CONFIG[this.tier].bloom && !this.reducedMotion,
      dpr: this.currentDpr(),
      samplingMs: this.lastSamplingMs,
      downgrades: this.downgrades,
      gpu: this.gpu,
      samplerMode: this.sampler.lastMode,
    };
  }

  private emitStats(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastStatsEmit < 500) return;
    this.lastStatsEmit = now;
    this.opts.onStats?.(this.stats());
  }

  private currentDpr(): number {
    const cap = this.renderer.kind === "canvas2d" ? 1.5 : TIER_CONFIG[this.tier].dprCap;
    return Math.min(window.devicePixelRatio || 1, cap);
  }

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    this.renderer.resize(rect.width, rect.height, this.currentDpr());
    // Envelope / letter stars follow their elements' new boxes.
    if (this.masks.size && (this.masks.has(this.from as MaskShapeName) || this.masks.has(this.to as MaskShapeName))) this.bindCurrent();
    this.renderOnce();
  };

  /** Update the on-page box of a mask shape (e.g. after layout changes). */
  updateShapeRect(name: MaskShapeName, rect: Rect): void {
    const m = this.masks.get(name);
    if (!m) return;
    m.rect = rect;
    if (this.from === name || this.to === name) this.bindCurrent();
  }

  private bindEvents(): void {
    const ro = new ResizeObserver(() => this.handleResize());
    ro.observe(this.container);
    this.cleanup.push(() => ro.disconnect());

    const io = new IntersectionObserver((entries) => {
      this.onScreen = entries.some((e) => e.isIntersecting);
      if (this.onScreen) this.startLoop();
      else this.stopLoop();
    });
    io.observe(this.container);
    this.cleanup.push(() => io.disconnect());

    const onVisibility = () => {
      this.visible = document.visibilityState === "visible";
      if (this.visible) {
        this.monitor.reset();
        this.startLoop();
      } else this.stopLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanup.push(() => document.removeEventListener("visibilitychange", onVisibility));

    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onMotion = () => {
      this.reducedMotion = mq?.matches ?? false;
      void this.applyBloom();
    };
    mq?.addEventListener?.("change", onMotion);
    this.cleanup.push(() => mq?.removeEventListener?.("change", onMotion));

    const c = this.canvas;
    const toWorld = (e: PointerEvent): [number, number] => {
      const rect = c.getBoundingClientRect();
      return screenToWorld(e.clientX, e.clientY, rect, fitView(rect.width, rect.height, this.aspect));
    };
    const updateTilt = (e: PointerEvent) => {
      const rect = c.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.tiltTarget = [nx * 0.12, -ny * 0.12];
    };
    const onDown = (e: PointerEvent) => {
      this.activePointers.add(e.pointerId);
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* not critical */
      }
      const now = performance.now();
      if (
        !this.opts.disableDoubleTap &&
        now - this.lastTap.t < DOUBLE_TAP_MS &&
        Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 40
      ) {
        this.toggle();
        this.lastTap = { t: 0, x: 0, y: 0 };
      } else {
        this.lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
      this.pointerTarget = toWorld(e);
      this.pointer = [...this.pointerTarget];
      this.pointerStrengthTarget = 1.1 * this.visual.interaction;
      updateTilt(e);
      this.startLoop();
    };
    const onMove = (e: PointerEvent) => {
      const pressed = this.activePointers.has(e.pointerId);
      if (e.pointerType !== "mouse" && !pressed) return;
      this.pointerTarget = toWorld(e);
      this.pointerStrengthTarget = (pressed ? 1.1 : 0.6) * this.visual.interaction;
      updateTilt(e);
    };
    const onUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      this.pointerStrengthTarget = e.pointerType === "mouse" && e.type === "pointerup" ? 0.6 * this.visual.interaction : 0;
      if (e.pointerType !== "mouse") this.tiltTarget = [0, 0];
    };
    const onLeave = () => {
      this.activePointers.clear();
      this.pointerStrengthTarget = 0;
      this.tiltTarget = [0, 0];
    };
    c.addEventListener("pointerdown", onDown);
    c.addEventListener("pointermove", onMove);
    c.addEventListener("pointerup", onUp);
    c.addEventListener("pointercancel", onUp);
    c.addEventListener("pointerleave", onLeave);
    this.cleanup.push(() => {
      c.removeEventListener("pointerdown", onDown);
      c.removeEventListener("pointermove", onMove);
      c.removeEventListener("pointerup", onUp);
      c.removeEventListener("pointercancel", onUp);
      c.removeEventListener("pointerleave", onLeave);
    });
  }
}
