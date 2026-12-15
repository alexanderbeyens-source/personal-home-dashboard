// "Wat kan ik maken?" (phase 4, BR-REC-31…): which recipes you can make with what you have.
// Matching is on normalised ingredient names, with synonyms ("kippenborst" = "kipfilet") and one
// level of families ("kippendij" is close to "kipfilet": both are kip).

import type { Recipe, RecipeIngredient } from "../types";
import { ingredientKey, preferredKey, singularForms } from "./nutrition";

/** The same ingredient under another name. */
const SYNONYMS: Record<string, string> = {
  kippenborst: "kipfilet", kipborst: "kipfilet", kippenfilet: "kipfilet", "chicken breast": "kipfilet",
  knoflook: "look", knoflookteen: "look", lookteen: "look", "teentje look": "look",
  lenteui: "bosui", "lente ui": "bosui", "lente-ui": "bosui", sjalotje: "sjalot",
  krieltje: "kriel", krieltjes: "kriel", "gehakt half om half": "gehakt", "half om half gehakt": "gehakt",
  "geraspte kaas": "kaas", "gemalen kaas": "kaas", kookroom: "room", slagroom: "room", "verse room": "room",
  koriandergroen: "koriander", "verse koriander": "koriander", "platte peterselie": "peterselie",
  "olijfolie extra vierge": "olijfolie", "extra vierge olijfolie": "olijfolie", zonnebloemolie: "olie", arachideolie: "olie",
  witloof: "witloof", chicon: "witloof", courgettes: "courgette", aubergines: "aubergine",
  "gepelde tomaten": "tomaten uit blik", tomatenblokjes: "tomaten uit blik", "tomaten in blik": "tomaten uit blik",
  "rode peper": "chilipeper", "groene peper": "chilipeper", "rode chilipeper": "chilipeper",
  cherrytomaat: "kerstomaat", cherrytomaatjes: "kerstomaat", kerstomaatjes: "kerstomaat",
  // Flemish names are resolved by preferredKey (BELGIAN_NL in translate.ts): ajuin → ui, patat → aardappel.
};

/** Colours and other words that do not change what you need ("rode paprika" is a paprika). */
const LOOSE_WORDS = new Set(["rode", "groene", "gele", "oranje", "witte", "zwarte", "bruine", "verse", "gedroogde", "gemalen", "hele", "extra", "vierge"]);

/** Families: one level up, a "bijna"-match. */
const FAMILY_MEMBERS: Record<string, string[]> = {
  kip: ["kip", "kipfilet", "kippendij", "kippendijfilet", "kippenbout", "kippenvleugel", "kippenboutje", "kipreepjes", "kipblokjes", "kipgehakt", "hele kip"],
  rund: ["biefstuk", "steak", "entrecote", "ossenhaas", "rosbief", "stoofvlees", "runderstoofvlees", "rundvlees", "runderreepjes"],
  gehakt: ["gehakt", "rundergehakt", "varkensgehakt", "kipgehakt", "kalfsgehakt", "lamsgehakt"],
  varken: ["varkenshaas", "varkensfilet", "varkenskotelet", "spek", "spekblokjes", "spekreepjes", "pancetta", "bacon", "ham", "hamblokjes"],
  vis: ["zalm", "zalmfilet", "kabeljauw", "kabeljauwfilet", "witvis", "koolvis", "schelvis", "tilapia", "pangasius", "heek", "tonijn", "forel", "makreel"],
  garnalen: ["garnaal", "garnalen", "scampi", "grijze garnalen", "tijgergarnalen"],
  pasta: ["pasta", "spaghetti", "penne", "tagliatelle", "fusilli", "linguine", "macaroni", "farfalle", "rigatoni", "orzo", "lasagnevellen", "lasagne", "tortellini", "ravioli"],
  rijst: ["rijst", "basmatirijst", "jasmijnrijst", "risottorijst", "arborio", "zilvervliesrijst", "sushirijst", "volkorenrijst", "witte rijst"],
  noedels: ["noedels", "mie", "mienestjes", "rijstnoedels", "udon", "soba", "ramen noedels", "eiernoedels"],
  ui: ["ui", "sjalot", "bosui", "rode ui", "zilverui"],
  kaas: ["kaas", "parmezaan", "mozzarella", "cheddar", "gouda", "emmentaler", "gruyere", "pecorino", "feta", "geitenkaas", "jonge kaas", "belegen kaas"],
  room: ["room", "crème fraîche", "creme fraiche", "zure room", "mascarpone"],
  tomaat: ["tomaat", "kerstomaat", "trostomaat", "romatomaat", "tomaten uit blik", "passata", "tomatensaus"],
  aardappel: ["aardappel", "kriel", "vastkokende aardappel", "bloemige aardappel"],
  brood: ["brood", "toast", "volkorenbrood", "zuurdesembrood", "boterham", "ciabatta", "baguette", "stokbrood", "pistolet"],
  wrap: ["wrap", "tortilla", "tortillawrap", "pita", "naan"],
  kool: ["kool", "witte kool", "rode kool", "savooikool", "spitskool", "chinese kool", "boerenkool"],
  bonen: ["bonen", "kidneybonen", "witte bonen", "zwarte bonen", "bruine bonen", "borlottibonen", "cannellinibonen"],
  yoghurt: ["yoghurt", "griekse yoghurt", "skyr", "kwark", "platte kaas"],
  olie: ["olie", "olijfolie", "sesamolie", "kokosolie"],
};
const FAMILY_OF = new Map<string, string>();
for (const [family, members] of Object.entries(FAMILY_MEMBERS)) for (const member of members) if (!FAMILY_OF.has(member)) FAMILY_OF.set(member, family);

/** The name to match an ingredient by: Dutch, singular, without colours, synonyms resolved. */
export function canonical(name: string): string {
  const key = preferredKey(name) ?? ingredientKey(name);
  if (!key) return "";
  if (SYNONYMS[key]) return SYNONYMS[key];
  const kept = key.split(" ").filter((word) => !LOOSE_WORDS.has(word));
  const base = (kept.length ? kept : key.split(" ")).join(" ");
  if (SYNONYMS[base]) return SYNONYMS[base];
  // A plural of a name we know ("paprika's", "uien") becomes that name.
  const words = base.split(" ");
  for (const form of singularForms(words.at(-1)!)) {
    const singular = [...words.slice(0, -1), form].join(" ");
    if (SYNONYMS[singular]) return SYNONYMS[singular];
    if (FAMILY_OF.has(singular) || FAMILY_MEMBERS[singular]) return singular;
  }
  return base;
}

/** The family of a name ("basmatirijst" → "rijst"), or null. */
export function familyOf(key: string): string | null {
  if (FAMILY_OF.has(key)) return FAMILY_OF.get(key)!;
  if (FAMILY_MEMBERS[key]) return key;
  // "runderstoofvlees", "volkorenspaghetti": a known name at the end of a compound.
  for (const [member, family] of FAMILY_OF) if (member.length >= 4 && key.endsWith(member) && key !== member) return family;
  return null;
}

export const ingredientMatchKey = (ingredient: RecipeIngredient) => canonical(ingredient.ingredientKey ?? ingredient.naam.waarde);

/** Basic pantry: you always have this, so it does not count (as had or as missing). */
export const DEFAULT_PANTRY = ["zout", "peper", "olie", "olijfolie", "water", "bloem", "suiker"];

export type MatchState = "heb" | "bijna" | "mist" | "voorraad";

export interface PantryMatch {
  recipe: Recipe;
  ingredients: { ingredient: RecipeIngredient; key: string; state: MatchState }[];
  have: number;
  close: number;
  missing: number;
  /** Optional ingredients you miss: shown apart, they do not count. */
  optionalMissing: number;
  score: number;
}

/**
 * Recipes with at least `minimum` of your ingredients (a family match counts, at half the score),
 * most matches first, then the fewest missing.
 */
export function whatCanIMake(recipes: Recipe[], selected: string[], pantry: string[], minimum: number): PantryMatch[] {
  const have = new Set(selected.map(canonical).filter(Boolean));
  const families = new Set([...have].map((key) => familyOf(key) ?? key));
  const stock = new Set(pantry.map(canonical).filter(Boolean));
  const results: PantryMatch[] = [];
  for (const recipe of recipes) {
    const seen = new Set<string>();
    const ingredients: PantryMatch["ingredients"] = [];
    let close = 0;
    let haveCount = 0;
    let missing = 0;
    let optionalMissing = 0;
    for (const ingredient of recipe.ingredienten) {
      const key = ingredientMatchKey(ingredient);
      if (!key) continue;
      let state: MatchState;
      if (stock.has(key)) state = "voorraad";
      else if (have.has(key)) state = "heb";
      else if (families.has(familyOf(key) ?? "") || families.has(key)) state = "bijna";
      else state = "mist";
      ingredients.push({ ingredient, key, state });
      // The same ingredient twice ("ui" for the sauce and for the topping) counts once.
      if (seen.has(key)) continue;
      seen.add(key);
      if (state === "heb") haveCount += 1;
      else if (state === "bijna") close += 1;
      else if (state === "mist") {
        if (ingredient.optioneel) optionalMissing += 1;
        else missing += 1;
      }
    }
    if (haveCount + close < minimum) continue;
    results.push({ recipe, ingredients, have: haveCount, close, missing, optionalMissing, score: haveCount + close / 2 });
  }
  return results.sort((a, b) => b.score - a.score || a.missing - b.missing || a.recipe.titel.waarde.localeCompare(b.recipe.titel.waarde, "nl"));
}

/** Names to suggest while typing: what your recipes and library use, most used first. */
export function ingredientSuggestions(recipes: Recipe[], extra: Iterable<string> = []) {
  const counts = new Map<string, number>();
  for (const recipe of recipes) {
    for (const key of new Set(recipe.ingredienten.map(ingredientMatchKey))) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const name of extra) {
    const key = canonical(name);
    if (key && !counts.has(key)) counts.set(key, 0);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nl")).map(([key]) => key);
}
