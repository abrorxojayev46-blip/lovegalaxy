/**
 * Styles for the love-letter experience, scoped under `.lgx`.
 * Injected once at runtime so the module works in any host (Next.js page or the
 * single-file phone preview). Fonts expected: "Cormorant Garamond" + "Inter".
 */

// Subtle paper grain (SVG fractal noise) as a data URI — allowed by strict CSPs (img-src data:).
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.4  0 0 0 .09 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

export const EXPERIENCE_CSS = `
.lgx{position:absolute;inset:0;pointer-events:none;font-family:Inter,system-ui,sans-serif;color:#f4efe6;-webkit-font-smoothing:antialiased}
.lgx [hidden]{display:none!important}
.lgx-stage{position:absolute;inset:0;perspective:1400px;perspective-origin:50% 42%}

/* ── Envelope ───────────────────────────────────────────── */
.lgx-env{position:absolute;left:50%;top:46%;width:var(--env-w);height:var(--env-h);transform:translate(-50%,-50%);transform-style:preserve-3d;pointer-events:auto;cursor:pointer;opacity:0;outline:none;border-radius:10px;-webkit-tap-highlight-color:transparent}
.lgx-env:focus-visible{box-shadow:0 0 0 3px rgba(233,201,138,.8)}
.lgx-env-shadow{position:absolute;left:6%;right:6%;bottom:-16px;height:28px;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.55),rgba(0,0,0,0));filter:blur(4px)}
.lgx-env-glow{position:absolute;inset:-28%;border-radius:50%;background:radial-gradient(closest-side,rgba(201,182,255,.22),rgba(255,179,217,.1) 55%,rgba(0,0,0,0));pointer-events:none}
.lgx-env-back{position:absolute;inset:0;border-radius:10px;background:linear-gradient(165deg,#dccdfa 0%,#ecd3ec 55%,#f7d9e6 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.35),inset 0 -18px 30px rgba(120,90,170,.18)}
.lgx-env-paper{position:absolute;left:6%;right:6%;top:9%;height:var(--peek-h);border-radius:4px;background:${GRAIN},linear-gradient(135deg,#E9DEFB,#F8E2EE 45%,#E1EBFB);box-shadow:0 1px 0 rgba(255,255,255,.8) inset,0 -2px 8px rgba(90,60,130,.12)}
.lgx-env-front{position:absolute;inset:0;border-radius:10px;clip-path:polygon(0 16%,50% 60%,100% 16%,100% 100%,0 100%);background:linear-gradient(180deg,#f3dcf0 0%,#e9d3fb 100%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}
.lgx-env-front::before{content:"";position:absolute;inset:0;background:linear-gradient(to top right,rgba(120,90,170,.16),transparent 48%),linear-gradient(to top left,rgba(120,90,170,.16),transparent 48%)}
.lgx-env-flap{position:absolute;inset:0 0 auto 0;height:62%;transform-origin:50% 0;transform-style:preserve-3d;z-index:4}
.lgx-env-flap-face{position:absolute;inset:0;clip-path:polygon(0 0,100% 0,50% 100%);background:linear-gradient(180deg,#d6c3f7 0%,#e8c8e4 100%);border-radius:10px 10px 0 0;backface-visibility:hidden}
.lgx-env-flap-face::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(255,255,255,.35),transparent 40%)}
.lgx-env-flap-back{position:absolute;inset:0;clip-path:polygon(0 0,100% 0,50% 100%);background:linear-gradient(0deg,#cdb9f0,#e2c6e6);transform:rotateX(180deg);backface-visibility:hidden}
.lgx-seal{position:absolute;left:50%;top:62%;width:calc(var(--env-h) * .26);height:calc(var(--env-h) * .26);transform:translate(-50%,-50%);z-index:5;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffc4da 0%,#f08cb4 35%,#c9497e 75%,#a8346a 100%);box-shadow:0 3px 8px rgba(80,20,50,.45),inset 0 -3px 6px rgba(90,10,50,.35),inset 0 2px 3px rgba(255,255,255,.5);display:grid;place-items:center}
.lgx-seal svg{width:46%;height:46%;fill:rgba(255,235,244,.92);filter:drop-shadow(0 1px 0 rgba(120,20,60,.5))}
.lgx-hint{position:absolute;left:0;right:0;top:calc(46% + var(--env-h) / 2 + 30px);margin:0;text-align:center;font:italic 500 18px/1.2 "Cormorant Garamond",Georgia,serif;color:rgba(250,244,236,.92);opacity:0;letter-spacing:.02em;text-shadow:0 0 14px rgba(200,170,255,.55),0 1px 2px rgba(0,0,0,.6)}
@keyframes lgx-breathe{0%,100%{opacity:1}50%{opacity:.5}}
.lgx-hint.on{animation:lgx-breathe 2.4s ease-in-out infinite}

/* ── Letter ─────────────────────────────────────────────── */
.lgx-letter{position:absolute;left:50%;top:50%;width:var(--letter-w);height:var(--letter-h);transform-origin:50% 50%;transform-style:preserve-3d;pointer-events:none;opacity:0}
.lgx-aura{position:absolute;left:-22%;right:-22%;top:-12%;bottom:-12%;background:radial-gradient(ellipse at center,rgba(222,206,255,.5),rgba(222,206,255,0) 66%);opacity:0;pointer-events:none}
.lgx-shadow{position:absolute;left:5%;right:5%;top:7%;bottom:-1%;border-radius:30px;background:rgba(3,3,13,.62);filter:blur(16px);transform:translateY(14px);opacity:0}
.lgx-sheet{position:absolute;inset:0;background:var(--sheet) 0 0/100% 100% no-repeat;transform:translate(8px,12px) rotate(-2.2deg);opacity:0}
.lgx-fold{position:absolute;left:0;right:0;height:33.334%;transform-style:preserve-3d}
.lgx-fold i{position:absolute;inset:0;-webkit-backface-visibility:hidden;backface-visibility:hidden;background-repeat:no-repeat;background-size:var(--letter-w) var(--letter-h)}
.lgx-fold .lgx-face{background-image:var(--art)}
.lgx-fold .lgx-back{background-image:var(--sheet);transform:rotateX(180deg)}
.lgx-fold .lgx-face::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(90,60,130,0),rgba(90,60,130,.18));opacity:var(--shade,0)}
.lgx-fold-top{top:0;transform-origin:50% 100%}
.lgx-fold-top i{background-position:0 0}
.lgx-fold-mid{top:33.333%}
.lgx-fold-mid i{background-position:0 calc(var(--letter-h) / -3)}
.lgx-fold-bot{bottom:0;transform-origin:50% 0}
.lgx-fold-bot i{background-position:0 calc(var(--letter-h) * -2 / 3)}
.lgx-glow{position:absolute;left:-4%;right:-4%;height:3px;margin-top:-1px;border-radius:3px;background:#fff;box-shadow:0 0 10px 3px rgba(255,255,255,.9),0 0 34px 10px rgba(214,194,255,.75),0 0 70px 22px rgba(255,190,225,.35);opacity:0;pointer-events:none}
.lgx-mote{position:absolute;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;border-radius:50%;background:radial-gradient(circle,#fff,rgba(231,218,255,.8) 40%,rgba(201,178,255,0) 72%);opacity:0;pointer-events:none}
.lgx-paper{position:absolute;inset:0;background:var(--art) 0 0/100% 100% no-repeat;opacity:0;pointer-events:auto}
.lgx-shine{position:absolute;inset:0;z-index:1;background:radial-gradient(ellipse at 50% 48%,rgba(255,255,255,.95),rgba(236,224,255,.55) 45%,rgba(236,224,255,0) 78%);opacity:0;pointer-events:none}
.lgx-paper-scroll{position:absolute;top:var(--pa-top);bottom:var(--pa-bot);left:var(--pa-side);right:var(--pa-side);overflow-y:auto;overscroll-behavior:contain;padding:18px 12px 24px;-webkit-overflow-scrolling:touch;scrollbar-width:none;-webkit-mask-image:linear-gradient(transparent,#000 16px,#000 calc(100% - 22px),transparent);mask-image:linear-gradient(transparent,#000 16px,#000 calc(100% - 22px),transparent)}
.lgx-paper-scroll::-webkit-scrollbar{display:none}
.lgx-title{margin:0 0 12px;font:italic 500 25px/1.18 "Cormorant Garamond",Georgia,serif;color:#3a2b57;text-align:center;text-wrap:balance;letter-spacing:.01em}
.lgx-rule{display:block;width:140px;height:12px;margin:0 auto 18px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='12'%3E%3Cpath d='M4 6H58M82 6H136' stroke='%23ABAFC4' stroke-width='.9'/%3E%3Cpath d='M70 .5L71.1 4.9L75.5 6L71.1 7.1L70 11.5L68.9 7.1L64.5 6L68.9 4.9Z' fill='%23B4A6D6'/%3E%3C/svg%3E") center/contain no-repeat}
.lgx-salutation,.lgx-body p,.lgx-signature{font:500 17.5px/1.55 "Cormorant Garamond",Georgia,serif;color:#2e2346;margin:0 0 12px;overflow-wrap:anywhere}
.lgx-salutation{font-style:italic;font-size:19px}
.lgx-signature{margin-top:18px;text-align:right;font-style:italic;font-size:19px}
.lgx-w{display:inline-block;opacity:0;will-change:opacity,transform,filter}
.lgx-done .lgx-w{will-change:auto}
.lgx-letter-close{position:absolute;right:4px;top:2px;z-index:2;border:1px solid rgba(171,175,196,.6);background:rgba(250,246,255,.85);color:#4a3b66;border-radius:999px;min-height:32px;padding:0 12px;font:500 12.5px Inter,system-ui,sans-serif;cursor:pointer}

/* ── Continue ───────────────────────────────────────────── */
.lgx-next{position:absolute;left:50%;top:calc(50% + var(--letter-h) / 2 + 18px);transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:auto;opacity:0}
.lgx-continue{min-height:48px;min-width:160px;border-radius:999px;border:1px solid rgba(233,201,138,.55);background:rgba(20,16,40,.55);color:#f2d9a6;font:500 15px Inter,system-ui,sans-serif;letter-spacing:.02em;padding:0 26px;cursor:pointer;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 0 30px rgba(233,201,138,.12)}
.lgx-continue:focus-visible,.lgx-link:focus-visible,.lgx-letter-close:focus-visible{outline:2px solid #e9c98a;outline-offset:2px}
.lgx-progress{width:140px;height:2px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden}
.lgx-progress i{display:block;height:100%;width:0;background:linear-gradient(90deg,#c9b6ff,#ffb3d9)}
.lgx-auto-note{margin:0;font-size:11.5px;color:rgba(244,239,230,.5)}

/* ── Final scene ────────────────────────────────────────── */
.lgx-final{position:absolute;left:0;right:0;bottom:var(--final-bottom,120px);padding:40px 24px 8px;text-align:center;background:linear-gradient(rgba(2,3,10,0),rgba(2,3,10,.55) 45%,rgba(2,3,10,.7));pointer-events:none}
.lgx-name{margin:0;font:500 clamp(30px,9vw,42px)/1.1 "Cormorant Garamond",Georgia,serif;letter-spacing:.01em;opacity:0;background:linear-gradient(90deg,#e8dcff,#ffd3e7 50%,#c9f3ff);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 0 30px rgba(201,182,255,.25)}
.lgx-message{margin:8px auto 0;max-width:420px;font:italic 400 19px/1.45 "Cormorant Garamond",Georgia,serif;color:rgba(244,239,230,.85);opacity:0;text-wrap:balance}
.lgx-links{margin-top:14px;display:flex;justify-content:center;flex-wrap:wrap;gap:8px;opacity:0}
.lgx-link{pointer-events:auto;min-height:36px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(10,14,34,.55);color:rgba(244,239,230,.8);font:500 12.5px Inter,system-ui,sans-serif;padding:0 14px;cursor:pointer;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.lgx-dim{position:absolute;inset:0;background:rgba(2,3,10,.45);opacity:0;pointer-events:none}
@media (prefers-reduced-motion:reduce){.lgx-hint.on{animation:none;opacity:1}}
`;

export function injectExperienceStyles(doc: Document = document): void {
  if (doc.getElementById("lgx-style")) return;
  const style = doc.createElement("style");
  style.id = "lgx-style";
  style.textContent = EXPERIENCE_CSS;
  doc.head.appendChild(style);
}
