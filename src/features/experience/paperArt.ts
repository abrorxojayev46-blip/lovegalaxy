/**
 * The signature LoveGalaxy letter paper (approved design concept, 2026-12-11):
 * arched crown with a celestial heart emblem, notch cradling a rose-lavender wax seal,
 * naturally torn edges, pearlescent lavender / blush / sky-blue surface with tiny woven
 * stars and grain, silver constellation corners and fold creases.
 *
 * Drawn as static SVG for the letter's exact size and turned into one image (Blob URL),
 * so the browser rasterises it once: folds, glow and scrolling never re-run SVG filters.
 * All markup is constant and generated here; no user content ever enters it.
 */

export interface PaperGeometry {
  /** Ornament scale (1 at 350 px wide). */
  s: number;
  /** Top edge (outside the arch) and bottom edge, in px. */
  topY: number;
  bottomY: number;
  /** Writing area insets, clear of every ornament. */
  textTop: number;
  textBottom: number;
  textSide: number;
  /** Wax seal centre and radius. */
  seal: { x: number; y: number; r: number };
  /** Header emblem centre and ring radius. */
  emblem: { x: number; y: number; r: number };
}

const CORNER_SCALE = 0.62;
const CORNER_EXTENT = 76; // corner group's own size, before scaling

export function paperGeometry(w: number, h: number): PaperGeometry {
  const s = Math.min(1.15, Math.max(0.82, w / 350));
  const topY = 36 * s;
  const bottomY = h - 34 * s;
  const corner = CORNER_EXTENT * CORNER_SCALE * s;
  return {
    s,
    topY,
    bottomY,
    textTop: Math.round(topY + 6 + corner + 4),
    textBottom: Math.round(h - (bottomY - 6 - corner - 4)),
    textSide: Math.round(20 * s),
    seal: { x: w / 2, y: bottomY + 2 * s, r: 27 * s },
    emblem: { x: w / 2, y: 30 * s, r: 19 * s },
  };
}

const f = (n: number) => Math.round(n * 10) / 10;

/** The paper silhouette (also used to shape the stars when the letter dissolves). */
export function paperPath(w: number, h: number): string {
  const g = paperGeometry(w, h);
  const { s, topY: t, bottomY: b } = g;
  const cx = w / 2, peak = 3 * s, aw = 50 * s, nw = 32 * s, notch = h - 12 * s, c = 14 * s, side = 12 * s;
  const p = [
    `M${f(c)} ${f(t + 2)}`,
    `C${f(w * 0.17)} ${f(t - 1)} ${f(w * 0.29)} ${f(t + 3)} ${f(cx - aw + 3)} ${f(t - 2)}`,
    `C${f(cx - aw * 0.58)} ${f(t - 5)} ${f(cx - aw * 0.38)} ${f(peak + 1)} ${f(cx)} ${f(peak)}`,
    `C${f(cx + aw * 0.38)} ${f(peak + 1)} ${f(cx + aw * 0.58)} ${f(t - 5)} ${f(cx + aw - 3)} ${f(t - 2)}`,
    `C${f(w * 0.71)} ${f(t + 3)} ${f(w * 0.83)} ${f(t - 1)} ${f(w - c)} ${f(t + 2)}`,
    `Q${f(w - 6)} ${f(t + 3)} ${f(w - 5)} ${f(t + side)}`,
    `C${f(w - 3)} ${f(h * 0.32)} ${f(w - 7)} ${f(h * 0.65)} ${f(w - 4)} ${f(b - side)}`,
    `Q${f(w - 4)} ${f(b)} ${f(w - c)} ${f(b + 1)}`,
    `C${f(w * 0.83)} ${f(b + 4)} ${f(w * 0.69)} ${f(b - 1)} ${f(cx + nw)} ${f(b + 3)}`,
    `C${f(cx + nw * 0.45)} ${f(b + 5)} ${f(cx + nw * 0.28)} ${f(notch - 1)} ${f(cx)} ${f(notch)}`,
    `C${f(cx - nw * 0.28)} ${f(notch - 1)} ${f(cx - nw * 0.45)} ${f(b + 5)} ${f(cx - nw)} ${f(b + 3)}`,
    `C${f(w * 0.31)} ${f(b - 1)} ${f(w * 0.17)} ${f(b + 4)} ${f(c)} ${f(b + 1)}`,
    `Q4 ${f(b)} 4 ${f(b - side)}`,
    `C7 ${f(h * 0.65)} 3 ${f(h * 0.32)} 5 ${f(t + side)}`,
    `Q5 ${f(t + 3)} ${f(c)} ${f(t + 2)}Z`,
  ];
  return p.join(" ");
}

const DEFS = `
<linearGradient id="pearl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9DEFB"/><stop offset=".38" stop-color="#F8E2EE"/><stop offset=".72" stop-color="#E1EBFB"/><stop offset="1" stop-color="#ECE2FA"/></linearGradient>
<linearGradient id="sheen" x1="0" y1=".15" x2="1" y2=".85"><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".46" stop-color="#fff" stop-opacity=".5"/><stop offset=".56" stop-color="#D6ECFF" stop-opacity=".22"/><stop offset=".66" stop-color="#FFE0F0" stop-opacity=".25"/><stop offset=".8" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="calm" cx=".5" cy=".53" r=".52"><stop offset="0" stop-color="#FFFBFE" stop-opacity=".72"/><stop offset=".62" stop-color="#FFFBFE" stop-opacity=".5"/><stop offset="1" stop-color="#FFFBFE" stop-opacity="0"/></radialGradient>
<linearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7A7F9C"/><stop offset=".45" stop-color="#D9DCEA"/><stop offset=".7" stop-color="#868BA8"/><stop offset="1" stop-color="#B9BDD0"/></linearGradient>
<radialGradient id="wax" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#F6C2DA"/><stop offset=".45" stop-color="#CF79A8"/><stop offset="1" stop-color="#84407F"/></radialGradient>
<linearGradient id="crease" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6A5890" stop-opacity=".1"/><stop offset="1" stop-color="#6A5890" stop-opacity="0"/></linearGradient>
<pattern id="stars" width="72" height="72" patternUnits="userSpaceOnUse"><g fill="#A596CC" opacity=".55"><path d="M10 4L11 9L16 10L11 11L10 16L9 11L4 10L9 9Z"/><path d="M50 38L50.7 41.3L54 42L50.7 42.7L50 46L49.3 42.7L46 42L49.3 41.3Z"/><circle cx="34" cy="14" r=".8"/><circle cx="64" cy="8" r=".6"/><circle cx="22" cy="54" r=".9"/><circle cx="60" cy="64" r=".6"/><circle cx="6" cy="40" r=".5"/><path d="M30 60L30.5 62.5L33 63L30.5 63.5L30 66L29.5 63.5L27 63L29.5 62.5Z"/></g></pattern>
<filter id="deckle" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="4" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G"/></filter>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="3" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 .42  0 0 0 0 .34  0 0 0 0 .52  .4 0 0 0 -.14"/></filter>
<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>
<g id="corner" fill="none" stroke="url(#silver)">
<path d="M4 74C4 34 24 8 66 6" stroke-width="1.7"/>
<path d="M12 64C14 38 30 20 56 16" stroke-width="1" opacity=".85"/>
<path d="M66 6c7-1 11 3 8 7c-2 3-6 1-5-2" stroke-width="1.4"/>
<path d="M4 74c-1 7 3 11 7 8c3-2 1-6-2-5" stroke-width="1.4"/>
<path d="M20 46L31 32L46 35M31 32L28 20" stroke-width=".9" opacity=".9"/>
<g fill="url(#silver)" stroke="none"><circle cx="20" cy="46" r="2.1"/><circle cx="46" cy="35" r="2"/><circle cx="28" cy="20" r="1.8"/></g>
<path d="M31 24L32.2 30.8L39 32L32.2 33.2L31 40L29.8 33.2L23 32L29.8 30.8Z" fill="#FFFFFF" stroke="#9A9FBA" stroke-width=".5"/>
</g>`;

function emblem(x: number, y: number, k: number): string {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(k * 100) / 100})">
<circle r="20" fill="#F3ECFF" fill-opacity=".6" stroke="url(#silver)" stroke-width="1"/>
<circle r="16.5" fill="none" stroke="url(#silver)" stroke-width=".45"/>
<path d="M0 -4L-6 -9L-12 -4L-10 3L0 12L10 3L12 -4L6 -9Z" fill="#C9B6F0" fill-opacity=".25" stroke="url(#silver)" stroke-width=".8"/>
<g fill="#ECEEF8"><circle cy="-4" r="1.3"/><circle cx="-6" cy="-9" r="1"/><circle cx="-12" cy="-4" r="1"/><circle cy="12" r="1.4"/><circle cx="12" cy="-4" r="1"/><circle cx="6" cy="-9" r="1"/></g>
</g>`;
}

function seal(x: number, y: number, k: number): string {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(k * 100) / 100})">
<circle r="29" transform="translate(1 5)" fill="#2A0F30" opacity=".4" filter="url(#soft)"/>
<path d="M0 -29C12 -30 22 -24 27 -13C32 -2 29 11 22 20C14 29 2 31 -9 28C-21 26 -29 15 -29 3C-30 -10 -24 -22 -13 -27C-9 -29 -4 -29 0 -29Z" fill="url(#wax)"/>
<circle r="19" fill="none" stroke="#6E2F68" stroke-opacity=".45" stroke-width="2"/>
<circle r="19" transform="translate(-.7 -.9)" fill="none" stroke="#FFD9EC" stroke-opacity=".45" stroke-width=".8"/>
<path d="M0 9C-9 2 -11 -4 -7 -8C-4 -11 -1 -9 0 -6C1 -9 4 -11 7 -8C11 -4 9 2 0 9Z" fill="#A4508C" stroke="#F8CBE0" stroke-opacity=".7" stroke-width=".7"/>
<ellipse cx="-10" cy="-14" rx="8" ry="3.5" transform="rotate(-32 -10 -14)" fill="#fff" opacity=".38"/>
</g>`;
}

/**
 * Full SVG source. `plain` gives the bare sheet (surface only) used for the paper's
 * back side and the second sheet layered behind the letter.
 */
export function paperSvg(w: number, h: number, plain = false): string {
  const W = Math.round(w), H = Math.round(h);
  const g = paperGeometry(W, H);
  const d = paperPath(W, H);
  const k = CORNER_SCALE * g.s;
  const creases = plain
    ? ""
    : [H / 3, (2 * H) / 3]
        .map((y) => `<rect y="${f(y)}" width="${W}" height="${f(24 * g.s)}" fill="url(#crease)"/><path d="M0 ${f(y)}H${W}" stroke="#fff" opacity=".85"/><path d="M0 ${f(y + 1.3)}H${W}" stroke="#6E5C92" opacity=".2"/>`)
        .join("");
  const ornaments = plain
    ? ""
    : `<use href="#corner" transform="translate(${f(12 * g.s)} ${f(g.topY + 6)}) scale(${f(k * 100) / 100})"/>
<use href="#corner" transform="translate(${f(W - 12 * g.s)} ${f(g.topY + 6)}) scale(${f(-k * 100) / 100} ${f(k * 100) / 100})"/>
<use href="#corner" transform="translate(${f(12 * g.s)} ${f(g.bottomY - 6)}) scale(${f(k * 100) / 100} ${f(-k * 100) / 100})"/>
<use href="#corner" transform="translate(${f(W - 12 * g.s)} ${f(g.bottomY - 6)}) scale(${f(-k * 100) / 100})"/>
${emblem(g.emblem.x, g.emblem.y, g.s * 0.95)}
${seal(g.seal.x, g.seal.y, g.s)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>${DEFS}
<path id="pp" d="${d}"/>
<mask id="paper" maskUnits="userSpaceOnUse" x="-20" y="-20" width="${W + 40}" height="${H + 40}"><use href="#pp" fill="#fff" filter="url(#deckle)"/></mask>
</defs>
<g mask="url(#paper)">
<rect width="${W}" height="${H}" fill="url(#pearl)"/>
<rect width="${W}" height="${H}" fill="url(#stars)"${plain ? ' opacity=".5"' : ""}/>
<rect width="${W}" height="${H}" fill="url(#sheen)"/>
${plain ? "" : `<rect width="${W}" height="${H}" fill="url(#calm)"/>`}
<rect width="${W}" height="${H}" fill="#fff" filter="url(#grain)"/>
${creases}
<use href="#pp" fill="none" stroke="#B6A3E2" stroke-width="8" opacity=".3"/>
<use href="#pp" fill="none" stroke="#fff" stroke-width="2" opacity=".75"/>
</g>
${ornaments}
</svg>`;
}

export interface PaperArt {
  /** CSS `url(...)` values for the front art and the plain sheet. */
  front: string;
  plain: string;
  /** Resolves once both images are decoded (never rejects). */
  ready: Promise<void>;
  dispose(): void;
}

/** Turns the SVG into cached images (Blob URLs work under the viewer's CSP: img-src blob:). */
export function createPaperArt(w: number, h: number): PaperArt {
  const urls = [paperSvg(w, h), paperSvg(w, h, true)].map((svg) => URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })));
  const ready = Promise.all(
    urls.map((u) => {
      const img = new Image();
      img.src = u;
      return img.decode().catch(() => undefined);
    }),
  ).then(() => undefined);
  return {
    front: `url("${urls[0]}")`,
    plain: `url("${urls[1]}")`,
    ready,
    dispose: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  };
}
