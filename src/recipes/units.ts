// Ingredient lines and steps as text → structured values, with deterministic conversion of
// imperial units to metric (BR-REC-02). A converted value is labelled "omgerekend" and keeps the
// literal original, so every number in a recipe can be checked against its source.
// Dutch kitchen units (el, tl, snufje, teentje …) stay as they are: they are already what you
// use in the kitchen, and the macro calculation (phase 3) converts them to grams.

import type { Herkomst, RecipeIngredient, RecipeStep, Veld } from "../types";
import { translateName } from "./translate";

type ImperialUnit = { unit: "ml" | "g"; factor: number };

/** Imperial and US volume/weight units, with their metric equivalent. 1 cup = 240 ml (US). */
const IMPERIAL: Record<string, ImperialUnit> = {
  cup: { unit: "ml", factor: 240 },
  cups: { unit: "ml", factor: 240 },
  c: { unit: "ml", factor: 240 },
  tablespoon: { unit: "ml", factor: 15 },
  tablespoons: { unit: "ml", factor: 15 },
  tbsp: { unit: "ml", factor: 15 },
  tbs: { unit: "ml", factor: 15 },
  tbl: { unit: "ml", factor: 15 },
  teaspoon: { unit: "ml", factor: 5 },
  teaspoons: { unit: "ml", factor: 5 },
  tsp: { unit: "ml", factor: 5 },
  "fl oz": { unit: "ml", factor: 29.57 },
  "fl. oz": { unit: "ml", factor: 29.57 },
  "fluid ounce": { unit: "ml", factor: 29.57 },
  "fluid ounces": { unit: "ml", factor: 29.57 },
  pint: { unit: "ml", factor: 473 },
  pints: { unit: "ml", factor: 473 },
  quart: { unit: "ml", factor: 946 },
  quarts: { unit: "ml", factor: 946 },
  oz: { unit: "g", factor: 28.35 },
  ounce: { unit: "g", factor: 28.35 },
  ounces: { unit: "g", factor: 28.35 },
  lb: { unit: "g", factor: 453.6 },
  lbs: { unit: "g", factor: 453.6 },
  pound: { unit: "g", factor: 453.6 },
  pounds: { unit: "g", factor: 453.6 },
  stick: { unit: "g", factor: 113 },
  sticks: { unit: "g", factor: 113 },
};

/** Metric and Dutch units, normalised to one spelling. */
const METRIC: Record<string, string> = {
  g: "g", gr: "g", gram: "g", grams: "g", gramm: "g",
  kg: "kg", kilo: "kg", kilogram: "kg",
  mg: "mg",
  ml: "ml", milliliter: "ml",
  cl: "cl", centiliter: "cl",
  dl: "dl", deciliter: "dl",
  l: "l", liter: "l", litre: "l", liters: "l",
  el: "el", eetlepel: "el", eetlepels: "el", eetl: "el",
  tl: "tl", theelepel: "tl", theelepels: "tl", thl: "tl",
  kl: "kl", koffielepel: "kl", koffielepels: "kl",
  snuf: "snufje", snufje: "snufje", snufjes: "snufje", snuifje: "snufje", pinch: "snufje",
  scheut: "scheutje", scheutje: "scheutje", scheutjes: "scheutje", dash: "scheutje",
  teen: "teentje", teentje: "teentje", teentjes: "teentje", tenen: "teentje", clove: "teentje", cloves: "teentje",
  stuk: "stuk", stuks: "stuk", st: "stuk",
  blik: "blik", blikken: "blik", blikje: "blik", can: "blik", cans: "blik",
  pak: "pak", pakje: "pak", pakjes: "pak", pack: "pak",
  zak: "zakje", zakje: "zakje", zakjes: "zakje",
  bos: "bos", bosje: "bos", bosjes: "bos", bunch: "bos",
  takje: "takje", takjes: "takje", sprig: "takje", sprigs: "takje",
  handvol: "handvol", handful: "handvol",
  plak: "plak", plakken: "plak", plakje: "plak", plakjes: "plak", slice: "plak", slices: "plak",
  kopje: "kopje", kopjes: "kopje",
  stengel: "stengel", stengels: "stengel",
};

// Liquids for which "oz" means fluid ounces.
/** Dry things measured in cups weigh about this much per cup: grams are clearer than ml of cheese. */
const GRAMS_PER_CUP: [RegExp, number][] = [
  [/parmesan|parmezaan|pecorino|grana/i, 100],
  [/cheese|kaas|cheddar|mozzarella|gruy[eè]re|feta/i, 110],
  [/brown sugar|bruine suiker|basterdsuiker/i, 220],
  [/powdered sugar|icing sugar|poedersuiker/i, 120],
  [/sugar|suiker/i, 200],
  [/flour|bloem|meel/i, 125],
  [/oats|havermout|havervlokken/i, 90],
  [/rice|rijst|quinoa|couscous/i, 185],
  [/chocolate chips|chocoladestukjes|chocolade/i, 170],
  [/cocoa|cacao/i, 85],
  [/breadcrumbs|paneermeel/i, 110],
  [/coconut|kokos/i, 85],
  [/nuts|noten|walnut|walnoten|almond|amandel|pecan|cashew|pinda|peanut/i, 140],
  [/raisins|rozijnen/i, 150],
  [/spinach|spinazie|lettuce|sla|rucola|arugula|basil|basilicum|parsley|peterselie|cilantro|koriander/i, 30],
  [/butter|boter/i, 225],
];

/** Grams for an amount of cups of a dry ingredient, or null for liquids and unknown things. */
export function cupsToGrams(cups: number, name: string): number | null {
  if (LIQUID.test(name)) return null;
  const match = GRAMS_PER_CUP.find(([pattern]) => pattern.test(name));
  return match ? cups * match[1] : null;
}

const LIQUID = /\b(water|melk|milk|room|cream|sap|juice|wijn|wine|bouillon|broth|stock|olie|oil|azijn|vinegar|bier|beer|siroop|syrup)\b/i;

const FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
// "1 ½" (with a space) too: recipes often write it that way.
const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\s+[½¼¾⅓⅔⅛]|\d*[½¼¾⅓⅔⅛]|\d+(?:[.,]\d+)?)`;
const QUANTITY = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|tot|to)\s*(${NUMBER}))?`, "i");
const UNIT_KEYS = [...Object.keys(IMPERIAL), ...Object.keys(METRIC)].sort((a, b) => b.length - a.length);
const UNIT = new RegExp(String.raw`^(${UNIT_KEYS.map((key) => key.replace(/[.]/g, "\\.")).join("|")})\.?(?=\s|$|[,(])`, "i");

/** "1 1/2" → 1.5, "1 ½" → 1.5, "½" → 0.5, "2,5" → 2.5. */
export function parseNumber(value: string): number | null {
  const text = value.trim();
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(text);
  if (mixed) return Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : null;
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : null;
  const unicode = /^(\d*)\s*([½¼¾⅓⅔⅛])$/.exec(text);
  if (unicode) return Number(unicode[1] || 0) + FRACTIONS[unicode[2]];
  const decimal = Number(text.replace(",", "."));
  return Number.isFinite(decimal) ? decimal : null;
}

/** Rounds a converted metric amount to what a kitchen scale or jug can measure. */
export function roundMetric(value: number) {
  if (value < 10) return Math.round(value * 2) / 2;
  if (value < 100) return Math.round(value);
  if (value < 1000) return Math.round(value / 5) * 5;
  return Math.round(value / 10) * 10;
}

/** °F → °C, rounded to 5 °C as oven dials are. */
export function fahrenheitToCelsius(fahrenheit: number) {
  return Math.round(((fahrenheit - 32) * 5) / 9 / 5) * 5;
}

const veld = <T,>(waarde: T, herkomst: Herkomst, origineel?: string): Veld<T> => (origineel ? { waarde, herkomst, origineel } : { waarde, herkomst });

export const cleanLine = (line: string) => line
  .replace(/^\s*(?:[-–•*▢☐✓✔·]|\d+[.)](?=\s))\s*/u, "")
  .replace(/\s+/g, " ")
  .trim();

/**
 * The name of an imported ingredient in Dutch: "chopped onion" becomes "ui", labelled "vertaald"
 * with the original next to it. Typed names stay as you typed them.
 */
function nameField(naam: string, herkomst: Herkomst): Veld<string> {
  const dutch = herkomst === "bron" ? translateName(naam) : null;
  return dutch ? { waarde: dutch, herkomst: "vertaald", origineel: naam } : veld(naam, herkomst);
}

export type ParsedLine = { kind: "groep"; groep: string } | { kind: "ingredient"; ingredient: RecipeIngredient };

/**
 * Parses one ingredient line. "Voor de saus:" becomes a group heading. herkomst is the origin
 * of what is read literally: "handmatig" for typed lines, "bron" for imported ones.
 */
export function parseIngredientLine(line: string, id: string, herkomst: Herkomst = "handmatig"): ParsedLine | null {
  const text = cleanLine(line);
  if (!text) return null;
  if (/:$/.test(text) && !QUANTITY.test(text)) return { kind: "groep", groep: text.slice(0, -1).trim().slice(0, 80) };

  let rest = text;
  let optioneel = false;
  rest = rest.replace(/\s*[(,]?\s*\b(optioneel|optional|facultatief)\b\s*\)?\s*/i, () => {
    optioneel = true;
    return " ";
  }).trim();

  let amount: number | null = null;
  let amountTo: number | null = null;
  let amountText = "";
  const quantity = QUANTITY.exec(rest);
  if (quantity) {
    amount = parseNumber(quantity[1]);
    amountTo = quantity[2] ? parseNumber(quantity[2]) : null;
    amountText = quantity[0].trim();
    rest = rest.slice(quantity[0].length).trim();
  }

  let unitText = "";
  const unit = amount !== null ? UNIT.exec(rest) : null;
  if (unit) {
    unitText = unit[1];
    rest = rest.slice(unit[0].length).trim();
  }
  // "2 sticks of butter", "1 cup van de melk"
  rest = rest.replace(/^(of|van|de|het)\s+/i, "").trim();
  const naam = rest || text;

  const ingredient: RecipeIngredient = {
    id,
    tekstOrigineel: text.slice(0, 300),
    naam: nameField(naam.slice(0, 150), herkomst),
    ingredientKey: null,
    hoeveelheid: null,
    hoeveelheidTot: null,
    eenheid: null,
    gramEquivalent: null,
    groep: null,
    optioneel,
  };
  if (amount === null || amount <= 0) return { kind: "ingredient", ingredient };

  const key = unitText.toLowerCase().replace(/\s+/g, " ");
  let imperial = IMPERIAL[key];
  if (imperial && (key === "oz" || key === "ounce" || key === "ounces") && LIQUID.test(naam)) imperial = IMPERIAL["fl oz"];
  const cupGrams = (key === "cup" || key === "cups") ? cupsToGrams(amount, naam) : null;
  if (cupGrams !== null) {
    // A dry ingredient in cups: an estimated weight (a cup of cheese is not 240 ml worth of anything).
    const origineel = `${amountText} ${unitText}`.trim();
    const toGrams = cupsToGrams(1, naam)!;
    ingredient.hoeveelheid = { waarde: roundMetric(cupGrams), herkomst: "geschat", betrouwbaarheid: "midden", origineel };
    ingredient.hoeveelheidTot = amountTo && amountTo > amount ? roundMetric(amountTo * toGrams) : null;
    ingredient.eenheid = veld("g", "omgerekend", unitText);
  } else if (imperial) {
    const origineel = `${amountText} ${unitText}`.trim();
    ingredient.hoeveelheid = veld(roundMetric(amount * imperial.factor), "omgerekend", origineel);
    ingredient.hoeveelheidTot = amountTo && amountTo > amount ? roundMetric(amountTo * imperial.factor) : null;
    ingredient.eenheid = veld(imperial.unit, "omgerekend", unitText);
  } else {
    ingredient.hoeveelheid = veld(amount, herkomst);
    ingredient.hoeveelheidTot = amountTo && amountTo > amount ? amountTo : null;
    if (key) ingredient.eenheid = veld(METRIC[key] ?? key, herkomst);
  }
  return { kind: "ingredient", ingredient };
}

/** Parses the ingredient text area: one ingredient per line, "Voor de saus:" starts a group. */
export function parseIngredients(text: string, newId: () => string, herkomst: Herkomst = "handmatig", keep: RecipeIngredient[] = []): RecipeIngredient[] {
  // Unchanged lines keep their stored values (and origin), so editing one line never relabels the rest.
  const existing = new Map(keep.map((ingredient) => [`${ingredient.groep ?? ""}\n${ingredient.tekstOrigineel}`, ingredient]));
  // A line where only the amount changed keeps its (translated) name and link: "1 cup spinach" →
  // "2 cups spinach" stays "spinazie".
  const rawName = (ingredient: RecipeIngredient) => (ingredient.naam.herkomst === "vertaald" && ingredient.naam.origineel ? ingredient.naam.origineel : ingredient.naam.waarde).trim().toLowerCase();
  const exactLines = new Set(text.split(/\r?\n/).map(cleanLine));
  const byName = new Map<string, RecipeIngredient>();
  for (const ingredient of keep) if (!exactLines.has(ingredient.tekstOrigineel) && !byName.has(rawName(ingredient))) byName.set(rawName(ingredient), ingredient);
  const result: RecipeIngredient[] = [];
  let groep: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const parsed = parseIngredientLine(line, "", herkomst);
    if (!parsed) continue;
    if (parsed.kind === "groep") {
      groep = parsed.groep;
      continue;
    }
    const previous = existing.get(`${groep ?? ""}\n${parsed.ingredient.tekstOrigineel}`);
    if (previous) {
      existing.delete(`${groep ?? ""}\n${parsed.ingredient.tekstOrigineel}`);
      result.push(previous);
    } else {
      const fresh = { ...parsed.ingredient, id: newId(), groep };
      const same = byName.get(rawName(fresh));
      if (same) {
        byName.delete(rawName(fresh));
        result.push({ ...fresh, naam: same.naam, ingredientKey: same.ingredientKey });
      } else result.push(fresh);
    }
    if (result.length >= 100) break;
  }
  return result;
}

/** The text area content for a list of ingredients (inverse of parseIngredients). */
export function ingredientsToText(ingredients: RecipeIngredient[]) {
  const lines: string[] = [];
  let groep: string | null = null;
  for (const ingredient of ingredients) {
    if (ingredient.groep !== groep) {
      if (ingredient.groep) lines.push(`${ingredient.groep}:`);
      groep = ingredient.groep;
    }
    lines.push(ingredient.tekstOrigineel);
  }
  return lines.join("\n");
}

const TEMPERATURE_F = /(\d{2,3})\s*(?:°\s*F\b|℉|degrees?\s*F(?:ahrenheit)?\b|°?\s*Fahrenheit\b)/gi;

/** Replaces every °F temperature in a text by °C (rounded to 5). */
export function convertTemperatures(text: string): { tekst: string; omgerekend: boolean } {
  let omgerekend = false;
  const tekst = text.replace(TEMPERATURE_F, (_, value: string) => {
    omgerekend = true;
    return `${fahrenheitToCelsius(Number(value))} °C`;
  });
  return { tekst, omgerekend };
}

const STEP_PREFIX = /^\s*(?:(?:stap|step)\s*\d+\s*[:.)-]?|\d+\s*[.)]|[-–•*])\s*/i;

/** Parses the steps text area: one step per line (numbering is removed); °F becomes °C. */
export function parseSteps(text: string, herkomst: Herkomst = "handmatig", keep: RecipeStep[] = []): RecipeStep[] {
  const existing = new Map(keep.map((step) => [step.tekst.waarde, step]));
  const steps: RecipeStep[] = [];
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(STEP_PREFIX, "").trim();
    if (!clean) continue;
    const previous = existing.get(clean);
    if (previous) {
      steps.push(previous);
    } else {
      const converted = convertTemperatures(clean);
      steps.push({ tekst: converted.omgerekend ? veld(converted.tekst, "omgerekend", clean) : veld(clean, herkomst) });
    }
    if (steps.length >= 60) break;
  }
  return steps;
}

/** The text area content for a list of steps (inverse of parseSteps). */
export function stepsToText(steps: RecipeStep[]) {
  return steps.map((step) => step.tekst.waarde).join("\n");
}
