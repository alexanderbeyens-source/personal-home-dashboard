import { describe, expect, it } from "vitest";
import { bagelDoughWeight, calculateDough, roundSalt } from "./calculator";
import { RECIPES } from "./recipes";

function ok(result: ReturnType<typeof calculateDough>) {
  if (!result.ok) throw new Error(result.error);
  return result.result;
}

describe("Scenario: Calculator met starter (BR-BAK-05)", () => {
  it("1000 g bloem, 75%, 2%, 20% starter van 100% → 900 g bloem, 650 g water, 20 g zout, 200 g starter", () => {
    const result = ok(calculateDough({ flourTotal: 1000, hydration: 75, salt: 2, starter: 20, starterHydration: 100 }));
    expect(result).toMatchObject({ flour: 900, water: 650, salt: 20, starter: 200, honey: 0 });
    expect(result.totalFlour).toBe(1000);
    expect(result.totalWater).toBe(750);
  });

  it("rekent de bloem en het water uit een stijvere starter mee", () => {
    // 200 g starter van 50%: 133,3 g bloem en 66,7 g water.
    const result = ok(calculateDough({ flourTotal: 1000, hydration: 75, salt: 2, starter: 20, starterHydration: 50 }));
    expect(result).toMatchObject({ flour: 867, water: 683, starter: 200 });
  });

  it("vertrekt van een totaal deeggewicht", () => {
    const result = ok(calculateDough({ doughWeight: 1770, hydration: 75, salt: 2, starter: 20, starterHydration: 100 }));
    expect(result).toMatchObject({ flour: 900, water: 650, salt: 20, starter: 200 });
    expect(result.doughWeight).toBeCloseTo(1770, 6);
  });
});

describe("BR-BAK-06 afronden", () => {
  it("rondt gewichten af op 1 g en zout op 0,5 g", () => {
    const result = ok(calculateDough({ flourTotal: 487, hydration: 75, salt: 2, starter: 20, starterHydration: 100 }));
    expect(result.salt).toBe(9.5); // 9,74 g
    expect(result.starter).toBe(97); // 97,4 g
    expect(result.flour).toBe(438); // 438,3 g
    expect(result.water).toBe(317); // 316,55 g
    expect(roundSalt(9.76)).toBe(10);
    expect(roundSalt(10.24)).toBe(10);
    expect(roundSalt(10.26)).toBe(10.5);
  });
});

describe("bagels", () => {
  it("aantal stuks × gewicht per stuk geeft het totale deeg, met honing", () => {
    expect(bagelDoughWeight(8, 110)).toBe(880);
    expect(bagelDoughWeight(0, 110)).toBeNull();
    const { hydration, salt, starter, starterHydration, honey } = RECIPES.bagels.ratios;
    const result = ok(calculateDough({ doughWeight: 880, hydration, salt, starter, starterHydration, honey }));
    // 880 / 1,62 = 543,2 g bloem in totaal
    expect(result).toMatchObject({ flour: 489, water: 261, salt: 11, starter: 109, honey: 11 });
    expect(result.flour + result.water + result.salt + result.starter + result.honey).toBeCloseTo(880, -1);
  });
});

describe("ongeldige invoer", () => {
  it("vraagt om bloem of deeggewicht", () => {
    expect(calculateDough({ hydration: 75, salt: 2, starter: 20, starterHydration: 100 })).toEqual({
      ok: false,
      error: "Vul de hoeveelheid bloem of het deeggewicht in.",
    });
  });

  it("weigert negatieve of ontbrekende percentages", () => {
    expect(calculateDough({ flourTotal: 1000, hydration: -1, salt: 2, starter: 20, starterHydration: 100 }).ok).toBe(false);
    expect(calculateDough({ flourTotal: 1000, hydration: Number.NaN, salt: 2, starter: 20, starterHydration: 100 }).ok).toBe(false);
  });

  it("weigert een starter die meer water bevat dan het hele deeg", () => {
    expect(calculateDough({ flourTotal: 1000, hydration: 75, salt: 2, starter: 200, starterHydration: 100 }).ok).toBe(false);
  });
});
