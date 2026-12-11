import { describe, expect, it } from "vitest";
import { FrameMonitor, initialTier, lowerTier, TIER_CONFIG } from "@/features/particles/engine/quality";

const phone = { coarsePointer: true, shortSide: 390, cores: 6, memoryGb: 6, gpu: "Adreno (TM) 730" };

describe("initial quality tier", () => {
  it("starts typical phones at medium and weak phones at low", () => {
    expect(initialTier(phone)).toBe("medium");
    expect(initialTier({ ...phone, cores: 4 })).toBe("low");
    expect(initialTier({ ...phone, memoryGb: 2 })).toBe("low");
    // iPhone Safari does not expose deviceMemory.
    expect(initialTier({ ...phone, memoryGb: undefined, gpu: "Apple GPU" })).toBe("medium");
  });

  it("uses high/ultra on desktops and low on software renderers", () => {
    expect(initialTier({ coarsePointer: false, shortSide: 1080, cores: 8, memoryGb: 16, gpu: "NVIDIA GeForce RTX 3060" })).toBe("ultra");
    expect(initialTier({ coarsePointer: false, shortSide: 1080, cores: 4, memoryGb: 8, gpu: "Intel(R) UHD Graphics" })).toBe("high");
    expect(initialTier({ coarsePointer: false, shortSide: 1080, cores: 16, memoryGb: 32, gpu: "SwiftShader" })).toBe("low");
  });

  it("tiers increase in count and only high/ultra use bloom", () => {
    expect(TIER_CONFIG.low.count).toBeLessThan(TIER_CONFIG.medium.count);
    expect(TIER_CONFIG.medium.count).toBeLessThan(TIER_CONFIG.high.count);
    expect(TIER_CONFIG.high.count).toBeLessThan(TIER_CONFIG.ultra.count);
    expect(TIER_CONFIG.low.bloom || TIER_CONFIG.medium.bloom).toBe(false);
    expect(lowerTier("ultra")).toBe("high");
    expect(lowerTier("low")).toBeNull();
  });
});

describe("frame monitor", () => {
  it("asks for a lower tier within ~2.5 s when frames are slow", () => {
    const m = new FrameMonitor();
    let t = 0;
    let fired = false;
    while (t < 4000 && !fired) {
      fired = m.push(50); // 20 fps
      t += 50;
    }
    expect(fired).toBe(true);
    expect(t).toBeLessThanOrEqual(2600);
  });

  it("stays quiet at 60 fps and ignores tab-switch pauses", () => {
    const m = new FrameMonitor();
    for (let i = 0; i < 600; i++) expect(m.push(16.7)).toBe(false);
    expect(m.push(5000)).toBe(false);
  });
});
