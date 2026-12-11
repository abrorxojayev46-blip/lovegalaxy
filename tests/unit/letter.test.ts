import { describe, expect, it } from "vitest";
import { clampLetter, LETTER_LIMITS, SCENE_ORDER, type LetterContent } from "../../src/features/experience/types";

const base: LetterContent = {
  senderName: "Alex",
  recipientName: "Sam",
  title: "Title",
  body: "Body",
  finalMessage: "End",
  autoContinue: false,
  autoContinueSeconds: 30,
};

describe("clampLetter", () => {
  it("keeps valid content unchanged", () => {
    expect(clampLetter(base)).toEqual(base);
  });
  it("limits every field's length", () => {
    const long = "x".repeat(10_000);
    const c = clampLetter({ ...base, senderName: long, recipientName: long, title: long, body: long, finalMessage: long });
    expect(c.senderName).toHaveLength(LETTER_LIMITS.name);
    expect(c.recipientName).toHaveLength(LETTER_LIMITS.name);
    expect(c.title).toHaveLength(LETTER_LIMITS.title);
    expect(c.body).toHaveLength(LETTER_LIMITS.body);
    expect(c.finalMessage).toHaveLength(LETTER_LIMITS.finalMessage);
  });
  it("auto-continue: default 30 s, clamped to 10–120 s", () => {
    expect(clampLetter({ ...base, autoContinueSeconds: 0 }).autoContinueSeconds).toBe(30);
    expect(clampLetter({ ...base, autoContinueSeconds: 3 }).autoContinueSeconds).toBe(10);
    expect(clampLetter({ ...base, autoContinueSeconds: 999 }).autoContinueSeconds).toBe(120);
    expect(clampLetter({ ...base, autoContinueSeconds: 45.6 }).autoContinueSeconds).toBe(46);
  });
  it("keeps Uzbek letters ʻ and ʼ", () => {
    expect(clampLetter({ ...base, body: "Oʻzbekiston, maʼno" }).body).toBe("Oʻzbekiston, maʼno");
  });
  it("letter always comes before the portrait in the scene order", () => {
    expect(SCENE_ORDER.indexOf("reading")).toBeLessThan(SCENE_ORDER.indexOf("forming"));
    expect(SCENE_ORDER.indexOf("forming")).toBeLessThan(SCENE_ORDER.indexOf("final"));
    expect(SCENE_ORDER[0]).toBe("galaxy");
  });
});
