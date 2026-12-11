import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/config/limits";
import { DEFAULT_PARTICLE_SETTINGS, PRESETS, clampVisual, particleSettingsSchema } from "@/features/particles/engine/settings";
import { checkDimensions, sniffImageType, validateImageFile } from "@/lib/image/validateImageFile";

const jpegHead = [0xff, 0xd8, 0xff, 0xe0];
const pngHead = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const webpHead = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")];

describe("upload limit (single source of truth)", () => {
  it("is 10 MB everywhere", () => {
    expect(MAX_UPLOAD_MB).toBe(10);
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
  });

  it("accepts exactly the limit and rejects one byte more", async () => {
    const atLimit = new Uint8Array(MAX_UPLOAD_BYTES);
    atLimit.set(jpegHead);
    expect(await validateImageFile(new Blob([atLimit]))).toEqual({ ok: true, type: "image/jpeg" });
    const over = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    over.set(jpegHead);
    expect(await validateImageFile(new Blob([over]))).toEqual({ ok: false, error: "tooLarge" });
  });
});

describe("image type sniffing (magic bytes, not extensions)", () => {
  it("recognises JPEG, PNG and WebP", () => {
    expect(sniffImageType(new Uint8Array(jpegHead))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array(pngHead))).toBe("image/png");
    expect(sniffImageType(new Uint8Array(webpHead))).toBe("image/webp");
  });

  it("rejects other content even with an image name", async () => {
    expect(await validateImageFile(new Blob(["<svg onload=alert(1)>"], { type: "image/png" }))).toEqual({ ok: false, error: "invalidType" });
    expect(await validateImageFile(new Blob([new Uint8Array([0x47, 0x49, 0x46, 0x38])]))).toEqual({ ok: false, error: "invalidType" }); // GIF
    expect(await validateImageFile(new Blob([]))).toEqual({ ok: false, error: "empty" });
  });

  it("checks the minimum dimension", () => {
    expect(checkDimensions(299, 800)).toBe("tooSmall");
    expect(checkDimensions(300, 300)).toBeNull();
  });
});

describe("particle settings validation", () => {
  it("defaults and presets are valid", () => {
    expect(particleSettingsSchema.safeParse(DEFAULT_PARTICLE_SETTINGS).success).toBe(true);
    for (const p of Object.values(PRESETS)) {
      const s = {
        ...DEFAULT_PARTICLE_SETTINGS,
        visual: { ...DEFAULT_PARTICLE_SETTINGS.visual, ...p.visual },
        sampling: { ...DEFAULT_PARTICLE_SETTINGS.sampling, ...p.sampling },
      };
      expect(particleSettingsSchema.safeParse(s).success).toBe(true);
    }
  });

  it("rejects out-of-range values and unknown colour modes", () => {
    const bad = { ...DEFAULT_PARTICLE_SETTINGS, visual: { ...DEFAULT_PARTICLE_SETTINGS.visual, size: 50 } };
    expect(particleSettingsSchema.safeParse(bad).success).toBe(false);
    const bad2 = { ...DEFAULT_PARTICLE_SETTINGS, visual: { ...DEFAULT_PARTICLE_SETTINGS.visual, colorMode: "neon" } };
    expect(particleSettingsSchema.safeParse(bad2).success).toBe(false);
  });

  it("the engine clamps anything unexpected", () => {
    const v = clampVisual({ ...DEFAULT_PARTICLE_SETTINGS.visual, size: Number.NaN, glow: 99, colorMode: "neon" as never });
    expect(v.size).toBe(0.5);
    expect(v.glow).toBe(2);
    expect(v.colorMode).toBe("pastel");
  });
});
