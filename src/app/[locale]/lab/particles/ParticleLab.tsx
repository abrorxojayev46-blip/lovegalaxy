"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { MAX_UPLOAD_MB, MIN_IMAGE_DIMENSION } from "@/config/limits";
import type { EnginePhase, EngineStats, ParticleEngine } from "@/features/particles/engine/ParticleEngine";
import { decodeImage, imageSize, type ImageSource } from "@/features/particles/engine/imageLoader";
import { DEFAULT_SAMPLING, DEFAULT_VISUAL, PRESETS, type PresetId } from "@/features/particles/engine/settings";
import {
  COLOR_MODES,
  QUALITY_TIERS,
  type QualityMode,
  type QualityTier,
  type SamplingSettings,
  type VisualSettings,
} from "@/features/particles/engine/types";
import { ParticlePortrait } from "@/features/particles/react/ParticlePortrait";
import { checkDimensions, validateImageFile, type ImageValidationError } from "@/lib/image/validateImageFile";

const DEMOS = { portrait: "/lab/demo-portrait.webp", fullLength: "/lab/demo-full-length.webp" } as const;
const QUALITY_MODES: QualityMode[] = ["auto", "low", "medium", "high", "ultra"];

type ErrorKey = ImageValidationError | "engine";

interface LabParams {
  /** ?test=1 → deterministic manual clock for automated tests. */
  test: boolean;
  /** ?debug=1 → expose engine hooks while running in real time. */
  debug: boolean;
  quality: QualityMode;
  canvas: boolean;
  demo: keyof typeof DEMOS;
  startTier: QualityTier | undefined;
}

function readParams(): LabParams {
  if (typeof window === "undefined")
    return { test: false, debug: false, quality: "auto", canvas: false, demo: "portrait", startTier: undefined };
  const q = new URLSearchParams(window.location.search);
  const quality = q.get("quality") as QualityMode | null;
  return {
    test: q.get("test") === "1",
    debug: q.get("debug") === "1",
    quality: quality && QUALITY_MODES.includes(quality) ? quality : "auto",
    canvas: q.get("canvas") === "1",
    demo: q.get("demo") === "fullLength" ? "fullLength" : "portrait",
    startTier: (QUALITY_TIERS as readonly string[]).includes(q.get("start") ?? "") ? (q.get("start") as QualityTier) : undefined,
  };
}

const PHASE_DOT: Record<EnginePhase, string> = {
  idle: "bg-white/40",
  analyzing: "bg-gold animate-pulse",
  forming: "bg-[#c9b6ff] animate-pulse",
  formed: "bg-[#8ff0ff]",
  dispersing: "bg-[#ffb3d9] animate-pulse",
  dispersed: "bg-[#ffb3d9]",
  error: "bg-rose",
};

const Icon = {
  disperse: (
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
  ),
  reform: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  replay: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />,
  photo: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m20.5 16-4.5-4.5L7 19" />
    </>
  ),
  settings: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" />,
};

function DockButton(props: { icon: ReactNode; label: string; onClick: () => void; testId?: string; accent?: boolean; expanded?: boolean }) {
  return (
    <button
      type="button"
      data-testid={props.testId}
      aria-expanded={props.expanded}
      onClick={props.onClick}
      className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[11.5px] leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-gold ${
        props.accent ? "text-gold" : "text-white/80"
      } hover:bg-white/8 active:bg-white/12`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round">
        {props.icon}
      </svg>
      <span>{props.label}</span>
    </button>
  );
}

function Slider(props: { id: string; label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label htmlFor={props.id} className="block py-1.5">
      <span className="flex justify-between text-[13px] text-white/75">
        <span>{props.label}</span>
        <span className="tabular-nums text-white/40">{props.value.toFixed(2)}</span>
      </span>
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={0.01}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="lg-range mt-1.5 w-full"
      />
    </label>
  );
}

function Chip({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-9 rounded-full border px-3.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-gold ${
        active ? "border-gold/60 bg-gold/12 text-gold" : "border-white/10 bg-white/[0.04] text-white/70 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-white/[0.06] py-4 first:border-t-0 first:pt-1">
      <h3 className="mb-2.5 text-xs font-medium text-white/45">{title}</h3>
      {children}
    </div>
  );
}

export function ParticleLab() {
  const t = useTranslations("lab");
  const [params] = useState(readParams);
  const engineRef = useRef<ParticleEngine | null>(null);
  const [image, setImage] = useState<ImageSource | null>(DEMOS[params.demo]);
  const [phase, setPhase] = useState<EnginePhase>("idle");
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [hintVisible, setHintVisible] = useState(true);
  const [visual, setVisual] = useState<VisualSettings>(DEFAULT_VISUAL);
  const [sampling, setSampling] = useState<SamplingSettings>(DEFAULT_SAMPLING);
  const [quality, setQuality] = useState<QualityMode>(params.quality);
  const [preset, setPreset] = useState<PresetId>("classic");
  const fileInput = useRef<HTMLInputElement>(null);

  const updateVisual = useCallback((patch: Partial<VisualSettings>) => {
    setVisual((v) => ({ ...v, ...patch }));
    engineRef.current?.setVisual(patch);
  }, []);
  const updateSampling = useCallback((patch: Partial<SamplingSettings>) => {
    setSampling((s) => ({ ...s, ...patch }));
    engineRef.current?.setSampling(patch);
  }, []);

  const applyPreset = (id: PresetId) => {
    setPreset(id);
    updateVisual(PRESETS[id].visual);
    if (Object.keys(PRESETS[id].sampling).length) updateSampling(PRESETS[id].sampling);
  };

  const loadImage = (src: ImageSource) => {
    setError(null);
    setImage(src);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    const result = await validateImageFile(file);
    if (!result.ok) return setError(result.error);
    try {
      const img = await decodeImage(file);
      const { width, height } = imageSize(img);
      if ("close" in img) img.close();
      const dimError = checkDimensions(width, height);
      if (dimError) return setError(dimError);
    } catch {
      return setError("decodeFailed");
    }
    loadImage(file);
    setPanelOpen(false);
  };

  // Test hooks (development, ?test=1 or ?debug=1 only) used by the Playwright suite.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && !params.test && !params.debug) return;
    (window as unknown as { __lgLab?: unknown }).__lgLab = {
      engine: () => engineRef.current,
      phase: () => phase,
    };
  }, [params.test, params.debug, phase]);

  useEffect(() => {
    const id = setTimeout(() => setHintVisible(false), 7000);
    return () => clearTimeout(id);
  }, []);

  const formed = phase === "formed" || phase === "forming";
  const errorText = error
    ? error === "tooLarge"
      ? t("errors.tooLarge", { maxMb: MAX_UPLOAD_MB })
      : error === "tooSmall"
        ? t("errors.tooSmall", { min: MIN_IMAGE_DIMENSION })
        : t(`errors.${error}`)
    : null;

  return (
    <main className="fixed inset-0 overflow-hidden bg-night-950 select-none" onPointerDown={() => setHintVisible(false)}>
      <ParticlePortrait
        image={image}
        className="absolute inset-0"
        quality={params.quality}
        forceCanvas={params.canvas}
        startTier={params.startTier}
        manualClock={params.test}
        preserveDrawingBuffer={params.test}
        seed={params.test ? 42 : undefined}
        autoForm={!params.test}
        onReady={(e) => (engineRef.current = e)}
        onPhase={(p) => {
          setPhase(p);
          if (p === "analyzing") setError(null);
        }}
        onStats={setStats}
        onError={() => setError("engine")}
      />

      {/* Header */}
      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-night-950/80 to-transparent px-4 pb-6 pt-[max(0.9rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto min-w-0">
          <p className="flex items-center gap-2 text-[11px] text-white/45">
            <span className="font-display text-[15px] text-starlight/90">LoveGalaxy</span>
            <span className="whitespace-nowrap rounded-full border border-white/10 px-2 py-0.5">{t("badge")}</span>
          </p>
          <h1 className="mt-1 font-display text-[22px] leading-tight text-starlight">{t("title")}</h1>

          {/* Status pill — tap for diagnostics */}
          <button
            type="button"
            data-testid="lab-stats"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((o) => !o)}
            className="mt-2.5 flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[12px] text-white/75 backdrop-blur-md"
          >
            <span className={`size-2 rounded-full ${PHASE_DOT[phase]}`} aria-hidden="true" />
            <span data-testid="lab-phase">{t(`phase.${phase}`)}</span>
            {stats && (
              <span className="tabular-nums text-white/45">
                · {stats.fps === null ? t("stats.measuring") : `${stats.fps} ${t("stats.fps")}`}
              </span>
            )}
          </button>
          {detailsOpen && stats && (
            <dl className="mt-2 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 rounded-xl border border-white/10 bg-black/45 px-3 py-2 font-mono text-[10.5px] text-white/60 backdrop-blur-md">
              <dt>{t("stats.particles")}</dt>
              <dd className="tabular-nums">{stats.drawn.toLocaleString()}</dd>
              <dt>{t("stats.tier")}</dt>
              <dd>
                {stats.tier}
                {stats.bloom ? " + bloom" : ""}
              </dd>
              <dt>{t("stats.renderer")}</dt>
              <dd>
                {stats.renderer} · dpr {stats.dpr.toFixed(2)}
              </dd>
              <dt>{t("stats.sampling")}</dt>
              <dd>
                {stats.samplingMs} ms · {stats.samplerMode ?? "–"}
              </dd>
            </dl>
          )}
        </div>
        <LanguageSwitcher className="pointer-events-auto shrink-0" />
      </header>

      {/* Bottom: messages, hint, dock */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2.5 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {stats?.renderer === "canvas2d" && (
          <p className="w-full max-w-md rounded-2xl border border-white/10 bg-night-900/85 px-4 py-3 text-[13px] text-white/80 backdrop-blur-md">
            {t("stats.fallback")}
          </p>
        )}
        {errorText && (
          <div
            role="alert"
            className="flex w-full max-w-md items-start gap-3 rounded-2xl border border-rose/35 bg-[#2a1220]/90 px-4 py-3 text-[14px] text-[#f8c9d7] backdrop-blur-md"
          >
            <p data-testid="lab-error" className="flex-1">
              {errorText}
            </p>
            <button type="button" onClick={() => setError(null)} className="-my-1 min-h-8 text-[13px] text-white/60 hover:text-white">
              {t("dismiss")}
            </button>
          </div>
        )}
        {hintVisible && !errorText && <p className="pointer-events-none max-w-xs text-center text-[12px] text-white/50">{t("hint")}</p>}

        <nav className="flex w-full max-w-md gap-1 rounded-3xl border border-white/10 bg-night-900/70 p-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl">
          <DockButton
            testId="toggle-form"
            icon={formed ? Icon.disperse : Icon.reform}
            label={formed ? t("actions.disperse") : t("actions.reform")}
            onClick={() => engineRef.current?.toggle()}
          />
          <DockButton icon={Icon.replay} label={t("actions.replay")} onClick={() => engineRef.current?.replay()} />
          <DockButton icon={Icon.photo} label={t("actions.photo")} onClick={() => fileInput.current?.click()} />
          <DockButton icon={Icon.settings} label={t("panel.show")} accent expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)} />
        </nav>
      </div>

      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />

      {/* Settings sheet */}
      {panelOpen && (
        <section
          aria-label={t("panel.show")}
          className="absolute inset-x-0 bottom-0 max-h-[64dvh] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-night-900/95 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-20px_60px_rgba(0,0,0,0.5)] backdrop-blur-xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[380px] md:rounded-none md:border-l md:border-t-0"
        >
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20 md:hidden" aria-hidden="true" />
          <div className="mb-1 flex items-center justify-between">
            <h2 className="font-display text-[22px]">{t("panel.show")}</h2>
            <button type="button" onClick={() => setPanelOpen(false)} className="min-h-11 text-[13px] text-white/55 hover:text-white">
              {t("panel.hide")}
            </button>
          </div>

          <Section title={t("panel.photo")}>
            <div className="flex flex-wrap gap-2">
              <Chip active={false} onClick={() => fileInput.current?.click()}>
                {t("choosePhoto")}
              </Chip>
              <Chip active={image === DEMOS.portrait} onClick={() => loadImage(DEMOS.portrait)}>
                {t("demoPortrait")}
              </Chip>
              <Chip active={image === DEMOS.fullLength} onClick={() => loadImage(DEMOS.fullLength)}>
                {t("demoFullLength")}
              </Chip>
            </div>
          </Section>

          <Section title={t("controls.preset")}>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(PRESETS) as PresetId[]).map((id) => (
                <Chip key={id} active={preset === id} onClick={() => applyPreset(id)}>
                  {t(`controls.presets.${id}`)}
                </Chip>
              ))}
            </div>
          </Section>

          <Section title={t("panel.colour")}>
            <div className="flex flex-wrap gap-2">
              {COLOR_MODES.map((m) => (
                <Chip key={m} active={visual.colorMode === m} onClick={() => updateVisual({ colorMode: m })}>
                  {t(`controls.colorModes.${m}`)}
                </Chip>
              ))}
            </div>
          </Section>

          <Section title={t("panel.motion")}>
            <Slider id="size" label={t("controls.size")} value={visual.size} min={0.5} max={2} onChange={(v) => updateVisual({ size: v })} />
            <Slider id="glow" label={t("controls.glow")} value={visual.glow} min={0} max={2} onChange={(v) => updateVisual({ glow: v })} />
            <Slider id="speed" label={t("controls.speed")} value={visual.speed} min={0.25} max={2} onChange={(v) => updateVisual({ speed: v })} />
            <Slider id="twinkle" label={t("controls.twinkle")} value={visual.twinkle} min={0} max={1} onChange={(v) => updateVisual({ twinkle: v })} />
            <Slider id="interaction" label={t("controls.interaction")} value={visual.interaction} min={0} max={1.5} onChange={(v) => updateVisual({ interaction: v })} />
          </Section>

          <Section title={t("panel.distribution")}>
            <Slider id="bg" label={t("controls.backgroundVisibility")} value={sampling.backgroundVisibility} min={0} max={1} onChange={(v) => updateSampling({ backgroundVisibility: v })} />
            <Slider id="focus" label={t("controls.subjectFocus")} value={sampling.subjectFocus} min={0} max={1} onChange={(v) => updateSampling({ subjectFocus: v })} />
            <Slider id="edge" label={t("controls.edgeDetail")} value={sampling.edgeDetail} min={0} max={1} onChange={(v) => updateSampling({ edgeDetail: v })} />
            <Slider id="contrast" label={t("controls.brightnessResponse")} value={sampling.brightnessResponse} min={0} max={1} onChange={(v) => updateSampling({ brightnessResponse: v })} />
            <Slider id="density" label={t("controls.density")} value={sampling.density} min={0.4} max={1.5} onChange={(v) => updateSampling({ density: v })} />
          </Section>

          <Section title={t("panel.performance")}>
            <div className="flex flex-wrap gap-2">
              {QUALITY_MODES.map((q) => (
                <Chip
                  key={q}
                  active={quality === q}
                  onClick={() => {
                    setQuality(q);
                    engineRef.current?.setQuality(q);
                  }}
                >
                  {t(`controls.qualities.${q}`)}
                </Chip>
              ))}
            </div>
          </Section>
        </section>
      )}
    </main>
  );
}
