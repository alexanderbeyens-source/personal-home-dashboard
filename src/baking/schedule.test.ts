import { describe, expect, it } from "vitest";
import { RECIPES, applyOverrides } from "./recipes";
import {
  MINUTE,
  completeStep,
  correctedDuration,
  isNight,
  planBackwards,
  planEnd,
  type BakePlan,
} from "./schedule";

// Lokale tijden, zoals in agenda.test.ts. 13 december 2026 is een zondag.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const FRIDAY_MORNING = at(11, 8);
const SUNDAY_10 = at(13, 10);

function okPlan(result: ReturnType<typeof planBackwards>): BakePlan {
  if (result.status !== "ok") throw new Error(`verwacht een planning, kreeg ${result.status}`);
  return result.plan;
}

const step = (plan: BakePlan, id: string) => {
  const found = plan.steps.find((item) => item.id === id);
  if (!found) throw new Error(`stap ${id} ontbreekt`);
  return found;
};
const end = (plan: BakePlan, id: string) => step(plan, id).start + step(plan, id).minutes * MINUTE;

describe("BR-BAK-01 temperatuurcorrectie", () => {
  it("maakt de duur 10% langer per graad onder 24 °C en 10% korter per graad erboven", () => {
    expect(correctedDuration(300, 21)).toBe(390); // bulkrijs brood: 5 u + 3 × 10% = 6 u 30
    expect(correctedDuration(360, 21)).toBe(468); // starter: 6 u + 30% = 7 u 48
    expect(correctedDuration(300, 24)).toBe(300);
    expect(correctedDuration(300, 27)).toBe(210);
    expect(correctedDuration(300, 16)).toBe(540);
    expect(correctedDuration(300, 30)).toBe(120);
  });

  it("weigert temperaturen buiten 16–30 °C", () => {
    expect(() => correctedDuration(300, 15)).toThrow(RangeError);
    expect(() => correctedDuration(300, 31)).toThrow(RangeError);
    expect(planBackwards(RECIPES.sourdough, SUNDAY_10, 15, FRIDAY_MORNING)).toEqual({ status: "invalid-temperature" });
    expect(planBackwards(RECIPES.sourdough, SUNDAY_10, 31, FRIDAY_MORNING)).toEqual({ status: "invalid-temperature" });
  });

  it("corrigeert alleen de bulkrijs en het voeden van de starter", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 16, FRIDAY_MORNING));
    expect(step(plan, "starter").minutes).toBe(648);
    expect(step(plan, "bulk").minutes).toBe(540);
    expect(step(plan, "mix").minutes).toBe(45);
    expect(step(plan, "shape").minutes).toBe(20);
    expect(step(plan, "bake").minutes).toBe(45);
  });
});

describe("Scenario: Terugrekenen vanaf het doelmoment", () => {
  it("plant elke stap met een begintijd en laat de laatste stap op zondag 10:00 eindigen", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 21, FRIDAY_MORNING));
    expect(plan.steps.map((item) => item.id)).toEqual(RECIPES.sourdough.steps.map((item) => item.id));
    expect(planEnd(plan)).toBe(SUNDAY_10);
    expect(step(plan, "bulk").minutes).toBe(390);
    // Elke stap begint waar de vorige eindigt.
    plan.steps.slice(1).forEach((item, index) => {
      const previous = plan.steps[index];
      expect(item.start).toBe(previous.start + previous.minutes * MINUTE);
    });
    expect(plan.steps.every((item) => Number.isFinite(item.start) && item.doneAt === null)).toBe(true);
  });
});

describe("BR-BAK-02 / Scenario: Nachtelijke stap vermijden", () => {
  // Standaardschema bij 21 °C duurt 29 u 53: met doelmoment zondag 09:30 zou de starter
  // zaterdag om 03:37 starten. (Precies 03:00 kan niet: dan valt het voorverwarmen vóór 07:00.)
  const target = at(13, 9, 30);

  it("het standaardschema zou midden in de nacht een stap plannen", () => {
    const defaultTotal = 468 + 45 + 390 + 20 + 720 + 45 + 45 + 60;
    const start = new Date(target - defaultTotal * MINUTE);
    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([12, 3, 37]);
    expect(isNight(start.getTime())).toBe(true);
  });

  it("schuift de koude rijs binnen haar grenzen zodat elke stap tussen 07:00 en 23:00 begint", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, target, 21, FRIDAY_MORNING));
    for (const item of plan.steps) {
      const hour = new Date(item.start).getHours();
      expect(hour >= 7 && hour < 23, `${item.id} begint om ${hour}u`).toBe(true);
    }
    const cold = step(plan, "cold");
    expect(cold.minutes).toBe(510); // 3 u 30 korter: de starter begint om 07:07
    expect(cold.minutes).toBeGreaterThanOrEqual(8 * 60);
    expect(cold.minutes).toBeLessThanOrEqual(16 * 60);
    // De app toont welke koude rijs ze koos tegenover de standaard.
    expect(plan.coldProofDefault).toBe(720);
    expect(plan.nightSteps).toEqual([]);
    expect(plan.alternatives).toBeNull();
    expect(planEnd(plan)).toBe(target);
  });

  it("past de koude rijs niet aan als het standaardschema al overdag valt", () => {
    const plan = okPlan(planBackwards(RECIPES.bagels, at(13, 12), 24, FRIDAY_MORNING));
    expect(plan.steps.every((item) => !isNight(item.start))).toBe(true);
    expect(step(plan, "cold").minutes).toBe(720);
  });

  it("houdt rekening met eigen stapduren, maar de koude rijs blijft binnen haar grenzen", () => {
    const recipe = applyOverrides(RECIPES.sourdough, { bake: 50, cold: 20 * 60 });
    expect(recipe.steps.find((item) => item.id === "bake")?.minutes).toBe(50);
    expect(recipe.steps.find((item) => item.id === "cold")?.minutes).toBe(16 * 60);
  });
});

describe("BR-BAK-03 onvermijdelijke nachtstap", () => {
  it("waarschuwt en stelt een vroeger en later doelmoment zonder nachtstap voor", () => {
    // Bagels klaar om 01:00: voorverwarmen, koken en bakken vallen hoe dan ook in de nacht.
    const target = at(13, 1);
    const plan = okPlan(planBackwards(RECIPES.bagels, target, 21, FRIDAY_MORNING));
    expect(plan.nightSteps).toEqual(expect.arrayContaining(["preheat", "boil", "bake", "cool"]));
    expect(plan.alternatives?.earlier).toBeLessThan(target);
    expect(plan.alternatives?.later).toBeGreaterThan(target);

    for (const alternative of [plan.alternatives?.earlier, plan.alternatives?.later]) {
      const altPlan = okPlan(planBackwards(RECIPES.bagels, alternative ?? Number.NaN, 21, FRIDAY_MORNING));
      expect(altPlan.nightSteps).toEqual([]);
      expect(altPlan.steps.every((item) => !isNight(item.start))).toBe(true);
    }
  });

  it("isNight: 23:00 tot 07:00", () => {
    expect(isNight(at(12, 22, 59))).toBe(false);
    expect(isNight(at(12, 23))).toBe(true);
    expect(isNight(at(13, 6, 59))).toBe(true);
    expect(isNight(at(13, 7))).toBe(false);
  });
});

describe("BR-BAK-04 niet haalbaar doelmoment", () => {
  // Kortste planning brood bij 21 °C: koude rijs op 8 u → 25 u 53.
  const shortest = 468 + 45 + 390 + 20 + 480 + 45 + 45 + 60;

  it("weigert een doelmoment met minder tijd dan de kortste planning en geeft het vroegst mogelijke moment", () => {
    const now = at(12, 8);
    const result = planBackwards(RECIPES.sourdough, at(12, 20), 21, now);
    expect(result).toEqual({ status: "too-soon", earliest: now + shortest * MINUTE, shortestMinutes: shortest });
  });

  it("aanvaardt het vroegst mogelijke moment zelf", () => {
    const now = at(12, 8);
    const result = planBackwards(RECIPES.sourdough, now + shortest * MINUTE, 21, now);
    expect(result.status).toBe("ok");
    expect(step(okPlan(result), "starter").start).toBe(now);
  });

  it("plant nooit een eerste stap in het verleden", () => {
    const now = at(12, 8);
    const plan = okPlan(planBackwards(RECIPES.sourdough, now + (shortest + 60) * MINUTE, 21, now));
    expect(plan.steps[0].start).toBeGreaterThanOrEqual(now);
  });
});

describe("Scenario: Stap loopt uit", () => {
  it("schuift de volgende stappen 45 minuten op en maakt de koude rijs 45 minuten korter", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 21, FRIDAY_MORNING));
    const bulkIndex = plan.steps.findIndex((item) => item.id === "bulk");
    const late = completeStep(plan, bulkIndex, end(plan, "bulk") + 45 * MINUTE);

    expect(step(late, "bulk").doneAt).toBe(end(plan, "bulk") + 45 * MINUTE);
    expect(step(late, "bulk").minutes).toBe(390 + 45);
    expect(step(late, "shape").start).toBe(step(plan, "shape").start + 45 * MINUTE);
    expect(step(late, "cold").start).toBe(step(plan, "cold").start + 45 * MINUTE);
    expect(step(late, "cold").minutes).toBe(step(plan, "cold").minutes - 45);
    // De stappen na de koude rijs blijven staan: het brood is nog steeds om 10:00 klaar.
    for (const id of ["preheat", "bake", "cool"]) expect(step(late, id).start).toBe(step(plan, id).start);
    expect(planEnd(late)).toBe(SUNDAY_10);
  });

  it("laat de koude rijs niet onder haar minimum zakken en schuift de rest dan mee", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 21, FRIDAY_MORNING));
    const cold = step(plan, "cold");
    const slack = cold.minutes - 8 * 60;
    const delay = slack + 30;
    const late = completeStep(plan, 2, end(plan, "bulk") + delay * MINUTE);
    expect(step(late, "cold").minutes).toBe(8 * 60);
    expect(step(late, "preheat").start).toBe(step(plan, "preheat").start + 30 * MINUTE);
    expect(planEnd(late)).toBe(SUNDAY_10 + 30 * MINUTE);
  });

  it("schuift niets op als een stap op tijd of vroeger klaar is", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 21, FRIDAY_MORNING));
    const early = completeStep(plan, 0, end(plan, "starter") - 20 * MINUTE);
    expect(step(early, "starter").doneAt).not.toBeNull();
    expect(early.steps.slice(1)).toEqual(plan.steps.slice(1));
    expect(completeStep(early, 0, end(plan, "starter") + 60 * MINUTE)).toBe(early); // al afgevinkt
  });

  it("schuift alles op als de vertraging na de koude rijs valt", () => {
    const plan = okPlan(planBackwards(RECIPES.sourdough, SUNDAY_10, 21, FRIDAY_MORNING));
    const preheat = plan.steps.findIndex((item) => item.id === "preheat");
    const late = completeStep(plan, preheat, end(plan, "preheat") + 10 * MINUTE);
    expect(step(late, "bake").start).toBe(step(plan, "bake").start + 10 * MINUTE);
    expect(planEnd(late)).toBe(SUNDAY_10 + 10 * MINUTE);
  });
});
