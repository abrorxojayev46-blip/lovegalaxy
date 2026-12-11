import { describe, expect, it } from "vitest";
import { paperGeometry, paperPath, paperSvg } from "../../src/features/experience/paperArt";

const SIZES: Array<[number, number]> = [[324, 461], [351, 608], [400, 640]]; // small Android, iPhone 14, desktop

describe("signature letter paper", () => {
  it.each(SIZES)("writing area stays clear of corners, emblem and seal (%i×%i)", (w, h) => {
    const g = paperGeometry(w, h);
    const cornerReach = 76 * 0.62 * g.s;
    expect(g.textTop).toBeGreaterThanOrEqual(g.topY + 6 + cornerReach);
    expect(g.textTop).toBeGreaterThan(g.emblem.y + g.emblem.r);
    expect(h - g.textBottom).toBeLessThanOrEqual(g.bottomY - 6 - cornerReach);
    expect(h - g.textBottom).toBeLessThan(g.seal.y - g.seal.r);
    // Still a generous writing area.
    expect(h - g.textTop - g.textBottom).toBeGreaterThan(h * 0.6);
    expect(w - 2 * g.textSide).toBeGreaterThan(w * 0.85);
  });

  it("outline is a closed path inside the paper box", () => {
    const d = paperPath(351, 608);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      expect(nums[i]).toBeGreaterThanOrEqual(0);
      expect(nums[i]).toBeLessThanOrEqual(351);
      expect(nums[i + 1]).toBeGreaterThanOrEqual(0);
      expect(nums[i + 1]).toBeLessThanOrEqual(608);
    }
  });

  it("art is self-contained: no external resources, no scripts", () => {
    for (const plain of [false, true]) {
      const svg = paperSvg(351, 608, plain);
      expect(svg).not.toMatch(/<script|<image|<foreignObject|href="(?!#)/i);
      expect(svg.match(/https?:\/\/[^"]+/g)).toEqual(["http://www.w3.org/2000/svg"]);
    }
    expect(paperSvg(351, 608)).toContain('id="corner"');
    expect(paperSvg(351, 608, true)).not.toContain('href="#corner"');
  });
});
