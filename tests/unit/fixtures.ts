import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(__dirname, "..", "fixtures");

export interface Fixture {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

/** Raw RGBA fixtures (generated from the Kodak test-suite photos used in the lab). */
export function loadFixture(name: "portrait" | "full-length"): Fixture {
  const meta = JSON.parse(readFileSync(join(dir, `${name}-560.json`), "utf8")) as { width: number; height: number };
  const buf = readFileSync(join(dir, `${name}-560.rgba`));
  return { ...meta, pixels: new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength) };
}

/** Synthetic RGBA image built from a per-pixel function. */
export function synthetic(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Fixture {
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      const i = (y * w + x) * 4;
      pixels[i] = r;
      pixels[i + 1] = g;
      pixels[i + 2] = b;
      pixels[i + 3] = 255;
    }
  return { width: w, height: h, pixels };
}
