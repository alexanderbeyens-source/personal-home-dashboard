// Pure logic for the Recepten tab: search, filters, sorting, labels for the origin of a value,
// and the optimistic changes that stay visible as "niet opgeslagen" until the server confirms
// them (BR-REC-06, like BR-BOEK-06).

import type { Herkomst, Recipe, RecipeTag, TagCategorie, Veld } from "../types";
import { canonical, ingredientMatchKey } from "./pantry";
import { categoryOf } from "./tags";

export { SCORE_ERROR, parseScoreInput } from "../books/books";

export const RECIPES_URL = "/api/recepten";

// ---------- Herkomst ----------

export const HERKOMST_LABELS: Record<Herkomst, string> = {
  bron: "bron",
  omgerekend: "omgerekend",
  vertaald: "vertaald",
  geschat: "geschat",
  handmatig: "handmatig",
};

export const HERKOMST_UITLEG: Record<Herkomst, string> = {
  bron: "Letterlijk uit het originele recept.",
  omgerekend: "Door de app omgerekend naar metrisch; het origineel staat ernaast.",
  vertaald: "Door de app (of de AI) naar het Nederlands vertaald; het origineel staat ernaast.",
  geschat: "Door de app aangevuld: een schatting.",
  handmatig: "Door jou ingevuld of aangepast.",
};

/** "geschat · midden", "omgerekend", … */
export function herkomstLabel(value: Pick<Veld<unknown>, "herkomst" | "betrouwbaarheid">) {
  return value.herkomst === "geschat" && value.betrouwbaarheid ? `geschat · ${value.betrouwbaarheid}` : HERKOMST_LABELS[value.herkomst];
}

/** Only conversions, translations and estimates get a visible label; literal and own values need none. */
export const needsLabel = (value: Pick<Veld<unknown>, "herkomst"> | null | undefined) => value?.herkomst === "omgerekend" || value?.herkomst === "vertaald" || value?.herkomst === "geschat";

// ---------- Zoeken, filteren, sorteren ----------

export const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

export type RecipeSort = "nieuwste" | "score" | "titel" | "tijd" | "lang-niet";

/** Alles, Gegeten or Nog te proberen (BR-REC-52). */
export type RecipeStatus = "alle" | "gegeten" | "proberen";

export interface RecipeFilters {
  query: string;
  favorieten: boolean;
  tags: string[];
  status: RecipeStatus;
}

export const NO_FILTERS: RecipeFilters = { query: "", favorieten: false, tags: [], status: "alle" };
export const hasFilters = (filters: RecipeFilters) => Boolean(filters.query.trim() || filters.favorieten || filters.tags.length || filters.status !== "alle");

export const matchesStatus = (recipe: Pick<Recipe, "gegeten">, status: RecipeStatus) => status === "alle" || (status === "gegeten" ? recipe.gegeten : !recipe.gegeten);

/** How many recipes are eaten and still to try. */
export function statusCounts(recipes: Pick<Recipe, "gegeten">[]) {
  const gegeten = recipes.filter((recipe) => recipe.gegeten).length;
  return { alle: recipes.length, gegeten, proberen: recipes.length - gegeten };
}

/** The tags of a recipe as shown; the page passes one that adds the automatic tags. */
export type TagsOf = (recipe: Recipe) => RecipeTag[];
const storedTags: TagsOf = (recipe) => recipe.tags;

/**
 * Every word of the query must occur in the title, an ingredient or a tag. Ingredients also
 * match by their normalised name, so "kipfilet" finds "kippenborst" (BR-REC-30).
 */
export function matchesQuery(recipe: Recipe, query: string, tagsOf: TagsOf = storedTags) {
  const words = normalize(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const haystack = normalize([
    recipe.titel.waarde,
    ...recipe.ingredienten.map((ingredient) => ingredient.naam.waarde),
    ...recipe.ingredienten.map(ingredientMatchKey),
    ...tagsOf(recipe).map((tag) => tag.naam),
  ].join(" | "));
  return words.every((word) => haystack.includes(word) || haystack.includes(canonical(word) || word));
}

/** Tag filters: any of the chosen tags within one category, and every category (BR-REC-29). */
export function filterRecipes(recipes: Recipe[], filters: RecipeFilters, tagsOf: TagsOf = storedTags) {
  return recipes.filter((recipe) => {
    if (!matchesQuery(recipe, filters.query, tagsOf) || (filters.favorieten && !recipe.favoriet) || !matchesStatus(recipe, filters.status)) return false;
    if (!filters.tags.length) return true;
    const tags = tagsOf(recipe);
    const byCategory = new Map<TagCategorie, string[]>();
    for (const naam of filters.tags) {
      const category = categoryOf(naam);
      byCategory.set(category, [...(byCategory.get(category) ?? []), naam]);
    }
    return [...byCategory.values()].every((names) => names.some((naam) => tags.some((tag) => tag.naam === naam)));
  });
}

const totalTime = (recipe: Recipe) => recipe.tijden.totaal?.waarde ?? recipe.tijden.voorbereiding?.waarde ?? null;

export function sortRecipes(recipes: Recipe[], sort: RecipeSort) {
  const byTitle = (a: Recipe, b: Recipe) => a.titel.waarde.localeCompare(b.titel.waarde, "nl");
  const list = [...recipes];
  if (sort === "titel") return list.sort(byTitle);
  if (sort === "score") return list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || byTitle(a, b));
  if (sort === "tijd") return list.sort((a, b) => (totalTime(a) ?? Infinity) - (totalTime(b) ?? Infinity) || byTitle(a, b));
  if (sort === "lang-niet") {
    // Longest ago first; eaten without a date next, recipes still to try last.
    const rank = (recipe: Recipe) => (recipe.gemaakt.laatst ? 0 : recipe.gegeten ? 1 : 2);
    return list.sort((a, b) => rank(a) - rank(b) || (a.gemaakt.laatst ?? "").localeCompare(b.gemaakt.laatst ?? "") || byTitle(a, b));
  }
  return list.sort((a, b) => (b.aangemaakt ?? "").localeCompare(a.aangemaakt ?? "") || byTitle(a, b));
}

/** Tags in use, most used first. */
export function tagOptions(recipes: Recipe[], tagsOf: TagsOf = storedTags) {
  const counts = new Map<string, { naam: string; categorie: TagCategorie; count: number }>();
  for (const recipe of recipes) {
    for (const tag of tagsOf(recipe)) {
      const current = counts.get(tag.naam);
      counts.set(tag.naam, { naam: tag.naam, categorie: current?.categorie ?? tag.categorie, count: (current?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.naam.localeCompare(b.naam, "nl"));
}

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} u ${rest} min` : `${hours} u`;
}

export function sourceLabel(recipe: Pick<Recipe, "bron">) {
  const labels: Record<Recipe["bron"]["type"], string> = {
    instagram: "Instagram",
    tiktok: "TikTok",
    dagelijksekost: "Dagelijkse Kost",
    website: "Website",
    tekst: "Geplakte tekst",
    screenshot: "Screenshot",
    eigen: "Eigen recept",
  };
  if (recipe.bron.type === "website" && recipe.bron.url) {
    try {
      return new URL(recipe.bron.url).hostname.replace(/^www\./, "");
    } catch {
      return labels.website;
    }
  }
  return labels[recipe.bron.type];
}

/** Guesses the source type from a pasted link (the server import recognises more). */
export function sourceTypeFromUrl(url: string): Recipe["bron"]["type"] {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "eigen";
  }
  if (host.endsWith("instagram.com")) return "instagram";
  if (host.endsWith("tiktok.com")) return "tiktok";
  if (host === "dagelijksekost.vrt.be") return "dagelijksekost";
  return "website";
}

// ---------- Gegeten en gemaakt ----------

/** Today in Belgium, as JJJJ-MM-DD. */
export function belgianToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The recipe after "Vandaag gemaakt": counted once per day, eaten, with the score if you gave one. */
export function madeOn(recipe: Recipe, datum: string, score: number | null): Recipe {
  const counted = recipe.gemaakt.laatst === datum;
  return { ...recipe, gegeten: true, gemaakt: { laatst: datum, aantal: counted ? recipe.gemaakt.aantal : recipe.gemaakt.aantal + 1 }, score: score ?? recipe.score };
}

/** "Nog te proberen", "Laatst gemaakt vandaag", "Laatst gemaakt 3 dec.", or null (eaten, no date). */
export function statusLabel(recipe: Pick<Recipe, "gegeten" | "gemaakt">, today: string) {
  if (!recipe.gegeten) return "Nog te proberen";
  const laatst = recipe.gemaakt.laatst;
  if (!laatst) return null;
  if (laatst === today) return "Laatst gemaakt vandaag";
  const date = new Date(`${laatst}T12:00:00`);
  const sameYear = laatst.slice(0, 4) === today.slice(0, 4);
  return `Laatst gemaakt ${new Intl.DateTimeFormat("nl-BE", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(date)}`;
}

// ---------- Wijzigingen ----------

export type RecipeOperation =
  | { type: "add"; recipe: Recipe; confirmDuplicate?: boolean; /** Approved from the review queue. */ conceptId?: string | null }
  | { type: "update"; id: string; changes: Partial<Recipe> }
  | { type: "delete"; id: string }
  /** "Vandaag gemaakt" (BR-REC-51); datum is only for the local view, the server uses its own date. */
  | { type: "made"; id: string; score: number | null; datum: string };

export interface PendingRecipeChange {
  key: string;
  operation: RecipeOperation;
  label: string;
  error: string | null;
  /** The error passes by itself (offline, server waking up): it is retried automatically. */
  tijdelijk?: boolean;
}

export const OPERATION_PATHS: Record<RecipeOperation["type"], string> = {
  add: `${RECIPES_URL}/add`,
  update: `${RECIPES_URL}/update`,
  delete: `${RECIPES_URL}/delete`,
  made: `${RECIPES_URL}/gemaakt`,
};

export function operationBody(operation: RecipeOperation) {
  if (operation.type === "add") return { recipe: operation.recipe, confirmDuplicate: operation.confirmDuplicate === true, conceptId: operation.conceptId ?? null };
  if (operation.type === "update") return { id: operation.id, changes: operation.changes };
  if (operation.type === "made") return { id: operation.id, score: operation.score };
  return { id: operation.id };
}

export function operationId(operation: RecipeOperation) {
  return operation.type === "add" ? operation.recipe.id : operation.id;
}

/** Shows an unsaved change at once, the way the server will apply it. */
export function applyLocally(recipes: Recipe[], operation: RecipeOperation): Recipe[] {
  if (operation.type === "add") return recipes.some((recipe) => recipe.id === operation.recipe.id) ? recipes : [...recipes, operation.recipe];
  if (operation.type === "delete") return recipes.filter((recipe) => recipe.id !== operation.id);
  if (operation.type === "made") return recipes.map((recipe) => (recipe.id === operation.id ? madeOn(recipe, operation.datum, operation.score) : recipe));
  return recipes.map((recipe) => (recipe.id === operation.id ? { ...recipe, ...operation.changes, id: recipe.id, foto: recipe.foto } : recipe));
}

export const PENDING_KEY = "northstar.recipes-pending";

export function loadPending(): PendingRecipeChange[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry) => entry && typeof entry.key === "string" && typeof entry.label === "string" && entry.operation && OPERATION_PATHS[entry.operation.type as RecipeOperation["type"]])
      // After a reload nothing is in flight any more: everything left is unsaved.
      .map((entry) => ({ ...entry, error: entry.error ?? "Niet bewaard voor het herladen.", tijdelijk: entry.error ? entry.tijdelijk === true : true }));
  } catch {
    return [];
  }
}

export function savePending(pending: PendingRecipeChange[]) {
  try {
    if (pending.length) window.localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage full or blocked: the change stays visible in this session.
  }
}

export function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback for older browsers: RFC 4122 version 4 from getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const shortId = () => newId().replace(/-/g, "").slice(0, 12);
