// Terugrekenen van een bakplanning vanaf het doelmoment (hoofdstuk 3, BR-BAK-01 t/m 04).
// Pure functies zonder React: tijden zijn epoch-milliseconden, duren hele minuten.

import type { ColdProofBounds, Recipe, RecipeId } from "./recipes";

export const MINUTE = 60_000;
export const REFERENCE_TEMPERATURE = 24;
export const MIN_TEMPERATURE = 16;
export const MAX_TEMPERATURE = 30;
export const DEFAULT_TEMPERATURE = 21;
/** Stapgrootte waarmee de koude rijs en alternatieve doelmomenten gezocht worden. */
export const SEARCH_STEP_MINUTES = 15;
/** Zo ver zoekt de planner naar een vroeger of later doelmoment zonder nachtelijke stap. */
const ALTERNATIVE_SEARCH_MINUTES = 3 * 24 * 60;

export interface PlannedStep {
  id: string;
  label: string;
  instruction: string;
  start: number;
  minutes: number;
  coldProof?: ColdProofBounds;
  doneAt: number | null;
}

export interface BakePlan {
  version: 1;
  recipeId: RecipeId;
  recipeName: string;
  targetLabel: string;
  target: number;
  temperature: number;
  steps: PlannedStep[];
  /** Standaardduur van de koude rijs in het recept, om te tonen welke koude rijs gekozen werd. */
  coldProofDefault: number | null;
  /** Stappen die tussen 23:00 en 07:00 beginnen en niet vermeden konden worden (BR-BAK-03). */
  nightSteps: string[];
  alternatives: { earlier: number | null; later: number | null } | null;
  createdAt: number;
}

export type PlanResult =
  | { status: "ok"; plan: BakePlan }
  | { status: "too-soon"; earliest: number; shortestMinutes: number }
  | { status: "invalid-temperature" }
  | { status: "invalid-target" };

export function isValidTemperature(temperature: number) {
  return Number.isFinite(temperature) && temperature >= MIN_TEMPERATURE && temperature <= MAX_TEMPERATURE;
}

/**
 * BR-BAK-01: per graad onder 24 °C duurt de stap 10% langer, per graad erboven 10% korter.
 * Lineair tegenover de basisduur, alleen tussen 16 en 30 °C.
 */
export function correctedDuration(baseMinutes: number, temperature: number) {
  if (!isValidTemperature(temperature)) {
    throw new RangeError(`Temperatuur moet tussen ${MIN_TEMPERATURE} en ${MAX_TEMPERATURE} °C liggen.`);
  }
  return Math.round(baseMinutes * (1 + (REFERENCE_TEMPERATURE - temperature) * 0.1));
}

/** Een stap is nachtelijk als ze begint tussen 23:00 en 07:00 (lokale tijd). */
export function isNight(timestamp: number) {
  const hour = new Date(timestamp).getHours();
  return hour >= 23 || hour < 7;
}

function stepDurations(recipe: Recipe, temperature: number) {
  return recipe.steps.map((step) => (step.temperatureCorrected ? correctedDuration(step.minutes, temperature) : step.minutes));
}

/** Rekent alle begintijden terug zodat de laatste stap precies op het doelmoment eindigt. */
function layoutBackwards(durations: number[], target: number) {
  const starts = new Array<number>(durations.length);
  let cursor = target;
  for (let index = durations.length - 1; index >= 0; index -= 1) {
    cursor -= durations[index] * MINUTE;
    starts[index] = cursor;
  }
  return starts;
}

function withColdProof(durations: number[], coldIndex: number, minutes: number) {
  if (coldIndex < 0) return durations;
  const next = durations.slice();
  next[coldIndex] = minutes;
  return next;
}

/** Kandidaten voor de koude rijs: eerst de standaardduur, daarna steeds verder ervan af, binnen de grenzen. */
function coldProofCandidates(defaultMinutes: number, bounds: ColdProofBounds) {
  const candidates = [defaultMinutes];
  const range = Math.max(defaultMinutes - bounds.minMinutes, bounds.maxMinutes - defaultMinutes);
  for (let offset = SEARCH_STEP_MINUTES; offset <= range; offset += SEARCH_STEP_MINUTES) {
    if (defaultMinutes - offset >= bounds.minMinutes) candidates.push(defaultMinutes - offset);
    if (defaultMinutes + offset <= bounds.maxMinutes) candidates.push(defaultMinutes + offset);
  }
  for (const edge of [bounds.minMinutes, bounds.maxMinutes]) {
    if (!candidates.includes(edge)) candidates.push(edge);
  }
  return candidates;
}

interface Layout {
  durations: number[];
  starts: number[];
  night: number[];
}

function evaluate(durations: number[], target: number): Layout {
  const starts = layoutBackwards(durations, target);
  const night = starts.flatMap((start, index) => (isNight(start) ? [index] : []));
  return { durations, starts, night };
}

/**
 * BR-BAK-02: kies de koude rijs (binnen haar grenzen) zo dicht mogelijk bij de standaard.
 * Geeft de eerste indeling zonder nachtelijke stap, of anders de beste haalbare (eerste stap niet in het verleden).
 */
function chooseLayout(base: number[], coldIndex: number, bounds: ColdProofBounds | undefined, target: number, now: number) {
  const candidates = coldIndex >= 0 && bounds ? coldProofCandidates(base[coldIndex], bounds) : [base[coldIndex] ?? 0];
  let fallback: Layout | null = null;
  for (const minutes of candidates) {
    const layout = evaluate(withColdProof(base, coldIndex, minutes), target);
    if (layout.starts[0] < now) continue;
    if (layout.night.length === 0) return { layout, nightFree: true };
    fallback ??= layout;
  }
  return fallback ? { layout: fallback, nightFree: false } : null;
}

function shortestMinutes(base: number[], coldIndex: number, bounds: ColdProofBounds | undefined) {
  return withColdProof(base, coldIndex, bounds ? bounds.minMinutes : base[coldIndex] ?? 0).reduce((sum, value) => sum + value, 0);
}

/** BR-BAK-03: dichtstbijzijnd vroeger of later doelmoment waarvoor wel een planning zonder nachtstap bestaat. */
function findAlternative(base: number[], coldIndex: number, bounds: ColdProofBounds | undefined, target: number, now: number, direction: -1 | 1) {
  for (let offset = SEARCH_STEP_MINUTES; offset <= ALTERNATIVE_SEARCH_MINUTES; offset += SEARCH_STEP_MINUTES) {
    const candidate = target + direction * offset * MINUTE;
    const result = chooseLayout(base, coldIndex, bounds, candidate, now);
    if (!result) {
      if (direction < 0) return null; // nog vroeger wordt alleen maar minder haalbaar
      continue;
    }
    if (result.nightFree) return candidate;
  }
  return null;
}

export function planBackwards(recipe: Recipe, target: number, temperature: number, now: number): PlanResult {
  if (!isValidTemperature(temperature)) return { status: "invalid-temperature" };
  if (!Number.isFinite(target)) return { status: "invalid-target" };

  const base = stepDurations(recipe, temperature);
  const coldIndex = recipe.steps.findIndex((step) => step.coldProof);
  const bounds = coldIndex >= 0 ? recipe.steps[coldIndex].coldProof : undefined;

  // BR-BAK-04: minder tijd dan de kortste planning (koude rijs op haar minimum) wordt geweigerd.
  const shortest = shortestMinutes(base, coldIndex, bounds);
  if (target - now < shortest * MINUTE) {
    return { status: "too-soon", earliest: Math.ceil((now + shortest * MINUTE) / MINUTE) * MINUTE, shortestMinutes: shortest };
  }

  const chosen = chooseLayout(base, coldIndex, bounds, target, now);
  if (!chosen) {
    return { status: "too-soon", earliest: Math.ceil((now + shortest * MINUTE) / MINUTE) * MINUTE, shortestMinutes: shortest };
  }
  const { layout, nightFree } = chosen;

  const steps: PlannedStep[] = recipe.steps.map((step, index) => ({
    id: step.id,
    label: step.label,
    instruction: step.instruction,
    start: layout.starts[index],
    minutes: layout.durations[index],
    ...(step.coldProof ? { coldProof: step.coldProof } : {}),
    doneAt: null,
  }));

  return {
    status: "ok",
    plan: {
      version: 1,
      recipeId: recipe.id,
      recipeName: recipe.name,
      targetLabel: recipe.targetLabel,
      target,
      temperature,
      steps,
      coldProofDefault: coldIndex >= 0 ? base[coldIndex] : null,
      nightSteps: nightFree ? [] : layout.night.map((index) => recipe.steps[index].id),
      alternatives: nightFree
        ? null
        : {
            earlier: findAlternative(base, coldIndex, bounds, target, now, -1),
            later: findAlternative(base, coldIndex, bounds, target, now, 1),
          },
      createdAt: now,
    },
  };
}

export function coldProofStep(plan: BakePlan) {
  return plan.steps.find((step) => step.coldProof) ?? null;
}

export function planEnd(plan: BakePlan) {
  const last = plan.steps[plan.steps.length - 1];
  return last ? last.start + last.minutes * MINUTE : plan.target;
}

/**
 * Een stap afvinken. Duurde ze langer dan gepland, dan schuiven de volgende stappen op.
 * De koude rijs vangt de vertraging op door korter te worden, tot haar minimum; wat dan nog
 * overblijft, schuift ook de stappen erna op (scenario "Stap loopt uit").
 */
export function completeStep(plan: BakePlan, index: number, completedAt: number): BakePlan {
  const step = plan.steps[index];
  if (!step || step.doneAt !== null) return plan;

  const scheduledEnd = step.start + step.minutes * MINUTE;
  const delayMinutes = Math.max(0, Math.round((completedAt - scheduledEnd) / MINUTE));
  let shift = delayMinutes;

  const steps = plan.steps.map((current, currentIndex) => {
    if (currentIndex < index) return current;
    if (currentIndex === index) {
      return { ...current, doneAt: completedAt, minutes: current.minutes + delayMinutes };
    }
    if (shift === 0) return current;
    const moved = { ...current, start: current.start + shift * MINUTE };
    if (current.coldProof && current.doneAt === null) {
      const absorb = Math.min(shift, Math.max(0, current.minutes - current.coldProof.minMinutes));
      moved.minutes = current.minutes - absorb;
      shift -= absorb;
    }
    return moved;
  });

  return {
    ...plan,
    steps,
    nightSteps: steps.filter((current) => current.doneAt === null && isNight(current.start)).map((current) => current.id),
  };
}

/** De eerstvolgende stap die nog niet afgevinkt is. */
export function currentStepIndex(plan: BakePlan) {
  return plan.steps.findIndex((step) => step.doneAt === null);
}
