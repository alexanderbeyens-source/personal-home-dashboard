import { randomUUID } from "node:crypto";
import { serializeUsage, validateUsageEntry } from "./ai.js";
import { localDate, parseScore } from "./books.js";
import { readEntries } from "./stored-list.js";
import { applyPlanOperations, serializePlan, validatePlanItem } from "./planning.js";
import { applyVariantOperations, ingredientsHash, serializeVariants, setVariant, validateVariant } from "./healthier.js";
import { applySettingsOperations, applyShoppingOperations, serializeSettings, serializeShopping, validateSetting, validateShoppingItem } from "./shopping.js";

// Recipes (tab Recepten) stored in the private data repository (northstar-data), next to
// books.json: recepten/recepten.json for the recipes and recepten/fotos/ for compressed photos
// (docs/recepten.md). Reads and writes go through the GitHub Contents API; every change is one
// commit. Writes send the sha that was read; when the file changed in between the same operation
// is applied again to the new version (BR-REC-05, as BR-BOEK-05).
//
// Every content field is a "Veld": a value plus its origin (herkomst), so the app can always
// show whether a value comes from the source, was converted, estimated or entered by hand.

export const HERKOMST = ["bron", "omgerekend", "vertaald", "geschat", "handmatig"];
export const BETROUWBAARHEID = ["hoog", "midden", "laag"];
export const BRON_TYPES = ["instagram", "tiktok", "dagelijksekost", "website", "tekst", "screenshot", "eigen"];
export const TAG_CATEGORIES = ["keuken", "maaltijd", "eiwitbron", "dieet", "macro", "eigen"];
export const MACRO_KEYS = ["kcal", "eiwit", "koolhydraten", "vet"];
export const MAX_PHOTO_BYTES = 400 * 1024;

const MAX_ATTEMPTS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const PHOTO_PATH = /^fotos\/[0-9a-f-]{36}-[a-z0-9]{6,36}\.(jpg|webp)$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function recipesConfigFromEnv(env) {
  const token = env.GITHUB_DATA_TOKEN?.trim();
  const repo = env.GITHUB_DATA_REPO?.trim();
  if (!token || !repo) return null;
  const dir = (env.GITHUB_DATA_RECIPES_DIR?.trim() || "recepten").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(dir)) {
    const error = new Error("De receptenkoppeling is ongeldig ingesteld.");
    error.status = 500;
    error.kind = "config";
    error.code = "invalid_config";
    error.reason = "invalid-repo";
    throw error;
  }
  return { token, repo, dir };
}

// ---------- Validation ----------

function badRequest(message, extra = {}) {
  const error = new Error(message);
  error.status = 400;
  Object.assign(error, extra);
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const empty = (value) => value === undefined || value === null || value === "";

function text(value, label, max, { required = false, multiline = false } = {}) {
  if (empty(value)) {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  if (typeof value !== "string") throw badRequest(`${label} is ongeldig.`);
  const trimmed = multiline ? value.replace(/\r\n?/g, "\n").trim() : value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  if (trimmed.length > max) throw badRequest(`${label} is te lang (maximaal ${max} tekens).`);
  return trimmed;
}

function number(value, label, { min, max, integer = false }) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw badRequest(`${label} is ongeldig.`);
  }
  return Math.round(value * 1000) / 1000;
}

/**
 * Validates a Veld: { waarde, herkomst, betrouwbaarheid?, origineel? }. betrouwbaarheid belongs to
 * estimated values only; origineel is the literal source text (e.g. "1 cup", "350 °F").
 */
function veld(input, label, parseValue, { required = false } = {}) {
  if (empty(input)) {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  if (!isRecord(input)) throw badRequest(`${label} is ongeldig.`);
  const waarde = parseValue(input.waarde);
  if (waarde === null) {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  const herkomst = input.herkomst ?? "handmatig";
  if (!HERKOMST.includes(herkomst)) throw badRequest(`Ongeldige herkomst bij ${label.toLowerCase()}.`);
  const result = { waarde, herkomst };
  if (herkomst === "geschat") {
    const betrouwbaarheid = input.betrouwbaarheid ?? "laag";
    if (!BETROUWBAARHEID.includes(betrouwbaarheid)) throw badRequest(`Ongeldige betrouwbaarheid bij ${label.toLowerCase()}.`);
    result.betrouwbaarheid = betrouwbaarheid;
  }
  const origineel = text(input.origineel, `Origineel bij ${label.toLowerCase()}`, 300);
  if (origineel) result.origineel = origineel;
  return result;
}

const textVeld = (input, label, max, options) => veld(input, label, (value) => text(value, label, max, { multiline: options?.multiline }), options);
const numberVeld = (input, label, range, options) => veld(input, label, (value) => (empty(value) ? null : number(value, label, range)), options);

function list(value, label, max) {
  if (empty(value)) return [];
  if (!Array.isArray(value)) throw badRequest(`${label} is ongeldig.`);
  if (value.length > max) throw badRequest(`Maximaal ${max} ${label.toLowerCase()}.`);
  return value;
}

function validateBron(input) {
  const bron = isRecord(input) ? input : {};
  const type = bron.type ?? "eigen";
  if (!BRON_TYPES.includes(type)) throw badRequest("Ongeldige bron.");
  const url = text(bron.url, "Bronlink", 2000);
  if (url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw badRequest("De bronlink is geen geldige link.");
    }
    if (!["http:", "https:"].includes(parsed.protocol)) throw badRequest("De bronlink moet met http of https beginnen.");
  }
  const geimporteerdOp = typeof bron.geimporteerdOp === "string" && DATE.test(bron.geimporteerdOp) ? bron.geimporteerdOp : null;
  return { type, url, auteur: text(bron.auteur, "Auteur van de bron", 100), geimporteerdOp };
}

function validateIngredient(input, index) {
  if (!isRecord(input)) throw badRequest(`Ingrediënt ${index + 1} is ongeldig.`);
  const label = `Ingrediënt ${index + 1}`;
  const id = typeof input.id === "string" && SHORT_ID.test(input.id) ? input.id : null;
  if (!id) throw badRequest(`${label} heeft geen geldig id.`);
  const hoeveelheid = numberVeld(input.hoeveelheid, `Hoeveelheid van ${label.toLowerCase()}`, { min: 0, max: 100000 });
  const hoeveelheidTot = empty(input.hoeveelheidTot) ? null : number(input.hoeveelheidTot, `Hoeveelheid van ${label.toLowerCase()}`, { min: 0, max: 100000 });
  return {
    id,
    tekstOrigineel: text(input.tekstOrigineel, label, 300, { required: true }),
    naam: textVeld(input.naam, `Naam van ${label.toLowerCase()}`, 150, { required: true }),
    ingredientKey: text(input.ingredientKey, "Ingrediëntsleutel", 80),
    hoeveelheid,
    hoeveelheidTot: hoeveelheid && hoeveelheidTot !== null && hoeveelheidTot > hoeveelheid.waarde ? hoeveelheidTot : null,
    eenheid: textVeld(input.eenheid, `Eenheid van ${label.toLowerCase()}`, 20),
    gramEquivalent: numberVeld(input.gramEquivalent, `Gewicht van ${label.toLowerCase()}`, { min: 0, max: 100000 }),
    groep: text(input.groep, "Groep", 80),
    optioneel: input.optioneel === true,
  };
}

function validateStep(input, index) {
  if (!isRecord(input)) throw badRequest(`Stap ${index + 1} is ongeldig.`);
  const step = { tekst: textVeld(input.tekst, `Stap ${index + 1}`, 2000, { required: true, multiline: true }) };
  const temperatuurC = numberVeld(input.temperatuurC, `Temperatuur bij stap ${index + 1}`, { min: -50, max: 400 });
  if (temperatuurC) step.temperatuurC = temperatuurC;
  return step;
}

function validateMacros(input, label) {
  if (empty(input)) return null;
  if (!isRecord(input)) throw badRequest(`${label} zijn ongeldig.`);
  const result = {};
  let any = false;
  for (const key of MACRO_KEYS) {
    result[key] = numberVeld(input[key], `${label}: ${key}`, { min: 0, max: 20000 });
    if (result[key]) any = true;
  }
  return any ? result : null;
}

const ESTIMATE_RELIABILITY = ["hoog", "midden", "laag"];

/**
 * The AI estimate behind macros.perPortie (BR-REC-63): which ingredients it was made for (basis =
 * ingredientsHash), the total for the whole recipe, the portions AI assumed when the recipe had
 * none, when, how reliable, and a short note. Missing: not an AI estimate.
 */
function validateEstimate(input) {
  if (empty(input)) return null;
  if (!isRecord(input) || typeof input.basis !== "string" || !/^[0-9a-f]{8}$/.test(input.basis)) throw badRequest("Ongeldige AI-schatting van de voedingswaarden.");
  const totaal = isRecord(input.totaal) ? input.totaal : {};
  const totals = Object.fromEntries(MACRO_KEYS.map((macro) => [macro, empty(totaal[macro]) ? null : number(totaal[macro], `Geschat totaal ${macro}`, { min: 0, max: macro === "kcal" ? 30000 : 3000 })]));
  if (totals.kcal === null) throw badRequest("Een AI-schatting heeft kcal nodig.");
  return {
    basis: input.basis,
    // For the whole recipe: per portion is this ÷ the portions, so changing portions needs no new call.
    totaal: totals,
    porties: empty(input.porties) ? null : number(input.porties, "Porties van de schatting", { min: 0.5, max: 100 }),
    gemaakt: isoOrNull(input.gemaakt),
    betrouwbaarheid: ESTIMATE_RELIABILITY.includes(input.betrouwbaarheid) ? input.betrouwbaarheid : "midden",
    toelichting: text(input.toelichting, "Toelichting bij de schatting", 200),
  };
}

function validateTags(input) {
  const seen = new Set();
  const tags = [];
  for (const entry of list(input, "Tags", 30)) {
    const tag = isRecord(entry) ? entry : { naam: entry };
    const naam = text(tag.naam, "Tag", 40, { required: true }).toLowerCase();
    if (seen.has(naam)) continue;
    seen.add(naam);
    const categorie = tag.categorie ?? "eigen";
    if (!TAG_CATEGORIES.includes(categorie)) throw badRequest("Ongeldige tagcategorie.");
    const herkomst = tag.herkomst ?? "handmatig";
    if (herkomst !== "auto" && herkomst !== "handmatig") throw badRequest("Ongeldige herkomst bij een tag.");
    tags.push({ naam, categorie, herkomst });
  }
  return tags;
}

function validateBasis(input, id) {
  if (empty(input)) return null;
  if (typeof input !== "string" || !UUID.test(input)) throw badRequest("Ongeldig basisrecept.");
  if (typeof id === "string" && input.toLowerCase() === id.toLowerCase()) throw badRequest("Een recept kan niet op zichzelf gebaseerd zijn.");
  return input.toLowerCase();
}

function validateFoto(input) {
  if (empty(input)) return null;
  if (!isRecord(input) || typeof input.pad !== "string" || !PHOTO_PATH.test(input.pad)) throw badRequest("Ongeldige foto.");
  const herkomst = input.herkomst === "bron" ? "bron" : "eigen";
  return { pad: input.pad, herkomst };
}

const isoOrNull = (value) => (typeof value === "string" && ISO_TIME.test(value) ? value : null);

const validDate = (value) => typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** When you last made a recipe and how often (BR-REC-50). Missing (older recipes): never counted. */
function validateMade(input) {
  if (empty(input)) return { laatst: null, aantal: 0 };
  if (!isRecord(input)) throw badRequest("Ongeldige gegevens over wanneer je het recept maakte.");
  const laatst = empty(input.laatst) ? null : input.laatst;
  if (laatst !== null && !validDate(laatst)) throw badRequest("Ongeldige datum voor \"laatst gemaakt\".");
  const aantal = empty(input.aantal) ? 0 : number(input.aantal, "Aantal keer gemaakt", { min: 0, max: 9999, integer: true });
  return { laatst, aantal: laatst && aantal === 0 ? 1 : aantal };
}

/** Validates and normalises a complete recipe. Throws a 400 error with a Dutch message. */
export function validateRecipe(input) {
  if (!isRecord(input)) throw badRequest("Ongeldig recept.");
  if (typeof input.id !== "string" || !UUID.test(input.id)) throw badRequest("Ongeldig recept-id.");
  const tijden = isRecord(input.tijden) ? input.tijden : {};
  const macros = isRecord(input.macros) ? input.macros : {};
  const ingredienten = list(input.ingredienten, "Ingrediënten", 100).map(validateIngredient);
  const ingredientIds = new Set();
  for (const ingredient of ingredienten) {
    if (ingredientIds.has(ingredient.id)) throw badRequest("Twee ingrediënten hebben hetzelfde id.");
    ingredientIds.add(ingredient.id);
  }
  const dekking = empty(macros.dekking) ? null : number(macros.dekking, "Dekking van de macro's", { min: 0, max: 1 });
  const recipe = {
    id: input.id.toLowerCase(),
    titel: textVeld(input.titel, "Titel", 200, { required: true }),
    bron: validateBron(input.bron),
    foto: validateFoto(input.foto),
    porties: numberVeld(input.porties, "Aantal porties", { min: 0.5, max: 100 }),
    tijden: {
      voorbereiding: numberVeld(tijden.voorbereiding, "Voorbereidingstijd", { min: 0, max: 2880, integer: true }),
      totaal: numberVeld(tijden.totaal, "Totale tijd", { min: 0, max: 2880, integer: true }),
    },
    ingredienten,
    stappen: list(input.stappen, "Stappen", 60).map(validateStep),
    macros: {
      perPortie: validateMacros(macros.perPortie, "Macro's per portie"),
      per100g: validateMacros(macros.per100g, "Macro's per 100 g"),
      dekking,
      ...(isRecord(macros.schatting) ? { schatting: validateEstimate(macros.schatting) } : {}),
    },
    tags: validateTags(input.tags),
    verwijderdeAutoTags: [...new Set(list(input.verwijderdeAutoTags, "Verwijderde tags", 50).map((tag) => text(tag, "Tag", 40, { required: true }).toLowerCase()))],
    notities: text(input.notities, "Notities", 4000, { multiline: true }),
    // BR-REC-48: older recipes without the field count as eaten.
    gegeten: input.gegeten !== false,
    gemaakt: validateMade(input.gemaakt),
    score: parseScore(input.score),
    favoriet: input.favoriet === true,
    // The recipe this one is based on (a healthier variant of it); null for an ordinary recipe.
    basis: validateBasis(input.basis, input.id),
    aangemaakt: isoOrNull(input.aangemaakt),
    gewijzigd: isoOrNull(input.gewijzigd),
    // Reserved for "gezondere variant" (not in v1).
    varianten: [],
  };
  if (!recipe.gegeten && recipe.score !== null) throw badRequest("Een score geef je pas als je het recept gegeten hebt.");
  if (!recipe.gegeten && (recipe.gemaakt.aantal > 0 || recipe.gemaakt.laatst)) throw badRequest("Een recept dat je al gemaakt hebt, staat op \"gegeten\".");
  return recipe;
}

const normalizeKey = (value) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/** BR-REC-04: same source link, or same title (ignoring case, accents and spaces). */
export function findDuplicate(recipes, recipe) {
  const title = normalizeKey(recipe.titel.waarde);
  return recipes.find((entry) => entry.id !== recipe.id && ((recipe.bron.url && sourceKey(entry.bron.url) === sourceKey(recipe.bron.url)) || normalizeKey(entry.titel.waarde) === title)) ?? null;
}

// ---------- Operations ----------

export const EDITABLE = ["titel", "bron", "porties", "tijden", "ingredienten", "stappen", "macros", "tags", "verwijderdeAutoTags", "notities", "gegeten", "gemaakt", "score", "favoriet", "basis"];

function notFound() {
  const error = new Error("Dit recept bestaat niet (meer).");
  error.status = 404;
  return error;
}

/**
 * Applies one operation and returns { recipes, message, removedPhoto }. message is null when
 * nothing changes (e.g. an add that an earlier attempt already saved). Operations carry only
 * what changes, so re-applying them to a newer file keeps other edits.
 */
export function applyOperation(recipes, operation, nowIso) {
  const index = typeof operation?.id === "string" ? recipes.findIndex((recipe) => recipe.id === operation.id.toLowerCase()) : -1;
  const current = index >= 0 ? recipes[index] : null;
  const replace = (recipe) => recipes.map((entry, position) => (position === index ? recipe : entry));

  switch (operation?.type) {
    case "add": {
      // BR-REC-49: you choose yourself whether you have eaten a new recipe.
      if (typeof operation.recipe?.gegeten !== "boolean") throw badRequest("Kies of je dit recept al gegeten hebt.");
      const recipe = validateRecipe({ ...operation.recipe, foto: null, aangemaakt: nowIso, gewijzigd: nowIso });
      if (!recipe.bron.geimporteerdOp) recipe.bron.geimporteerdOp = nowIso.slice(0, 10);
      if (recipes.some((entry) => entry.id === recipe.id)) return { recipes, message: null };
      const duplicate = findDuplicate(recipes, recipe);
      if (duplicate && operation.confirmDuplicate !== true) {
        const error = new Error(`"${duplicate.titel.waarde}" staat al in je recepten. Wil je het toch nog eens toevoegen?`);
        error.status = 409;
        error.code = "duplicate";
        throw error;
      }
      return { recipes: [...recipes, recipe], message: `Recept toegevoegd via Northstar: ${recipe.titel.waarde}` };
    }
    case "update": {
      if (!current) throw notFound();
      const changes = isRecord(operation.changes) ? operation.changes : {};
      const patch = Object.fromEntries(Object.entries(changes).filter(([key]) => EDITABLE.includes(key)));
      const next = validateRecipe({ ...current, ...patch });
      if (JSON.stringify(next) === JSON.stringify(current)) return { recipes, message: null };
      return { recipes: replace({ ...next, gewijzigd: nowIso }), message: `Recept gewijzigd via Northstar: ${next.titel.waarde}` };
    }
    case "macros": {
      // Internal only: the AI estimate (BR-REC-63). Skipped when the ingredients changed since the
      // estimate was asked, or when you typed your own values per portion.
      if (!current) throw notFound();
      const estimate = isRecord(operation.macros) ? operation.macros : {};
      if (ingredientsHash(current.ingredienten) !== estimate.schatting?.basis) return { recipes, message: null, skipped: "verouderd" };
      if (Object.values(current.macros.perPortie ?? {}).some((value) => value?.herkomst === "handmatig")) return { recipes, message: null, skipped: "eigen" };
      const porties = current.porties ?? (estimate.schatting?.porties ? { waarde: estimate.schatting.porties, herkomst: "geschat", betrouwbaarheid: "midden" } : null);
      const next = validateRecipe({ ...current, porties, macros: estimate });
      if (JSON.stringify(next) === JSON.stringify(current)) return { recipes, message: null };
      return { recipes: replace({ ...next, gewijzigd: nowIso }), message: `Voedingswaarden geschat via Northstar: ${next.titel.waarde}` };
    }
    case "made": {
      // BR-REC-51: "made today" counts once per day, marks the recipe as eaten, and may carry a score.
      if (!current) throw notFound();
      const today = localDate(Date.parse(nowIso));
      const counted = current.gemaakt.laatst === today;
      const score = operation.score === undefined || operation.score === null ? current.score : parseScore(operation.score);
      const next = validateRecipe({
        ...current,
        gegeten: true,
        gemaakt: { laatst: today, aantal: counted ? current.gemaakt.aantal : current.gemaakt.aantal + 1 },
        score,
      });
      if (JSON.stringify(next) === JSON.stringify(current)) return { recipes, message: null };
      return { recipes: replace({ ...next, gewijzigd: nowIso }), message: `Recept gemaakt (${today}) via Northstar: ${next.titel.waarde}` };
    }
    case "photo": {
      // Internal only: set by the photo route after the image file is committed.
      if (!current) throw notFound();
      const foto = validateFoto(operation.foto);
      if (JSON.stringify(foto) === JSON.stringify(current.foto)) return { recipes, message: null };
      return {
        recipes: replace({ ...current, foto, gewijzigd: nowIso }),
        message: `Foto ${foto ? "gewijzigd" : "verwijderd"} via Northstar: ${current.titel.waarde}`,
        removedPhoto: current.foto?.pad ?? null,
      };
    }
    case "delete": {
      if (!current) return { recipes, message: null };
      return {
        recipes: recipes.filter((_, position) => position !== index),
        message: `Recept verwijderd via Northstar: ${current.titel.waarde}`,
        removedPhoto: current.foto?.pad ?? null,
      };
    }
    default:
      throw badRequest("Onbekende bewerking.");
  }
}

// ---------- Concepts (imports waiting for review) ----------

export const MAX_CONCEPTS = 500;
export const MAX_BULK_CONCEPTS = 10;

/**
 * One key per source, so the same video is recognised whatever form its link has: TikTok by
 * video number (tiktok.com/@x/video/1, tiktokv.com/share/video/1, m.tiktok.com/v/1.html),
 * Instagram by post code (/p/, /reel/, /tv/). Other links are compared as they are.
 */
export function sourceKey(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^(?:www|m|vm|vt)\./, "");
    const video = /\/video\/(\d{6,25})|\/v\/(\d{6,25})\.html/.exec(url.pathname);
    if ((host === "tiktok.com" || host === "tiktokv.com") && video) return `tiktok:${video[1] ?? video[2]}`;
    const post = /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,60})/.exec(url.pathname);
    if ((host === "instagram.com" || host === "instagr.am") && post) return `instagram:${post[1]}`;
  } catch {
    // compared as text below
  }
  return value;
}

function httpUrl(value, label) {
  const url = text(value, label, 2000);
  if (!url) return null;
  try {
    if (["http:", "https:"].includes(new URL(url).protocol)) return url;
  } catch {
    // invalid below
  }
  throw badRequest(`${label} is ongeldig.`);
}

/**
 * A concept is an imported recipe that still has to be reviewed (recepten/concepten.json). It
 * holds the recipe as far as the import got it, with the origin of every field, plus the raw
 * source text and the link of the source photo (fetched again during review).
 */
export function validateConcept(input) {
  if (!isRecord(input)) throw badRequest("Ongeldig concept.");
  const recept = validateRecipe({ ...(isRecord(input.recept) ? input.recept : {}), foto: null });
  return {
    id: recept.id,
    aangemaakt: isoOrNull(input.aangemaakt),
    recept: { ...recept, aangemaakt: null, gewijzigd: null },
    tekst: text(input.tekst, "Originele tekst", 20000, { multiline: true }),
    fotoUrl: httpUrl(input.fotoUrl, "Link van de bronfoto"),
    melding: text(input.melding, "Melding", 300),
  };
}

/** add (later review) and delete (rejected or approved) for concepten.json. */
export function applyConceptOperation(concepten, operation, nowIso) {
  switch (operation?.type) {
    case "add": {
      const concept = validateConcept(operation.concept);
      // Reviewing again and choosing "later" updates the concept; importing the same link
      // twice keeps one concept.
      const index = concepten.findIndex((entry) => entry.id === concept.id);
      if (index >= 0) {
        const updated = { ...concept, aangemaakt: concepten[index].aangemaakt };
        if (JSON.stringify(updated) === JSON.stringify(concepten[index])) return { concepten, message: null };
        return { concepten: concepten.map((entry, position) => (position === index ? updated : entry)), message: `Te beoordelen recept bijgewerkt via Northstar: ${concept.recept.titel.waarde}` };
      }
      const key = sourceKey(concept.recept.bron.url);
      if (key && concepten.some((entry) => sourceKey(entry.recept.bron.url) === key)) return { concepten, message: null };
      if (concepten.length >= MAX_CONCEPTS) throw badRequest(`Er wachten al ${MAX_CONCEPTS} recepten op controle.`);
      return { concepten: [...concepten, { ...concept, aangemaakt: nowIso }], message: `Recept te beoordelen via Northstar: ${concept.recept.titel.waarde}` };
    }
    case "bulk": {
      // Bulk import (phase 6): several concepts in one commit. A source that already waits is
      // skipped, so running the same export twice adds nothing.
      if (!Array.isArray(operation.concepten) || operation.concepten.length === 0 || operation.concepten.length > MAX_BULK_CONCEPTS) {
        throw badRequest(`Stuur 1 tot ${MAX_BULK_CONCEPTS} recepten tegelijk.`);
      }
      const incoming = operation.concepten.map(validateConcept);
      const ids = new Set(concepten.map((entry) => entry.id));
      const keys = new Set(concepten.map((entry) => sourceKey(entry.recept.bron.url)).filter(Boolean));
      const added = [];
      for (const concept of incoming) {
        const key = sourceKey(concept.recept.bron.url);
        if (ids.has(concept.id) || (key && keys.has(key))) continue;
        if (concepten.length + added.length >= MAX_CONCEPTS) throw badRequest(`Er wachten al ${MAX_CONCEPTS} recepten op controle. Beoordeel er eerst een paar.`);
        ids.add(concept.id);
        if (key) keys.add(key);
        added.push({ ...concept, aangemaakt: nowIso });
      }
      if (!added.length) return { concepten, message: null };
      return { concepten: [...concepten, ...added], message: `${added.length} ${added.length === 1 ? "recept" : "recepten"} te beoordelen via Northstar (bulkimport)` };
    }
    case "delete": {
      const id = typeof operation.id === "string" ? operation.id.toLowerCase() : "";
      const concept = concepten.find((entry) => entry.id === id);
      if (!concept) return { concepten, message: null };
      return { concepten: concepten.filter((entry) => entry !== concept), message: `Te beoordelen recept afgehandeld via Northstar: ${concept.recept.titel.waarde}` };
    }
    default:
      throw badRequest("Onbekende bewerking.");
  }
}

export function serializeConcepts(concepten) {
  return `${JSON.stringify({ version: 1, concepten }, null, 2)}\n`;
}

// ---------- Ingredient library (phase 3) ----------

export const LIBRARY_SOURCES = ["nevo", "off", "handmatig"];
const LIBRARY_KEY = /^[a-z0-9]+(?: [a-z0-9]+)*$/;

function amount(value, label, max) {
  return empty(value) ? null : number(value, label, { min: 0, max });
}

/**
 * One entry of recepten/ingredienten.json: an ingredient (by its normalised key, e.g. "ui") linked
 * to a food from NEVO or Open Food Facts, with its macros per 100 g and, when known, the weight of
 * one piece and the density. Linking once makes the same ingredient link itself in every recipe.
 */
export function validateLibraryEntry(input) {
  if (!isRecord(input)) throw badRequest("Ongeldig ingrediënt.");
  const key = text(input.key, "Ingrediëntsleutel", 80, { required: true });
  if (!LIBRARY_KEY.test(key)) throw badRequest("Ongeldige ingrediëntsleutel.");
  const bron = isRecord(input.bron) ? input.bron : {};
  if (!LIBRARY_SOURCES.includes(bron.type)) throw badRequest("Ongeldige bron van de voedingswaarden.");
  // Own values (BR-REC-56..58): what was typed is kept, and per 100 g is computed here.
  // An older own entry without "invoer" keeps its stored per-100 g values.
  const invoer = bron.type === "handmatig" && !empty(input.invoer) ? validateManualInput(input.invoer) : null;
  const per100g = invoer ? manualPer100g(invoer) : isRecord(input.per100g) ? input.per100g : {};
  const macros = Object.fromEntries(MACRO_KEYS.map((macro) => [macro, amount(per100g[macro], `Voedingswaarde ${macro}`, macro === "kcal" ? 950 : 100)]));
  if (Object.values(macros).every((value) => value === null)) throw badRequest("Een gekoppeld ingrediënt heeft voedingswaarden nodig.");
  return {
    key,
    naam: text(input.naam, "Naam", 150, { required: true }),
    // NEVO food group ("Vlees en gevogelte"…), used for automatic tags such as vegetarian.
    groep: text(input.groep, "Voedingsmiddelengroep", 80),
    bron: { type: bron.type, code: text(bron.code, "Code", 40), naam: text(bron.naam, "Naam in de bron", 150), versie: text(bron.versie, "Versie", 40) },
    per100g: macros,
    stukgewicht: amount(input.stukgewicht, "Gewicht per stuk", 10000),
    dichtheid: empty(input.dichtheid) ? null : number(input.dichtheid, "Dichtheid", { min: 0.1, max: 3 }),
    gewijzigd: isoOrNull(input.gewijzigd),
    // A piece weight that AI proposed and you accepted (BR-REC-19a); without it, it is your own.
    ...(input.stukgewichtBron === "ai" && !empty(input.stukgewicht) ? { stukgewichtBron: "ai" } : {}),
    ...(invoer ? { invoer } : {}),
  };
}

const MACRO_NAMES = { kcal: "kcal", eiwit: "Eiwit", koolhydraten: "Koolhydraten", vet: "Vet" };

/** Own values as typed: per 100 g or per portion of the product (with its weight). kcal is required. */
function validateManualInput(input) {
  if (!isRecord(input)) throw badRequest("Geef de eigen voedingswaarden in.");
  if (input.basis !== "100g" && input.basis !== "portie") throw badRequest("Kies per 100 g of per portie.");
  const portion = input.basis === "portie";
  const portieGram = portion ? number(input.portieGram, "Gewicht van een portie", { min: 0.1, max: 5000 }) : null;
  const waarden = isRecord(input.waarden) ? input.waarden : {};
  const values = Object.fromEntries(MACRO_KEYS.map((macro) => {
    if (empty(waarden[macro])) return [macro, null];
    return [macro, number(waarden[macro], MACRO_NAMES[macro], { min: 0, max: macro === "kcal" ? 50000 : 5000 })];
  }));
  if (values.kcal === null) throw badRequest("kcal is verplicht.");
  const result = { basis: input.basis, portieGram, portieNaam: portion ? text(input.portieNaam, "Naam van de portie", 60) : null, waarden: values };
  const per100 = manualPer100g(result);
  if (per100.kcal > 950) throw badRequest("Meer dan 950 kcal per 100 g kan niet: kijk het getal of het gewicht na.");
  for (const macro of ["eiwit", "koolhydraten", "vet"]) {
    if (per100[macro] !== null && per100[macro] > 100) throw badRequest(`${MACRO_NAMES[macro]}: meer dan 100 g per 100 g kan niet.`);
  }
  if (["eiwit", "koolhydraten", "vet"].reduce((sum, macro) => sum + (per100[macro] ?? 0), 0) > 100.5) {
    throw badRequest("Eiwit, koolhydraten en vet samen zijn meer dan 100 g per 100 g: kijk de getallen na.");
  }
  return result;
}

/** Per 100 g from the typed values; the client uses the same rule (entryFromManual). */
export function manualPer100g(invoer) {
  const factor = invoer.basis === "portie" ? 100 / invoer.portieGram : 1;
  return Object.fromEntries(MACRO_KEYS.map((macro) => {
    const value = invoer.waarden[macro];
    return [macro, value === null ? null : Math.round(value * factor * 1000) / 1000];
  }));
}

/** set (one or more entries, replacing the same key) and delete. */
export function applyLibraryOperation(entries, operation, nowIso) {
  if (operation?.type === "set") {
    const incoming = list(operation.entries, "Ingrediënten", 100).map(validateLibraryEntry);
    let changed = false;
    const next = [...entries];
    for (const entry of incoming) {
      const index = next.findIndex((existing) => existing.key === entry.key);
      const comparable = (value) => JSON.stringify({ ...value, gewijzigd: null });
      if (index >= 0 && comparable(next[index]) === comparable(entry)) continue;
      changed = true;
      if (index >= 0) next[index] = { ...entry, gewijzigd: nowIso };
      else next.push({ ...entry, gewijzigd: nowIso });
    }
    if (!changed) return { entries, message: null };
    return { entries: next.sort((a, b) => a.key.localeCompare(b.key)), message: `Ingrediënten gekoppeld via Northstar: ${incoming.map((entry) => entry.key).join(", ").slice(0, 120)}` };
  }
  if (operation?.type === "delete") {
    const key = typeof operation.key === "string" ? operation.key : "";
    if (!entries.some((entry) => entry.key === key)) return { entries, message: null };
    return { entries: entries.filter((entry) => entry.key !== key), message: `Koppeling verwijderd via Northstar: ${key}` };
  }
  throw badRequest("Onbekende bewerking.");
}

export function serializeLibrary(entries) {
  return `${JSON.stringify({ version: 1, ingredienten: entries }, null, 2)}\n`;
}

export function serializeRecipes(recipes) {
  return `${JSON.stringify({ version: 1, recipes }, null, 2)}\n`;
}

function parseList(content, key, validate, fileName) {
  let json;
  try {
    json = JSON.parse(content);
  } catch {
    json = null;
  }
  if (!Array.isArray(json?.[key])) {
    // Never overwrite a file we cannot read: that would lose data.
    const error = new Error(`${fileName} in de data-repository is geen geldige lijst.`);
    error.status = 502;
    error.kind = "invalid-response";
    throw error;
  }
  return readEntries(json[key], validate);
}

const RECIPES_FILE = { name: "recepten.json", key: "recipes", validate: validateRecipe, serialize: serializeRecipes };
const CONCEPTS_FILE = { name: "concepten.json", key: "concepten", validate: validateConcept, serialize: serializeConcepts };
const LIBRARY_FILE = { name: "ingredienten.json", key: "ingredienten", validate: validateLibraryEntry, serialize: serializeLibrary };
// The AI counter and limit (phase 5): see server/ai.js.
const USAGE_FILE = { name: "ai-gebruik.json", key: "gebruik", validate: validateUsageEntry, serialize: serializeUsage };
// The week planning (v2, fase 1a): see server/planning.js.
const PLAN_FILE = { name: "weekplanning.json", key: "items", validate: validatePlanItem, serialize: serializePlan };
const SHOPPING_FILE = { name: "boodschappen.json", key: "items", validate: validateShoppingItem, serialize: serializeShopping };
const SETTINGS_FILE = { name: "instellingen.json", key: "instellingen", validate: validateSetting, serialize: serializeSettings };
// Healthier proposals (v2, fase 2): see server/healthier.js.
const VARIANTS_FILE = { name: "varianten.json", key: "varianten", validate: validateVariant, serialize: serializeVariants };

// ---------- Photos ----------

/** Detects a JPEG or WebP image by its first bytes; anything else is refused. */
export function photoType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export function decodePhoto(data) {
  if (typeof data !== "string" || !data || data.length > Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 8 || !/^[A-Za-z0-9+/]+=*$/.test(data)) {
    throw badRequest("De foto is ongeldig of groter dan 400 KB.");
  }
  const buffer = Buffer.from(data, "base64");
  if (buffer.length > MAX_PHOTO_BYTES) throw badRequest("De foto is groter dan 400 KB.");
  const type = photoType(buffer);
  if (!type) throw badRequest("Alleen JPEG- of WebP-foto's worden aanvaard.");
  return { buffer, type };
}

// ---------- Service ----------

/**
 * github(method, path, body?) must return { status, json } for a path inside the configured
 * directory of the data repository; blob(sha) returns { status, json } for a git blob (files
 * over 1 MB, which the Contents API returns without content).
 */
export function createRecipesService({ github, blob, now = () => Date.now(), uuid = randomUUID, ttlMs = 60 * 1000, onError = () => {} }) {
  const caches = new Map();
  const inFlight = new Map();
  /** Finished writes per file, so a read that started earlier never replaces a newer list. */
  const writes = new Map();
  const photoCache = new Map();

  function upstream(status) {
    const error = new Error("GitHub returned an error status.");
    error.status = 502;
    error.upstreamStatus = status;
    return error;
  }

  async function readFile(file) {
    const { status, json } = await github("GET", file.name);
    if (status === 404) return { list: [], unreadable: [], sha: null };
    if (status !== 200 || typeof json?.sha !== "string") throw upstream(status);
    let content = typeof json.content === "string" ? json.content : "";
    // Files over 1 MB come without content from the Contents API; fetch the blob instead.
    if (!content && json.size > 0) {
      const large = await blob(json.sha);
      if (large.status !== 200 || typeof large.json?.content !== "string") throw upstream(large.status);
      content = large.json.content;
    }
    const { entries, unreadable } = parseList(Buffer.from(content, "base64").toString("utf8"), file.key, file.validate, file.name);
    return { list: entries, unreadable, sha: json.sha };
  }

  function publish(file, list) {
    const value = { [file.key]: list, today: localDate(now()), stale: false, updatedAt: new Date(now()).toISOString() };
    caches.set(file.name, { value, expiresAt: now() + ttlMs });
    return value;
  }

  async function deletePhoto(path) {
    // Best effort: a leftover photo file costs nothing and never breaks the recipes.
    try {
      const { status, json } = await github("GET", path);
      if (status !== 200 || typeof json?.sha !== "string") return;
      await github("DELETE", path, { message: `Oude receptfoto opgeruimd via Northstar`, sha: json.sha });
      photoCache.delete(path);
    } catch (error) {
      onError(error);
    }
  }

  /** Reads the file, applies change(list) → { list, message, removedPhoto } and writes it (BR-REC-05). */
  async function commitFile(file, change) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const current = await readFile(file);
      const result = change(current.list);
      if (!result.message) return { value: publish(file, current.list), result };
      const { status } = await github("PUT", file.name, {
        message: result.message,
        content: Buffer.from(file.serialize([...result.list, ...current.unreadable]), "utf8").toString("base64"),
        ...(current.sha ? { sha: current.sha } : {}),
      });
      if (status === 200 || status === 201) {
        writes.set(file.name, (writes.get(file.name) ?? 0) + 1);
        return { value: publish(file, result.list), result };
      }
      if (status !== 409 && status !== 422) throw upstream(status);
    }
    const error = new Error("De recepten werden tegelijk gewijzigd; probeer opnieuw.");
    error.status = 409;
    throw error;
  }

  async function getFile(file, { refresh = false } = {}) {
    const cache = caches.get(file.name);
    if (!refresh && cache && cache.expiresAt > now()) return cache.value;
    if (inFlight.has(file.name)) return inFlight.get(file.name);
    const promise = (async () => {
      const started = writes.get(file.name);
      try {
        const { list } = await readFile(file);
        return writes.get(file.name) !== started ? caches.get(file.name).value : publish(file, list);
      } catch (error) {
        const last = caches.get(file.name);
        if (last) return { ...last.value, stale: true };
        throw error;
      } finally {
        inFlight.delete(file.name);
      }
    })();
    inFlight.set(file.name, promise);
    return promise;
  }

  const get = (options) => getFile(RECIPES_FILE, options);
  const getConcepts = (options) => getFile(CONCEPTS_FILE, options);
  const getLibrary = (options) => getFile(LIBRARY_FILE, options);

  async function applyLibrary(operation) {
    const nowIso = new Date(now()).toISOString();
    return (await commitFile(LIBRARY_FILE, (list) => {
      const result = applyLibraryOperation(list, operation, nowIso);
      return { list: result.entries, message: result.message };
    })).value;
  }

  const getPlan = (options) => getFile(PLAN_FILE, options);

  /** A batch of week-planning operations, one commit (BR-REC-63..67). */
  async function applyPlan(operations) {
    const nowIso = new Date(now()).toISOString();
    return (await commitFile(PLAN_FILE, (list) => {
      const result = applyPlanOperations(list, operations, nowIso, localDate(now()));
      return { list: result.items, message: result.message };
    })).value;
  }

  const getShopping = (options) => getFile(SHOPPING_FILE, options);
  const getSettings = (options) => getFile(SETTINGS_FILE, options);

  /** A batch of shopping-list operations, one commit (BR-REC-69..75). */
  async function applyShopping(operations) {
    const nowIso = new Date(now()).toISOString();
    return (await commitFile(SHOPPING_FILE, (list) => {
      const result = applyShoppingOperations(list, operations, nowIso);
      return { list: result.items, message: result.message };
    })).value;
  }

  /** Pantry and remembered shop categories (BR-REC-72, BR-REC-76). */
  async function applySettings(operations) {
    return (await commitFile(SETTINGS_FILE, (list) => {
      const result = applySettingsOperations(list, operations);
      return { list: result.entries, message: result.message };
    })).value;
  }

  const getVariants = (options) => getFile(VARIANTS_FILE, options);

  /** Toggles and deletions of healthier proposals from the browser (BR-REC-83). */
  async function applyVariants(operations) {
    return (await commitFile(VARIANTS_FILE, (list) => {
      const result = applyVariantOperations(list, operations);
      return { list: result.variants, message: result.message };
    })).value;
  }

  /** A new proposal after an AI call; it replaces the previous one of that recipe. */
  async function saveVariant(variant) {
    return (await commitFile(VARIANTS_FILE, (list) => {
      const result = setVariant(list, variant);
      return { list: result.variants, message: result.message };
    })).value;
  }

  async function applyConcept(operation) {
    const nowIso = new Date(now()).toISOString();
    return (await commitFile(CONCEPTS_FILE, (list) => {
      const result = applyConceptOperation(list, operation, nowIso);
      return { list: result.concepten, message: result.message };
    })).value;
  }

  async function commit(operation) {
    const nowIso = new Date(now()).toISOString();
    const { value, result } = await commitFile(RECIPES_FILE, (list) => {
      const applied = applyOperation(list, operation, nowIso);
      return { list: applied.recipes, message: applied.message, removedPhoto: applied.removedPhoto };
    });
    if (result.message && result.removedPhoto) await deletePhoto(result.removedPhoto);
    // An approved concept leaves the review queue. Best effort: when this fails the concept
    // stays, and approving it again is caught by the duplicate check (BR-REC-04).
    if (operation.type === "add" && typeof operation.conceptId === "string" && UUID.test(operation.conceptId)) {
      try {
        await applyConcept({ type: "delete", id: operation.conceptId });
      } catch (error) {
        onError(error);
      }
    }
    return value;
  }

  /** Stores a compressed photo as its own file, then points the recipe to it (one commit each). */
  async function setPhoto({ id, data, herkomst = "eigen" }) {
    if (typeof id !== "string" || !UUID.test(id)) throw badRequest("Ongeldig recept.");
    const { recipes } = await get();
    if (!recipes.some((recipe) => recipe.id === id.toLowerCase())) throw notFound();
    if (data === null) return commit({ type: "photo", id, foto: null });
    const { buffer, type } = decodePhoto(data);
    const path = `fotos/${id.toLowerCase()}-${uuid().replace(/-/g, "").slice(0, 12)}.${type}`;
    const { status } = await github("PUT", path, { message: "Receptfoto toegevoegd via Northstar", content: buffer.toString("base64") });
    if (status !== 200 && status !== 201) throw upstream(status);
    photoCache.set(path, { buffer, type });
    return commit({ type: "photo", id, foto: { pad: path, herkomst: herkomst === "bron" ? "bron" : "eigen" } });
  }

  /** The photo of a recipe as bytes, or null when the recipe has none. */
  async function photo(id) {
    if (typeof id !== "string" || !UUID.test(id)) return null;
    const { recipes } = await get();
    const path = recipes.find((recipe) => recipe.id === id.toLowerCase())?.foto?.pad;
    if (!path) return null;
    const cached = photoCache.get(path);
    if (cached) return { ...cached, path };
    const { status, json } = await github("GET", path);
    if (status === 404) return null;
    if (status !== 200 || typeof json?.content !== "string") throw upstream(status);
    const buffer = Buffer.from(json.content, "base64");
    const type = photoType(buffer);
    if (!type) return null;
    if (photoCache.size >= 30) photoCache.delete(photoCache.keys().next().value);
    photoCache.set(path, { buffer, type });
    return { buffer, type, path };
  }

  /** Entries of recepten/import/ (the NEVO upload); empty when the folder does not exist. */
  /**
   * The files the owner uploads (the NEVO table): recepten/import/ and, because a file is easily
   * uploaded one folder higher, recepten/ itself.
   */
  async function listImportDir() {
    const list = async (path) => {
      const { status, json } = await github("GET", path);
      if (status === 404) return [];
      if (status !== 200 || !Array.isArray(json)) throw upstream(status);
      return json.filter((entry) => typeof entry?.name === "string" && typeof entry?.sha === "string").map((entry) => ({ name: entry.name, sha: entry.sha, size: entry.size, type: entry.type }));
    };
    const [imported, root] = await Promise.all([list("import"), list("")]);
    return [...imported, ...root.filter((entry) => !imported.some((other) => other.sha === entry.sha))];
  }

  async function readBlob(sha) {
    const { status, json } = await blob(sha);
    if (status !== 200 || typeof json?.content !== "string") throw upstream(status);
    return Buffer.from(json.content, "base64");
  }

  /** The AI usage entries; change(fn) commits fn(entries) → { list, message } and returns the new entries. */
  const usage = {
    read: async () => (await getFile(USAGE_FILE)).gebruik,
    change: async (change) => (await commitFile(USAGE_FILE, change)).value.gebruik,
  };

  return { get, apply: commit, setPhoto, photo, getConcepts, applyConcept, getLibrary, applyLibrary, getPlan, applyPlan, getShopping, applyShopping, getSettings, applySettings, getVariants, applyVariants, saveVariant, listImportDir, readBlob, usage };
}
