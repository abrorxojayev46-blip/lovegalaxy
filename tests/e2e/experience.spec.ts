import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * The love-letter experience in the real single-file phone preview, served under the
 * same Content-Security-Policy as the Claude app's viewer. `ts` speeds every duration up.
 */
const VIEWER_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src data: blob:",
  "media-src data: blob:",
  "worker-src blob:",
  "connect-src 'self'",
].join("; ");

async function open(page: Page, query = "ts=0.3") {
  const html = readFileSync(join(process.cwd(), "dist-preview/index.html"), "utf8");
  const url = `http://preview.lovegalaxy.test/index.html?${query}`;
  await page.route("http://preview.lovegalaxy.test/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": VIEWER_CSP }, body: html }),
  );
  await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await page.goto(url);
}

type Shapes = { from: string; to: string; portraitReady: boolean };
const shapes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __lgPreview: { engine: { getState(): { shape: { from: string; to: string }; portraitReady: boolean } } } }).__lgPreview.engine.getState()).then(
    (s): Shapes => ({ from: s.shape.from, to: s.shape.to, portraitReady: s.portraitReady }),
  );
const scene = (page: Page) => page.evaluate(() => document.body.dataset.scene);

/** Polls shapes until `until` resolves; fails if the portrait is ever drawn meanwhile. */
async function assertNoPortraitUntil(page: Page, until: () => Promise<boolean>) {
  for (let i = 0; i < 600; i++) {
    const s = await shapes(page);
    expect(s.from, "portrait shown before the letter was finished").not.toBe("portrait");
    expect(s.to, "portrait shown before the letter was finished").not.toBe("portrait");
    if (await until()) return;
    await page.waitForTimeout(100);
  }
  throw new Error("timed out");
}

test.describe("love-letter experience (phone preview)", () => {
  test.skip(({ isMobile }) => !isMobile, "phone viewports");
  test.setTimeout(180_000);

  test("full sequence in order; the portrait appears only after Continue", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page);
    // Controls are hidden while the experience plays.
    await expect(page.locator(".bottom")).toBeHidden();

    // The envelope waits for a tap; the photo is already prepared but NOT drawn.
    await assertNoPortraitUntil(page, async () => (await scene(page)) === "envelopeReady");
    await expect(page.locator(".lgx-hint")).toHaveText("Tap to open");
    await page.waitForTimeout(1500);
    expect(await scene(page)).toBe("envelopeReady");
    expect((await shapes(page)).portraitReady).toBe(true);

    await page.locator(".lgx-env").click();
    // Continue only once the whole letter has been shown — and the reader gets unlimited time.
    await assertNoPortraitUntil(page, async () => (await scene(page)) === "reading");
    await expect(page.locator(".lgx-next")).toBeHidden();
    await assertNoPortraitUntil(page, () => page.locator(".lgx-next").isVisible());
    const words = await page.$$eval(".lgx-w", (ws) => ws.map((w) => Number(getComputedStyle(w).opacity)));
    expect(Math.min(...words)).toBeGreaterThan(0.95);
    await expect(page.locator(".lgx-signature")).toHaveText("Forever yours, Alex");
    await page.waitForTimeout(5000);
    expect(await scene(page)).toBe("reading"); // auto-continue is off by default
    expect((await shapes(page)).to).not.toBe("portrait");

    await page.locator(".lgx-continue").click();
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("final");
    expect((await shapes(page)).to).toBe("portrait");
    await expect(page.locator(".lgx-name")).toHaveText("Sam");
    await expect(page.locator(".lgx-message")).toHaveText("You are my whole galaxy.");
    await expect(page.locator(".bottom")).toBeVisible();

    const log = await page.evaluate(() => (window as unknown as { __lgPreview: { sceneLog: string[] } }).__lgPreview.sceneLog);
    expect(log).toEqual(["galaxy", "envelopeForming", "envelopeReady", "opening", "unfolding", "reading", "dissolving", "forming", "final"]);
    expect(errors).toEqual([]);
  });

  test("tapping the letter shows all text at once; read again works", async ({ page }) => {
    await open(page);
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("envelopeReady");
    await page.keyboard.press("Tab"); // the envelope is keyboard-accessible
    await page.locator(".lgx-env").press("Enter");
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("reading");
    await page.locator(".lgx-paper").click();
    await expect(page.locator(".lgx-next")).toBeVisible({ timeout: 5_000 });
    await page.locator(".lgx-continue").click();
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("final");
    await page.locator(".lgx-link").first().click();
    await expect(page.locator(".lgx-letter-close")).toBeVisible();
    await page.locator(".lgx-letter-close").click();
    await expect(page.locator(".lgx-letter-close")).toBeHidden();
    // A new photo in the final scene becomes the new portrait.
    const version = () => page.evaluate(() => (window as unknown as { __lgPreview: { engine: { getState(): { sampleVersion: number } } } }).__lgPreview.engine.getState().sampleVersion);
    const v0 = await version();
    await page.locator("#file").setInputFiles("tests/fixtures/upload-photo.jpg");
    await expect.poll(version, { timeout: 60_000 }).toBeGreaterThan(v0);
    await expect.poll(async () => (await shapes(page)).to, { timeout: 30_000 }).toBe("portrait");
    expect(await scene(page)).toBe("final");
  });

  test("creator's own text from Settings, auto-continue, and no HTML injection", async ({ page }) => {
    await open(page, "ts=0.5");
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("envelopeReady");
    await page.locator(".lgx-env").click();
    await expect(page.locator(".lgx-next")).toBeVisible({ timeout: 60_000 });
    await page.locator(".lgx-continue").click();
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("final");

    await page.locator("#settings").click();
    await page.locator("#lg-recipient").fill("Malika");
    await page.locator("#lg-sender").fill("Aziz");
    await page.locator("#lg-body").fill('Hello <img src=x onerror="window.__pwned=1"> world');
    await page.locator("#lg-final").fill("<b>bold</b>");
    await page.locator("#lg-auto").check();
    await page.locator("#lg-delay").fill("10");
    await page.locator("#lg-play").click();

    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("envelopeReady");
    await page.locator(".lgx-env").click();
    await expect(page.locator(".lgx-next")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".lgx-salutation")).toHaveText("My dearest Malika,");
    await expect(page.locator(".lgx-auto-note")).toBeVisible();
    await expect(page.locator(".lgx-paper img")).toHaveCount(0);
    // Touching the letter restarts the countdown.
    await page.waitForTimeout(800);
    const before = await page.locator(".lgx-progress i").evaluate((e) => parseFloat((e as HTMLElement).style.width));
    await page.locator(".lgx-paper").dispatchEvent("pointerdown");
    await page.waitForTimeout(400);
    const after = await page.locator(".lgx-progress i").evaluate((e) => parseFloat((e as HTMLElement).style.width));
    expect(before).toBeGreaterThan(5);
    expect(after).toBeLessThan(before);
    // 10 s × 0.5 → continues on its own without a tap.
    await expect.poll(() => scene(page), { timeout: 30_000 }).not.toBe("reading");
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("final");
    await expect(page.locator(".lgx-name")).toHaveText("Malika");
    await expect(page.locator(".lgx-message")).toHaveText("<b>bold</b>");
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test("Uzbek", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("lg-lang", "uz"));
    await open(page);
    await expect.poll(() => scene(page), { timeout: 60_000 }).toBe("envelopeReady");
    await expect(page.locator(".lgx-hint")).toHaveText("Ochish uchun teging");
    await page.locator(".lgx-env").click();
    await expect(page.locator(".lgx-next")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".lgx-continue")).toHaveText("Davom etish");
    await expect(page.locator(".lgx-salutation")).toHaveText("Azizim Malika,");
    await expect(page.locator(".lgx-body")).toContainText("Baʼzi tunlari");
    // The letter fits the phone width (no horizontal overflow).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
