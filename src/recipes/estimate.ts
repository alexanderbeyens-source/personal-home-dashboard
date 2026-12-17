// The AI estimate of a recipe's macros (BR-REC-63): one call per recipe gives the total for the
// whole recipe; per portion is that ÷ the portions, so changing the portions needs no new call.
// Linking every ingredient (NutritionPanel) stays available as "Nauwkeuriger berekenen".
import type { MacroKey, Macros, Recipe } from "../types";
import { ingredientsHash } from "./healthier";

const MACRO_KEYS: MacroKey[] = ["kcal", "eiwit", "koolhydraten", "vet"];

/** Values you typed per portion: never replaced by an estimate. */
export const hasOwnMacros = (recipe: Pick<Recipe, "macros">) => Object.values(recipe.macros.perPortie ?? {}).some((value) => value?.herkomst === "handmatig");

/** The estimate was made for other ingredients than the recipe has now. */
export const estimateStale = (recipe: Pick<Recipe, "macros" | "ingredienten">) =>
  Boolean(recipe.macros.schatting) && recipe.macros.schatting!.basis !== ingredientsHash(recipe.ingredienten);

/**
 * Whether saving this recipe should ask AI for an estimate: it has ingredients, no own values,
 * and either no macros yet or an estimate for other ingredients. A calculation from linked
 * ingredients is never replaced by itself (only with "Schat alle recepten" or "Opnieuw schatten").
 */
export function needsEstimate(recipe: Pick<Recipe, "macros" | "ingredienten">) {
  if (!recipe.ingredienten.length || hasOwnMacros(recipe)) return false;
  if (recipe.macros.schatting) return estimateStale(recipe);
  return recipe.macros.perPortie === null;
}

/** Recipes "Schat alle recepten" would estimate: no estimate yet, no own values, with ingredients. */
export const toEstimate = (recipes: Recipe[]) => recipes.filter((recipe) => recipe.ingredienten.length > 0 && !hasOwnMacros(recipe) && !recipe.macros.schatting);

/** The macros of a recipe with an estimate, for this number of portions (the estimate's own when none). */
export function macrosFromEstimate(estimate: NonNullable<Recipe["macros"]["schatting"]>, portions: number | null): Recipe["macros"] {
  const divide = portions && portions > 0 ? portions : estimate.porties;
  const perPortie = divide
    ? (Object.fromEntries(MACRO_KEYS.map((macro) => {
      const total = estimate.totaal[macro];
      if (total === null) return [macro, null];
      const value = total / divide;
      return [macro, { waarde: macro === "kcal" ? Math.round(value) : Math.round(value * 10) / 10, herkomst: "geschat", betrouwbaarheid: estimate.betrouwbaarheid }];
    })) as Macros)
    : null;
  return { perPortie, per100g: null, dekking: null, schatting: estimate };
}
