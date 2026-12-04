// Standaardrecepten van de bakplanner (docs/northstar-uitbreidingen.md, hoofdstuk 3).
// Duren in minuten. Kneden gebeurt met de hand: er is geen stap voor de broodmachine.

export type RecipeId = "sourdough" | "bagels";

export interface ColdProofBounds {
  minMinutes: number;
  maxMinutes: number;
}

export interface RecipeStep {
  id: string;
  label: string;
  minutes: number;
  instruction: string;
  /** BR-BAK-01: de duur hangt af van de keukentemperatuur (bulkrijs en starter voeden). */
  temperatureCorrected?: boolean;
  /** BR-BAK-02: alleen de koude rijs heeft een minimum en maximum en mag schuiven. */
  coldProof?: ColdProofBounds;
}

export interface DoughRatios {
  hydration: number;
  salt: number;
  starter: number;
  starterHydration: number;
  honey: number;
}

export interface Recipe {
  id: RecipeId;
  name: string;
  targetLabel: string;
  steps: RecipeStep[];
  ratios: DoughRatios;
}

const HOUR = 60;

export const RECIPES: Record<RecipeId, Recipe> = {
  sourdough: {
    id: "sourdough",
    name: "Zuurdesembrood",
    targetLabel: "Brood klaar",
    ratios: { hydration: 75, salt: 2, starter: 20, starterHydration: 100, honey: 0 },
    steps: [
      { id: "starter", label: "Starter voeden tot piek", minutes: 6 * HOUR, temperatureCorrected: true, instruction: "Voed de starter en laat hem verdubbelen tot hij op zijn piek staat." },
      { id: "mix", label: "Autolyse en mengen", minutes: 45, instruction: "Meng bloem en water, laat rusten en werk daarna starter en zout erdoor." },
      { id: "bulk", label: "Bulkrijs", minutes: 5 * HOUR, temperatureCorrected: true, instruction: "Laat het deeg rijzen en geef het de eerste uren om het halfuur een reeks stretch-and-folds." },
      { id: "shape", label: "Vormen", minutes: 20, instruction: "Voorvormen, kort laten ontspannen en strak opbollen in het rijsmandje." },
      { id: "cold", label: "Koude rijs (koelkast)", minutes: 12 * HOUR, coldProof: { minMinutes: 8 * HOUR, maxMinutes: 16 * HOUR }, instruction: "Afdekken en in de koelkast zetten." },
      { id: "preheat", label: "Oven voorverwarmen", minutes: 45, instruction: "Verwarm de oven met de gietijzeren pot erin voor op 250 °C." },
      { id: "bake", label: "Bakken", minutes: 45, instruction: "Insnijden en bakken: eerst met deksel, daarna zonder tot de korst goed bruin is." },
      { id: "cool", label: "Afkoelen", minutes: 1 * HOUR, instruction: "Laat het brood afkoelen op een rooster voor je het aansnijdt." },
    ],
  },
  bagels: {
    id: "bagels",
    name: "Zuurdesembagels",
    targetLabel: "Bagels klaar",
    ratios: { hydration: 58, salt: 2, starter: 20, starterHydration: 100, honey: 2 },
    steps: [
      { id: "starter", label: "Starter voeden tot piek", minutes: 6 * HOUR, temperatureCorrected: true, instruction: "Voed de starter en laat hem verdubbelen tot hij op zijn piek staat." },
      { id: "mix", label: "Mengen en stevig kneden", minutes: 15, instruction: "Meng alles en kneed met de hand tot een stevig, glad deeg." },
      { id: "bulk", label: "Bulkrijs", minutes: 4 * HOUR, temperatureCorrected: true, instruction: "Laat het deeg afgedekt rijzen." },
      { id: "shape", label: "Verdelen en vormen", minutes: 30, instruction: "Verdeel het deeg in gelijke stukken en vorm de bagels." },
      { id: "cold", label: "Koude rijs (koelkast)", minutes: 12 * HOUR, coldProof: { minMinutes: 8 * HOUR, maxMinutes: 18 * HOUR }, instruction: "Op een bakplaat met bakpapier, afgedekt in de koelkast." },
      { id: "preheat", label: "Oven voorverwarmen", minutes: 30, instruction: "Verwarm de oven voor op 230 °C en breng een pot water met moutstroop aan de kook." },
      { id: "boil", label: "Koken", minutes: 15, instruction: "Kook de bagels in porties, 1 minuut per kant." },
      { id: "bake", label: "Bakken", minutes: 20, instruction: "Bestrooi naar keuze en bak tot ze goudbruin zijn." },
      { id: "cool", label: "Afkoelen", minutes: 15, instruction: "Laat de bagels kort afkoelen op een rooster." },
    ],
  },
};

export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];

export function isRecipeId(value: unknown): value is RecipeId {
  return typeof value === "string" && Object.hasOwn(RECIPES, value);
}

/** Per stap een eigen duur in minuten, bewaard in de browser ("Mijn recepten", voorlopig lokaal). */
export type StepOverrides = Partial<Record<string, number>>;

export function applyOverrides(recipe: Recipe, overrides: StepOverrides = {}): Recipe {
  return {
    ...recipe,
    steps: recipe.steps.map((step) => {
      const value = overrides[step.id];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return step;
      const minutes = Math.round(value);
      if (step.coldProof) {
        return { ...step, minutes: Math.min(step.coldProof.maxMinutes, Math.max(step.coldProof.minMinutes, minutes)) };
      }
      return { ...step, minutes };
    }),
  };
}
