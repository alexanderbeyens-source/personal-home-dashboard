// "Gezonder maken" (v2, fase 2; docs/recepten.md §16). Pure logic: the recipe with the swaps
// that are on, the comparison per portion and the effect per swap. The AI only proposes swaps
// (server/healthier.js); every number here is computed by the app with the ingredient library.

import type { Betrouwbaarheid, Herkomst, MacroKey, Recipe, RecipeIngredient } from "../types";
import { MACRO_KEYS, computeMacros, recipeMacros, withLinks, type MacroResult, type Resolver } from "./nutrition";
import { RECIPES_URL } from "./recipes";
import { parseIngredientLine } from "./units";

export type Goal = "kcal" | "eiwit" | "groente" | "suiker" | "bewerkt";
export const GOAL_LABELS: Record<Goal, string> = { kcal: "minder kcal", eiwit: "meer eiwit", groente: "meer groente", suiker: "minder suiker", bewerkt: "minder bewerkt" };

export interface Swap {
  /** "r1"… */
  id: string;
  /** The ingredient that is replaced; null for an addition. */
  origineelId: string | null;
  nieuw: string;
  uitleg: string;
  doelen: Goal[];
  aan: boolean;
}

export interface Variant {
  id: string;
  receptId: string;
  gemaakt: string;
  model: string | null;
  /** Fingerprint of the ingredient lines when the proposal was made. */
  basis: string;
  ruilingen: Swap[];
  kleinerePortie: { factor: number; uitleg: string; aan: boolean } | null;
  /** Proposals dropped because they were a forbidden swap. */
  weggelaten: number;
}

export interface VariantsData {
  varianten: Variant[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type VariantOperation =
  | { type: "toggle"; variantId: string; ruilingId: string; aan: boolean }
  | { type: "delete"; receptId: string };

export interface ForbiddenRule {
  id: string;
  van: string[];
  naar: string[];
  tekst: string | null;
}

export const VARIANTS_URL = `${RECIPES_URL}/varianten`;
export const VARIANTS_CACHE_KEY = "northstar.recepten-varianten";
export const VARIANTS_PENDING_KEY = "northstar.recepten-varianten-pending";
export const HEALTHIER_TAG = "gezondere variant";

/** The same defaults as the server (server/healthier.js), shown until you change them. */
export const DEFAULT_THRESHOLD = 750;
export const DEFAULT_RULES: ForbiddenRule[] = [{
  id: "pasta",
  van: ["pasta", "spaghetti", "penne", "tagliatelle", "tagliatelli", "fusilli", "linguine", "macaroni", "farfalle", "rigatoni", "lasagne", "lasagnevellen", "noedels", "mie"],
  naar: ["courgette", "courgetti", "zucchini", "zoodles", "groentepasta", "groentespaghetti", "groentenoedels", "spaghettipompoen", "pompoenspaghetti", "wortelspaghetti", "shirataki", "konjac"],
  tekst: "Vervang nooit pasta door courgette of groentepasta.",
}];

/** Same fingerprint as server/healthier.js ingredientsHash (FNV-1a over id and line). */
export function ingredientsHash(ingredients: Pick<RecipeIngredient, "id" | "tekstOrigineel">[]) {
  const source = ingredients.map((ingredient) => `${ingredient.id}|${ingredient.tekstOrigineel}`).join("\n");
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** "Het recept is gewijzigd sinds dit voorstel" (BR-REC-84). */
export const staleVariant = (recipe: Recipe, variant: Variant) => ingredientsHash(recipe.ingredienten) !== variant.basis;

/** The ingredient that a swap brings in, read like a typed line, labelled as estimated. */
export function swapIngredient(swap: Swap, groep: string | null = null): RecipeIngredient {
  const parsed = parseIngredientLine(swap.nieuw, `v-${swap.id}`, "geschat");
  const ingredient: RecipeIngredient = parsed?.kind === "ingredient" ? parsed.ingredient : {
    id: `v-${swap.id}`, tekstOrigineel: swap.nieuw, naam: { waarde: swap.nieuw, herkomst: "geschat" }, ingredientKey: null,
    hoeveelheid: null, hoeveelheidTot: null, eenheid: null, gramEquivalent: null, groep: null, optioneel: false,
  };
  return { ...ingredient, groep };
}

const scaleIngredient = (ingredient: RecipeIngredient, factor: number): RecipeIngredient => (ingredient.hoeveelheid ? {
  ...ingredient,
  hoeveelheid: { ...ingredient.hoeveelheid, waarde: Math.round(ingredient.hoeveelheid.waarde * factor * 100) / 100, herkomst: "omgerekend" },
  hoeveelheidTot: ingredient.hoeveelheidTot === null ? null : Math.round(ingredient.hoeveelheidTot * factor * 100) / 100,
  gramEquivalent: null,
} : ingredient);

export interface VariantChoice {
  /** Swap ids that are on; by default the stored ones. */
  aan?: Set<string>;
  portie?: boolean;
}

const activeSwaps = (variant: Variant, choice: VariantChoice = {}) => new Set(choice.aan ?? variant.ruilingen.filter((swap) => swap.aan).map((swap) => swap.id));
const portionOn = (variant: Variant, choice: VariantChoice = {}) => Boolean(variant.kleinerePortie && (choice.portie ?? variant.kleinerePortie.aan));

/**
 * The ingredients of the healthier version: a swap replaces its ingredient in place, an addition
 * comes last, a smaller portion scales every amount (the number of portions stays the same).
 */
export function variantIngredients(recipe: Recipe, variant: Variant, choice: VariantChoice = {}): RecipeIngredient[] {
  const on = activeSwaps(variant, choice);
  const swaps = variant.ruilingen.filter((swap) => on.has(swap.id));
  const replaced = new Map(swaps.filter((swap) => swap.origineelId !== null).map((swap) => [swap.origineelId!, swap]));
  const list = recipe.ingredienten.map((ingredient) => {
    const swap = replaced.get(ingredient.id);
    return swap ? swapIngredient(swap, ingredient.groep) : ingredient;
  });
  // A swap for an ingredient that is gone (the recipe changed) is simply not applied.
  for (const swap of swaps) if (swap.origineelId === null) list.push(swapIngredient(swap));
  const factor = portionOn(variant, choice) ? variant.kleinerePortie!.factor : 1;
  return factor === 1 ? list : list.map((ingredient) => scaleIngredient(ingredient, factor));
}

export type MacroValues = Record<MacroKey, number | null>;

export interface Comparison {
  /** Per portion when the portions are known, else for the whole recipe. */
  perPortie: boolean;
  origineel: MacroValues | null;
  aangepast: MacroValues | null;
  herkomst: Herkomst;
  betrouwbaarheid: Betrouwbaarheid | undefined;
  /** A new or replaced ingredient has no value: the totals are incomplete (BR-REC-61). */
  onvolledig: boolean;
  /** Per swap id (and "portie"): with minus without; null = effect unknown. */
  effecten: Map<string, MacroValues | null>;
  /** Names of new ingredients without a link, to ask NEVO for a proposal. */
  nieuweNamen: string[];
}

function values(result: MacroResult, divide: number): MacroValues | null {
  if (!result.totaal) return null;
  return Object.fromEntries(MACRO_KEYS.map((macro) => [macro, result.zonderWaarde.includes(macro) ? null : result.totaal![macro] / divide])) as MacroValues;
}

const linked = (result: MacroResult, id: string) => {
  const status = result.status.get(id);
  return status?.state === "gekoppeld" || status?.state === "zonder-hoeveelheid";
};

function difference(a: MacroValues | null, b: MacroValues | null): MacroValues | null {
  if (!a || !b) return null;
  return Object.fromEntries(MACRO_KEYS.map((macro) => [macro, a[macro] === null || b[macro] === null ? null : a[macro]! - b[macro]!])) as MacroValues;
}

const ORDER: Betrouwbaarheid[] = ["hoog", "midden", "laag"];

/** The comparison table and the effect of each swap, all computed by the app (BR-REC-82). */
export function compareMacros(recipe: Recipe, variant: Variant, resolve: Resolver, choice: VariantChoice = {}): Comparison {
  const portions = recipe.porties?.waarde && recipe.porties.waarde > 0 ? recipe.porties.waarde : null;
  const divide = portions ?? 1;
  const original = computeMacros(recipe.ingredienten, resolve);
  const ingredients = variantIngredients(recipe, variant, choice);
  const changed = computeMacros(ingredients, resolve);
  const on = activeSwaps(variant, choice);
  const effecten = new Map<string, MacroValues | null>();
  const nieuweNamen = new Set<string>();
  let onvolledig = false;

  for (const swap of variant.ruilingen) {
    const newIngredient = swapIngredient(swap);
    const alone = computeMacros([newIngredient], resolve);
    const newKnown = linked(alone, newIngredient.id);
    if (!newKnown && newIngredient.hoeveelheid) nieuweNamen.add(newIngredient.naam.waarde);
    const oldKnown = swap.origineelId === null || linked(original, swap.origineelId);
    if (on.has(swap.id) && (!newKnown || !oldKnown)) onvolledig = true;
    if (!newKnown || !oldKnown) {
      effecten.set(swap.id, null);
      continue;
    }
    const withSet = new Set(on);
    withSet.add(swap.id);
    const withoutSet = new Set(on);
    withoutSet.delete(swap.id);
    const withResult = computeMacros(variantIngredients(recipe, variant, { ...choice, aan: withSet }), resolve);
    const withoutResult = computeMacros(variantIngredients(recipe, variant, { ...choice, aan: withoutSet }), resolve);
    effecten.set(swap.id, difference(values(withResult, divide), values(withoutResult, divide)));
  }
  if (variant.kleinerePortie) {
    const withPortion = computeMacros(variantIngredients(recipe, variant, { ...choice, portie: true }), resolve);
    const withoutPortion = computeMacros(variantIngredients(recipe, variant, { ...choice, portie: false }), resolve);
    effecten.set("portie", difference(values(withPortion, divide), values(withoutPortion, divide)));
  }

  const worst = [original.betrouwbaarheid, changed.betrouwbaarheid].filter(Boolean).sort((a, b) => ORDER.indexOf(b!) - ORDER.indexOf(a!))[0];
  return {
    perPortie: portions !== null,
    origineel: values(original, divide),
    aangepast: values(changed, divide),
    // A comparison built from table values applied to swapped amounts is always an estimate.
    herkomst: "geschat",
    betrouwbaarheid: worst ?? "midden",
    onvolledig,
    effecten,
    nieuweNamen: [...nieuweNamen],
  };
}

/** The healthier version as a recipe (same id) for the shopping list (BR-REC-86). */
export function variantRecipe(recipe: Recipe, variant: Variant): Recipe {
  return { ...recipe, ingredienten: variantIngredients(recipe, variant) };
}

/**
 * "Opslaan als eigen recept" (BR-REC-87): a new, ordinary recipe with the swaps that are on, the
 * tag "gezondere variant" and a link to the original in the notes. Not eaten yet, no score; the
 * macros are computed again. The original stays as it is.
 */
export function ownRecipeFrom(recipe: Recipe, variant: Variant, resolve: Resolver, id: string, nowIso: string): Recipe {
  const ingredients = variantIngredients(recipe, variant);
  const result = computeMacros(ingredients, resolve);
  const note = `Gezondere variant van ${recipe.titel.waarde}: /recepten/${recipe.id}`;
  return {
    ...recipe,
    id,
    titel: { waarde: `${recipe.titel.waarde} (gezonder)`.slice(0, 200), herkomst: "handmatig" },
    bron: { type: "eigen", url: null, auteur: null, geimporteerdOp: null },
    foto: null,
    ingredienten: withLinks(ingredients, result),
    macros: recipeMacros(result, recipe.porties?.waarde ?? null),
    tags: [...recipe.tags.filter((tag) => tag.naam !== HEALTHIER_TAG), { naam: HEALTHIER_TAG, categorie: "eigen" as const, herkomst: "handmatig" as const }].slice(0, 30),
    notities: (recipe.notities ? `${note}\n\n${recipe.notities}` : note).slice(0, 4000),
    gegeten: false,
    gemaakt: { laatst: null, aantal: 0 },
    score: null,
    favoriet: false,
    aangemaakt: nowIso,
    gewijzigd: nowIso,
  };
}

/** Shows unsaved toggles at once, the way the server applies them. */
export function applyVariantsLocally(variants: Variant[], operations: VariantOperation[]): Variant[] {
  let next = variants;
  for (const operation of operations) {
    if (operation.type === "delete") {
      next = next.filter((variant) => variant.receptId !== operation.receptId);
      continue;
    }
    next = next.map((variant) => {
      if (variant.id !== operation.variantId) return variant;
      if (operation.ruilingId === "portie") return variant.kleinerePortie ? { ...variant, kleinerePortie: { ...variant.kleinerePortie, aan: operation.aan } } : variant;
      return { ...variant, ruilingen: variant.ruilingen.map((swap) => (swap.id === operation.ruilingId ? { ...swap, aan: operation.aan } : swap)) };
    });
  }
  return next;
}

// ---------- Settings (instellingen.json) ----------

export const rulesOf = (settings: { id: string; waarde: unknown }[] | undefined): ForbiddenRule[] => (settings?.find((entry) => entry.id === "verbodenRuilingen")?.waarde as ForbiddenRule[] | undefined) ?? DEFAULT_RULES;
export const thresholdOf = (settings: { id: string; waarde: unknown }[] | undefined): number => (settings?.find((entry) => entry.id === "portieDrempelKcal")?.waarde as number | undefined) ?? DEFAULT_THRESHOLD;

/** "pasta, spaghetti" → ["pasta", "spaghetti"]: the words of a rule as typed. */
export const ruleWords = (value: string) => [...new Set(value.split(/[,;\n]/).map((word) => word.trim().toLowerCase()).filter(Boolean))].slice(0, 30);
