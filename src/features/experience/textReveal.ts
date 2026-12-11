/**
 * Line-by-line "ink" reveal. Text is split into word spans (textContent only — no
 * HTML); words are grouped into visual lines after layout, and each line is revealed
 * left-to-right with a soft blur-to-sharp fade.
 */

export function appendWords(parent: HTMLElement, text: string, into: HTMLElement[]): void {
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      parent.appendChild(document.createTextNode(" "));
      continue;
    }
    const span = document.createElement("span");
    span.className = "lgx-w";
    span.textContent = part;
    parent.appendChild(span);
    into.push(span);
  }
}

export interface RevealHandle {
  /** Resolves when every line is visible (also after finish()). */
  done: Promise<void>;
  /** Reveal everything immediately (reader tapped the letter). */
  finish(): void;
  cancel(): void;
}

export function revealLines(words: HTMLElement[], scroller: HTMLElement, opts: { reducedMotion: boolean }): RevealHandle {
  // Group words into lines by their vertical position.
  const lines: HTMLElement[][] = [];
  let lastTop = -Infinity;
  for (const w of words) {
    const top = w.offsetTop;
    if (Math.abs(top - lastTop) > 4 || lines.length === 0) {
      lines.push([w]);
      lastTop = top;
    } else lines[lines.length - 1]!.push(w);
  }

  const anims: Animation[] = [];
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let finished = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));

  const showAll = () => {
    for (const w of words) w.style.opacity = "1";
  };

  if (opts.reducedMotion) {
    for (const w of words) w.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, fill: "forwards" });
    timers.push(setTimeout(() => (showAll(), resolveDone()), 450));
  } else {
    let t = 450; // small pause after unfolding
    for (const line of lines) {
      const chars = line.reduce((n, w) => n + (w.textContent?.length ?? 0) + 1, 0);
      const lineMs = Math.min(1500, Math.max(600, (chars / 45) * 1000));
      const first = line[0]!;
      const left = first.offsetLeft;
      const width = Math.max(1, line[line.length - 1]!.offsetLeft + line[line.length - 1]!.offsetWidth - left);
      const lineStart = t;
      for (const w of line) {
        const delay = lineStart + ((w.offsetLeft - left) / width) * lineMs * 0.85;
        anims.push(
          w.animate(
            [
              { opacity: 0, filter: "blur(4px)", transform: "translateY(4px)" },
              { opacity: 1, filter: "blur(0)", transform: "translateY(0)" },
            ],
            { duration: 700, delay, easing: "cubic-bezier(.2,.7,.2,1)", fill: "forwards" },
          ),
        );
      }
      // Keep the line being written in view (long letters scroll inside the paper).
      timers.push(
        setTimeout(() => {
          if (finished) return;
          const bottom = first.offsetTop + first.offsetHeight + 40;
          if (bottom > scroller.scrollTop + scroller.clientHeight)
            scroller.scrollTo({ top: bottom - scroller.clientHeight + 30, behavior: "smooth" });
        }, lineStart),
      );
      t += lineMs;
    }
    timers.push(setTimeout(() => !finished && (finished = true, showAll(), resolveDone()), t + 700));
  }

  return {
    done,
    finish() {
      if (finished) return;
      finished = true;
      for (const tm of timers) clearTimeout(tm);
      for (const a of anims) a.finish();
      showAll();
      resolveDone();
    },
    cancel() {
      finished = true;
      for (const tm of timers) clearTimeout(tm);
      for (const a of anims) a.cancel();
    },
  };
}
