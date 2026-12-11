import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import uz from "@/messages/uz.json";

type Tree = { [k: string]: string | Tree };

function flatten(obj: Tree, prefix = ""): Record<string, string> {
  return Object.entries(obj).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") acc[key] = v;
    else Object.assign(acc, flatten(v, key));
    return acc;
  }, {});
}

const enFlat = flatten(en as Tree);
const uzFlat = flatten(uz as Tree);

describe("translations", () => {
  it("English and Uzbek have exactly the same keys", () => {
    expect(Object.keys(uzFlat).sort()).toEqual(Object.keys(enFlat).sort());
  });

  it("has no empty strings", () => {
    for (const [k, v] of Object.entries({ ...enFlat, ...uzFlat })) expect(v.trim(), k).not.toBe("");
  });

  it("keeps the same placeholders in both languages", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(enFlat)) expect(vars(uzFlat[k]!), k).toEqual(vars(enFlat[k]!));
  });

  it("Uzbek Latin uses ʻ (U+02BB) for oʻ/gʻ and ʼ (U+02BC) for the tutuq belgisi — never ASCII ' or ’", () => {
    for (const [k, v] of Object.entries(uzFlat)) {
      expect(v, k).not.toMatch(/[oOgG]['’‘`]/);
      expect(v, k).not.toMatch(/[a-zA-Z]'[a-zA-Z]/);
    }
  });

  it("Uzbek uses Latin script only (no Cyrillic)", () => {
    for (const [k, v] of Object.entries(uzFlat)) expect(v, k).not.toMatch(/[Ѐ-ӿ]/);
  });
});
