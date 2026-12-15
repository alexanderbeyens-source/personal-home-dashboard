// Shopping list (v2, fase 1b; docs/recepten.md §15). Pure logic: what planned recipes add to the
// list, how amounts of one ingredient are added up, shop categories, sharing, and the local view of
// unsaved operations (the same rules as server/shopping.js).

import type { LibraryEntry, Recipe } from "../types";
import type { ForbiddenRule } from "./healthier";
import { ingredientKey } from "./nutrition";
import { canonical, ingredientMatchKey } from "./pantry";
import { PORTION_WORDS, SYNONYMS } from "./synonyms";
import { MOMENT_LABELS, shortDayLabel, type Moment } from "./planning";
import { PLURALS, formatAmount, scaleFactor } from "./scale";

export type ShopCategory = "groenten-fruit" | "vlees-vis" | "zuivel-eieren" | "brood" | "droge-voeding" | "conserven" | "diepvries" | "kruiden-sauzen" | "huishouden" | "overige";

/** The fixed order of a walk through the shop. */
export const CATEGORIES: { id: ShopCategory; label: string }[] = [
  { id: "groenten-fruit", label: "Groenten & fruit" },
  { id: "vlees-vis", label: "Vlees & vis" },
  { id: "zuivel-eieren", label: "Zuivel & eieren" },
  { id: "brood", label: "Brood" },
  { id: "droge-voeding", label: "Droge voeding" },
  { id: "conserven", label: "Conserven" },
  { id: "diepvries", label: "Diepvries" },
  { id: "kruiden-sauzen", label: "Kruiden & sauzen" },
  { id: "huishouden", label: "Huishouden & verzorging" },
  { id: "overige", label: "Overige" },
];
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((entry) => [entry.id, entry.label])) as Record<ShopCategory, string>;

export type ContributionKind = "planning" | "recept" | "maken" | "los";

/** What one recipe (on one day) or one typed entry adds to a line. */
export interface Contribution {
  /** soort + recipe + day + moment + ingredient: never added twice (BR-REC-70). */
  sleutel: string;
  soort: ContributionKind;
  receptId: string | null;
  titel: string | null;
  datum: string | null;
  moment: Moment | null;
  hoeveelheid: number | null;
  eenheid: string | null;
  tekst: string;
  optioneel: boolean;
  omgerekend: boolean;
}

export interface ShoppingItem {
  id: string;
  /** canonical() name; null for a typed line that is never merged. */
  key: string | null;
  naam: string;
  categorie: ShopCategory;
  categorieHerkomst: "geschat" | "handmatig";
  afgevinkt: boolean;
  gewijzigd: string | null;
  tijdstip: string | null;
  door: string | null;
  bijdragen: Contribution[];
}

export interface ShoppingData {
  items: ShoppingItem[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type ShoppingOperation =
  | { type: "add"; item: ShoppingItem }
  | { type: "check"; id: string; afgevinkt: boolean; tijdstip: string }
  | { type: "update"; id: string; naam?: string; categorie?: ShopCategory; tijdstip: string }
  | { type: "delete"; id: string }
  | { type: "deleteMany"; ids: string[] };

export const SHOPPING_URL = "/api/recepten/boodschappen";
export const SHOPPING_CACHE_KEY = "northstar.boodschappen";
export const SHOPPING_PENDING_KEY = "northstar.boodschappen-pending";

// ---------- Shared settings ----------

export interface SettingEntry {
  id: string;
  /** basisvoorraad: words; categorie:<key>: a category; portieDrempelKcal: kcal; verbodenRuilingen: rules (fase 2). */
  waarde: string[] | string | number | ForbiddenRule[];
}

export interface SettingsData {
  instellingen: SettingEntry[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type SettingsOperation =
  | { type: "setPantry"; lijst: string[] }
  | { type: "setCategory"; key: string; categorie: ShopCategory | null }
  | { type: "setForbidden"; regels: ForbiddenRule[] }
  | { type: "setThreshold"; kcal: number };

export const SETTINGS_URL = "/api/recepten/instellingen";
export const SETTINGS_CACHE_KEY = "northstar.recepten-instellingen";
export const SETTINGS_PENDING_KEY = "northstar.recepten-instellingen-pending";

/** The shared pantry, or null when it was never stored on the server (then it is migrated once). */
export function pantryOf(entries: SettingEntry[]): string[] | null {
  const entry = entries.find((setting) => setting.id === "basisvoorraad");
  return entry && Array.isArray(entry.waarde) ? (entry.waarde as string[]) : null;
}

/** Your shop-category corrections per ingredient (BR-REC-72). */
export function rememberedCategories(entries: SettingEntry[]): Map<string, ShopCategory> {
  const result = new Map<string, ShopCategory>();
  for (const entry of entries) {
    if (entry.id.startsWith("categorie:") && typeof entry.waarde === "string") result.set(entry.id.slice("categorie:".length), entry.waarde as ShopCategory);
  }
  return result;
}

export function applySettingsLocally(entries: SettingEntry[], operations: SettingsOperation[]): SettingEntry[] {
  let next = entries;
  for (const operation of operations) {
    if (operation.type === "setPantry") {
      const lijst = [...new Set(operation.lijst.map((word) => word.trim().toLowerCase()).filter(Boolean))];
      next = [...next.filter((entry) => entry.id !== "basisvoorraad"), { id: "basisvoorraad", waarde: lijst }];
    } else if (operation.type === "setForbidden") {
      next = [...next.filter((entry) => entry.id !== "verbodenRuilingen"), { id: "verbodenRuilingen", waarde: operation.regels }];
    } else if (operation.type === "setThreshold") {
      next = [...next.filter((entry) => entry.id !== "portieDrempelKcal"), { id: "portieDrempelKcal", waarde: operation.kcal }];
    } else {
      const id = `categorie:${operation.key.trim().toLowerCase()}`;
      next = next.filter((entry) => entry.id !== id);
      if (operation.categorie) next = [...next, { id, waarde: operation.categorie }];
    }
  }
  return next;
}

// ---------- Shop categories ----------

/** NEVO food groups → shop category. */
const GROUP_RULES: [RegExp, ShopCategory][] = [
  [/groente|fruit|aardappel/i, "groenten-fruit"],
  [/vlees|vis\b|vis |gevogelte|schaal/i, "vlees-vis"],
  [/melk|kaas|eieren|zuivel/i, "zuivel-eieren"],
  [/brood/i, "brood"],
  [/kruiden|specerij|saus|vetten|olie/i, "kruiden-sauzen"],
  [/graan|peulvrucht|noten|deegwaren|suiker|gebak|koek|snack/i, "droge-voeding"],
];

/** A fixed word list for ingredients without a NEVO link (matched on the canonical name). */
const WORD_RULES: [RegExp, ShopCategory][] = [
  [/wc-papier|wc papier|toiletpapier|keukenrol|keukenpapier|zeep|afwasmiddel|vaatwas|wasmiddel|wasverzachter|shampoo|douchegel|tandpasta|tandenborstel|deodorant|scheer|maandverband|tampon|luier|vuilniszak|afvalzak|zakdoek|aluminiumfolie|bakpapier|vershoudfolie|schoonmaak|spons|batterij|kaars|wattenstaafje/, "huishouden"],
  [/diepvries|bevroren/, "diepvries"],
  [/uit blik|in blik|\bblik|passata|tomatenpuree|kokosmelk|kikkererwten|kidneybonen|mais\b/, "conserven"],
  [/kip|rund|gehakt|varken|spek|\bham\b|bacon|worst|chorizo|zalm|kabeljauw|vis\b|tonijn|garnaal|garnalen|scampi|\blam|kalkoen|biefstuk|steak/, "vlees-vis"],
  [/melk|room|yoghurt|kwark|skyr|kaas|parmezaan|mozzarella|feta|boter|\bei\b|eieren|eidooier|mascarpone|crème fraîche|creme fraiche|platte kaas/, "zuivel-eieren"],
  [/brood|toast|baguette|pistolet|ciabatta|wrap|tortilla|pita|naan/, "brood"],
  [/pasta|spaghetti|penne|tagliatelle|rijst|noedel|\bmie\b|\bbloem\b|suiker|havermout|couscous|bulgur|quinoa|linzen|noten|amandel|cashew|pinda|zaden|chocolade|cacao|bakpoeder|gist|paneermeel|lasagne/, "droge-voeding"],
  [/zout|peper|olie|azijn|saus|ketchup|mayonaise|mosterd|sojasaus|bouillon|kruiden|paprikapoeder|komijn|kurkuma|kaneel|curry|oregano|laurier|nootmuskaat|chilivlokken|honing|siroop|pesto|harissa|sambal/, "kruiden-sauzen"],
  [/\bui\b|sjalot|look|tomaat|paprika|courgette|aubergine|wortel|prei|selder|spinazie|sla\b|rucola|kool|broccoli|bloemkool|champignon|paddenstoel|aardappel|kriel|komkommer|avocado|citroen|limoen|appel|peer|banaan|bes|aardbei|framboos|mango|ananas|gember|chilipeper|bosui|witloof|venkel|asperge|boon|erwt|spruit|pompoen|biet|radijs|druif|sinaasappel|kiwi|perzik|meloen|groente|fruit|peterselie|koriander|basilicum|munt|bieslook|dille|tijm|rozemarijn|kervel|dragon/, "groenten-fruit"],
];

/** The shop category of an ingredient: your correction, then NEVO, then the word list (BR-REC-72). */
export function guessCategory(key: string, library: Map<string, LibraryEntry>, remembered: Map<string, ShopCategory>): { categorie: ShopCategory; herkomst: "geschat" | "handmatig" } {
  const own = remembered.get(key);
  if (own) return { categorie: own, herkomst: "handmatig" };
  const group = library.get(key)?.groep;
  if (group) for (const [pattern, categorie] of GROUP_RULES) if (pattern.test(group)) return { categorie, herkomst: "geschat" };
  for (const [pattern, categorie] of WORD_RULES) if (pattern.test(key)) return { categorie, herkomst: "geschat" };
  return { categorie: "overige", herkomst: "geschat" };
}

// ---------- Contributions ----------

export interface RecipeRequest {
  recipe: Recipe;
  porties: number;
  soort: Exclude<ContributionKind, "los">;
  datum: string | null;
  moment: Moment | null;
  /** Only these ingredient ids ("Ontbrekende op lijst"); all when absent. */
  ingredientIds?: Set<string>;
}

export interface KeyedContribution {
  key: string;
  /** The name to show: the key, or the recipe's own word when a synonym made the key ("knoflook", not "look"). */
  naam?: string;
  bijdrage: Contribution;
}

/** The recipe's own word for a line when only a synonym links it to the key. */
export function lineName(key: string, ingredientName: string): string {
  const words = ingredientKey(ingredientName).split(" ").filter(Boolean);
  while (words.length > 1 && PORTION_WORDS.has(words[0])) words.shift();
  const own = words.join(" ");
  return own && own !== key && SYNONYMS[own] === key ? own : key;
}

/** What recipes add to the list, scaled to the planned portions (BR-REC-69). */
export function contributionsFor(requests: RecipeRequest[]): KeyedContribution[] {
  const result: KeyedContribution[] = [];
  for (const { recipe, porties, soort, datum, moment, ingredientIds } of requests) {
    const factor = scaleFactor(recipe, porties);
    for (const ingredient of recipe.ingredienten) {
      if (ingredientIds && !ingredientIds.has(ingredient.id)) continue;
      const key = ingredientMatchKey(ingredient);
      if (!key) continue;
      const amount = ingredient.hoeveelheidTot ?? ingredient.hoeveelheid?.waarde ?? null;
      result.push({
        key,
        naam: lineName(key, ingredient.naam.waarde),
        bijdrage: {
          sleutel: `${soort}:${recipe.id}:${datum ?? ""}:${moment ?? ""}:${ingredient.id}`,
          soort,
          receptId: recipe.id,
          titel: recipe.titel.waarde.slice(0, 120),
          datum,
          moment,
          hoeveelheid: amount === null ? null : Math.round(amount * factor * 1000) / 1000,
          eenheid: amount === null ? null : (ingredient.eenheid?.waarde ?? null),
          tekst: ingredient.tekstOrigineel.slice(0, 200),
          optioneel: ingredient.optioneel,
          omgerekend: amount !== null && (ingredient.hoeveelheid?.herkomst === "omgerekend" || ingredient.eenheid?.herkomst === "omgerekend"),
        },
      });
    }
  }
  return result;
}

/** Splits off what is in the pantry: shown as "Niet op de lijst", with "Toch toevoegen". */
export function splitPantry(entries: KeyedContribution[], pantry: string[]) {
  const keys = new Set(pantry.map((word) => canonical(word)).filter(Boolean));
  return {
    toAdd: entries.filter((entry) => !keys.has(entry.key)),
    inPantry: entries.filter((entry) => keys.has(entry.key)),
  };
}

/**
 * Add operations for contributions: one per ingredient, contributions that are on the list already
 * left out (BR-REC-70). The server puts them on the unchecked line with the same name, or starts a
 * new line (also next to a checked one).
 */
export function addOperations(items: ShoppingItem[], entries: KeyedContribution[], newId: () => string, categoryOf: (key: string) => { categorie: ShopCategory; herkomst: "geschat" | "handmatig" }) {
  const known = new Set(items.flatMap((item) => item.bijdragen.map((entry) => entry.sleutel)));
  const byKey = new Map<string, Contribution[]>();
  const names = new Map<string, string>();
  for (const { key, naam, bijdrage } of entries) {
    if (known.has(bijdrage.sleutel)) continue;
    known.add(bijdrage.sleutel);
    byKey.set(key, [...(byKey.get(key) ?? []), bijdrage]);
    if (!names.has(key)) names.set(key, naam ?? key);
  }
  const operations: ShoppingOperation[] = [];
  let newLines = 0;
  for (const [key, bijdragen] of byKey) {
    if (!items.some((item) => item.key === key && !item.afgevinkt)) newLines += 1;
    const { categorie, herkomst } = categoryOf(key);
    operations.push({ type: "add", item: { id: newId(), key, naam: items.find((item) => item.key === key && !item.afgevinkt)?.naam ?? names.get(key) ?? key, categorie, categorieHerkomst: herkomst, afgevinkt: false, gewijzigd: null, tijdstip: null, door: null, bijdragen } });
  }
  return { operations, ingredients: [...byKey.values()].reduce((sum, list) => sum + list.length, 0), newLines };
}

/** A typed line ("2 rollen wc-papier"): kept as typed and never merged; the category is guessed. */
export function looseItem(text: string, id: string, categoryOf: (key: string) => { categorie: ShopCategory; herkomst: "geschat" | "handmatig" }): ShoppingItem | null {
  const naam = text.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!naam) return null;
  const words = naam.toLowerCase().replace(/^[\d.,½¼¾/\s-]+/, "").split(" ");
  // "2 rollen wc-papier": try the name without a leading amount and unit word too.
  const guesses = [words.join(" "), words.slice(1).join(" ")].map((value) => canonical(value)).filter(Boolean);
  const guess = guesses.map((key) => categoryOf(key)).find((value) => value.categorie !== "overige") ?? { categorie: "overige" as const, herkomst: "geschat" as const };
  return {
    id, key: null, naam, categorie: guess.categorie, categorieHerkomst: guess.herkomst, afgevinkt: false, gewijzigd: null, tijdstip: null, door: null,
    bijdragen: [{ sleutel: `los:${id}`, soort: "los", receptId: null, titel: null, datum: null, moment: null, hoeveelheid: null, eenheid: null, tekst: naam, optioneel: false, omgerekend: false }],
  };
}

// ---------- Adding up amounts ----------

const WEIGHT: Record<string, number> = { mg: 0.001, g: 1, kg: 1000 };
const VOLUME: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000 };
/** Spoons become ml when they are added up; that is a conversion ("omgerekend"). */
const SPOONS: Record<string, number> = { el: 15, tl: 5, kl: 2.5 };

function unitText(amount: number, unit: string) {
  return `${formatAmount(amount, unit)} ${amount > 1 && PLURALS[unit] ? PLURALS[unit] : unit}`;
}

/**
 * The amount of a line: weights in g/kg, volumes (spoons included) in ml/l, pieces per unit; the
 * groups stay side by side ("2 stuks + 100 g") and are never converted into each other (BR-REC-71).
 */
export function quantityOf(bijdragen: Contribution[]) {
  let grams = 0;
  let millilitres = 0;
  let converted = bijdragen.some((entry) => entry.omgerekend);
  const counts = new Map<string, number>();
  let withoutAmount = false;
  for (const entry of bijdragen) {
    if (entry.hoeveelheid === null) {
      withoutAmount = true;
      continue;
    }
    const unit = entry.eenheid ?? "stuk";
    if (WEIGHT[unit]) grams += entry.hoeveelheid * WEIGHT[unit];
    else if (VOLUME[unit]) millilitres += entry.hoeveelheid * VOLUME[unit];
    else if (SPOONS[unit]) {
      millilitres += entry.hoeveelheid * SPOONS[unit];
      converted = true;
    } else counts.set(unit, (counts.get(unit) ?? 0) + entry.hoeveelheid);
  }
  // Spoons alone stay spoons: "2 el" is clearer than "30 ml" when nothing else is a volume.
  const spoonsOnly = bijdragen.every((entry) => entry.hoeveelheid === null || !VOLUME[entry.eenheid ?? ""]);
  const parts: string[] = [];
  for (const [unit, amount] of counts) parts.push(unitText(amount, unit));
  if (grams > 0) parts.push(grams >= 1000 ? `${formatAmount(grams / 1000, "kg")} kg` : `${formatAmount(grams, "g")} g`);
  if (millilitres > 0) {
    const spoonUnits = new Set(bijdragen.filter((entry) => entry.hoeveelheid !== null && SPOONS[entry.eenheid ?? ""]).map((entry) => entry.eenheid!));
    if (spoonsOnly && spoonUnits.size === 1) {
      const unit = [...spoonUnits][0];
      parts.push(unitText(millilitres / SPOONS[unit], unit));
      converted = bijdragen.some((entry) => entry.omgerekend);
    } else parts.push(millilitres >= 1000 ? `${formatAmount(millilitres / 1000, "l")} l` : `${formatAmount(millilitres, "ml")} ml`);
  }
  if (withoutAmount && parts.length) parts.push("zonder hoeveelheid");
  return {
    tekst: parts.join(" + "),
    omgerekend: converted,
    optioneel: bijdragen.length > 0 && bijdragen.every((entry) => entry.optioneel),
  };
}

/** "Lasagne (ma) · Curry (wo)": where a line comes from. */
export function sourcesOf(bijdragen: Contribution[]) {
  const labels: string[] = [];
  for (const entry of bijdragen) {
    if (!entry.titel) continue;
    const label = entry.soort === "planning" && entry.datum ? `${entry.titel} (${shortDayLabel(entry.datum)})` : entry.titel;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels.join(" · ");
}

/**
 * A short source line for the list: one recipe by name ("Soep (ma)"), more as a count with the
 * days they are planned ("3 recepten · ma–wo"). The item sheet shows them all.
 */
export function shortSourcesOf(bijdragen: Contribution[]) {
  const titles = new Set(bijdragen.filter((entry) => entry.titel).map((entry) => `${entry.receptId ?? ""}\n${entry.titel}`));
  if (titles.size <= 1) return sourcesOf(bijdragen);
  const days = [...new Set(bijdragen.filter((entry) => entry.soort === "planning" && entry.datum).map((entry) => entry.datum!))].sort();
  const range = days.length === 0 ? "" : days.length === 1 ? ` · ${shortDayLabel(days[0])}` : ` · ${shortDayLabel(days[0])}–${shortDayLabel(days[days.length - 1])}`;
  return `${titles.size} recepten${range}`;
}

export function contributionLabel(entry: Contribution) {
  if (entry.soort === "los") return "Zelf toegevoegd";
  const when = entry.soort === "planning" && entry.datum ? ` · ${shortDayLabel(entry.datum)}${entry.moment ? ` ${MOMENT_LABELS[entry.moment].toLowerCase()}` : ""}` : entry.soort === "maken" ? " · Wat kan ik maken?" : "";
  return `${entry.titel ?? "Recept"}${when}`;
}

/** The lines per category, in shop order; checked lines apart ("In je kar"). */
export function groupedList(items: ShoppingItem[]) {
  const open = items.filter((item) => !item.afgevinkt);
  const groups = CATEGORIES.map((category) => ({
    ...category,
    items: open.filter((item) => item.categorie === category.id).sort((a, b) => a.naam.localeCompare(b.naam, "nl")),
  })).filter((group) => group.items.length > 0);
  return { groups, open: open.length, inCart: items.filter((item) => item.afgevinkt) };
}

/** Plain text for the share sheet: per category, without checked lines. */
export function shareText(items: ShoppingItem[]) {
  const { groups } = groupedList(items);
  const lines = ["Boodschappen"];
  for (const group of groups) {
    lines.push("", group.label);
    for (const item of group.items) {
      const { tekst, optioneel } = quantityOf(item.bijdragen);
      lines.push(`- ${item.naam}${tekst ? ` ${tekst}` : ""}${optioneel ? " (optioneel)" : ""}`);
    }
  }
  return lines.join("\n");
}

// ---------- Local view of unsaved operations ----------

const newer = (tijdstip: string | null, previous: string | null) => !previous || !tijdstip || tijdstip >= previous;

/** Shows unsaved operations at once, the way server/shopping.js applies them. */
export function applyShoppingLocally(items: ShoppingItem[], operations: ShoppingOperation[]): ShoppingItem[] {
  let next = items;
  for (const operation of operations) {
    if (operation.type === "add") {
      const { item } = operation;
      if (next.some((existing) => existing.id === item.id)) continue;
      const known = new Set(next.flatMap((existing) => existing.bijdragen.map((entry) => entry.sleutel)));
      const fresh = item.bijdragen.filter((entry) => !known.has(entry.sleutel));
      if (item.bijdragen.length > 0 && fresh.length === 0) continue;
      const target = item.key ? next.findIndex((existing) => existing.key === item.key && !existing.afgevinkt) : -1;
      if (target >= 0) next = next.map((existing, index) => (index === target ? { ...existing, bijdragen: [...existing.bijdragen, ...fresh] } : existing));
      else next = [...next, { ...item, bijdragen: fresh, afgevinkt: false }];
    } else if (operation.type === "check" || operation.type === "update") {
      next = next.map((existing) => {
        if (existing.id !== operation.id || !newer(operation.tijdstip, existing.tijdstip)) return existing;
        if (operation.type === "check") return { ...existing, afgevinkt: operation.afgevinkt, tijdstip: operation.tijdstip };
        return {
          ...existing,
          ...(operation.naam !== undefined ? { naam: operation.naam } : {}),
          ...(operation.categorie !== undefined ? { categorie: operation.categorie, categorieHerkomst: "handmatig" as const } : {}),
          tijdstip: operation.tijdstip,
        };
      });
    } else {
      const ids = new Set(operation.type === "delete" ? [operation.id] : operation.ids);
      next = next.filter((existing) => !ids.has(existing.id));
    }
  }
  return next;
}
