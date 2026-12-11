import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

export const CAPTURE_DIR = join(process.cwd(), "test-results", "captures");

/** Waits until the lab engine exists and has finished sampling. */
export async function waitForEngine(page: Page, phases = ["dispersed", "formed", "forming"]) {
  await page.waitForFunction(
    (ok) => {
      const lab = (window as unknown as { __lgLab?: { engine: () => { getState: () => { phase: string } } | null } }).__lgLab;
      const e = lab?.engine();
      return !!e && ok.includes(e.getState().phase);
    },
    phases,
    { timeout: 90_000 },
  );
}

export async function engineCall<T>(page: Page, fn: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(
    ([name, a]) => {
      const e = (window as unknown as { __lgLab: { engine: () => Record<string, (...x: unknown[]) => unknown> } }).__lgLab.engine();
      return e[name as string]!(...(a as unknown[])) as unknown;
    },
    [fn, args] as const,
  ) as Promise<T>;
}

export async function state(page: Page) {
  return engineCall<{
    phase: string;
    form: number;
    stats: { renderer: string; tier: string; drawn: number; total: number; samplerMode: string | null; fps: number | null; downgrades: number; bloom: boolean; dpr: number; samplingMs: number };
    sampleVersion: number;
  }>(page, "getState");
}

/** Saves the canvas as PNG (canvas.toDataURL — needs preserveDrawingBuffer in test mode). */
export async function captureCanvas(page: Page, name: string): Promise<string> {
  const dataUrl = await page.evaluate(() => {
    const e = (window as unknown as { __lgLab: { engine: () => { getCanvas: () => HTMLCanvasElement } } }).__lgLab.engine();
    return e.getCanvas().toDataURL("image/png");
  });
  mkdirSync(CAPTURE_DIR, { recursive: true });
  const file = join(CAPTURE_DIR, `${name}.png`);
  writeFileSync(file, Buffer.from(dataUrl.split(",")[1]!, "base64"));
  return file;
}

/** Mean brightness (0-255) of the canvas inside a circle, sampled on the GPU-rendered image. */
export async function regionBrightness(page: Page, cx: number, cy: number, r: number): Promise<number> {
  return page.evaluate(
    ([x, y, rad]) => {
      const e = (window as unknown as { __lgLab: { engine: () => { getCanvas: () => HTMLCanvasElement } } }).__lgLab.engine();
      const src = e.getCanvas();
      const rect = src.getBoundingClientRect();
      const sx = src.width / rect.width;
      const c = document.createElement("canvas");
      c.width = src.width;
      c.height = src.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(src, 0, 0);
      const px = Math.round(x! * sx), py = Math.round(y! * sx), pr = Math.round(rad! * sx);
      const d = ctx.getImageData(px - pr, py - pr, pr * 2, pr * 2).data;
      let sum = 0, n = 0;
      for (let j = 0; j < pr * 2; j++)
        for (let i = 0; i < pr * 2; i++) {
          if ((i - pr) ** 2 + (j - pr) ** 2 > pr * pr) continue;
          const k = (j * pr * 2 + i) * 4;
          sum += (d[k]! + d[k + 1]! + d[k + 2]!) / 3;
          n++;
        }
      return sum / Math.max(n, 1);
    },
    [cx, cy, r] as const,
  );
}

export function writeJson(name: string, data: unknown) {
  mkdirSync(CAPTURE_DIR, { recursive: true });
  writeFileSync(join(CAPTURE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}
