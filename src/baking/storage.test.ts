// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { RECIPES } from "./recipes";
import { MINUTE, completeStep, planBackwards } from "./schedule";
import {
  CALCULATOR_KEY,
  DEFAULT_CALCULATOR,
  OVERRIDES_KEY,
  PLAN_KEY,
  loadCalculator,
  loadOverrides,
  loadPlan,
  saveCalculator,
  saveOverrides,
  savePlan,
} from "./storage";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

function samplePlan() {
  const result = planBackwards(RECIPES.sourdough, at(13, 10), 21, at(11, 8));
  if (result.status !== "ok") throw new Error("geen planning");
  return result.plan;
}

describe("BR-BAK-07 lopende planning blijft bewaard in de browser", () => {
  beforeEach(() => window.localStorage.clear());

  it("bewaart en laadt een planning met afgevinkte stappen", () => {
    const plan = samplePlan();
    const started = completeStep(plan, 0, plan.steps[0].start + plan.steps[0].minutes * MINUTE + 10 * MINUTE);
    savePlan(started);
    // Een herladen pagina leest de planning opnieuw uit localStorage.
    const restored = loadPlan();
    expect(restored).toEqual(started);
    expect(restored?.steps[0].doneAt).not.toBeNull();
  });

  it("wist de planning", () => {
    savePlan(samplePlan());
    savePlan(null);
    expect(window.localStorage.getItem(PLAN_KEY)).toBeNull();
    expect(loadPlan()).toBeNull();
  });

  it("negeert kapotte of onbekende gegevens", () => {
    window.localStorage.setItem(PLAN_KEY, "{niet geldig");
    expect(loadPlan()).toBeNull();
    window.localStorage.setItem(PLAN_KEY, JSON.stringify({ ...samplePlan(), version: 2 }));
    expect(loadPlan()).toBeNull();
    window.localStorage.setItem(PLAN_KEY, JSON.stringify({ ...samplePlan(), recipeId: "croissant" }));
    expect(loadPlan()).toBeNull();
    window.localStorage.setItem(PLAN_KEY, JSON.stringify({ ...samplePlan(), steps: [{ id: "x" }] }));
    expect(loadPlan()).toBeNull();
  });

  it("bewaart eigen stapduren per recept en filtert onbekende stappen", () => {
    saveOverrides({ sourdough: { bake: 50 } });
    expect(loadOverrides()).toEqual({ sourdough: { bake: 50 } });
    window.localStorage.setItem(OVERRIDES_KEY, JSON.stringify({ sourdough: { bake: -5, onbekend: 10, cool: 30 }, pizza: { bake: 5 } }));
    expect(loadOverrides()).toEqual({ sourdough: { cool: 30 } });
  });

  it("bewaart de calculatorinvoer en valt terug op de standaard", () => {
    expect(loadCalculator()).toEqual(DEFAULT_CALCULATOR);
    saveCalculator({ ...DEFAULT_CALCULATOR, mode: "bagels", bagelCount: 12 });
    expect(loadCalculator()).toMatchObject({ mode: "bagels", bagelCount: 12 });
    window.localStorage.setItem(CALCULATOR_KEY, JSON.stringify({ mode: "pizza", hydration: "veel" }));
    expect(loadCalculator()).toEqual(DEFAULT_CALCULATOR);
  });
});
