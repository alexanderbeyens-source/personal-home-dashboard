import { describe, expect, it } from "vitest";
import { formatAmount, formatQuantity, macroTotals, nextPortions, scaleFactor, scaledName } from "./scale";
import { parseIngredientLine } from "./units";
import type { Recipe, RecipeIngredient } from "../types";

const ingredient = (line: string): RecipeIngredient => {
  const parsed = parseIngredientLine(line, "x");
  if (parsed?.kind !== "ingredient") throw new Error(line);
  return parsed.ingredient;
};

describe("Scenario: Porties schalen", () => {
  it("van 4 naar 6 porties: alle hoeveelheden × 1,5", () => {
    const recipe = { porties: { waarde: 4, herkomst: "handmatig" as const } };
    const factor = scaleFactor(recipe, 6);
    expect(factor).toBe(1.5);
    expect(formatQuantity(ingredient("200 g pasta"), factor)).toBe("300 g");
    expect(formatQuantity(ingredient("1 ui"), factor)).toBe("1½");
    expect(formatQuantity(ingredient("2 el olie"), factor)).toBe("3 el");
    expect(formatQuantity(ingredient("2-3 teentjes look"), factor)).toBe("3–4½ teentjes");
    expect(formatQuantity(ingredient("1 teentje look"), 1)).toBe("1 teentje");
    expect(formatQuantity(ingredient("1 blik tomaten"), 2)).toBe("2 blikken");
    expect(formatQuantity(ingredient("1 cup melk"), factor)).toBe("360 ml");
    expect(formatQuantity(ingredient("zout"), factor)).toBe("");
  });

  it("de macrototalen schalen mee, per portie blijft gelijk; onbekende waarden blijven leeg", () => {
    const recipe = { macros: { perPortie: { kcal: { waarde: 500, herkomst: "handmatig" as const }, eiwit: { waarde: 30, herkomst: "handmatig" as const }, koolhydraten: null, vet: null }, per100g: null, dekking: null } } as Pick<Recipe, "macros">;
    expect(macroTotals(recipe, 4)).toEqual({ kcal: 2000, eiwit: 120, koolhydraten: null, vet: null });
    expect(macroTotals(recipe, 6)).toEqual({ kcal: 3000, eiwit: 180, koolhydraten: null, vet: null });
    expect(macroTotals({ macros: { perPortie: null, per100g: null, dekking: null } }, 4)).toBeNull();
  });

  it("zonder aantal porties wordt niet geschaald", () => {
    expect(scaleFactor({ porties: null }, 6)).toBe(1);
  });
});

describe("formatAmount", () => {
  it("rondt gewicht en volume af zoals je afmeet", () => {
    expect(formatAmount(333.3, "g")).toBe("335");
    expect(formatAmount(1234, "g")).toBe("1.230");
    expect(formatAmount(2.25, "ml")).toBe("2,3");
    expect(formatAmount(1.125, "kg")).toBe("1,13");
  });

  it("toont stuks en lepels als breuk waar dat kan", () => {
    expect(formatAmount(0.5, null)).toBe("½");
    expect(formatAmount(1.333, "el")).toBe("1⅓");
    expect(formatAmount(2, null)).toBe("2");
    expect(formatAmount(2.98, null)).toBe("3");
    expect(formatAmount(1.4, null)).toBe("1,4");
  });
});

describe("nextPortions", () => {
  it("halve porties onder 2, daarna hele", () => {
    expect(nextPortions(1, 1)).toBe(1.5);
    expect(nextPortions(2, 1)).toBe(3);
    expect(nextPortions(3, -1)).toBe(2);
    expect(nextPortions(1, -1)).toBe(0.5);
    expect(nextPortions(0.5, -1)).toBe(0.5);
    expect(nextPortions(2.5, 1)).toBe(3);
  });
});

describe("Scenario: kleine hoeveelheden en enkelvoud", () => {
  it("½ tomaat in plaats van ½ tomaten; meer dan één blijft meervoud", () => {
    expect(scaledName(ingredient("2 tomaten"), 0.25)).toBe("tomaat");
    expect(scaledName(ingredient("2 tomaten"), 1)).toBe("tomaten");
    expect(scaledName(ingredient("2 Tomaten"), 0.5)).toBe("Tomaat");
    expect(scaledName(ingredient("200 g tomaten"), 0.25)).toBe("tomaten");
  });

  it("minder dan ⅛ lepel is een snufje; ⅛ wordt een breuk", () => {
    expect(formatQuantity(ingredient("½ tl kaneel"), 0.125)).toBe("snufje");
    expect(formatQuantity(ingredient("1 tl kaneel"), 0.125)).toBe("⅛ tl");
  });
});
