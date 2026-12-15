// "Gezonder maken" for the tab Recepten (v2, fase 2; docs/recepten.md §16). Gemini proposes a
// few realistic swaps for one recipe; the app checks them deterministically here and computes
// the macros itself in the browser (src/recipes/healthier.ts). The AI never gives nutrition values.
//
// Proposals are stored in recepten/varianten.json (one per recipe), apart from recepten.json so a
// proposal never collides with editing the recipe. Opening a stored proposal costs no AI call.

export const GOALS = ["kcal", "eiwit", "groente", "suiker", "bewerkt"];
export const MAX_SWAPS = 6;
export const MAX_NEW = 120;
export const MAX_REASON = 140;
export const MIN_FACTOR = 0.6;
export const MAX_FACTOR = 0.9;
export const MAX_VARIANTS = 1000;
export const MAX_OPERATIONS = 50;
export const MAX_RULES = 20;
export const MAX_RULE_WORDS = 30;
export const DEFAULT_THRESHOLD = 750;
export const MIN_THRESHOLD = 300;
export const MAX_THRESHOLD = 2000;
const MAX_STEPS = 12;
const MAX_OUTPUT_TOKENS = 2048;

/** The rule from the plan (§4): pasta is never replaced by vegetable "pasta". */
export const DEFAULT_RULES = [{
  id: "pasta",
  van: ["pasta", "spaghetti", "penne", "tagliatelle", "tagliatelli", "fusilli", "linguine", "macaroni", "farfalle", "rigatoni", "lasagne", "lasagnevellen", "noedels", "mie"],
  naar: ["courgette", "courgetti", "zucchini", "zoodles", "groentepasta", "groentespaghetti", "groentenoedels", "spaghettipompoen", "pompoenspaghetti", "wortelspaghetti", "shirataki", "konjac"],
  tekst: "Vervang nooit pasta door courgette of groentepasta.",
}];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const SWAP_ID = /^r\d{1,2}$/;
const RULE_ID = /^[a-z0-9-]{1,40}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const clean = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Lower case, without accents, only letters and digits: "Crème fraîche" → "creme fraiche". */
export const normalizeWords = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Short fingerprint of the ingredient lines (FNV-1a), to see whether the recipe changed since the
 * proposal. src/recipes/healthier.ts computes the same value.
 */
export function ingredientsHash(ingredients) {
  const source = (Array.isArray(ingredients) ? ingredients : []).map((ingredient) => `${ingredient.id}|${ingredient.tekstOrigineel}`).join("\n");
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

// ---------- Forbidden swaps ----------

const words = (line) => normalizeWords(line).split(" ").filter(Boolean);
// A Dutch compound names its kind at the end: "volkorenspaghetti" is spaghetti, "pastasaus" is not pasta.
const isKind = (line, terms) => words(line).some((word) => terms.some((term) => word === term || word.endsWith(term)));
// For the new line, any mention counts: forbidding one proposal too many is the safe side.
const mentions = (line, terms) => words(line).some((word) => terms.some((term) => word.includes(term)));

function ruleTerms(rule) {
  return { van: rule.van.map(normalizeWords).filter(Boolean), naar: rule.naar.map(normalizeWords).filter(Boolean) };
}

/** A swap is forbidden when the original line is a "van" and the new line mentions a "naar" (BR-REC-80). */
export function isForbidden(origineelTekst, nieuw, rules) {
  return rules.some((rule) => {
    const terms = ruleTerms(rule);
    return isKind(origineelTekst, terms.van) && mentions(nieuw, terms.naar);
  });
}

/**
 * An addition (no original line) is forbidden only when the same proposal also swaps a "van"
 * line: "100 g spaghetti" plus an added "150 g courgetti" is the half-and-half trick. Extra
 * courgette in the sauce of an unchanged pasta stays allowed.
 */
function forbiddenAddition(nieuw, swappedLines, rules) {
  return rules.some((rule) => {
    const terms = ruleTerms(rule);
    return mentions(nieuw, terms.naar) && swappedLines.some((line) => isKind(line, terms.van));
  });
}

// ---------- Settings: rules and threshold ----------

function wordList(value, label) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_RULE_WORDS) throw badRequest(`${label}: 1 tot ${MAX_RULE_WORDS} woorden.`);
  const list = [...new Set(value.map((word) => {
    const normalized = normalizeWords(word);
    if (!normalized || normalized.length > 40) throw badRequest(`${label}: ongeldig woord.`);
    return normalized;
  }))];
  return list;
}

export function validateRule(input) {
  if (!isRecord(input) || typeof input.id !== "string" || !RULE_ID.test(input.id)) throw badRequest("Ongeldige regel.");
  return { id: input.id, van: wordList(input.van, "Vervang nooit"), naar: wordList(input.naar, "Door"), tekst: clean(input.tekst, MAX_REASON) || null };
}

export function validateRules(value) {
  if (!Array.isArray(value) || value.length > MAX_RULES) throw badRequest(`Hoogstens ${MAX_RULES} verboden ruilingen.`);
  const rules = value.map(validateRule);
  if (new Set(rules.map((rule) => rule.id)).size !== rules.length) throw badRequest("Twee regels hebben hetzelfde id.");
  return rules;
}

export function validateThreshold(value) {
  if (!Number.isInteger(value) || value < MIN_THRESHOLD || value > MAX_THRESHOLD) throw badRequest(`De portiedrempel moet een geheel getal tussen ${MIN_THRESHOLD} en ${MAX_THRESHOLD} kcal zijn.`);
  return value;
}

export const rulesOf = (settings) => settings.find((entry) => entry.id === "verbodenRuilingen")?.waarde ?? DEFAULT_RULES;
export const thresholdOf = (settings) => settings.find((entry) => entry.id === "portieDrempelKcal")?.waarde ?? DEFAULT_THRESHOLD;

// ---------- Request ----------

const nullable = (type) => ({ type: [type, "null"] });

/** JSON Schema of the answer: swaps and an optional smaller portion; no field for nutrition values. */
export const HEALTHIER_SCHEMA = {
  type: "object",
  properties: {
    ruilingen: {
      type: "array",
      items: {
        type: "object",
        properties: {
          origineelId: nullable("string"),
          nieuw: { type: "string" },
          uitleg: { type: "string" },
          doelen: { type: "array", items: { type: "string", enum: GOALS } },
        },
        required: ["origineelId", "nieuw", "uitleg", "doelen"],
      },
    },
    kleinerePortie: {
      type: ["object", "null"],
      properties: { factor: { type: "number" }, uitleg: { type: "string" } },
      required: ["factor", "uitleg"],
    },
  },
  required: ["ruilingen", "kleinerePortie"],
};

export const HEALTHIER_INSTRUCTIONS = [
  "Je maakt een gezondere versie van het recept hieronder door enkele ingrediënten te vervangen, aan te passen of toe te voegen.",
  "Doelen: in de eerste plaats minder kcal per portie en meer eiwit. Daarnaast: minder bewerkte producten, meer groente, minder toegevoegde suiker.",
  "Regels:",
  `- Hoogstens ${MAX_SWAPS} ruilingen, alleen realistische die je in een Belgische supermarkt vindt (bv. room → light kookroom of half/half met magere kwark, gehakt → mager rundsgehakt, extra groente toevoegen).`,
  "- Behoud de smaak, de keuken en het karakter van het gerecht. Liever minder ruilingen dan een ander gerecht.",
  "- Respecteer ALTIJD de verboden ruilingen hieronder.",
  "- Geef GEEN voedingswaarden, kcal of grammen eiwit: de app rekent die zelf uit.",
  "- \"origineelId\": het id tussen [ ] van het ingrediënt dat je vervangt of aanpast, of null voor een toevoeging.",
  `- "nieuw": de nieuwe ingrediëntregel in het Nederlands, met hoeveelheid en eenheid vooraan, voor het hele recept (bv. "150 g magere kwark"). Hoogstens ${MAX_NEW} tekens.`,
  `- "uitleg": één korte zin in het Nederlands, hoogstens ${MAX_REASON} tekens, waarom dit gezonder is en wat het met de smaak doet.`,
  "- \"doelen\": welke doelen de ruiling dient (kcal, eiwit, groente, suiker, bewerkt).",
].join("\n");

function macroLine(perPortie) {
  if (!perPortie) return "onbekend";
  const parts = [["kcal", "kcal"], ["eiwit", "g eiwit"], ["koolhydraten", "g koolhydraten"], ["vet", "g vet"]]
    .filter(([key]) => typeof perPortie[key]?.waarde === "number")
    .map(([key, unit]) => `${Math.round(perPortie[key].waarde)} ${unit}`);
  return parts.length ? `ongeveer ${parts.join(", ")}` : "onbekend";
}

/** Only recipe content goes out: no names, no accounts, no links. */
export function buildHealthierRequest({ recipe, rules, magKleinerePortie }) {
  const keuken = (recipe.tags ?? []).filter((tag) => tag.categorie === "keuken").map((tag) => tag.naam);
  const ingredients = recipe.ingredienten.map((ingredient) => `[${ingredient.id}] ${clean(ingredient.tekstOrigineel, 300)}${ingredient.optioneel ? " (optioneel)" : ""}${ingredient.groep ? ` (${clean(ingredient.groep, 80)})` : ""}`);
  const steps = recipe.stappen.slice(0, MAX_STEPS).map((step, index) => `${index + 1}. ${clean(step.tekst?.waarde, 300)}`);
  const forbidden = rules.map((rule) => `- Vervang nooit ${rule.van.join(", ")} door ${rule.naar.join(", ")}.${rule.tekst ? ` (${rule.tekst})` : ""}`);
  const portion = magKleinerePortie
    ? `- Een portie is groot. Je MAG een kleinere portie voorstellen in "kleinerePortie": een factor tussen ${MIN_FACTOR} en ${MAX_FACTOR} en één korte zin uitleg. Doe het alleen als het zinvol is; anders null.`
    : "- Stel GEEN kleinere portie voor: zet \"kleinerePortie\" op null.";
  const text = [
    HEALTHIER_INSTRUCTIONS,
    portion,
    "",
    "Verboden ruilingen:",
    ...(forbidden.length ? forbidden : ["- geen"]),
    "",
    `Recept: ${clean(recipe.titel?.waarde, 200)}`,
    ...(keuken.length ? [`Keuken: ${keuken.join(", ")}`] : []),
    `Porties: ${recipe.porties?.waarde ?? "onbekend"}`,
    `Per portie nu: ${macroLine(recipe.macros?.perPortie)}`,
    "",
    "Ingrediënten:",
    ...ingredients,
    "",
    "Bereiding:",
    ...(steps.length ? steps : ["(geen stappen)"]),
  ].join("\n");
  return {
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: HEALTHIER_SCHEMA, maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.4 },
  };
}

// ---------- Answer ----------

function answerJson(json) {
  const text = (json?.candidates?.[0]?.content?.parts ?? []).map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  let answer;
  try {
    answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw Object.assign(new Error("AI answer is not JSON."), { status: 502, kind: "invalid-response" });
  }
  if (!isRecord(answer)) throw Object.assign(new Error("AI answer is not an object."), { status: 502, kind: "invalid-response" });
  return answer;
}

/**
 * Reads the answer deterministically (BR-REC-79, BR-REC-80, BR-REC-81): unknown ingredients,
 * empty or too long lines and forbidden swaps are dropped, at most 6 swaps, a smaller portion only
 * when the app allows it.
 */
export function parseHealthierAnswer(json, { recipe, rules, magKleinerePortie }) {
  const answer = answerJson(json);
  const byId = new Map(recipe.ingredienten.map((ingredient) => [ingredient.id, ingredient]));
  const candidates = [];
  const seen = new Set();
  for (const entry of Array.isArray(answer.ruilingen) ? answer.ruilingen : []) {
    if (!isRecord(entry)) continue;
    const origineelId = typeof entry.origineelId === "string" && entry.origineelId.trim() ? entry.origineelId.trim() : null;
    if (origineelId !== null && (!byId.has(origineelId) || seen.has(origineelId))) continue;
    const nieuw = clean(entry.nieuw, 1000);
    if (!nieuw || nieuw.length > MAX_NEW || !/\p{L}/u.test(nieuw)) continue;
    if (origineelId !== null) seen.add(origineelId);
    const doelen = [...new Set((Array.isArray(entry.doelen) ? entry.doelen : []).filter((goal) => GOALS.includes(goal)))];
    candidates.push({ origineelId, nieuw, uitleg: clean(entry.uitleg, MAX_REASON), doelen });
  }
  const swappedLines = candidates.filter((entry) => entry.origineelId !== null).map((entry) => byId.get(entry.origineelId).tekstOrigineel);
  let weggelaten = 0;
  // The dropped swaps by name ("spaghetti → courgetti"), so the sheet can say what was left out.
  const weggelatenNamen = [];
  const allowed = candidates.filter((entry) => {
    const forbidden = entry.origineelId === null
      ? forbiddenAddition(entry.nieuw, swappedLines, rules)
      : isForbidden(byId.get(entry.origineelId).tekstOrigineel, entry.nieuw, rules);
    if (forbidden) {
      weggelaten += 1;
      const from = entry.origineelId === null ? null : clean(byId.get(entry.origineelId).naam?.waarde ?? byId.get(entry.origineelId).tekstOrigineel, 60);
      if (weggelatenNamen.length < MAX_SWAPS) weggelatenNamen.push(from ? `${from} → ${entry.nieuw}` : `+ ${entry.nieuw}`);
    }
    return !forbidden;
  });
  const ruilingen = allowed.slice(0, MAX_SWAPS).map((entry, index) => ({ id: `r${index + 1}`, ...entry, aan: true }));
  const portion = answer.kleinerePortie;
  const factor = isRecord(portion) && typeof portion.factor === "number" && Number.isFinite(portion.factor) ? Math.round(Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, portion.factor)) * 100) / 100 : null;
  const kleinerePortie = magKleinerePortie && factor !== null ? { factor, uitleg: clean(portion.uitleg, MAX_REASON), aan: false } : null;
  return { ruilingen, kleinerePortie, weggelaten, weggelatenNamen };
}

// ---------- Stored proposals (varianten.json) ----------

function swap(input) {
  if (!isRecord(input) || typeof input.id !== "string" || !SWAP_ID.test(input.id)) throw badRequest("Ongeldige ruiling.");
  const origineelId = input.origineelId === null || input.origineelId === undefined ? null : input.origineelId;
  if (origineelId !== null && (typeof origineelId !== "string" || !SHORT_ID.test(origineelId))) throw badRequest("Ongeldige ruiling.");
  const nieuw = clean(input.nieuw, MAX_NEW + 1);
  if (!nieuw || nieuw.length > MAX_NEW) throw badRequest("Ongeldige ruiling.");
  return {
    id: input.id,
    origineelId,
    nieuw,
    uitleg: clean(input.uitleg, MAX_REASON),
    doelen: (Array.isArray(input.doelen) ? input.doelen : []).filter((goal) => GOALS.includes(goal)),
    aan: input.aan !== false,
  };
}

export function validateVariant(input) {
  if (!isRecord(input) || typeof input.id !== "string" || !UUID.test(input.id) || typeof input.receptId !== "string" || !UUID.test(input.receptId)) throw badRequest("Ongeldige variant.");
  if (typeof input.gemaakt !== "string" || !ISO_TIME.test(input.gemaakt)) throw badRequest("Ongeldige variant.");
  if (typeof input.basis !== "string" || !/^[0-9a-f]{8}$/.test(input.basis)) throw badRequest("Ongeldige variant.");
  if (!Array.isArray(input.ruilingen) || input.ruilingen.length > MAX_SWAPS) throw badRequest("Ongeldige variant.");
  const ruilingen = input.ruilingen.map(swap);
  if (new Set(ruilingen.map((entry) => entry.id)).size !== ruilingen.length) throw badRequest("Ongeldige variant.");
  let kleinerePortie = null;
  if (input.kleinerePortie !== null && input.kleinerePortie !== undefined) {
    const portion = input.kleinerePortie;
    if (!isRecord(portion) || typeof portion.factor !== "number" || portion.factor < MIN_FACTOR || portion.factor > MAX_FACTOR) throw badRequest("Ongeldige variant.");
    kleinerePortie = { factor: portion.factor, uitleg: clean(portion.uitleg, MAX_REASON), aan: portion.aan === true };
  }
  return {
    id: input.id.toLowerCase(),
    receptId: input.receptId.toLowerCase(),
    gemaakt: input.gemaakt,
    model: clean(input.model, 60) || null,
    basis: input.basis,
    ruilingen,
    kleinerePortie,
    weggelaten: Number.isInteger(input.weggelaten) && input.weggelaten >= 0 && input.weggelaten <= 100 ? input.weggelaten : 0,
    weggelatenNamen: (Array.isArray(input.weggelatenNamen) ? input.weggelatenNamen : []).map((name) => clean(name, 140)).filter(Boolean).slice(0, MAX_SWAPS),
  };
}

export function serializeVariants(variants) {
  return `${JSON.stringify({ version: 1, varianten: variants }, null, 2)}\n`;
}

/** After a successful AI call: the new proposal replaces the old one of that recipe. */
export function setVariant(variants, variant) {
  const valid = validateVariant(variant);
  const others = variants.filter((entry) => entry.receptId !== valid.receptId);
  if (others.length >= MAX_VARIANTS) throw badRequest("Te veel bewaarde voorstellen.");
  return { variants: [...others, valid], message: "Gezondere variant bewaard via Northstar" };
}

/**
 * What the browser may change (BR-REC-83):
 * - toggle { variantId, ruilingId | "portie", aan }: a swap or the smaller portion on or off. A
 *   toggle for an older proposal (after "Opnieuw genereren") is ignored.
 * - delete { receptId }
 */
export function applyVariantOperations(variants, operations) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  let next = [...variants];
  let changes = 0;
  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    if (operation.type === "toggle") {
      if (typeof operation.variantId !== "string" || !UUID.test(operation.variantId) || typeof operation.aan !== "boolean") throw badRequest("Ongeldige wijziging.");
      if (typeof operation.ruilingId !== "string" || (operation.ruilingId !== "portie" && !SWAP_ID.test(operation.ruilingId))) throw badRequest("Ongeldige wijziging.");
      const index = next.findIndex((entry) => entry.id === operation.variantId.toLowerCase());
      if (index < 0) continue;
      const current = next[index];
      if (operation.ruilingId === "portie") {
        if (!current.kleinerePortie || current.kleinerePortie.aan === operation.aan) continue;
        next[index] = { ...current, kleinerePortie: { ...current.kleinerePortie, aan: operation.aan } };
      } else {
        const swapIndex = current.ruilingen.findIndex((entry) => entry.id === operation.ruilingId);
        if (swapIndex < 0 || current.ruilingen[swapIndex].aan === operation.aan) continue;
        next[index] = { ...current, ruilingen: current.ruilingen.map((entry, position) => (position === swapIndex ? { ...entry, aan: operation.aan } : entry)) };
      }
      changes += 1;
    } else if (operation.type === "delete") {
      if (typeof operation.receptId !== "string" || !UUID.test(operation.receptId)) throw badRequest("Ongeldige wijziging.");
      const kept = next.filter((entry) => entry.receptId !== operation.receptId.toLowerCase());
      if (kept.length === next.length) continue;
      next = kept;
      changes += 1;
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }
  if (changes === 0) return { variants, message: null };
  return { variants: next, message: `Gezondere variant bijgewerkt via Northstar (${changes} ${changes === 1 ? "wijziging" : "wijzigingen"})` };
}
