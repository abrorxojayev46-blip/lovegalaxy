import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  CanvasTexture,
  LinearSRGBColorSpace,
  Mesh,
  PlaneGeometry,
  OneFactor,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import type { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { NEBULA_EXTENT, paintGalaxyNebula, paintSkyHaze } from "./nebula";
import { COLOR_MODE_INDEX, type FrameState, type ParticleRenderer } from "./renderer";
import { nebulaFragmentShader, nebulaVertexShader, particleFragmentShader, particleVertexShader } from "./shaders";
import type { ShapeSet } from "./types";
import { baseStarCssPx, exposureFor, fitView, galaxyScale, type ViewFit } from "./view";

export interface WebGLRendererOptions {
  /** Keep the drawing buffer so tests can read pixels (slower; test mode only). */
  preserveDrawingBuffer?: boolean;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export class WebGLParticleRenderer implements ParticleRenderer {
  readonly kind = "webgl" as const;
  readonly canvas: HTMLCanvasElement;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, -10, 10);
  private geometry: BufferGeometry | null = null;
  private points: Points | null = null;
  private material: ShaderMaterial;
  private count = 0;
  private phaseFreq: Float32Array | null = null;
  private tint: Float32Array | null = null;
  private shapes: [ShapeSet, ShapeSet] | null = null;
  private aspect = 0.75;
  private spacing = 0.02;
  private fit: ViewFit = { halfW: 1, halfH: 1, cssPerWorld: 1 };
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private bloomEnabled = false;
  private nebula: Mesh<PlaneGeometry, ShaderMaterial>;
  private haze: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(canvas: HTMLCanvasElement, opts: WebGLRendererOptions = {}) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false,
    });
    // The shader outputs final display values; disable output colour conversion so
    // the plain and bloom pipelines look identical (no double gamma).
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(new Color().setRGB(0.008, 0.012, 0.04, LinearSRGBColorSpace), 1);
    this.material = new ShaderMaterial({
      vertexShader: particleVertexShader,
      fragmentShader: particleFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uForm: { value: 0 },
        uSpread: { value: 0.85 },
        uPointer: { value: new Vector3(0, 0, 0) },
        uPointerRadius: { value: 0.3 },
        uTilt: { value: new Vector2(0, 0) },
        uBasePx: { value: 2 },
        uSize: { value: 1 },
        uTwinkle: { value: 0.6 },
        uReduced: { value: 0 },
        uGalaxy: { value: new Vector2(1, 0.62) },
        uGlow: { value: 1 },
        uExposure: { value: 1 },
        uColorMode: { value: 0 },
        uLinearOut: { value: 0 },
        uFromGalaxy: { value: 1 },
        uToGalaxy: { value: 1 },
        uFromGraded: { value: 0 },
        uToGraded: { value: 0 },
        uZoom: { value: 1 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    this.nebula = this.makeLayer(paintGalaxyNebula(), NEBULA_EXTENT * 2);
    this.haze = this.makeLayer(paintSkyHaze(), 2);
    this.haze.renderOrder = 0;
    this.nebula.renderOrder = 1;
    this.scene.add(this.haze, this.nebula);

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      opts.onContextLost?.();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      if (this.shapes) this.bindShapes(this.shapes[0], this.shapes[1]);
      opts.onContextRestored?.();
    });
  }

  private makeLayer(image: HTMLCanvasElement, size: number): Mesh<PlaneGeometry, ShaderMaterial> {
    const tex = new CanvasTexture(image);
    tex.colorSpace = LinearSRGBColorSpace; // raw display values, no conversion
    const mat = new ShaderMaterial({
      vertexShader: nebulaVertexShader,
      fragmentShader: nebulaFragmentShader,
      uniforms: { uMap: { value: tex }, uOpacity: { value: 1 }, uRot: { value: 0 }, uScale: { value: new Vector2(1, 1) } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    const mesh = new Mesh(new PlaneGeometry(size, size), mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  get gl(): WebGLRenderingContext | WebGL2RenderingContext {
    return this.renderer.getContext();
  }

  setView(aspect: number, spacing: number): void {
    this.aspect = aspect;
    this.spacing = spacing;
    this.updateProjection();
  }

  setField(count: number, phaseFreq: Float32Array, tint: Float32Array): void {
    this.count = count;
    this.phaseFreq = phaseFreq;
    this.tint = tint;
  }

  setTint(tint: Float32Array): void {
    this.tint = tint;
    const attr = this.geometry?.getAttribute("aTint") as BufferAttribute | undefined;
    if (attr && attr.array.length === tint.length) {
      (attr.array as Float32Array).set(tint);
      attr.needsUpdate = true;
    }
  }

  bindShapes(from: ShapeSet, to: ShapeSet): void {
    if (!this.phaseFreq || !this.tint) return;
    this.shapes = [from, to];
    const n = this.count;
    const drawn = this.geometry?.drawRange.count ?? n;
    if (this.points) this.scene.remove(this.points);
    this.geometry?.dispose();
    const sizes = new Float32Array(n * 2);
    const kinds = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      sizes[i * 2] = from.sizes[i]!;
      sizes[i * 2 + 1] = to.sizes[i]!;
      kinds[i * 2] = from.kinds[i]!;
      kinds[i * 2 + 1] = to.kinds[i]!;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(to.positions, 3));
    g.setAttribute("aFrom", new BufferAttribute(from.positions, 3));
    g.setAttribute("aFromColor", new BufferAttribute(from.colors, 3));
    g.setAttribute("aToColor", new BufferAttribute(to.colors, 3));
    g.setAttribute("aSizes", new BufferAttribute(sizes, 2));
    g.setAttribute("aKinds", new BufferAttribute(kinds, 2));
    g.setAttribute("aDelay", new BufferAttribute(to.delays, 1));
    g.setAttribute("aPhaseFreq", new BufferAttribute(this.phaseFreq, 2));
    g.setAttribute("aTint", new BufferAttribute(this.tint.slice(), 4));
    g.setDrawRange(0, Math.min(drawn || n, n));
    this.geometry = g;
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.scene.add(this.points);
    const u = this.material.uniforms;
    u.uFromGalaxy!.value = from.galaxy ? 1 : 0;
    u.uToGalaxy!.value = to.galaxy ? 1 : 0;
    u.uFromGraded!.value = from.graded ? 1 : 0;
    u.uToGraded!.value = to.graded ? 1 : 0;
    this.updateProjection();
  }

  setDrawCount(n: number): void {
    if (this.geometry) this.geometry.setDrawRange(0, Math.min(n, this.count));
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.cssW, this.cssH, false);
    this.composer?.setPixelRatio(dpr);
    this.composer?.setSize(this.cssW, this.cssH);
    this.bloomPass?.resolution.set((this.cssW * dpr) / 2, (this.cssH * dpr) / 2);
    this.updateProjection();
  }

  private updateProjection(): void {
    this.fit = fitView(this.cssW, this.cssH, this.aspect);
    this.camera.left = -this.fit.halfW;
    this.camera.right = this.fit.halfW;
    this.camera.top = this.fit.halfH;
    this.camera.bottom = -this.fit.halfH;
    this.camera.updateProjectionMatrix();
    const [gx, gy] = galaxyScale(this.fit);
    (this.material.uniforms.uGalaxy!.value as Vector2).set(gx, gy);
    // Scale size with the share of particles actually drawn so lower tiers stay full.
    const drawn = this.geometry?.drawRange.count ?? this.count;
    const fill = this.count ? Math.sqrt(this.count / Math.max(1, Math.min(drawn, this.count))) : 1;
    this.material.uniforms.uBasePx!.value = baseStarCssPx(this.spacing * fill, this.fit.cssPerWorld) * this.dpr;
  }

  getFit(): ViewFit {
    return this.fit;
  }

  async setBloom(enabled: boolean): Promise<void> {
    this.bloomEnabled = enabled;
    if (enabled && !this.composer) {
      const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }] = await Promise.all([
        import("three/addons/postprocessing/EffectComposer.js"),
        import("three/addons/postprocessing/RenderPass.js"),
        import("three/addons/postprocessing/UnrealBloomPass.js"),
      ]);
      const composer = new EffectComposer(this.renderer);
      composer.setPixelRatio(this.dpr);
      composer.setSize(this.cssW, this.cssH);
      composer.addPass(new RenderPass(this.scene, this.camera));
      // Bloom works on the same display-space values as the non-bloom path (no
      // extra colour-space conversion), so both tiers share one look; bloom only
      // adds a soft glow around the brightest stars.
      const bloom = new UnrealBloomPass(new Vector2((this.cssW * this.dpr) / 2, (this.cssH * this.dpr) / 2), 0.12, 0.16, 0.95);
      composer.addPass(bloom);
      this.composer = composer;
      this.bloomPass = bloom;
    }
  }

  render(s: FrameState): void {
    const u = this.material.uniforms;
    u.uTime!.value = s.time;
    u.uForm!.value = s.form;
    (u.uPointer!.value as Vector3).set(s.pointer[0], s.pointer[1], s.pointer[2]);
    u.uPointerRadius!.value = s.pointerRadius;
    (u.uTilt!.value as Vector2).set(s.tilt[0], s.tilt[1]);
    u.uSize!.value = s.visual.size;
    u.uTwinkle!.value = s.reducedMotion ? s.visual.twinkle * 0.25 : s.visual.twinkle;
    u.uReduced!.value = s.reducedMotion ? 1 : 0;
    u.uGlow!.value = s.visual.glow;
    u.uExposure!.value = exposureFor(s.visual);
    u.uColorMode!.value = COLOR_MODE_INDEX[s.visual.colorMode];
    u.uZoom!.value = s.scene.zoom;
    u.uOpacity!.value = s.scene.opacity;
    this.updateProjection();

    const [gx, gy] = galaxyScale(this.fit);
    const nu = this.nebula.material.uniforms;
    nu.uOpacity!.value = s.scene.nebulaOpacity;
    nu.uRot!.value = s.scene.nebulaRotation;
    (nu.uScale!.value as Vector2).set(gx * s.scene.zoom, gy * s.scene.zoom);
    const hu = this.haze.material.uniforms;
    hu.uOpacity!.value = s.scene.hazeOpacity;
    hu.uRot!.value = s.reducedMotion ? 0 : Math.sin(s.time * 0.03) * 0.06;
    (hu.uScale!.value as Vector2).set(this.fit.halfW * 1.25, this.fit.halfH * 1.25);

    u.uLinearOut!.value = 0;
    if (this.bloomEnabled && this.composer && this.bloomPass) {
      this.bloomPass.strength = 0.04 + 0.06 * s.visual.glow;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.geometry?.dispose();
    this.material.dispose();
    for (const layer of [this.nebula, this.haze]) {
      layer.geometry.dispose();
      (layer.material.uniforms.uMap!.value as CanvasTexture).dispose();
      layer.material.dispose();
    }
    this.composer?.dispose();
    this.bloomPass?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
