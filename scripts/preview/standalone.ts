/**
 * Single-file phone preview: the full love-letter experience (galaxy → star envelope →
 * letter → portrait → final scene) plus the engine lab controls. Same engine and
 * experience code as the app; only this UI shell is plain DOM so it ships as one file.
 * Nothing is saved or sent: photos and letter text stay in this browser tab.
 */
import en from "../../src/messages/en.json";
import uz from "../../src/messages/uz.json";
import { MAX_UPLOAD_MB, MIN_IMAGE_DIMENSION } from "../../src/config/limits";
import { ParticleEngine, type EnginePhase, type EngineStats } from "../../src/features/particles/engine/ParticleEngine";
import { decodeImage, imageSize } from "../../src/features/particles/engine/imageLoader";
import { DEFAULT_SAMPLING, DEFAULT_VISUAL, PRESETS, type PresetId } from "../../src/features/particles/engine/settings";
import { COLOR_MODES, type QualityMode, type SamplingSettings, type VisualSettings } from "../../src/features/particles/engine/types";
import { checkDimensions, validateImageFile } from "../../src/lib/image/validateImageFile";
import { ExperiencePlayer } from "../../src/features/experience/ExperiencePlayer";
import { LETTER_LIMITS, type ExperienceStrings, type LetterContent, type Scene } from "../../src/features/experience/types";

declare const __WORKER_SRC__: string;
declare const __DEMO_PORTRAIT__: string;
declare const __DEMO_FULL__: string;

type Dict = Record<string, unknown>;
const dicts: Record<"en" | "uz", Dict> = { en: en as Dict, uz: uz as Dict };
let lang: "en" | "uz" = (() => {
  try {
    return (localStorage.getItem("lg-lang") as "en" | "uz") || (navigator.language.startsWith("uz") ? "uz" : "en");
  } catch {
    return "en";
  }
})();
const lookup = (ns: string, key: string, vars: Record<string, string | number> = {}): string => {
  let v: unknown = dicts[lang];
  for (const part of `${ns}.${key}`.split(".")) v = (v as Dict)?.[part];
  let s = typeof v === "string" ? v : key;
  for (const [k, val] of Object.entries(vars)) s = s.replace(`{${k}}`, String(val));
  return s;
};
const t = (key: string, vars: Record<string, string | number> = {}) => lookup("lab", key, vars);
const tx = (key: string, vars: Record<string, string | number> = {}) => lookup("experience", key, vars);

const experienceStrings = (): ExperienceStrings => ({
  openLabel: tx("openLabel"),
  tapToOpen: tx("tapToOpen"),
  continue: tx("continue"),
  autoContinueIn: (seconds) => tx("autoContinueIn", { seconds }),
  readAgain: tx("readAgain"),
  watchAgain: tx("watchAgain"),
  close: tx("close"),
  salutation: (name) => tx("salutation", { name }),
  signature: (name) => tx("signature", { name }),
});
const sampleLetter = (): LetterContent => ({
  senderName: tx("sample.sender"),
  recipientName: tx("sample.recipient"),
  title: tx("sample.title"),
  body: tx("sample.body"),
  finalMessage: tx("sample.finalMessage"),
  autoContinue: false,
  autoContinueSeconds: 30,
});

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const workerUrl = URL.createObjectURL(new Blob([__WORKER_SRC__], { type: "text/javascript" }));

let phase: EnginePhase = "idle";
let stats: EngineStats | null = null;
let visual: VisualSettings = { ...DEFAULT_VISUAL };
let sampling: SamplingSettings = { ...DEFAULT_SAMPLING };
let quality: QualityMode = "auto";
let preset: PresetId = "classic";
let current = "portrait";
/** `?lab=1`: the plain engine lab (portrait straight away), without the love letter. */
const labMode = new URLSearchParams(location.search).get("lab") === "1";
let letter: LetterContent = sampleLetter();
let letterEdited = false;
let scene: Scene = "galaxy";

const engine = new ParticleEngine($("stage"), {
  createWorker: () => new Worker(workerUrl),
  autoForm: labMode, // in the experience, the player decides when the portrait appears
  disableDoubleTap: !labMode,
  onPhase: (p) => {
    phase = p;
    if (p === "analyzing") showError(null); // a new photo clears any old message
    renderStatus();
  },
  onStats: (s) => {
    stats = s;
    renderStatus();
  },
  onError: () => showError(t("errors.engine")),
});

const sceneLog: Scene[] = [];
// `?ts=0.3` runs every duration faster (automated tests only; clamped, never slower).
const timeScale = Math.min(1, Math.max(0.1, Number(new URLSearchParams(location.search).get("ts")) || 1));
const player = new ExperiencePlayer($("stage"), engine, letter, experienceStrings(), {
  timeScale,
  onScene: (sc) => {
    scene = sc;
    sceneLog.push(sc);
    document.body.dataset.scene = sc;
    if (sc !== "final") closePanel();
    else positionFinal();
  },
});

/** Keep the final scene's name/message above the dock. */
function positionFinal() {
  const dock = document.querySelector<HTMLElement>(".bottom");
  $("stage").style.setProperty("--final-bottom", `${(dock?.offsetHeight ?? 90) + 4}px`);
}

/** A new photo: prepared silently; shown right away only when the experience has finished. */
async function showPhoto(src: Blob | string) {
  try {
    await engine.setImage(src);
    if (scene === "final") {
      engine.jumpTo("galaxy");
      void engine.morphTo("portrait");
    }
  } catch {
    /* reported through onError */
  }
}

let errorMsg: string | null = null;
function showError(msg: string | null) {
  errorMsg = msg;
  $("error-text").textContent = msg ?? "";
  $("error").hidden = !msg;
  updateHint();
}

let hintDismissed = false;
function updateHint() {
  const hint = $("hint");
  hint.hidden = hintDismissed || !!errorMsg;
}

const ICONS = {
  disperse:
    '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  reform: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/>',
};

function renderStatus() {
  const formed = phase === "formed" || phase === "forming";
  $("toggle-label").textContent = formed ? t("actions.disperse") : t("actions.reform");
  $("toggle-icon").innerHTML = formed ? ICONS.disperse : ICONS.reform; // static markup only
  $("dot").dataset.p = phase;
  $("phase").textContent = t(`phase.${phase}`);
  $("fps").textContent = stats ? `· ${stats.fps === null ? t("stats.measuring") : `${stats.fps} ${t("stats.fps")}`}` : "";
  const dl = $("details");
  dl.replaceChildren();
  if (stats) {
    const rows: Array<[string, string]> = [
      [t("stats.particles"), stats.drawn.toLocaleString()],
      [t("stats.tier"), `${stats.tier}${stats.bloom ? " + bloom" : ""}`],
      [t("stats.renderer"), `${stats.renderer} · dpr ${stats.dpr.toFixed(2)}`],
      [t("stats.sampling"), `${stats.samplingMs} ms · ${stats.samplerMode ?? "–"}`],
    ];
    for (const [k, v] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      dl.append(dt, dd);
    }
  }
  const fb = $("fallback");
  fb.hidden = stats?.renderer !== "canvas2d";
  fb.querySelector("p")!.textContent = t("stats.fallback");
}

function chip(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.textContent = label;
  b.setAttribute("aria-pressed", String(active));
  b.addEventListener("click", onClick);
  return b;
}

function slider(id: string, label: string, value: number, min: number, max: number, onInput: (v: number) => void) {
  const wrap = document.createElement("label");
  wrap.className = "slider";
  wrap.htmlFor = id;
  const head = document.createElement("span");
  const name = document.createElement("span");
  name.textContent = label;
  const num = document.createElement("output");
  num.textContent = value.toFixed(2);
  head.append(name, num);
  const input = document.createElement("input");
  input.type = "range";
  input.id = id;
  input.min = String(min);
  input.max = String(max);
  input.step = "0.01";
  input.value = String(value);
  input.addEventListener("input", () => {
    num.textContent = Number(input.value).toFixed(2);
    onInput(Number(input.value));
  });
  wrap.append(head, input);
  return wrap;
}

function section(title: string, ...children: HTMLElement[]) {
  const s = document.createElement("div");
  s.className = "group";
  const h = document.createElement("h3");
  h.textContent = title;
  s.append(h, ...children);
  return s;
}

function row(...children: HTMLElement[]) {
  const d = document.createElement("div");
  d.className = "chips";
  d.append(...children);
  return d;
}

function setVisual(patch: Partial<VisualSettings>) {
  visual = { ...visual, ...patch };
  engine.setVisual(patch);
}
function setSampling(patch: Partial<SamplingSettings>) {
  sampling = { ...sampling, ...patch };
  engine.setSampling(patch);
}

function loadDemo(which: "portrait" | "full") {
  current = which;
  showError(null);
  void showPhoto(which === "portrait" ? __DEMO_PORTRAIT__ : __DEMO_FULL__);
  if (!$("panel").hidden) renderPanel();
}

async function onFile(file: File) {
  showError(null);
  const res = await validateImageFile(file);
  if (!res.ok) {
    showError(res.error === "tooLarge" ? t("errors.tooLarge", { maxMb: MAX_UPLOAD_MB }) : t(`errors.${res.error}`));
    return;
  }
  try {
    const img = await decodeImage(file);
    const { width, height } = imageSize(img);
    if ("close" in img) img.close();
    if (checkDimensions(width, height)) {
      showError(t("errors.tooSmall", { min: MIN_IMAGE_DIMENSION }));
      return;
    }
  } catch {
    showError(t("errors.decodeFailed"));
    return;
  }
  current = "own";
  closePanel();
  void showPhoto(file);
}

function field(id: string, label: string, value: string, max: number, multiline: boolean, onInput: (v: string) => void) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  wrap.htmlFor = id;
  const name = document.createElement("span");
  name.textContent = label;
  const input = multiline ? document.createElement("textarea") : document.createElement("input");
  input.id = id;
  input.maxLength = max;
  input.value = value;
  if (input instanceof HTMLTextAreaElement) input.rows = 6;
  input.addEventListener("input", () => onInput(input.value));
  wrap.append(name, input);
  return wrap;
}

function setLetter(patch: Partial<LetterContent>) {
  letter = { ...letter, ...patch };
  letterEdited = true;
  player.setContent(letter);
}

function letterSection(): HTMLElement {
  const auto = document.createElement("label");
  auto.className = "check";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "lg-auto";
  box.checked = letter.autoContinue;
  const txt = document.createElement("span");
  txt.textContent = tx("settings.autoContinue");
  auto.append(box, txt);
  const delay = slider("lg-delay", tx("settings.delay"), letter.autoContinueSeconds, LETTER_LIMITS.autoMin, LETTER_LIMITS.autoMax, (v) =>
    setLetter({ autoContinueSeconds: Math.round(v) }),
  );
  const delayInput = delay.querySelector("input")!;
  delayInput.step = "1";
  delay.querySelector("output")!.textContent = String(letter.autoContinueSeconds);
  delayInput.addEventListener("input", () => (delay.querySelector("output")!.textContent = delayInput.value));
  delay.hidden = !letter.autoContinue;
  box.addEventListener("change", () => {
    setLetter({ autoContinue: box.checked });
    delay.hidden = !box.checked;
  });
  const note = document.createElement("p");
  note.className = "note";
  note.textContent = tx("settings.note");
  const play = chip(tx("settings.play"), true, () => {
    closePanel();
    void player.play();
  });
  play.id = "lg-play";
  const sample = chip(tx("settings.sample"), false, () => {
    letter = sampleLetter();
    letterEdited = false;
    player.setContent(letter);
    renderPanel();
  });
  return section(
    tx("settings.section"),
    field("lg-sender", tx("settings.sender"), letter.senderName, LETTER_LIMITS.name, false, (v) => setLetter({ senderName: v })),
    field("lg-recipient", tx("settings.recipient"), letter.recipientName, LETTER_LIMITS.name, false, (v) => setLetter({ recipientName: v })),
    field("lg-title", tx("settings.title"), letter.title, LETTER_LIMITS.title, false, (v) => setLetter({ title: v })),
    field("lg-body", tx("settings.body"), letter.body, LETTER_LIMITS.body, true, (v) => setLetter({ body: v })),
    field("lg-final", tx("settings.finalMessage"), letter.finalMessage, LETTER_LIMITS.finalMessage, false, (v) => setLetter({ finalMessage: v })),
    auto,
    delay,
    row(play, sample),
    note,
  );
}

function renderPanel() {
  const body = $("panel-body");
  body.replaceChildren();
  const file = $<HTMLInputElement>("file");
  body.append(
    letterSection(),
    section(
      t("panel.photo"),
      row(
        chip(t("choosePhoto"), current === "own", () => file.click()),
        chip(t("demoPortrait"), current === "portrait", () => loadDemo("portrait")),
        chip(t("demoFullLength"), current === "full", () => loadDemo("full")),
      ),
    ),
    section(
      t("controls.preset"),
      row(
        ...(Object.keys(PRESETS) as PresetId[]).map((id) =>
          chip(t(`controls.presets.${id}`), preset === id, () => {
            preset = id;
            setVisual(PRESETS[id].visual);
            if (Object.keys(PRESETS[id].sampling).length) setSampling(PRESETS[id].sampling);
            renderPanel();
          }),
        ),
      ),
    ),
    section(
      t("panel.colour"),
      row(
        ...COLOR_MODES.map((m) =>
          chip(t(`controls.colorModes.${m}`), visual.colorMode === m, () => {
            setVisual({ colorMode: m });
            renderPanel();
          }),
        ),
      ),
    ),
    section(
      t("panel.motion"),
      slider("size", t("controls.size"), visual.size, 0.5, 2, (v) => setVisual({ size: v })),
      slider("glow", t("controls.glow"), visual.glow, 0, 2, (v) => setVisual({ glow: v })),
      slider("speed", t("controls.speed"), visual.speed, 0.25, 2, (v) => setVisual({ speed: v })),
      slider("twinkle", t("controls.twinkle"), visual.twinkle, 0, 1, (v) => setVisual({ twinkle: v })),
      slider("interaction", t("controls.interaction"), visual.interaction, 0, 1.5, (v) => setVisual({ interaction: v })),
    ),
    section(
      t("panel.distribution"),
      slider("bg", t("controls.backgroundVisibility"), sampling.backgroundVisibility, 0, 1, (v) => setSampling({ backgroundVisibility: v })),
      slider("focus", t("controls.subjectFocus"), sampling.subjectFocus, 0, 1, (v) => setSampling({ subjectFocus: v })),
      slider("edge", t("controls.edgeDetail"), sampling.edgeDetail, 0, 1, (v) => setSampling({ edgeDetail: v })),
      slider("contrast", t("controls.brightnessResponse"), sampling.brightnessResponse, 0, 1, (v) => setSampling({ brightnessResponse: v })),
      slider("density", t("controls.density"), sampling.density, 0.4, 1.5, (v) => setSampling({ density: v })),
    ),
    section(
      t("panel.performance"),
      row(
        ...(["auto", "low", "medium", "high", "ultra"] as QualityMode[]).map((q) =>
          chip(t(`controls.qualities.${q}`), quality === q, () => {
            quality = q;
            engine.setQuality(q);
            renderPanel();
          }),
        ),
      ),
    ),
  );
}

function openPanel() {
  renderPanel();
  $("panel").hidden = false;
  $("settings").setAttribute("aria-expanded", "true");
}
function closePanel() {
  $("panel").hidden = true;
  $("settings").setAttribute("aria-expanded", "false");
}

function renderTexts() {
  document.documentElement.lang = lang;
  $("title").textContent = t("title");
  $("badge").textContent = t("badge");
  $("hint").textContent = t("hint");
  $("replay-label").textContent = tx("dock");
  $("photo-label").textContent = t("actions.photo");
  $("settings-label").textContent = t("panel.show");
  $("panel-title").textContent = t("panel.show");
  $("close").textContent = t("panel.hide");
  $("dismiss").textContent = t("dismiss");
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-lang]")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
  if (!letterEdited) {
    letter = sampleLetter();
    player.setContent(letter);
  }
  player.setStrings(experienceStrings());
  renderStatus();
  if (!$("panel").hidden) renderPanel();
}

{
  const file = $<HTMLInputElement>("file");
  file.addEventListener("change", () => {
    const f = file.files?.[0];
    file.value = "";
    if (f) void onFile(f);
  });
  $("toggle").addEventListener("click", () => engine.toggle());
  $("replay").addEventListener("click", () => void player.play());
  $("photo").addEventListener("click", () => file.click());
  $("settings").addEventListener("click", () => ($("panel").hidden ? openPanel() : closePanel()));
  $("close").addEventListener("click", closePanel);
  $("dismiss").addEventListener("click", () => showError(null));
  $("pill").addEventListener("click", () => {
    const d = $("details");
    d.hidden = !d.hidden;
    $("pill").setAttribute("aria-expanded", String(!d.hidden));
  });
  const hideHint = () => {
    hintDismissed = true;
    updateHint();
  };
  $("stage").addEventListener("pointerdown", hideHint, { once: true });
  setTimeout(hideHint, 7000);
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-lang]"))
    b.addEventListener("click", () => {
      lang = b.dataset.lang as "en" | "uz";
      try {
        localStorage.setItem("lg-lang", lang);
      } catch {
        /* private mode */
      }
      renderTexts();
    });
  renderTexts();
  loadDemo("portrait");
  if (!labMode) void player.play();
  (window as unknown as { __lgPreview?: unknown }).__lgPreview = { engine, player, sceneLog };
}
