// Macros from linked ingredients (phase 3, docs/recepten.md §7). Deterministic: every number is
// "food per 100 g × weight", and every weight says where it comes from:
// - weight in the recipe (g, kg): the origin of the amount itself;
// - volume (ml, el, tl …) × density: "omgerekend";
// - pieces ("1 ui") × weight per piece: "geschat" (a typical weight, or the one you entered).
// Ingredients without an amount ("peper", "naar smaak") do not count. What cannot be linked or
// weighed lowers the coverage (dekking), which is shown next to the numbers instead of
// silently showing too little.

import type { Betrouwbaarheid, Food, Herkomst, LibraryEntry, MacroKey, Macros, Recipe, RecipeIngredient, Veld } from "../types";

export const MACRO_KEYS: MacroKey[] = ["kcal", "eiwit", "koolhydraten", "vet"];

const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Words that describe preparation or size, not the ingredient: "2 fijngehakte rode uien" → "rode ui".
const NOISE = new Set([
  "gehakte", "fijngehakt", "fijngehakte", "fijngesneden", "gesneden", "geraspt", "geraspte", "gesnipperd", "gesnipperde",
  "vers", "verse", "biologisch", "biologische", "bio", "groot", "grote", "klein", "kleine", "middelgroot", "middelgrote",
  "gepeld", "gepelde", "geschild", "geschilde", "gekookt", "gekookte", "ongezouten", "zacht", "zachte", "koud", "koude", "lauw", "lauwe",
  "warm", "warme", "fijn", "fijne", "grof", "grove", "in", "blokjes", "ringen", "reepjes", "plakjes", "partjes", "stukjes", "of", "naar", "smaak", "eventueel",
  "chopped", "diced", "minced", "sliced", "fresh", "large", "small", "medium", "grated", "finely", "roughly", "peeled", "to", "taste",
]);

// English → Dutch for imported recipes ("olive oil" → "olijfolie"); the library and NEVO are Dutch.
const ENGLISH: Record<string, string> = {
  flour: "bloem", "all purpose flour": "bloem", "plain flour": "bloem", sugar: "suiker", "brown sugar": "bruine suiker", "powdered sugar": "poedersuiker",
  milk: "melk", butter: "boter", egg: "ei", eggs: "ei", "olive oil": "olijfolie", oil: "olie", "vegetable oil": "zonnebloemolie", salt: "zout",
  pepper: "peper", onion: "ui", onions: "ui", "red onion": "rode ui", garlic: "look", "garlic clove": "look", "garlic cloves": "look",
  "chicken breast": "kipfilet", chicken: "kip", "ground beef": "rundergehakt", beef: "rundvlees", rice: "rijst", pasta: "pasta", spaghetti: "spaghetti",
  tomato: "tomaat", tomatoes: "tomaat", potato: "aardappel", potatoes: "aardappel", carrot: "wortel", carrots: "wortel", lemon: "citroen", lime: "limoen",
  "heavy cream": "room", cream: "room", "sour cream": "zure room", cheese: "kaas", parmesan: "parmezaan", "greek yogurt": "griekse yoghurt", yogurt: "yoghurt",
  honey: "honing", oats: "havermout", "rolled oats": "havermout", banana: "banaan", avocado: "avocado", spinach: "spinazie", water: "water",
  "baking powder": "bakpoeder", "baking soda": "zuiveringszout", "soy sauce": "sojasaus", ginger: "gember", cucumber: "komkommer", "bell pepper": "paprika",
};

/** The normalised name an ingredient is linked by: "2 fijngehakte Rode uien" → "rode uien". */
export function ingredientKey(name: string) {
  const words = normalize(name)
    .replace(/\([^)]*\)/g, " ")
    // "paprika's" is the plural of "paprika".
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !NOISE.has(word) && !/^\d+$/.test(word));
  return words.join(" ").slice(0, 80);
}

/** "uien" → "ui", "tomaten" → "tomaat", "wortels" → "wortel", "eieren" → "ei". */
export function singularForms(word: string): string[] {
  if (word === "eieren") return ["ei"];
  const forms: string[] = [];
  if (/[^aeiou']s$/.test(word) && word.length > 3) forms.push(word.slice(0, -1));
  if (/'s$/.test(word)) forms.push(word.slice(0, -2));
  if (word.endsWith("en") && word.length >= 4) {
    const stem = word.slice(0, -2);
    if (/[^aeiou][aeiou][^aeiou]$/.test(stem)) forms.push(stem.replace(/([aeiou])([^aeiou])$/, "$1$1$2"));
    if (/([^aeiou])\1$/.test(stem)) forms.push(stem.slice(0, -1));
    forms.push(stem);
  }
  return forms;
}

/** Keys to try in the library, most specific first. */
export function keyCandidates(name: string): string[] {
  const key = ingredientKey(name);
  if (!key) return [];
  const words = key.split(" ");
  const last = words.at(-1)!;
  const candidates = [key, ...singularForms(last).map((form) => [...words.slice(0, -1), form].join(" "))];
  const english = ENGLISH[key] ?? ENGLISH[candidates.find((candidate) => ENGLISH[candidate]) ?? ""];
  if (english) candidates.push(english);
  return [...new Set(candidates)];
}

/** The Dutch library key for a name: the translation of an English name, else its own key. */
export function preferredKey(name: string): string | null {
  const candidates = keyCandidates(name);
  if (!candidates.length) return null;
  const key = ingredientKey(name);
  const english = ENGLISH[key] ?? ENGLISH[candidates.find((candidate) => ENGLISH[candidate]) ?? ""];
  return english ?? candidates.find((candidate) => PIECE_WEIGHTS[candidate] !== undefined || DENSITIES[candidate] !== undefined) ?? candidates[0];
}

// ---------- Weights ----------

/** Typical weight of one piece, in grams (estimates; you can enter your own per ingredient). */
export const PIECE_WEIGHTS: Record<string, number> = {
  ui: 150, "rode ui": 150, sjalot: 30, look: 5, knoflook: 5, ei: 55, tomaat: 120, kerstomaat: 15, paprika: 160, courgette: 250, aubergine: 300,
  wortel: 80, aardappel: 150, "zoete aardappel": 250, citroen: 100, limoen: 65, sinaasappel: 180, appel: 180, peer: 170, banaan: 120, avocado: 170,
  komkommer: 350, prei: 200, selder: 40, champignon: 20, kipfilet: 150, kippendij: 100, tortilla: 40, wrap: 60, pita: 70, "bouillonblokje": 10,
};

/** Grams per piece for a unit that is itself a piece of something. */
const UNIT_PIECES: Record<string, number> = { teentje: 5, blik: 400, pak: 500, zakje: 8, takje: 1, plak: 20, handvol: 30, stengel: 40, bos: 50 };

/** Density in g/ml (converted values). Liquids not listed count as water. */
export const DENSITIES: Record<string, number> = {
  water: 1, melk: 1.03, room: 1, "zure room": 1, yoghurt: 1.04, "griekse yoghurt": 1.05, bouillon: 1, olie: 0.92, olijfolie: 0.92, zonnebloemolie: 0.92,
  boter: 0.91, bloem: 0.53, suiker: 0.85, "bruine suiker": 0.8, poedersuiker: 0.56, honing: 1.42, siroop: 1.33, rijst: 0.85, havermout: 0.4,
  cacao: 0.5, bakpoeder: 0.9, zout: 1.2, sojasaus: 1.15, azijn: 1.01, wijn: 0.99, bier: 1.01, ketchup: 1.1, mayonaise: 0.91, pesto: 1, tomatenpuree: 1.1,
};

const VOLUME_ML: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000, el: 15, tl: 5, kl: 2.5, kopje: 150 };
const MASS_G: Record<string, number> = { g: 1, kg: 1000, mg: 0.001 };
const LIQUID = /(water|melk|room|sap|wijn|bouillon|fond|olie|azijn|bier|siroop|saus|drank|koffie|thee)$/;

export interface Weight {
  grams: number;
  herkomst: Herkomst;
  betrouwbaarheid?: Betrouwbaarheid;
  /** How the weight was found, for the screen: "2 el × 0,92 g/ml". */
  uitleg: string;
}

const amountOf = (ingredient: RecipeIngredient) => {
  const amount = ingredient.hoeveelheid?.waarde;
  if (typeof amount !== "number" || amount <= 0) return null;
  // "2–3 teentjes": the middle of the range.
  return ingredient.hoeveelheidTot && ingredient.hoeveelheidTot > amount ? (amount + ingredient.hoeveelheidTot) / 2 : amount;
};

const round = (value: number) => Math.round(value * 10) / 10;

/** A table value for the key, or for its last word: "rode paprika" weighs like a paprika. */
function tableValue(table: Record<string, number>, key: string | null) {
  if (!key) return undefined;
  if (table[key] !== undefined) return table[key];
  const words = key.split(" ");
  if (words.length < 2) return undefined;
  const last = words.at(-1)!;
  return [last, ...singularForms(last)].map((form) => table[form]).find((value) => value !== undefined);
}

/** The weight of an ingredient in grams, or null when it cannot be known. */
export function weightOf(ingredient: RecipeIngredient, key: string | null, entry: LibraryEntry | null): Weight | null {
  const amount = amountOf(ingredient);
  if (amount === null) return null;
  const unit = ingredient.eenheid?.waarde ?? null;
  const amountOrigin = ingredient.hoeveelheid!.herkomst;
  if (unit && MASS_G[unit] !== undefined) {
    return { grams: round(amount * MASS_G[unit]), herkomst: amountOrigin, uitleg: "gewicht uit het recept" };
  }
  if (unit && VOLUME_ML[unit] !== undefined) {
    const known = entry?.dichtheid ?? tableValue(DENSITIES, key);
    const density = known ?? (key && LIQUID.test(key) ? 1 : null);
    if (density === null) return null;
    return { grams: round(amount * VOLUME_ML[unit] * density), herkomst: "omgerekend", uitleg: `${unit === "ml" ? "volume" : unit} × ${String(density).replace(".", ",")} g/ml` };
  }
  if (unit === "snufje" || unit === "scheutje") return { grams: 0, herkomst: "geschat", betrouwbaarheid: "hoog", uitleg: "telt niet mee" };
  if (!unit || unit === "stuk") {
    if (entry?.stukgewicht) return { grams: round(amount * entry.stukgewicht), herkomst: "geschat", betrouwbaarheid: "hoog", uitleg: `${String(entry.stukgewicht).replace(".", ",")} g per stuk (jouw gewicht)` };
    const typical = tableValue(PIECE_WEIGHTS, key);
    if (typical) return { grams: round(amount * typical), herkomst: "geschat", betrouwbaarheid: "midden", uitleg: `± ${typical} g per stuk` };
    return null;
  }
  const perUnit = unit === "teentje" ? entry?.stukgewicht ?? UNIT_PIECES.teentje : UNIT_PIECES[unit];
  if (perUnit) return { grams: round(amount * perUnit), herkomst: "geschat", betrouwbaarheid: unit === "teentje" || unit === "blik" ? "midden" : "laag", uitleg: `± ${perUnit} g per ${unit}` };
  return null;
}

// ---------- Macros ----------

export type IngredientStatus =
  | { state: "zonder-hoeveelheid" }
  | { state: "niet-gekoppeld"; key: string; weight: Weight | null }
  | { state: "gewicht-onbekend"; key: string; entry: LibraryEntry }
  | { state: "gekoppeld"; key: string; entry: LibraryEntry; weight: Weight; automatisch: boolean };

export interface MacroResult {
  /** Per ingredient id. */
  status: Map<string, IngredientStatus>;
  totaal: Record<MacroKey, number> | null;
  /** Grams that count (linked and weighed). */
  gram: number;
  /** Share of the known weight that is linked (0–1); null when nothing can be weighed. */
  dekking: number | null;
  herkomst: Herkomst;
  betrouwbaarheid: Betrouwbaarheid | undefined;
}

/**
 * Looks an ingredient up: its stored link first, then the library by name, then a sure NEVO
 * proposal (linked automatically, labelled as such).
 */
export type Resolver = (ingredient: RecipeIngredient) => { key: string; entry: LibraryEntry | null; automatisch: boolean } | null;

export function libraryResolver(library: Map<string, LibraryEntry>, proposals: Map<string, LibraryEntry> = new Map()): Resolver {
  return (ingredient) => {
    const candidates = [...(ingredient.ingredientKey ? [ingredient.ingredientKey] : []), ...keyCandidates(ingredient.naam.waarde)];
    for (const key of candidates) {
      const entry = library.get(key);
      if (entry) return { key, entry, automatisch: false };
    }
    for (const key of candidates) {
      const entry = proposals.get(key);
      if (entry) return { key, entry, automatisch: true };
    }
    // Not linked: the name that the weight tables know, so a weight can still be shown.
    const known = candidates.find((key) => PIECE_WEIGHTS[key] !== undefined || DENSITIES[key] !== undefined);
    return candidates[0] ? { key: known ?? candidates[0], entry: null, automatisch: false } : null;
  };
}

export function computeMacros(ingredients: RecipeIngredient[], resolve: Resolver): MacroResult {
  const status = new Map<string, IngredientStatus>();
  const totaal: Record<MacroKey, number> = { kcal: 0, eiwit: 0, koolhydraten: 0, vet: 0 };
  let linkedGrams = 0;
  let unlinkedGrams = 0;
  let unknownWeights = 0;
  let worst: Betrouwbaarheid | undefined;
  let allConverted = true;
  const lower = (value: Betrouwbaarheid | undefined) => {
    const order: Betrouwbaarheid[] = ["hoog", "midden", "laag"];
    if (value && (!worst || order.indexOf(value) > order.indexOf(worst))) worst = value;
  };

  for (const ingredient of ingredients) {
    if (amountOf(ingredient) === null) {
      status.set(ingredient.id, { state: "zonder-hoeveelheid" });
      continue;
    }
    const found = resolve(ingredient);
    const key = found?.key ?? "";
    const entry = found?.entry ?? null;
    const weight = weightOf(ingredient, key || null, entry);
    if (!entry) {
      status.set(ingredient.id, { state: "niet-gekoppeld", key, weight });
      if (weight) unlinkedGrams += weight.grams;
      else unknownWeights += 1;
      continue;
    }
    if (!weight) {
      status.set(ingredient.id, { state: "gewicht-onbekend", key, entry });
      unknownWeights += 1;
      continue;
    }
    status.set(ingredient.id, { state: "gekoppeld", key, entry, weight, automatisch: found!.automatisch });
    if (weight.grams === 0) continue;
    linkedGrams += weight.grams;
    if (weight.herkomst === "geschat") {
      allConverted = false;
      lower(weight.betrouwbaarheid);
    }
    if (found!.automatisch) lower("hoog");
    for (const macro of MACRO_KEYS) {
      const per100 = entry.per100g[macro];
      if (per100 === null) {
        // A food without this value: the total for it is incomplete.
        allConverted = false;
        lower("laag");
        continue;
      }
      totaal[macro] += (per100 * weight.grams) / 100;
    }
  }

  const known = linkedGrams + unlinkedGrams;
  const dekking = known > 0 ? linkedGrams / known : null;
  if (dekking !== null && dekking < 0.8) lower("laag");
  else if (dekking !== null && dekking < 0.95) lower("midden");
  if (unknownWeights > 0) lower("midden");
  const exact = allConverted && dekking === 1 && unknownWeights === 0;
  return {
    status,
    totaal: linkedGrams > 0 ? totaal : null,
    gram: round(linkedGrams),
    dekking: dekking === null ? null : Math.round(dekking * 100) / 100,
    // Values from a table applied to a recipe stay estimates unless every weight is exact.
    herkomst: exact ? "omgerekend" : "geschat",
    betrouwbaarheid: exact ? undefined : worst ?? "hoog",
  };
}

const macroVeld = (value: number, macro: MacroKey, result: MacroResult): Veld<number> => {
  const waarde = macro === "kcal" ? Math.round(value) : Math.round(value * 10) / 10;
  return result.herkomst === "geschat" ? { waarde, herkomst: "geschat", betrouwbaarheid: result.betrouwbaarheid ?? "midden" } : { waarde, herkomst: "omgerekend" };
};

/** The macros to store with a recipe: per portion (when the portions are known) and per 100 g. */
export function recipeMacros(result: MacroResult, portions: number | null): Recipe["macros"] {
  if (!result.totaal) return { perPortie: null, per100g: null, dekking: result.dekking };
  const build = (divide: number) => Object.fromEntries(MACRO_KEYS.map((macro) => [macro, macroVeld(result.totaal![macro] / divide, macro, result)])) as Macros;
  return {
    perPortie: portions && portions > 0 ? build(portions) : null,
    // Per 100 g of the linked raw weight: weight lost while cooking is not counted.
    per100g: result.gram > 0 ? build(result.gram / 100) : null,
    dekking: result.dekking,
  };
}

/** Stores the link and the weight on each ingredient, so the recipe shows how its macros came about. */
export function withLinks(ingredients: RecipeIngredient[], result: MacroResult): RecipeIngredient[] {
  return ingredients.map((ingredient) => {
    const status = result.status.get(ingredient.id);
    if (!status || status.state !== "gekoppeld") return { ...ingredient, ingredientKey: status && "key" in status && status.key ? status.key : ingredient.ingredientKey, gramEquivalent: null };
    const { weight } = status;
    const gramEquivalent: Veld<number> = weight.herkomst === "geschat"
      ? { waarde: weight.grams, herkomst: "geschat", betrouwbaarheid: weight.betrouwbaarheid ?? "midden" }
      : { waarde: weight.grams, herkomst: weight.herkomst };
    return { ...ingredient, ingredientKey: status.key, gramEquivalent };
  });
}

/** A library entry from a chosen food. */
export function entryFromFood(key: string, food: Food, versie: string | null, stukgewicht: number | null = null): LibraryEntry {
  return {
    key,
    naam: key,
    bron: { type: food.bron, code: food.code, naam: food.merk ? `${food.naam} (${food.merk})` : food.naam, versie: food.bron === "nevo" ? versie : null },
    groep: food.groep ?? null,
    per100g: food.per100g,
    stukgewicht,
    dichtheid: null,
    gewijzigd: null,
  };
}

export function sourceName(entry: LibraryEntry) {
  if (entry.bron.type === "nevo") return `NEVO${entry.bron.versie ? ` (${entry.bron.versie})` : ""}`;
  if (entry.bron.type === "off") return "Open Food Facts";
  return "eigen waarden";
}
