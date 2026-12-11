import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Regression test for the failure seen on a physical Android phone (2026-12-11):
 * inside the Claude app's sandboxed viewer the preview showed "Portretni yaratishda
 * xatolik yuz berdi" with 0 stars. Cause: the engine loaded the demo photo with
 * fetch(data:…), which the viewer's Content-Security-Policy (connect-src) blocks.
 *
 * Here the real single-file preview is served with an equivalent policy.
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

const PREVIEW_URL = "http://preview.lovegalaxy.test/index.html";
const LAB_URL = `${PREVIEW_URL}?lab=1`; // engine lab mode (no love letter) for the engine checks

async function openPreview(page: Page) {
  const html = readFileSync(join(process.cwd(), "dist-preview/index.html"), "utf8");
  await page.route(`${PREVIEW_URL}**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": VIEWER_CSP }, body: html }),
  );
  // Fonts are optional; keep the test offline.
  await page.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await page.goto(LAB_URL);
}

const phase = (page: Page) => page.locator("#phase");

test.describe("phone preview under the viewer's security policy", () => {
  test.skip(({ isMobile }) => !isMobile, "phone viewports");

  test("the policy really blocks fetch() of data: URLs (guards the regression test itself)", async ({ page }) => {
    await openPreview(page);
    const blocked = await page.evaluate(async () => {
      try {
        await fetch("data:text/plain,hi");
        return false;
      } catch {
        return true;
      }
    });
    expect(blocked).toBe(true);
  });

  test("demo portrait forms with stars from the worker — no error", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openPreview(page);
    await expect(phase(page)).toHaveText("Formed", { timeout: 60_000 });
    await page.locator("#pill").click();
    await expect(page.locator("#details")).toContainText("worker");
    const stars = await page.locator("#details dd").first().textContent();
    expect(Number(stars?.replace(/[^\d]/g, ""))).toBeGreaterThan(1000);
    await expect(page.locator("#error")).toBeHidden();
    await expect(page.locator("#fallback")).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("uploading a real JPEG from the dock builds a new portrait", async ({ page }) => {
    await openPreview(page);
    await expect(phase(page)).toHaveText("Formed", { timeout: 60_000 });
    await page.locator("#file").setInputFiles("tests/fixtures/upload-photo.jpg");
    await expect(phase(page)).not.toHaveText("Formed", { timeout: 10_000 });
    await expect(phase(page)).toHaveText("Formed", { timeout: 60_000 });
    await expect(page.locator("#error")).toBeHidden();
  });

  test("invalid file shows a translated, dismissible error that a valid photo clears", async ({ page }) => {
    await openPreview(page);
    await expect(phase(page)).toHaveText("Formed", { timeout: 60_000 });
    await page.locator('[data-lang="uz"]').click();
    await page.locator("#file").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
    await expect(page.locator("#error-text")).toHaveText("Faqat JPG, PNG yoki WebP rasmlar qabul qilinadi.");
    await page.locator("#dismiss").click();
    await expect(page.locator("#error")).toBeHidden();
    await page.locator("#file").setInputFiles({ name: "y.png", mimeType: "image/png", buffer: Buffer.from("still not") });
    await expect(page.locator("#error")).toBeVisible();
    await page.locator("#file").setInputFiles("tests/fixtures/upload-photo.jpg");
    await expect(page.locator("#error")).toBeHidden({ timeout: 10_000 });
    await expect(phase(page)).toHaveText("Yigʻildi", { timeout: 60_000 });
  });
});
