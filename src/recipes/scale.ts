// Portion scaling (BR-REC-03): quantities are multiplied live and rounded to something you can
// measure; per-portion macros stay the same and the totals scale with the number of portions.

import { LOCALE } from "../format";
import type { MacroKey, Recipe, RecipeIngredient } from "../types";

const MEASURED = new Set(["g", "ml", "mg", "cl", "dl"]);
const LARGE = new Set(["kg", "l"]);
const NICE_FRACTIONS: [number, string][] = [[0, ""], [0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];

const decimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

/** Rounds a scaled amount the way you would measure it: 333 g → 335 g, 1,5 ui → 1½ ui. */
export function formatAmount(value: number, unit: string | null) {
  if (unit && MEASURED.has(unit)) {
    if (value < 10) return decimal.format(Math.round(value * 10) / 10);
    if (value < 100) return decimal.format(Math.round(value));
    if (value < 1000) return decimal.format(Math.round(value / 5) * 5);
    return decimal.format(Math.round(value / 10) * 10);
  }
  if (unit && LARGE.has(unit)) return twoDecimals.format(Math.round(value * 100) / 100);
  // Pieces and spoons: a fraction where it is close, otherwise one decimal.
  const whole = Math.floor(value);
  const rest = value - whole;
  const nearest = NICE_FRACTIONS.reduce((best, entry) => (Math.abs(entry[0] - rest) < Math.abs(best[0] - rest) ? entry : best));
  if (Math.abs(nearest[0] - rest) <= 0.04) {
    const total = whole + (nearest[0] === 1 ? 1 : 0);
    if (!nearest[1]) return String(total);
    return `${whole > 0 ? whole : ""}${nearest[1]}`;
  }
  return decimal.format(Math.round(value * 10) / 10);
}

export const PLURALS: Record<string, string> = {
  teentje: "teentjes", blik: "blikken", snufje: "snufjes", scheutje: "scheutjes", takje: "takjes", plak: "plakken",
  zakje: "zakjes", stengel: "stengels", kopje: "kopjes", pak: "pakken", bos: "bossen", stuk: "stuks",
};

const SPOONS = new Set(["tl", "el", "kl"]);

/** The scaled quantity of an ingredient as text ("335 g", "2–3 teentjes"), or "" without quantity. */
export function formatQuantity(ingredient: RecipeIngredient, factor: number) {
  if (!ingredient.hoeveelheid) return "";
  const unit = ingredient.eenheid?.waarde ?? null;
  // Less than about ⅛ spoon is not something you measure: "0,1 tl kaneel" becomes "snufje".
  if (unit && SPOONS.has(unit) && (ingredient.hoeveelheidTot ?? ingredient.hoeveelheid.waarde) * factor < 0.1) return "snufje";
  const from = formatAmount(ingredient.hoeveelheid.waarde * factor, unit);
  const amount = ingredient.hoeveelheidTot !== null ? `${from}–${formatAmount(ingredient.hoeveelheidTot * factor, unit)}` : from;
  if (!unit) return amount;
  const largest = (ingredient.hoeveelheidTot ?? ingredient.hoeveelheid.waarde) * factor;
  return `${amount} ${largest > 1 && PLURALS[unit] ? PLURALS[unit] : unit}`;
}

/** Plural ingredient names and their singular, for "½ tomaat" instead of "½ tomaten". */
const SINGULAR: Record<string, string> = {
  tomaten: "tomaat", uien: "ui", ajuinen: "ajuin", pepers: "peper", chilipepers: "chilipeper", kruidnagels: "kruidnagel",
  sjalotten: "sjalot", sjalotjes: "sjalotje", eieren: "ei", wortels: "wortel", wortelen: "wortel", "paprika's": "paprika",
  citroenen: "citroen", limoenen: "limoen", "tortilla's": "tortilla", "wraps": "wrap", aardappelen: "aardappel", aardappels: "aardappel",
  courgettes: "courgette", aubergines: "aubergine", appels: "appel", appelen: "appel", bananen: "banaan", "avocado's": "avocado",
  champignons: "champignon", laurierblaadjes: "laurierblaadje", teentjes: "teentje", komkommers: "komkommer", preien: "prei",
  "mango's": "mango", peren: "peer", sinaasappels: "sinaasappel", kerstomaten: "kerstomaat", kerstomaatjes: "kerstomaatje",
  lenteuitjes: "lente-uitje", bosuitjes: "bosuitje", eidooiers: "eidooier", eiwitten: "eiwit", knoflookteentjes: "knoflookteentje",
};

/** The name to show next to a scaled amount: singular for one or less of a counted thing. */
export function scaledName(ingredient: RecipeIngredient, factor: number) {
  const name = ingredient.naam.waarde;
  if (!ingredient.hoeveelheid || ingredient.eenheid) return name;
  if ((ingredient.hoeveelheidTot ?? ingredient.hoeveelheid.waarde) * factor > 1) return name;
  return name.replace(/([\p{L}']+)(?=\s*$|\s*\()/u, (word) => {
    const single = SINGULAR[word.toLowerCase()];
    if (!single) return word;
    return word[0] === word[0].toUpperCase() ? single[0].toUpperCase() + single.slice(1) : single;
  });
}

export function basePortions(recipe: Pick<Recipe, "porties">) {
  return recipe.porties?.waarde ?? null;
}

/** The factor to go from the recipe's own number of portions to the chosen one. */
export function scaleFactor(recipe: Pick<Recipe, "porties">, portions: number) {
  const base = basePortions(recipe);
  return base && portions > 0 ? portions / base : 1;
}

/** Steps of the portion stepper: halves below 2, then whole portions. */
export function nextPortions(current: number, direction: 1 | -1) {
  if (direction > 0) return current < 2 ? Math.min(2, current + 0.5) : Math.min(100, Math.floor(current) + 1);
  if (current <= 2) return Math.max(0.5, current - 0.5);
  return Math.ceil(current) - 1;
}

/** Macro totals for the chosen number of portions (null where the value is unknown, never 0). */
export function macroTotals(recipe: Pick<Recipe, "macros">, portions: number): Record<MacroKey, number | null> | null {
  const perPortion = recipe.macros.perPortie;
  if (!perPortion) return null;
  const total = (key: MacroKey) => {
    const value = perPortion[key]?.waarde;
    return typeof value === "number" ? Math.round(value * portions * 10) / 10 : null;
  };
  return { kcal: total("kcal"), eiwit: total("eiwit"), koolhydraten: total("koolhydraten"), vet: total("vet") };
}

export function formatNumber(value: number) {
  return decimal.format(value);
}
