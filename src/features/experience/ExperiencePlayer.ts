import type { ParticleEngine } from "../particles/engine/ParticleEngine";
import { drawEnvelopeMask, drawLetterMask, type MaskResult } from "./masks";
import { createPaperArt, paperGeometry, type PaperArt } from "./paperArt";
import { injectExperienceStyles } from "./styles";
import { appendWords, revealLines, type RevealHandle } from "./textReveal";
import { clampLetter, type ExperienceStrings, type LetterContent, type Scene } from "./types";

export interface ExperienceOptions {
  /** Called on every scene change (host hides its own UI until "final"). */
  onScene?: (scene: Scene) => void;
  /** Called when the recipient taps the envelope (a user gesture — start music here). */
  onOpen?: () => void;
  /** Multiplies every duration (tests use < 1 to run faster). Default 1. */
  timeScale?: number;
}

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 5 6.4 5c2.1 0 3.6 1.2 4.4 2.5h2.4C14 6.2 15.5 5 17.6 5 21 5 23.1 8.4 21.6 11.8 19.5 16.4 12 21 12 21z"/></svg>';

/**
 * The LoveGalaxy experience, in its fixed order:
 * galaxy → star envelope → opening → letter unfolds → line-by-line text → Continue →
 * letter dissolves into stars → portrait → recipient's name + final message.
 *
 * Hard rule enforced here: the portrait is never bound (drawn) before the reader
 * presses Continue (or the creator's optional auto-continue fires).
 */
export class ExperiencePlayer {
  private root: HTMLDivElement;
  private els!: {
    env: HTMLDivElement;
    flap: HTMLDivElement;
    seal: HTMLDivElement;
    peek: HTMLDivElement;
    hint: HTMLParagraphElement;
    letter: HTMLElement;
    folds: [HTMLDivElement, HTMLDivElement, HTMLDivElement];
    aura: HTMLDivElement;
    shine: HTMLDivElement;
    shadow: HTMLDivElement;
    sheet: HTMLDivElement;
    glows: HTMLDivElement[];
    motes: HTMLDivElement[];
    paper: HTMLDivElement;
    scroller: HTMLDivElement;
    close: HTMLButtonElement;
    next: HTMLDivElement;
    cont: HTMLButtonElement;
    progress: HTMLElement;
    note: HTMLParagraphElement;
    dim: HTMLDivElement;
    final: HTMLDivElement;
    name: HTMLHeadingElement;
    message: HTMLParagraphElement;
    links: HTMLDivElement;
    readAgain: HTMLButtonElement;
    watchAgain: HTMLButtonElement;
  };
  private words: HTMLElement[] = [];
  private content: LetterContent;
  private strings: ExperienceStrings;
  private scene: Scene = "galaxy";
  private runId = 0;
  private reveal: RevealHandle | null = null;
  private letterMask: Promise<void> | null = null;
  private maskScrollTop = -1;
  private autoTimer: { stop: () => void } | null = null;
  private cleanups: Array<() => void> = [];
  private art: PaperArt | null = null;
  private artSize = "";
  private readonly ts: number;
  private readonly reduced: boolean;

  constructor(
    private container: HTMLElement,
    private engine: ParticleEngine,
    content: LetterContent,
    strings: ExperienceStrings,
    private opts: ExperienceOptions = {},
  ) {
    injectExperienceStyles();
    this.content = clampLetter(content);
    this.strings = strings;
    this.reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.ts = (opts.timeScale ?? 1) * (this.reduced ? 0.5 : 1);
    this.root = document.createElement("div");
    this.root.className = "lgx";
    this.root.dataset.scene = "galaxy";
    container.appendChild(this.root);
    this.build();
    const ro = new ResizeObserver(() => this.layout());
    ro.observe(container);
    this.cleanups.push(() => ro.disconnect());
  }

  // ───────────────────────────── public API ─────────────────────────────

  getScene(): Scene {
    return this.scene;
  }

  setContent(content: LetterContent): void {
    this.content = clampLetter(content);
  }

  setStrings(strings: ExperienceStrings): void {
    this.strings = strings;
    this.applyStaticStrings();
  }

  /** Start (or restart) the whole sequence from the galaxy. */
  async play(): Promise<void> {
    const id = ++this.runId;
    const alive = () => id === this.runId;
    this.resetDom();
    this.fillLetter();
    this.layout();
    this.engine.setDoubleTapEnabled(false);
    void this.engine.fadeStars(1, 0);
    this.engine.jumpTo("galaxy");
    this.setScene("galaxy");

    // 1. Galaxy (prepare the star envelope meanwhile).
    const envMask = this.whenFontsReady().then(async () => {
      this.layout();
      const m = drawEnvelopeMask(this.els.env, this.container);
      await this.engine.setShapeMask("envelope", m.image, m.rect);
    });
    await this.sleep(3500);
    await envMask;
    if (!alive()) return;

    // 2. Stars gather into the envelope, then the real envelope appears in the same place.
    this.setScene("envelopeForming");
    await this.engine.morphTo("envelope", 3.2 * this.ts);
    if (!alive()) return;
    await this.anim(this.els.env, [{ opacity: 0, transform: "translate(-50%,-50%) scale(.97)" }, { opacity: 1, transform: "translate(-50%,-50%) scale(1)" }], 900);
    if (!alive()) return;
    void this.engine.fadeStars(0.42, 1.6 * this.ts);
    void this.engine.morphTo("galaxy", 2.8 * this.ts); // stars drift back out into a soft sky
    this.setScene("envelopeReady");
    this.els.hint.classList.add("on");
    void this.anim(this.els.hint, [{ opacity: 0 }, { opacity: 1 }], 800);
    this.els.env.setAttribute("tabindex", "0");

    // 3. Wait for the recipient's tap.
    await this.waitForOpen();
    if (!alive()) return;
    this.opts.onOpen?.();
    this.setScene("opening");
    this.els.env.removeAttribute("tabindex");
    this.els.hint.classList.remove("on");
    void this.anim(this.els.hint, [{ opacity: 1 }, { opacity: 0 }], 300);
    await this.anim(this.els.seal, [{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: "translate(-50%,-50%) scale(1.18)", opacity: 1, offset: 0.35 }, { transform: "translate(-50%,-50%) scale(.2)", opacity: 0 }], 550);
    if (!alive()) return;
    const flapAnim = this.anim(this.els.flap, this.reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "rotateX(0deg)" }, { transform: "rotateX(180deg)" }], 1250, "cubic-bezier(.45,.05,.3,1)");
    this.timeout(() => (this.els.flap.style.zIndex = "1"), 600);
    await flapAnim;
    if (!alive()) return;
    await this.anim(this.els.peek, [{ transform: "translateY(0)" }, { transform: "translateY(-58%)" }], 950, "cubic-bezier(.3,.1,.2,1)");
    if (!alive()) return;

    // 4. The folded letter takes over from the paper in the envelope, comes forward and unfolds.
    if (this.art) await Promise.race([this.art.ready, this.sleep(1500)]);
    if (!alive()) return;
    this.setScene("unfolding");
    const from = this.foldedTransform();
    this.els.letter.style.transform = from;
    this.els.letter.style.opacity = "1";
    this.els.peek.style.opacity = "0";
    void this.anim(this.els.env, [{ opacity: 1, transform: "translate(-50%,-50%)" }, { opacity: 0, transform: "translate(-50%,-40%) scale(.96)" }], 800);
    await this.anim(this.els.letter, [{ transform: from }, { transform: "translate(-50%,-50%) scale(1)" }], 1000, "cubic-bezier(.3,.1,.2,1)");
    if (!alive()) return;
    const [top, mid, bot] = this.els.folds;
    void mid;
    const unfold = (el: HTMLElement, fromDeg: number) =>
      this.anim(
        el,
        this.reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { transform: `rotateX(${fromDeg}deg)`, ["--shade" as string]: "1" },
              { transform: "rotateX(0deg)", ["--shade" as string]: "0" },
            ],
        950,
        "cubic-bezier(.4,.1,.2,1)",
      );
    const { aura, shadow, sheet, glows, motes } = this.els;
    // Subtle magical illumination: light breathes out of the creases as the paper opens.
    void this.anim(aura, [{ opacity: 0 }, { opacity: 0.95, offset: 0.55 }, { opacity: 0.45 }], 2600);
    void this.anim(shadow, [{ opacity: 0 }, { opacity: 1 }], 1300);
    for (const g of glows) void this.anim(g, [{ opacity: 0, transform: "scaleX(.6)" }, { opacity: 1, transform: "scaleX(1)", offset: 0.45 }, { opacity: 0, transform: "scaleX(1.04)" }], 1900, "ease-out");
    if (!this.reduced)
      motes.forEach((m, i) => {
        this.timeout(() => void this.anim(m, [{ opacity: 0, transform: "translateY(6px) scale(.6)" }, { opacity: 1, offset: 0.3 }, { opacity: 0, transform: `translateY(${-38 - (i % 4) * 9}px) scale(1)` }], 1500 + (i % 3) * 250, "ease-out"), 180 + i * 70);
      });
    const a1 = unfold(top, -179);
    await this.sleep(420);
    await Promise.all([a1, unfold(bot, 179)]);
    if (!alive()) return;
    void this.anim(sheet, [{ opacity: 0 }, { opacity: 0.8 }], 700);
    this.els.paper.style.opacity = "1";
    for (const f of this.els.folds) f.hidden = true;

    // 5. The message appears line by line; the reader has unlimited time.
    this.setScene("reading");
    this.reveal = revealLines(this.words, this.els.scroller, { reducedMotion: this.reduced });
    const tapToFinish = () => this.reveal?.finish();
    this.els.paper.addEventListener("click", tapToFinish);
    await this.reveal.done;
    this.els.paper.removeEventListener("click", tapToFinish);
    if (!alive()) return;
    this.els.paper.classList.add("lgx-done");
    this.prepareLetterMask();
    const onScroll = debounce(() => this.prepareLetterMask(), 250);
    this.els.scroller.addEventListener("scroll", onScroll, { passive: true });
    this.cleanups.push(() => this.els.scroller.removeEventListener("scroll", onScroll));
    await this.sleep(1500);
    if (!alive()) return;
    this.els.next.hidden = false;
    void this.anim(this.els.next, [{ opacity: 0, transform: "translate(-50%,6px)" }, { opacity: 1, transform: "translate(-50%,0)" }], 700);
    await this.waitForContinue();
    if (!alive()) return;

    // 6. The letter dissolves into stars, which travel and form the portrait.
    this.setScene("dissolving");
    void this.anim(this.els.next, [{ opacity: 1 }, { opacity: 0 }], 300).then(() => (this.els.next.hidden = true));
    // Respond at once: the letter lights up while its star shape is made ready.
    if (this.maskScrollTop !== this.els.scroller.scrollTop) this.prepareLetterMask();
    const auraNow = Number(getComputedStyle(this.els.aura).opacity) || 0;
    const glowUp = Promise.all([
      this.anim(this.els.aura, [{ opacity: auraNow }, { opacity: 1 }], 800),
      this.anim(this.els.shine, [{ opacity: 0 }, { opacity: 0.6 }], 800, "ease-in"),
    ]);
    void this.engine.fadeStars(0, 0.5 * this.ts); // the background sky steps back
    await Promise.all([glowUp, this.whenPortraitReady(), Promise.race([this.letterMask ?? Promise.resolve(), this.sleep(3000)])]);
    if (!alive()) return;

    // The letter becomes stars: the paper melts away as the same words and shape light up as stars.
    await this.engine.fadeStars(0, 0);
    this.engine.jumpTo("letter");
    void this.engine.fadeStars(1, 1.3 * this.ts);
    await this.anim(this.els.letter, [{ opacity: 1 }, { opacity: 0 }], 1300, "ease-in");
    if (!alive()) return;
    this.els.shine.style.opacity = "0";
    // A moment as a letter made of stars, then they fly to form the portrait.
    await this.sleep(1400);
    if (!alive()) return;
    this.setScene("forming");
    await this.engine.morphTo("portrait", 4.6 * this.ts);
    if (!alive()) return;

    // 7. Final scene.
    this.setScene("final");
    this.engine.setDoubleTapEnabled(true);
    await this.sleep(900);
    this.els.final.hidden = false;
    this.els.name.textContent = this.content.recipientName;
    this.els.message.textContent = this.content.finalMessage;
    this.els.message.hidden = !this.content.finalMessage;
    await this.anim(this.els.name, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }], 1300);
    if (this.content.finalMessage) await this.anim(this.els.message, [{ opacity: 0 }, { opacity: 1 }], 1200);
    await this.anim(this.els.links, [{ opacity: 0 }, { opacity: 1 }], 800);
  }

  /** Final scene: show the letter again over the softly dimmed portrait. */
  async readAgain(): Promise<void> {
    if (this.scene !== "final") return;
    for (const w of this.words) w.style.opacity = "1";
    for (const f of this.els.folds) f.hidden = true;
    this.els.letter.style.transform = "translate(-50%,-50%) scale(1)";
    this.els.letter.style.opacity = "1";
    this.els.paper.style.opacity = "1";
    this.els.paper.style.filter = "none";
    this.els.shine.style.opacity = "0";
    this.els.aura.style.opacity = "0.45";
    this.els.close.hidden = false;
    this.els.dim.style.opacity = "1";
    void this.engine.fadeStars(0.35, 0.6 * this.ts);
    await this.anim(this.els.letter, [{ opacity: 0 }, { opacity: 1 }], 600);
    this.els.close.focus();
  }

  closeLetter(): void {
    this.els.close.hidden = true;
    void this.anim(this.els.letter, [{ opacity: 1 }, { opacity: 0 }], 500).then(() => (this.els.letter.style.opacity = "0"));
    this.els.dim.style.opacity = "0";
    void this.engine.fadeStars(1, 0.6 * this.ts);
  }

  /** Final scene: replay the dissolve → portrait formation from the galaxy. */
  watchAgain(): void {
    if (this.scene !== "final") return;
    this.engine.jumpTo("galaxy");
    void this.engine.morphTo("portrait", 4.6 * this.ts);
  }

  dispose(): void {
    this.runId++;
    this.reveal?.cancel();
    this.autoTimer?.stop();
    for (const c of this.cleanups) c();
    this.art?.dispose();
    this.root.remove();
  }

  // ───────────────────────────── internals ─────────────────────────────

  private setScene(s: Scene): void {
    this.scene = s;
    this.root.dataset.scene = s;
    this.opts.onScene?.(s);
  }

  private build(): void {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement) => {
      const e = document.createElement(tag);
      e.className = cls;
      parent.appendChild(e);
      return e;
    };
    const stage = el("div", "lgx-stage", this.root);
    const dim = el("div", "lgx-dim", stage);
    const env = el("div", "lgx-env", stage);
    env.setAttribute("role", "button");
    el("div", "lgx-env-glow", env);
    el("div", "lgx-env-shadow", env);
    el("div", "lgx-env-back", env);
    const peek = el("div", "lgx-env-paper", env);
    peek.style.zIndex = "2";
    const front = el("div", "lgx-env-front", env);
    front.style.zIndex = "3";
    const flap = el("div", "lgx-env-flap", env);
    el("div", "lgx-env-flap-face", flap);
    el("div", "lgx-env-flap-back", flap);
    const seal = el("div", "lgx-seal", env);
    seal.innerHTML = HEART; // static, trusted markup
    const hint = el("p", "lgx-hint", stage);

    const letter = el("article", "lgx-letter", stage);
    const aura = el("div", "lgx-aura", letter);
    const shadow = el("div", "lgx-shadow", letter);
    const sheet = el("div", "lgx-sheet", letter);
    const fold = (cls: string) => {
      const d = el("div", `lgx-fold ${cls}`, letter);
      el("i", "lgx-face", d);
      el("i", "lgx-back", d);
      return d;
    };
    const folds: [HTMLDivElement, HTMLDivElement, HTMLDivElement] = [fold("lgx-fold-top"), fold("lgx-fold-mid"), fold("lgx-fold-bot")];
    const paper = el("div", "lgx-paper", letter);
    const shine = el("div", "lgx-shine", paper);
    const close = el("button", "lgx-letter-close", paper);
    close.type = "button";
    close.hidden = true;
    const scroller = el("div", "lgx-paper-scroll", paper);

    const glows = [1, 2].map((n) => {
      const g = el("div", "lgx-glow", letter);
      g.style.top = `${(n * 100) / 3}%`;
      return g;
    });
    // Light motes rising from the creases as the letter opens (fixed, pleasing positions).
    const motes = [
      [14, 31], [27, 29], [40, 32], [56, 27], [68, 31], [86, 29],
      [20, 64], [34, 62], [50, 65], [63, 61], [77, 64], [91, 62],
    ].map(([x, y]) => {
      const m = el("div", "lgx-mote", letter);
      m.style.left = `${x}%`;
      m.style.top = `${y}%`;
      return m;
    });

    const next = el("div", "lgx-next", stage);
    next.hidden = true;
    const cont = el("button", "lgx-continue", next);
    cont.type = "button";
    const bar = el("div", "lgx-progress", next);
    const progress = el("i", "", bar);
    const note = el("p", "lgx-auto-note", next);

    const final = el("div", "lgx-final", this.root);
    final.hidden = true;
    const name = el("h2", "lgx-name", final);
    const message = el("p", "lgx-message", final);
    const links = el("div", "lgx-links", final);
    const readAgain = el("button", "lgx-link", links);
    readAgain.type = "button";
    const watchAgain = el("button", "lgx-link", links);
    watchAgain.type = "button";

    readAgain.addEventListener("click", () => void this.readAgain());
    watchAgain.addEventListener("click", () => this.watchAgain());
    close.addEventListener("click", () => this.closeLetter());

    this.els = { env, flap, seal, peek, hint, letter, folds, aura, shine, shadow, sheet, glows, motes, paper, scroller, close, next, cont, progress, note, dim, final, name, message, links, readAgain, watchAgain };
    this.applyStaticStrings();
  }

  private applyStaticStrings(): void {
    const s = this.strings;
    this.els.env.setAttribute("aria-label", s.openLabel);
    this.els.hint.textContent = s.tapToOpen;
    this.els.cont.textContent = s.continue;
    this.els.readAgain.textContent = s.readAgain;
    this.els.watchAgain.textContent = s.watchAgain;
    this.els.close.textContent = s.close;
  }

  private fillLetter(): void {
    const sc = this.els.scroller;
    sc.replaceChildren();
    sc.scrollTop = 0;
    this.words = [];
    const c = this.content;
    if (c.title) {
      const h = document.createElement("h2");
      h.className = "lgx-title";
      appendWords(h, c.title, this.words);
      sc.appendChild(h);
      const rule = document.createElement("span");
      rule.className = "lgx-rule";
      sc.appendChild(rule);
    }
    if (c.recipientName) {
      const p = document.createElement("p");
      p.className = "lgx-salutation";
      appendWords(p, this.strings.salutation(c.recipientName), this.words);
      sc.appendChild(p);
    }
    const body = document.createElement("div");
    body.className = "lgx-body";
    for (const para of c.body.split(/\n\s*\n/)) {
      if (!para.trim()) continue;
      const p = document.createElement("p");
      appendWords(p, para.replace(/\n/g, " "), this.words);
      body.appendChild(p);
    }
    sc.appendChild(body);
    if (c.senderName) {
      const p = document.createElement("p");
      p.className = "lgx-signature";
      appendWords(p, this.strings.signature(c.senderName), this.words);
      sc.appendChild(p);
    }
  }

  private resetDom(): void {
    this.reveal?.cancel();
    this.autoTimer?.stop();
    const e = this.els;
    for (const node of [e.env, e.seal, e.flap, e.peek, e.hint, e.letter, e.paper, e.next, e.name, e.message, e.links, ...e.folds, e.aura, e.shine, e.shadow, e.sheet, ...e.glows, ...e.motes])
      for (const a of node.getAnimations()) a.cancel();
    for (const node of [e.aura, e.shine, e.shadow, e.sheet, ...e.glows, ...e.motes]) node.style.opacity = "0";
    e.env.style.opacity = "0";
    e.flap.style.zIndex = "4";
    e.peek.style.opacity = "1";
    e.letter.style.opacity = "0";
    e.letter.style.transform = "";
    e.paper.style.opacity = "0";
    e.paper.style.filter = "";
    e.paper.classList.remove("lgx-done");
    e.close.hidden = true;
    e.dim.style.opacity = "0";
    for (const f of e.folds) f.hidden = false;
    e.folds[0].style.transform = this.reduced ? "" : "rotateX(-179deg)";
    e.folds[2].style.transform = this.reduced ? "" : "rotateX(179deg)";
    e.next.hidden = true;
    e.final.hidden = true;
    e.hint.classList.remove("on");
    this.maskScrollTop = -1;
    this.letterMask = null;
  }

  /** Sizes from the container (mobile first). */
  private layout(): void {
    const r = this.container.getBoundingClientRect();
    const envW = Math.min(r.width * 0.82, 340);
    const envH = envW * 0.64;
    const letterW = Math.round(Math.min(r.width * 0.9, 400));
    const letterH = Math.round(Math.min(r.height * 0.72, 640, letterW * 1.85));
    const s = (envW * 0.88) / letterW;
    const st = this.root.style;
    st.setProperty("--env-w", `${envW}px`);
    st.setProperty("--env-h", `${envH}px`);
    st.setProperty("--letter-w", `${letterW}px`);
    st.setProperty("--letter-h", `${letterH}px`);
    st.setProperty("--peek-h", `${(letterH / 3) * s}px`);

    // The signature paper is drawn for this exact size (once per size).
    const g = paperGeometry(letterW, letterH);
    st.setProperty("--pa-top", `${g.textTop}px`);
    st.setProperty("--pa-bot", `${g.textBottom}px`);
    st.setProperty("--pa-side", `${g.textSide}px`);
    const size = `${letterW}x${letterH}`;
    if (size !== this.artSize && letterW > 0 && letterH > 0) {
      this.artSize = size;
      const old = this.art;
      this.art = createPaperArt(letterW, letterH);
      st.setProperty("--art", this.art.front);
      st.setProperty("--sheet", this.art.plain);
      // Keep the old images alive until the new ones are decoded (no flash).
      if (old) void this.art.ready.then(() => old.dispose());
    }
  }

  /** Transform that puts the folded letter exactly over the paper peeking out of the envelope. */
  private foldedTransform(): string {
    const peek = this.els.peek.getBoundingClientRect();
    const box = this.container.getBoundingClientRect();
    const letterW = parseFloat(this.root.style.getPropertyValue("--letter-w"));
    const s = peek.width / letterW;
    const dx = peek.left + peek.width / 2 - (box.left + box.width / 2);
    const dy = peek.top + peek.height / 2 - (box.top + box.height / 2);
    return `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(${s})`;
  }

  private prepareLetterMask(): void {
    this.maskScrollTop = this.els.scroller.scrollTop;
    let m: MaskResult;
    try {
      m = drawLetterMask(this.els.paper, this.els.scroller, this.words, this.container);
    } catch {
      return;
    }
    this.letterMask = this.engine.setShapeMask("letter", m.image, m.rect).catch(() => undefined);
  }

  private waitForOpen(): Promise<void> {
    return new Promise((resolve) => {
      const env = this.els.env;
      const go = () => {
        env.removeEventListener("click", go);
        env.removeEventListener("keydown", key);
        resolve();
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      };
      env.addEventListener("click", go);
      env.addEventListener("keydown", key);
    });
  }

  /** Continue button, or the creator's optional auto-continue (restarts on touch/scroll, pauses when hidden). */
  private waitForContinue(): Promise<void> {
    return new Promise((resolve) => {
      const { cont, progress, note, scroller, paper } = this.els;
      let timer: ReturnType<typeof setInterval> | null = null;
      const finish = () => {
        stop();
        resolve();
      };
      const stop = () => {
        if (timer) clearInterval(timer);
        timer = null;
        cont.removeEventListener("click", finish);
        for (const [t, ev] of listeners) t.removeEventListener(ev, restart);
        document.removeEventListener("visibilitychange", restart);
      };
      cont.addEventListener("click", finish);
      const listeners: Array<[EventTarget, string]> = [];
      const total = this.content.autoContinueSeconds * 1000;
      let left = total;
      const auto = this.content.autoContinue;
      progress.parentElement!.hidden = !auto;
      note.hidden = !auto;
      const restart = () => {
        left = total;
      };
      if (auto) {
        for (const pair of [
          [scroller, "scroll"],
          [paper, "pointerdown"],
          [paper, "keydown"],
        ] as Array<[EventTarget, string]>) {
          pair[0].addEventListener(pair[1], restart, { passive: true });
          listeners.push(pair);
        }
        document.addEventListener("visibilitychange", restart);
        let last = performance.now();
        timer = setInterval(() => {
          const now = performance.now();
          if (document.visibilityState === "visible") left -= (now - last) / this.ts;
          last = now;
          const done = 1 - Math.max(0, left) / total;
          progress.style.width = `${done * 100}%`;
          note.textContent = this.strings.autoContinueIn(Math.max(1, Math.ceil(left / 1000)));
          if (left <= 0) finish();
        }, 200);
      }
      this.autoTimer = { stop };
    });
  }

  private async whenPortraitReady(): Promise<void> {
    const t0 = performance.now();
    while (!this.engine.hasPortrait() && performance.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 100));
  }

  private whenFontsReady(): Promise<void> {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    return fonts ? fonts.ready.then(() => undefined) : Promise.resolve();
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => this.timeout(r, ms * this.ts));
  }

  private timeout(fn: () => void, ms: number): void {
    const t = setTimeout(fn, ms);
    this.cleanups.push(() => clearTimeout(t));
  }

  private anim(el: HTMLElement, frames: Keyframe[], ms: number, easing = "ease"): Promise<void> {
    const a = el.animate(frames, { duration: ms * this.ts, easing, fill: "forwards" });
    return a.finished.then(
      () => {
        try {
          a.commitStyles();
          a.cancel();
        } catch {
          /* element may be hidden */
        }
      },
      () => undefined,
    );
  }
}

function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (t) clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}
