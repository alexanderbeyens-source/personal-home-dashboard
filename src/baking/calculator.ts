// Deegcalculator met bakkerspercentages (hoofdstuk 3, BR-BAK-05 en BR-BAK-06).
// Percentages zijn getallen zoals 75 voor 75%.

export interface DoughInput {
  /** Totaal aan bloem, inclusief de bloem in de starter (BR-BAK-05). */
  flourTotal?: number;
  /** Of: totaal deeggewicht. Wordt gebruikt als flourTotal ontbreekt. */
  doughWeight?: number;
  hydration: number;
  salt: number;
  starter: number;
  starterHydration: number;
  /** Honing of moutstroop (bagels), standaard 0. */
  honey?: number;
}

export interface DoughResult {
  flour: number;
  water: number;
  salt: number;
  starter: number;
  honey: number;
  /** Totaal aan bloem en water, inclusief wat in de starter zit (niet afgerond). */
  totalFlour: number;
  totalWater: number;
  doughWeight: number;
}

export type DoughCalculation = { ok: true; result: DoughResult } | { ok: false; error: string };

/** BR-BAK-06: gewichten op 1 g, zout op 0,5 g. */
export const roundGrams = (value: number) => Math.round(value);
export const roundSalt = (value: number) => Math.round(value * 2) / 2;

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Bagels: aantal stuks × gewicht per stuk geeft het totale deeggewicht. */
export function bagelDoughWeight(count: number, weightEach: number) {
  if (!isNumber(count) || !isNumber(weightEach) || count <= 0 || weightEach <= 0) return null;
  return Math.round(count) * weightEach;
}

export function calculateDough(input: DoughInput): DoughCalculation {
  const honey = input.honey ?? 0;
  const percentages = [input.hydration, input.salt, input.starter, input.starterHydration, honey];
  if (!percentages.every((value) => isNumber(value) && value >= 0)) {
    return { ok: false, error: "Vul geldige percentages in (0 of meer)." };
  }

  const hydration = input.hydration / 100;
  const salt = input.salt / 100;
  const starter = input.starter / 100;
  const starterHydration = input.starterHydration / 100;
  const honeyRatio = honey / 100;

  let totalFlour: number;
  if (isNumber(input.flourTotal) && input.flourTotal > 0) {
    totalFlour = input.flourTotal;
  } else if (isNumber(input.doughWeight) && input.doughWeight > 0) {
    // Deeg = alle bloem + al het water + zout + honing; de starter zit al in bloem en water.
    totalFlour = input.doughWeight / (1 + hydration + salt + honeyRatio);
  } else {
    return { ok: false, error: "Vul de hoeveelheid bloem of het deeggewicht in." };
  }

  const starterWeight = totalFlour * starter;
  const starterFlour = starterWeight / (1 + starterHydration);
  const starterWater = starterWeight - starterFlour;
  const totalWater = totalFlour * hydration;
  const flour = totalFlour - starterFlour;
  const water = totalWater - starterWater;

  if (flour < 0 || water < 0) {
    return { ok: false, error: "Met dit starterpercentage zit er meer bloem of water in de starter dan in het hele deeg." };
  }

  return {
    ok: true,
    result: {
      flour: roundGrams(flour),
      water: roundGrams(water),
      salt: roundSalt(totalFlour * salt),
      starter: roundGrams(starterWeight),
      honey: roundGrams(totalFlour * honeyRatio),
      totalFlour,
      totalWater,
      doughWeight: totalFlour + totalWater + totalFlour * salt + totalFlour * honeyRatio,
    },
  };
}
