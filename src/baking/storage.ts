// BR-BAK-07: de lopende bakplanning blijft in de browser bewaard, net als je eigen stapduren
// en de laatste invoer van de calculator. Alles wordt bij het laden gevalideerd: wat niet klopt,
// wordt genegeerd in plaats van de pagina te breken.

import { RECIPES, isRecipeId, type RecipeId, type StepOverrides } from "./recipes";
import type { BakePlan, PlannedStep } from "./schedule";

export const PLAN_KEY = "northstar.bake-plan";
export const OVERRIDES_KEY = "northstar.bake-recipes";
export const CALCULATOR_KEY = "northstar.bake-calculator";

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  const value = storage()?.getItem(key);
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Opslag vol of geblokkeerd: de planning werkt verder, ze wordt alleen niet bewaard.
  }
}

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function isPlannedStep(value: unknown): value is PlannedStep {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || typeof value.label !== "string" || typeof value.instruction !== "string") return false;
  if (!isFiniteNumber(value.start) || !isFiniteNumber(value.minutes) || value.minutes < 0) return false;
  if (value.doneAt !== null && !isFiniteNumber(value.doneAt)) return false;
  if (value.coldProof !== undefined) {
    if (!isRecord(value.coldProof) || !isFiniteNumber(value.coldProof.minMinutes) || !isFiniteNumber(value.coldProof.maxMinutes)) return false;
  }
  return true;
}

export function parsePlan(value: unknown): BakePlan | null {
  if (!isRecord(value) || value.version !== 1 || !isRecipeId(value.recipeId)) return null;
  if (!isFiniteNumber(value.target) || !isFiniteNumber(value.temperature) || !isFiniteNumber(value.createdAt)) return null;
  if (!Array.isArray(value.steps) || value.steps.length === 0 || !value.steps.every(isPlannedStep)) return null;
  if (!Array.isArray(value.nightSteps) || !value.nightSteps.every((id) => typeof id === "string")) return null;
  const alternatives = value.alternatives;
  if (alternatives !== null) {
    if (!isRecord(alternatives)) return null;
    if ((alternatives.earlier !== null && !isFiniteNumber(alternatives.earlier)) || (alternatives.later !== null && !isFiniteNumber(alternatives.later))) return null;
  }
  const recipe = RECIPES[value.recipeId];
  return {
    version: 1,
    recipeId: value.recipeId,
    recipeName: typeof value.recipeName === "string" ? value.recipeName : recipe.name,
    targetLabel: typeof value.targetLabel === "string" ? value.targetLabel : recipe.targetLabel,
    target: value.target,
    temperature: value.temperature,
    steps: value.steps as PlannedStep[],
    coldProofDefault: isFiniteNumber(value.coldProofDefault) ? value.coldProofDefault : null,
    nightSteps: value.nightSteps as string[],
    alternatives: alternatives as BakePlan["alternatives"],
    createdAt: value.createdAt,
  };
}

export function loadPlan(): BakePlan | null {
  return parsePlan(readJson(PLAN_KEY));
}

export function savePlan(plan: BakePlan | null) {
  if (plan === null) {
    try {
      storage()?.removeItem(PLAN_KEY);
    } catch {
      // negeren
    }
    return;
  }
  writeJson(PLAN_KEY, plan);
}

export type OverridesByRecipe = Partial<Record<RecipeId, StepOverrides>>;

export function loadOverrides(): OverridesByRecipe {
  const value = readJson(OVERRIDES_KEY);
  if (!isRecord(value)) return {};
  const result: OverridesByRecipe = {};
  for (const [recipeId, overrides] of Object.entries(value)) {
    if (!isRecipeId(recipeId) || !isRecord(overrides)) continue;
    const valid: StepOverrides = {};
    for (const step of RECIPES[recipeId].steps) {
      const minutes = overrides[step.id];
      if (isFiniteNumber(minutes) && minutes > 0) valid[step.id] = minutes;
    }
    result[recipeId] = valid;
  }
  return result;
}

export function saveOverrides(overrides: OverridesByRecipe) {
  writeJson(OVERRIDES_KEY, overrides);
}

export interface CalculatorState {
  mode: "flour" | "dough" | "bagels";
  flour: number;
  doughWeight: number;
  bagelCount: number;
  bagelWeight: number;
  hydration: number;
  salt: number;
  starter: number;
  starterHydration: number;
  honey: number;
}

export const DEFAULT_CALCULATOR: CalculatorState = {
  mode: "flour",
  flour: 1000,
  doughWeight: 1800,
  bagelCount: 8,
  bagelWeight: 110,
  ...RECIPES.sourdough.ratios,
};

export function loadCalculator(): CalculatorState {
  const value = readJson(CALCULATOR_KEY);
  if (!isRecord(value)) return DEFAULT_CALCULATOR;
  const result: CalculatorState = { ...DEFAULT_CALCULATOR };
  if (value.mode === "flour" || value.mode === "dough" || value.mode === "bagels") result.mode = value.mode;
  for (const key of ["flour", "doughWeight", "bagelCount", "bagelWeight", "hydration", "salt", "starter", "starterHydration", "honey"] as const) {
    const field = value[key];
    if (isFiniteNumber(field) && field >= 0) result[key] = field;
  }
  return result;
}

export function saveCalculator(state: CalculatorState) {
  writeJson(CALCULATOR_KEY, state);
}
