/**
 * Star masks: the envelope and the letter drawn in LIGHT on black, at exactly the
 * size of their on-screen elements. The engine samples stars from these, so the
 * star envelope matches the real envelope and the letter dissolves in place.
 */
import { paperGeometry, paperPath } from "./paperArt";

export interface MaskResult {
  image: ImageData;
  /** Element box in CSS px relative to the engine container. */
  rect: { left: number; top: number; width: number; height: number };
}

const MAX_MASK_SIDE = 720;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D is not available");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  return [c, ctx];
}

function relRect(el: Element, container: Element) {
  const a = el.getBoundingClientRect();
  const b = container.getBoundingClientRect();
  return { left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Envelope: soft pastel body, bright outline, pocket and flap lines, glowing seal + heart. */
export function drawEnvelopeMask(envelope: HTMLElement, container: HTMLElement): MaskResult {
  const rect = relRect(envelope, container);
  const scale = Math.min(2, MAX_MASK_SIDE / Math.max(rect.width, rect.height));
  const w = rect.width * scale, h = rect.height * scale;
  const [c, ctx] = makeCanvas(w, h);
  const lw = Math.max(2, w * 0.012);
  const inset = lw;
  // Body glow
  roundRect(ctx, inset, inset, w - inset * 2, h - inset * 2, w * 0.03);
  ctx.fillStyle = "rgba(240,170,215,0.16)";
  ctx.fill();
  const stroke = ctx.createLinearGradient(0, 0, w, h);
  stroke.addColorStop(0, "rgb(205,185,255)");
  stroke.addColorStop(0.5, "rgb(255,185,225)");
  stroke.addColorStop(1, "rgb(170,225,255)");
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw * 1.6;
  ctx.lineJoin = "round";
  ctx.stroke();
  // Pocket (lower V) and flap (upper V)
  ctx.lineWidth = lw * 1.2;
  ctx.beginPath();
  ctx.moveTo(inset, h * 0.16);
  ctx.lineTo(w / 2, h * 0.6);
  ctx.lineTo(w - inset, h * 0.16);
  ctx.moveTo(inset, h - inset);
  ctx.lineTo(w * 0.42, h * 0.55);
  ctx.moveTo(w - inset, h - inset);
  ctx.lineTo(w * 0.58, h * 0.55);
  ctx.stroke();
  ctx.strokeStyle = "rgb(255,200,230)";
  ctx.lineWidth = lw * 1.5;
  ctx.beginPath();
  ctx.moveTo(inset, inset);
  ctx.lineTo(w / 2, h * 0.62);
  ctx.lineTo(w - inset, inset);
  ctx.stroke();
  // Seal + heart
  const sr = h * 0.13;
  const seal = ctx.createRadialGradient(w / 2 - sr * 0.3, h * 0.62 - sr * 0.3, sr * 0.1, w / 2, h * 0.62, sr);
  seal.addColorStop(0, "rgb(255,215,235)");
  seal.addColorStop(1, "rgb(240,120,175)");
  ctx.fillStyle = seal;
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.62, sr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgb(255,245,250)";
  const hx = w / 2, hy = h * 0.62, hs = sr * 0.5;
  ctx.beginPath();
  ctx.moveTo(hx, hy + hs * 0.8);
  ctx.bezierCurveTo(hx - hs * 1.4, hy - hs * 0.2, hx - hs * 0.6, hy - hs * 1.2, hx, hy - hs * 0.45);
  ctx.bezierCurveTo(hx + hs * 0.6, hy - hs * 1.2, hx + hs * 1.4, hy - hs * 0.2, hx, hy + hs * 0.8);
  ctx.fill();
  return { image: ctx.getImageData(0, 0, c.width, c.height), rect };
}

/**
 * Letter: faint paper, soft border and every VISIBLE word drawn bright at its exact
 * on-screen position (text gets the densest stars, so the words dissolve too).
 */
export function drawLetterMask(paper: HTMLElement, scroller: HTMLElement, words: HTMLElement[], container: HTMLElement): MaskResult {
  const rect = relRect(paper, container);
  const scale = Math.min(2, MAX_MASK_SIDE / Math.max(rect.width, rect.height));
  const w = rect.width * scale, h = rect.height * scale;
  const [c, ctx] = makeCanvas(w, h);
  // The stars take the signature paper's own silhouette, seal and emblem.
  const g = paperGeometry(rect.width, rect.height);
  ctx.save();
  ctx.scale(scale, scale);
  const outline = new Path2D(paperPath(rect.width, rect.height));
  ctx.fillStyle = "rgba(225,205,255,0.2)";
  ctx.fill(outline);
  ctx.strokeStyle = "rgba(215,195,255,0.75)";
  ctx.lineWidth = 3;
  ctx.stroke(outline);
  ctx.beginPath();
  ctx.arc(g.seal.x, g.seal.y, g.seal.r * 0.9, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,170,215,0.85)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(g.emblem.x, g.emblem.y, g.emblem.r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(235,235,250,0.8)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const paperBox = paper.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  ctx.textBaseline = "alphabetic";
  const palette = ["rgb(255,236,248)", "rgb(240,225,255)", "rgb(255,225,240)", "rgb(225,240,255)"];
  let i = 0;
  for (const word of words) {
    const r = word.getBoundingClientRect();
    if (r.bottom < view.top || r.top > view.bottom || r.width === 0) continue;
    const cs = getComputedStyle(word);
    const size = parseFloat(cs.fontSize) * scale;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    ctx.fillStyle = palette[i++ % palette.length]!;
    // Baseline ≈ 78 % down the word box for this serif at this line height.
    ctx.fillText(word.textContent ?? "", (r.left - paperBox.left) * scale, (r.top - paperBox.top + r.height * 0.78) * scale);
  }
  return { image: ctx.getImageData(0, 0, c.width, c.height), rect };
}
