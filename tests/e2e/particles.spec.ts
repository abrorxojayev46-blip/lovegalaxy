import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { captureCanvas, engineCall, regionBrightness, state, waitForEngine, writeJson } from "./helpers";

/**
 * Recognisability: Pearson correlation between the rendered portrait and the
 * original photo, both reduced to a coarse 48×72 greyscale grid over the area
 * where the portrait is drawn. ~0 = unrelated, 1 = identical structure.
 */
async function portraitCorrelation(
  page: Page,
  photoUrl: string,
  region: [number, number, number, number] = [0, 0, 1, 1],
): Promise<number> {
  return page.evaluate(async ([url, reg]) => {
    const e = (window as unknown as { __lgLab: { engine: () => { getCanvas: () => HTMLCanvasElement } } }).__lgLab.engine();
    const canvas = e.getCanvas();
    const img = new Image();
    img.src = url;
    await img.decode();
    const aspect = img.naturalWidth / img.naturalHeight;
    const cw = canvas.width, ch = canvas.height;
    // Same fit as view.ts (margin 1.06).
    const container = cw / ch;
    const halfH = container < aspect ? (aspect * 1.06) / container : 1.06;
    const pxPerWorld = ch / (2 * halfH);
    const fw = 2 * aspect * pxPerWorld, fh = 2 * pxPerWorld;
    const [rx, ry, rw, rh] = reg as [number, number, number, number];
    const x0 = (cw - fw) / 2 + rx * fw, y0 = (ch - fh) / 2 + ry * fh;
    const w = fw * rw, h = fh * rh;
    const GW = 48, GH = 72;
    const grab = (src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number) => {
      const c = document.createElement("canvas");
      c.width = GW;
      c.height = GH;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, GW, GH);
      const d = ctx.getImageData(0, 0, GW, GH).data;
      const out: number[] = [];
      for (let i = 0; i < GW * GH; i++) out.push(0.2126 * d[i * 4]! + 0.7152 * d[i * 4 + 1]! + 0.0722 * d[i * 4 + 2]!);
      return out;
    };
    // Downscale by repeated halving: each 2× bilinear step is an exact box average, so
    // every star contributes (a single large step aliases fine star texture into noise).
    let mid: HTMLCanvasElement = document.createElement("canvas");
    mid.width = Math.round(w);
    mid.height = Math.round(h);
    mid.getContext("2d")!.drawImage(canvas, x0, y0, w, h, 0, 0, mid.width, mid.height);
    while (mid.width / 2 >= GW * 2) {
      const next = document.createElement("canvas");
      next.width = Math.round(mid.width / 2);
      next.height = Math.round(mid.height / 2);
      next.getContext("2d")!.drawImage(mid, 0, 0, next.width, next.height);
      mid = next;
    }
    const a = grab(mid, 0, 0, mid.width, mid.height);
    const b = grab(img, rx * img.naturalWidth, ry * img.naturalHeight, rw * img.naturalWidth, rh * img.naturalHeight);
    const n = a.length;
    const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
      num += (a[i]! - ma) * (b[i]! - mb);
      da += (a[i]! - ma) ** 2;
      db += (b[i]! - mb) ** 2;
    }
    return num / Math.sqrt(da * db || 1);
  }, [photoUrl, region] as const);
}

/** Face area of the demo portrait (fractions of the photo): eyes, nose, mouth, cheeks. */
const FACE: [number, number, number, number] = [0.25, 0.3, 0.55, 0.42];

const PHOTO = "/lab/demo-portrait.webp";

test.describe("particle portrait engine", () => {
  test("forms, twinkles, disperses and reconstructs the portrait", async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    await page.goto("/en/lab/particles?test=1&quality=medium");
    await waitForEngine(page, ["dispersed"]);
    const s0 = await state(page);
    expect(s0.stats.renderer).toBe("webgl");
    expect(s0.stats.samplerMode).toBe("worker");
    expect(s0.stats.total).toBeGreaterThan(25_000);

    const name = info.project.name;
    const metrics: Record<string, number | string> = { project: name, particles: s0.stats.total };

    // 1. Galaxy (dispersed) state.
    await engineCall(page, "advance", 0);
    await captureCanvas(page, `${name}-0-galaxy`);
    metrics.galaxy = await portraitCorrelation(page, PHOTO);

    // 2. Formation sequence.
    await engineCall(page, "formPortrait");
    for (const [i, ms] of [1200, 1200, 1200].entries()) {
      await engineCall(page, "advance", ms);
      await captureCanvas(page, `${name}-1-forming-${i + 1}`);
    }
    await engineCall(page, "advance", 1400);
    expect((await state(page)).phase).toBe("formed");
    await captureCanvas(page, `${name}-2-formed`);
    metrics.formed = await portraitCorrelation(page, PHOTO);
    metrics.formedFace = await portraitCorrelation(page, PHOTO, FACE);
    // Whole frame includes the deliberately dimmed, pastel-tinted backdrop; the face check below is the real recognisability gate.
    expect(metrics.formed).toBeGreaterThan(0.5);
    expect(metrics.formedFace).toBeGreaterThan(0.75);
    expect(metrics.galaxy as number).toBeLessThan(0.35);

    // 3. Twinkling: the image changes over time while the structure stays.
    const formedA = await regionBrightness(page, 195 * (page.viewportSize()!.width / 390), page.viewportSize()!.height * 0.45, 60);
    await engineCall(page, "advance", 700);
    const formedB = await regionBrightness(page, 195 * (page.viewportSize()!.width / 390), page.viewportSize()!.height * 0.45, 60);
    metrics.twinkleDelta = Math.abs(formedA - formedB);
    const formedLater = await portraitCorrelation(page, PHOTO);
    expect(formedLater).toBeGreaterThan(0.5);
    const diffPixels = await page.evaluate(() => {
      // Compare two frames 0.35 s apart pixel by pixel.
      const e = (window as unknown as { __lgLab: { engine: () => { getCanvas: () => HTMLCanvasElement; advance: (ms: number) => void } } }).__lgLab.engine();
      const snap = () => {
        const c = document.createElement("canvas");
        const src = e.getCanvas();
        c.width = src.width;
        c.height = src.height;
        c.getContext("2d")!.drawImage(src, 0, 0);
        return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      };
      const a = snap();
      e.advance(350);
      const b = snap();
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) > 6) changed++;
      return changed / (a.length / 4);
    });
    metrics.twinkleChangedPixels = diffPixels;
    expect(diffPixels).toBeGreaterThan(0.005);

    // 4. Touch interaction: a finger pushes stars away around the touch point.
    const vp = page.viewportSize()!;
    const tx = vp.width / 2, ty = vp.height * 0.42;
    const before = await regionBrightness(page, tx, ty, 18);
    const cdp = await page.context().newCDPSession(page);
    if (info.project.use.hasTouch) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tx - 30, y: ty }] });
      for (let i = 1; i <= 6; i++)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: tx - 30 + i * 5, y: ty }] });
    } else {
      await page.mouse.move(tx - 30, ty);
      await page.mouse.down();
      await page.mouse.move(tx, ty, { steps: 6 });
    }
    await engineCall(page, "advance", 600);
    const during = await regionBrightness(page, tx, ty, 18);
    await captureCanvas(page, `${name}-3-touch`);
    if (info.project.use.hasTouch) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else {
      await page.mouse.up();
      // Desktop hover keeps a gentle push, so move the cursor away from the area.
      await page.mouse.move(20, vp.height - 20, { steps: 4 });
    }
    await engineCall(page, "advance", 2500);
    const after = await regionBrightness(page, tx, ty, 18);
    metrics.touchBefore = before;
    metrics.touchDuring = during;
    metrics.touchAfter = after;
    expect(during).toBeLessThan(before * 0.6); // stars pushed out of the touch area
    expect(after).toBeGreaterThan(before * 0.7); // and they come back after release

    // 5. Dispersion.
    await page.getByTestId("toggle-form").click();
    await engineCall(page, "advance", 1200);
    await captureCanvas(page, `${name}-4-dispersing`);
    await engineCall(page, "advance", 1400);
    expect((await state(page)).phase).toBe("dispersed");
    await captureCanvas(page, `${name}-5-dispersed`);
    metrics.dispersed = await portraitCorrelation(page, PHOTO);
    expect(metrics.dispersed as number).toBeLessThan(0.35);

    // 6. Reconstruction back into the same portrait.
    await page.getByTestId("toggle-form").click();
    await engineCall(page, "advance", 4600);
    expect((await state(page)).phase).toBe("formed");
    await captureCanvas(page, `${name}-6-reformed`);
    metrics.reformed = await portraitCorrelation(page, PHOTO);
    metrics.reformedFace = await portraitCorrelation(page, PHOTO, FACE);
    expect(Math.abs((metrics.reformed as number) - (metrics.formed as number))).toBeLessThan(0.08);

    writeJson(`${name}-metrics`, metrics);
    expect(errors).toEqual([]);
  });

  test("double-tap toggles dispersion on touch devices", async ({ page }, info) => {
    test.skip(!info.project.use.hasTouch, "touch only");
    await page.goto("/en/lab/particles?test=1&quality=low");
    await waitForEngine(page, ["dispersed"]);
    await engineCall(page, "formPortrait");
    await engineCall(page, "advance", 5000);
    const vp = page.viewportSize()!;
    await page.touchscreen.tap(vp.width / 2, vp.height / 2);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(vp.width / 2, vp.height / 2);
    await engineCall(page, "advance", 100);
    expect((await state(page)).phase).toBe("dispersing");
  });

  test("automatic quality drops a tier when frames are too slow", async ({ page }, info) => {
    test.skip(info.project.name !== "iphone-14", "one run is enough");
    // Software rendering at the 'high' tier is far below 45 fps here, so the monitor must step down.
    await page.goto("/en/lab/particles?debug=1&start=high");
    await page.waitForFunction(
      () => {
        const e = (window as unknown as { __lgLab?: { engine: () => { getState: () => { stats: { downgrades: number } } } | null } }).__lgLab?.engine();
        return !!e && e.getState().stats.downgrades > 0;
      },
      undefined,
      { timeout: 90_000 },
    );
    const s = await state(page);
    expect(["medium", "low"]).toContain(s.stats.tier);
    writeJson("adaptive-quality", s.stats);
  });

  test("Canvas 2D fallback still builds a recognisable portrait", async ({ page }, info) => {
    test.skip(info.project.name !== "pixel-7", "one run is enough");
    await page.goto("/en/lab/particles?test=1&canvas=1");
    await waitForEngine(page, ["dispersed"]);
    expect((await state(page)).stats.renderer).toBe("canvas2d");
    await engineCall(page, "formPortrait");
    await engineCall(page, "advance", 5000);
    await captureCanvas(page, "canvas2d-formed");
    const r = await portraitCorrelation(page, PHOTO);
    const face = await portraitCorrelation(page, PHOTO, FACE);
    writeJson("canvas2d-metrics", { correlation: r, face });
    expect(face).toBeGreaterThan(0.6);
    await expect(page.getByText("WebGL is not available")).toBeVisible();
  });

  test("busy-background photo with background hidden vs shown", async ({ page }, info) => {
    test.skip(info.project.name !== "iphone-14", "one run is enough");
    await page.goto("/en/lab/particles?test=1&quality=medium&demo=fullLength");
    await waitForEngine(page, ["dispersed"]);
    await engineCall(page, "formPortrait");
    await engineCall(page, "advance", 5000);
    await captureCanvas(page, "fullLength-bg-default");
    const resampleWith = async (patch: Record<string, number>) => {
      const v = (await engineCall<{ sampleVersion: number }>(page, "getState")).sampleVersion;
      await engineCall(page, "setSampling", patch);
      await page.waitForFunction(
        (prev) =>
          (window as unknown as { __lgLab: { engine: () => { getState: () => { sampleVersion: number } } } }).__lgLab
            .engine()
            .getState().sampleVersion > prev,
        v,
        { timeout: 60_000 },
      );
      await engineCall(page, "advance", 100);
    };
    await resampleWith({ backgroundVisibility: 0 });
    await captureCanvas(page, "fullLength-bg-hidden");
    await resampleWith({ backgroundVisibility: 1, subjectFocus: 0 });
    await captureCanvas(page, "fullLength-bg-full");
  });
});

test.describe("real photo upload", () => {
  // A JPEG the engine has no demo/tuning for, uploaded through the real file input.
  const UPLOAD = "tests/fixtures/upload-photo.jpg";
  const UPLOAD_FACE: [number, number, number, number] = [0.32, 0.12, 0.26, 0.26];

  test("uploaded JPEG becomes a recognisable star portrait", async ({ page }, info) => {
    await page.goto("/en/lab/particles?test=1&quality=medium");
    await waitForEngine(page, ["dispersed"]);
    const v0 = (await state(page)).sampleVersion;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles(UPLOAD);
    await page.waitForFunction(
      (v) => (window as unknown as { __lgLab: { engine: () => { getState: () => { sampleVersion: number } } } }).__lgLab.engine().getState().sampleVersion > v,
      v0,
      { timeout: 60_000 },
    );
    const s = await state(page);
    expect(s.stats.samplerMode).toBe("worker");
    expect(s.stats.total).toBeGreaterThan(25_000);
    await engineCall(page, "formPortrait");
    await engineCall(page, "advance", 5000);
    await captureCanvas(page, `${info.project.name}-upload-formed`);
    const dataUrl = `data:image/jpeg;base64,${readFileSync(UPLOAD).toString("base64")}`;
    const whole = await portraitCorrelation(page, dataUrl);
    const face = await portraitCorrelation(page, dataUrl, UPLOAD_FACE);
    writeJson(`${info.project.name}-upload-metrics`, { whole, face, stars: s.stats.total, samplingMs: s.stats.samplingMs });
    expect(face).toBeGreaterThan(0.7);
    expect(whole).toBeGreaterThan(0.5);
  });
});

test.describe("lab page UI", () => {
  test("Uzbek translation and language switch", async ({ page }, info) => {
    test.skip(info.project.name !== "iphone-14", "one run is enough");
    await page.goto("/uz/lab/particles?test=1&quality=low");
    await expect(page.getByRole("heading", { name: "Zarrachalar laboratoriyasi" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "uz");
    await page.getByRole("button", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en\/lab\/particles/);
    await expect(page.getByRole("heading", { name: "Particle Lab" })).toBeVisible();
  });

  test("rejects invalid and oversized files with translated errors, accepts a real photo", async ({ page }, info) => {
    test.skip(info.project.name !== "pixel-7", "one run is enough");
    await page.goto("/uz/lab/particles?test=1&quality=low");
    await waitForEngine(page, ["dispersed"]);
    await page.getByRole("button", { name: "Sozlamalar", exact: true }).click();
    const input = page.locator('input[type="file"]');

    await input.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("this is not an image") });
    await expect(page.getByTestId("lab-error")).toHaveText("Faqat JPG, PNG yoki WebP rasmlar qabul qilinadi.");

    const big = Buffer.alloc(10 * 1024 * 1024 + 1, 0);
    big.set([0xff, 0xd8, 0xff], 0);
    await input.setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: big });
    await expect(page.getByTestId("lab-error")).toHaveText("Rasm hajmi 10 MB dan oshmasligi kerak.");

    await input.setInputFiles("public/lab/demo-full-length.webp");
    await expect(page.getByTestId("lab-error")).toHaveCount(0);
    await waitForEngine(page, ["dispersed"]);
  });
});
