// AI import for the Recepten tab (phase 5, docs/recepten.md §9): Gemini structures a pasted
// text or screenshots into a draft recipe. Optional: without a key, at the monthly limit or when
// Gemini fails, the app goes on by hand. The AI never converts units or calculates macros; the
// app does that deterministically. It may estimate the weight of one piece ("Stukgewichten", a
// proposal you accept) and, by your choice (BR-REC-63), the macros of a whole recipe as a marked
// estimate; per portion and the checks are done here.
//
// The monthly counter lives in the data repo (recepten/ai-gebruik.json), so a restart of Render
// does not reset it. Every call is reserved (counted and committed) BEFORE it is made, so the
// limit holds even when two imports run at the same time.

import { randomUUID } from "node:crypto";
import { buildHealthierRequest, ingredientsHash, parseHealthierAnswer, rulesOf, thresholdOf } from "./healthier.js";

export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 1000;
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 1200 * 1024;
export const MAX_TEXT = 20000;
const MAX_OUTPUT_TOKENS = 4096;
const IMAGE_TYPES = ["image/jpeg", "image/webp", "image/png"];
const RELIABILITY = ["hoog", "midden", "laag"];
const ESTIMABLE = ["titel", "porties", "voorbereiding", "totaal"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clientError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

// ---------- Usage file ----------

/** "2026-12" in Belgian time: the limit resets on the 1st of the month. */
export function monthOf(ms) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit" }).formatToParts(new Date(ms));
  return `${parts.find((part) => part.type === "year").value}-${parts.find((part) => part.type === "month").value}`;
}

const count = (value) => (Number.isInteger(value) && value >= 0 && value < 1e12 ? value : 0);

/** One entry of ai-gebruik.json: the limit, or the use in one month. */
export function validateUsageEntry(input) {
  if (!input || typeof input !== "object") throw clientError(400, "Ongeldig AI-gebruik.");
  if (input.soort === "limiet") {
    if (!Number.isInteger(input.waarde) || input.waarde < 0 || input.waarde > MAX_LIMIT) throw clientError(400, `De AI-limiet moet een geheel getal tussen 0 en ${MAX_LIMIT} zijn.`);
    return { soort: "limiet", waarde: input.waarde };
  }
  if (input.soort === "maand" && typeof input.maand === "string" && /^\d{4}-\d{2}$/.test(input.maand)) {
    return { soort: "maand", maand: input.maand, aanroepen: count(input.aanroepen), mislukt: count(input.mislukt), invoerTokens: count(input.invoerTokens), uitvoerTokens: count(input.uitvoerTokens) };
  }
  throw clientError(400, "Ongeldig AI-gebruik.");
}

export function serializeUsage(entries) {
  return `${JSON.stringify({ version: 1, gebruik: entries }, null, 2)}\n`;
}

export const limitOf = (entries) => entries.find((entry) => entry.soort === "limiet")?.waarde ?? DEFAULT_LIMIT;
const monthEntry = (entries, maand) => entries.find((entry) => entry.soort === "maand" && entry.maand === maand) ?? { soort: "maand", maand, aanroepen: 0, mislukt: 0, invoerTokens: 0, uitvoerTokens: 0 };
/** Failed calls cost nothing (Google does not bill errors), so they do not count against the limit. */
const used = (entry) => Math.max(0, entry.aanroepen - entry.mislukt);

function withMonth(entries, entry) {
  // Keep the last 24 months; older ones are of no use.
  const months = [entry, ...entries.filter((item) => item.soort === "maand" && item.maand !== entry.maand)].sort((a, b) => b.maand.localeCompare(a.maand)).slice(0, 24);
  return [...entries.filter((item) => item.soort !== "maand"), ...months];
}

export function usageSummary(entries, maand) {
  const entry = monthEntry(entries, maand);
  return { maand, gebruikt: used(entry), limiet: limitOf(entries), mislukt: entry.mislukt, invoerTokens: entry.invoerTokens, uitvoerTokens: entry.uitvoerTokens };
}

/** Counts one call for this month, or refuses when the limit is reached (BR-REC-33). */
export function reserveCall(entries, maand, label = "AI-import") {
  const limiet = limitOf(entries);
  const entry = monthEntry(entries, maand);
  if (limiet === 0) throw clientError(429, "AI staat uit (limiet 0). Je kunt handmatig verder.", "ai_limit");
  if (used(entry) >= limiet) throw clientError(429, `De AI-limiet van deze maand is bereikt (${used(entry)} van ${limiet}). Je kunt handmatig verder.`, "ai_limit");
  return { list: withMonth(entries, { ...entry, aanroepen: entry.aanroepen + 1 }), message: `${label} ${maand} via Northstar` };
}

/** After the call: the real token use, or that it failed. */
export function recordCall(entries, maand, { ok, invoerTokens = 0, uitvoerTokens = 0 }) {
  const entry = monthEntry(entries, maand);
  const next = ok
    ? { ...entry, invoerTokens: entry.invoerTokens + count(invoerTokens), uitvoerTokens: entry.uitvoerTokens + count(uitvoerTokens) }
    : { ...entry, mislukt: Math.min(entry.aanroepen, entry.mislukt + 1) };
  return { list: withMonth(entries, next), message: `AI-gebruik ${maand} bijgewerkt via Northstar` };
}

export function setLimit(entries, waarde) {
  const limit = validateUsageEntry({ soort: "limiet", waarde });
  return { list: [limit, ...entries.filter((entry) => entry.soort !== "limiet")], message: `AI-limiet op ${waarde} gezet via Northstar` };
}

// ---------- Request ----------

/** Checks what the browser sends: { tekst?, afbeeldingen?: [{ type, data }] }. */
export function validateAiInput(body) {
  const tekst = typeof body?.tekst === "string" ? body.tekst.replace(/\r\n?/g, "\n").trim() : "";
  if (tekst.length > MAX_TEXT) throw clientError(400, `De tekst is te lang (hoogstens ${MAX_TEXT} tekens).`);
  const images = Array.isArray(body?.afbeeldingen) ? body.afbeeldingen : [];
  if (images.length > MAX_IMAGES) throw clientError(400, `Hoogstens ${MAX_IMAGES} screenshots per keer.`);
  const afbeeldingen = images.map((image) => {
    if (!image || !IMAGE_TYPES.includes(image.type) || typeof image.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(image.data)) throw clientError(400, "Een screenshot is ongeldig.");
    if (Buffer.byteLength(image.data, "base64") > MAX_IMAGE_BYTES) throw clientError(400, "Een screenshot is te groot.");
    return { type: image.type, data: image.data };
  });
  if (!tekst && !afbeeldingen.length) throw clientError(400, "Plak een tekst of kies een screenshot.");
  return { tekst, afbeeldingen };
}

const nullable = (type) => ({ type: [type, "null"] });

/** JSON Schema for the answer (generationConfig.responseJsonSchema). */
export const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    isRecept: { type: "boolean" },
    titel: nullable("string"),
    porties: nullable("number"),
    voorbereidingMinuten: nullable("integer"),
    totaalMinuten: nullable("integer"),
    ingredienten: { type: "array", items: { type: "string" } },
    stappen: { type: "array", items: { type: "string" } },
    geschat: {
      type: "array",
      items: { type: "object", properties: { veld: { type: "string", enum: ESTIMABLE }, betrouwbaarheid: { type: "string", enum: RELIABILITY } }, required: ["veld", "betrouwbaarheid"] },
    },
    keuken: { type: "object", properties: { naam: nullable("string"), betrouwbaarheid: { type: "string", enum: RELIABILITY } }, required: ["naam", "betrouwbaarheid"] },
    namenNl: { type: "array", items: { type: "object", properties: { regel: { type: "string" }, naam: { type: "string" } }, required: ["regel", "naam"] } },
    stappenNl: { type: "array", items: { type: "string" } },
  },
  required: ["isRecept", "titel", "porties", "voorbereidingMinuten", "totaalMinuten", "ingredienten", "stappen", "geschat", "keuken", "namenNl"],
};

export const INSTRUCTIONS = [
  "Je haalt een recept uit de tekst en/of de screenshots die volgen (een caption van Instagram of TikTok, een receptensite, een foto van een kookboek).",
  "Regels:",
  "- Neem ingrediënten en stappen over zoals ze in de bron staan: zelfde taal, zelfde hoeveelheden en eenheden. Reken NIETS om (geen cups naar ml, geen °F naar °C) en vertaal niet; de app doet dat zelf.",
  "- Eén ingrediënt per regel, met hoeveelheid en eenheid vooraan als die er staan (bv. \"200 g bloem\", \"2 tbsp olive oil\"). Een kopje voor een groep schrijf je als een eigen regel die eindigt op een dubbelpunt (bv. \"Voor de saus:\").",
  "- Verzin geen ingrediënten of stappen die niet in de bron staan. Hashtags, emoji, reclame en \"link in bio\" laat je weg.",
  "- Eén stap per element, zonder nummer vooraan.",
  "- Titel, porties en tijden: neem ze over als ze er staan. Staan ze er niet, maar kun je ze redelijk schatten, vul ze dan in en zet het veld in \"geschat\" met een betrouwbaarheid (hoog, midden of laag). Kun je het niet schatten, gebruik null.",
  "- \"keuken\": de keuken van het gerecht in het Nederlands in kleine letters (bv. \"italiaans\", \"mexicaans\", \"aziatisch\", \"indisch\", \"belgisch\"), of null bij twijfel.",
  "- \"namenNl\": voor elke ingrediëntregel die NIET in het Nederlands staat: de regel precies zoals in \"ingredienten\" en de naam van het ingrediënt in het Nederlands zoals in België gebruikelijk, zonder hoeveelheid, eenheid of bereiding (bv. regel \"2 cups chopped onion\", naam \"ui\"). Merknamen en productnamen vertaal je niet (\"Philadelphia cream cheese\" wordt \"Philadelphia roomkaas\", \"Sriracha\" blijft \"Sriracha\"). Regels die al in het Nederlands staan, laat je weg.",
  "- \"stappenNl\": staan de stappen NIET in het Nederlands, geef dan dezelfde stappen vertaald naar het Nederlands zoals in België gebruikelijk, in dezelfde volgorde en evenveel als in \"stappen\", zonder iets toe te voegen of weg te laten; reken ook hier niets om. Staan ze al in het Nederlands, geef een lege lijst.",
  "- Staat er geen recept in de bron, zet isRecept op false en laat de lijsten leeg.",
].join("\n");

export function buildRequest({ tekst, afbeeldingen }) {
  const parts = [{ text: INSTRUCTIONS }];
  if (tekst) parts.push({ text: `Tekst van de bron:\n"""\n${tekst}\n"""` });
  for (const image of afbeeldingen) parts.push({ inlineData: { mimeType: image.type, data: image.data } });
  return {
    contents: [{ role: "user", parts }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: RESPONSE_SCHEMA, maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.2 },
  };
}

// ---------- Answer ----------

const cleanLine = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const inRange = (value, min, max) => (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null);

/** Reads the answer into a draft; anything malformed is dropped, nothing is invented. */
export function parseAnswer(json) {
  const candidate = json?.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  let answer;
  try {
    answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw Object.assign(new Error("AI answer is not JSON."), { status: 502, kind: "invalid-response" });
  }
  if (!answer || typeof answer !== "object") throw Object.assign(new Error("AI answer is not an object."), { status: 502, kind: "invalid-response" });
  const ingredienten = (Array.isArray(answer.ingredienten) ? answer.ingredienten : []).map((line) => cleanLine(line, 300)).filter(Boolean).slice(0, 80);
  const stappen = (Array.isArray(answer.stappen) ? answer.stappen : []).map((line) => cleanLine(line, 2000).replace(/^\d+[.)]\s*/, "")).filter(Boolean).slice(0, 60);
  if (answer.isRecept === false || (!ingredienten.length && !stappen.length)) {
    throw clientError(422, "AI vond geen recept in deze tekst of screenshots. Je kunt het handmatig invullen.", "ai_no_recipe");
  }
  const geschat = {};
  for (const entry of Array.isArray(answer.geschat) ? answer.geschat : []) {
    if (ESTIMABLE.includes(entry?.veld) && RELIABILITY.includes(entry?.betrouwbaarheid)) geschat[entry.veld] = entry.betrouwbaarheid;
  }
  const keukenNaam = cleanLine(answer.keuken?.naam, 40).toLowerCase();
  const voorbereiding = inRange(answer.voorbereidingMinuten, 1, 2880);
  const totaal = inRange(answer.totaalMinuten, 1, 2880);
  return {
    titel: cleanLine(answer.titel, 200) || null,
    porties: inRange(answer.porties, 0.5, 100),
    tijden: { voorbereiding: voorbereiding === null ? null : Math.round(voorbereiding), totaal: totaal === null ? null : Math.round(totaal) },
    ingredienten,
    stappen,
    geschat,
    keuken: keukenNaam && RELIABILITY.includes(answer.keuken?.betrouwbaarheid) && /^[a-z -]+$/.test(keukenNaam) ? { naam: keukenNaam, betrouwbaarheid: answer.keuken.betrouwbaarheid } : null,
    namenNl: dutchNames(answer.namenNl, ingredienten),
    stappenNl: dutchSteps(answer.stappenNl, stappen),
    afgekapt: candidate?.finishReason === "MAX_TOKENS",
  };
}

/**
 * The Dutch steps the AI gave: only when there are exactly as many as there are steps (otherwise
 * they cannot be matched one to one), and only when at least one differs from the original.
 */
function dutchSteps(value, stappen) {
  if (!Array.isArray(value) || value.length !== stappen.length || !stappen.length) return null;
  const steps = value.map((line) => cleanLine(line, 2000).replace(/^\d+[.)]\s*/, ""));
  if (steps.some((line) => !line)) return null;
  return steps.some((line, index) => line.toLowerCase() !== stappen[index].toLowerCase()) ? steps : null;
}

/**
 * The Dutch names the AI gave, keyed by ingredient line. Only lines that are in the answer, and
 * only names that differ from the line itself, count; at most one name per line.
 */
function dutchNames(value, ingredienten) {
  const names = {};
  const lines = new Set(ingredienten);
  for (const entry of Array.isArray(value) ? value : []) {
    const regel = cleanLine(entry?.regel, 300);
    const naam = cleanLine(entry?.naam, 80);
    if (!regel || !naam || !lines.has(regel) || Object.hasOwn(names, regel) || naam.toLowerCase() === regel.toLowerCase()) continue;
    names[regel] = naam;
  }
  return names;
}

// ---------- Piece weights ----------

export const MAX_PIECES = 20;
export const PIECE_GRAMS = { min: 0.5, max: 5000 };

/** Checks what the browser sends: { ingredienten: [{ id, naam, regel? }] }, at most MAX_PIECES. */
export function validatePieceInput(body) {
  const list = Array.isArray(body?.ingredienten) ? body.ingredienten : [];
  if (!list.length) throw clientError(400, "Geen ingrediënten om te wegen.");
  if (list.length > MAX_PIECES) throw clientError(400, `Hoogstens ${MAX_PIECES} ingrediënten per keer.`);
  const seen = new Set();
  return list.map((item) => {
    const id = cleanLine(item?.id, 80);
    const naam = cleanLine(item?.naam, 150);
    if (!id || !naam || seen.has(id)) throw clientError(400, "Een ingrediënt is ongeldig.");
    seen.add(id);
    return { id, naam, regel: cleanLine(item?.regel, 300) || naam };
  });
}

export const PIECE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    gewichten: {
      type: "array",
      items: { type: "object", properties: { id: { type: "string" }, gram: nullable("number"), toelichting: { type: "string" } }, required: ["id", "gram", "toelichting"] },
    },
  },
  required: ["gewichten"],
};

export const PIECE_INSTRUCTIONS = [
  "Je schat het typische gewicht van ÉÉN stuk van elk ingrediënt hieronder, in gram.",
  "Regels:",
  "- Gebruik de volledige regel: \"16 gepelde scampi's\" is één gepelde scampi, zonder schaal; \"2 grote uien\" is één grote ui. Zonder maat: een gewone, middelgrote maat zoals in een Belgische supermarkt.",
  "- Het gewicht van het deel dat in het gerecht gaat (zonder schil, pit of schaal als de regel dat zegt), rauw.",
  "- Reken niets anders uit: alleen het gewicht van één stuk. Geen totalen, geen voedingswaarden.",
  "- \"toelichting\": hoogstens een paar woorden over de aangenomen maat (bv. \"gepeld, middelgroot\").",
  "- Weet je het niet of is het geen stuk (bv. \"zout\"), zet gram op null.",
  "- Geef voor elk id precies één antwoord.",
].join("\n");

export function buildPieceRequest(ingredienten) {
  const lines = ingredienten.map((item) => JSON.stringify({ id: item.id, regel: item.regel, naam: item.naam })).join("\n");
  return {
    contents: [{ role: "user", parts: [{ text: PIECE_INSTRUCTIONS }, { text: `Ingrediënten:\n${lines}` }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: PIECE_RESPONSE_SCHEMA, maxOutputTokens: 2048, temperature: 0.1 },
  };
}

/** Reads the weights: unknown ids, doubles and weights outside 0.5–5000 g are dropped. */
export function parsePieceAnswer(json, ingredienten) {
  const text = (json?.candidates?.[0]?.content?.parts ?? []).map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  let answer;
  try {
    answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw Object.assign(new Error("AI answer is not JSON."), { status: 502, kind: "invalid-response" });
  }
  const ids = new Set(ingredienten.map((item) => item.id));
  const gewichten = [];
  for (const entry of Array.isArray(answer?.gewichten) ? answer.gewichten : []) {
    const id = typeof entry?.id === "string" ? entry.id : "";
    if (!ids.has(id)) continue;
    ids.delete(id);
    const gram = inRange(entry.gram, PIECE_GRAMS.min, PIECE_GRAMS.max);
    if (gram === null) continue;
    gewichten.push({ id, gram: Math.round(gram * 10) / 10, toelichting: cleanLine(entry.toelichting, 80) || null });
  }
  return gewichten;
}

// ---------- Macro estimate (BR-REC-63) ----------

const MACRO_LIMITS = { kcal: 30000, eiwit: 3000, koolhydraten: 3000, vet: 3000 };
const MACRO_NAMES = ["kcal", "eiwit", "koolhydraten", "vet"];

export const MACRO_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    totaal: {
      type: "object",
      properties: { kcal: nullable("number"), eiwit: nullable("number"), koolhydraten: nullable("number"), vet: nullable("number") },
      required: MACRO_NAMES,
    },
    porties: nullable("number"),
    betrouwbaarheid: { type: "string", enum: RELIABILITY },
    toelichting: { type: "string" },
  },
  required: ["totaal", "porties", "betrouwbaarheid", "toelichting"],
};

export const MACRO_INSTRUCTIONS = [
  "Je schat de voedingswaarden van het HELE recept hieronder: alle ingrediënten samen, zoals ze in de lijst staan.",
  "Regels:",
  "- \"totaal\": kcal, eiwit, koolhydraten en vet (in gram) voor het hele recept, niet per portie. Gebruik gewone waarden zoals in de Belgische of Nederlandse voedingsmiddelentabel (NEVO).",
  "- Reken met de hoeveelheden uit de lijst. Zonder hoeveelheid (\"zout\", \"peper\", \"olie om te bakken\"): een gewone, kleine hoeveelheid. Water telt niet.",
  "- \"porties\": alleen als het recept geen aantal porties heeft, het aantal porties waarvoor het recept lijkt te zijn; anders null.",
  "- \"betrouwbaarheid\": hoog als alle hoeveelheden duidelijk zijn, midden als je een paar dingen moest aannemen, laag als veel hoeveelheden ontbreken.",
  "- \"toelichting\": één korte zin over wat het meeste bijdraagt of wat je aannam (bv. \"Vooral de orzo, het brood en de kaas; 1 broccoli als 400 g\").",
  "- Weet je een waarde echt niet, zet ze op null. Verzin geen ingrediënten.",
].join("\n");

export function buildMacroRequest(recipe) {
  const lines = (recipe.ingredienten ?? []).map((ingredient) => (ingredient.groep ? `[${ingredient.groep}] ` : "") + (ingredient.tekstOrigineel || ingredient.naam?.waarde || "")).filter(Boolean);
  const porties = recipe.porties?.waarde ?? null;
  const text = [`Recept: ${recipe.titel?.waarde ?? ""}`, `Porties: ${porties ?? "niet vermeld"}`, "Ingrediënten:", ...lines.map((line) => `- ${line}`)].join("\n");
  return {
    contents: [{ role: "user", parts: [{ text: MACRO_INSTRUCTIONS }, { text }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: MACRO_RESPONSE_SCHEMA, maxOutputTokens: 1024, temperature: 0.1 },
  };
}

/**
 * Reads the estimate into the recipe's macros: per portion = total ÷ portions, rounded as the
 * app shows it, "geschat" with the reliability; a value outside its range is dropped (null,
 * never 0). When kcal and 4·eiwit + 4·kh + 9·vet differ by more than 30 %, reliability is "laag".
 */
export function parseMacroAnswer(json, recipe, { basis, now }) {
  const text = (json?.candidates?.[0]?.content?.parts ?? []).map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  let answer;
  try {
    answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw Object.assign(new Error("AI answer is not JSON."), { status: 502, kind: "invalid-response" });
  }
  const totaal = Object.fromEntries(MACRO_NAMES.map((macro) => [macro, inRange(answer?.totaal?.[macro], macro === "kcal" ? 1 : 0, MACRO_LIMITS[macro])]));
  if (totaal.kcal === null) throw clientError(422, "AI kon de voedingswaarden van dit recept niet schatten.", "ai_no_macros");
  const portiesAi = recipe.porties?.waarde ? null : inRange(answer?.porties, 0.5, 100);
  const portions = recipe.porties?.waarde ?? portiesAi;
  let betrouwbaarheid = RELIABILITY.includes(answer?.betrouwbaarheid) ? answer.betrouwbaarheid : "midden";
  if (totaal.eiwit !== null && totaal.koolhydraten !== null && totaal.vet !== null) {
    const fromMacros = 4 * totaal.eiwit + 4 * totaal.koolhydraten + 9 * totaal.vet;
    if (Math.abs(fromMacros - totaal.kcal) > 0.3 * totaal.kcal) betrouwbaarheid = "laag";
  }
  const round = (value, macro) => (macro === "kcal" ? Math.round(value) : Math.round(value * 10) / 10);
  const perPortie = portions
    ? Object.fromEntries(MACRO_NAMES.map((macro) => [macro, totaal[macro] === null ? null : { waarde: round(totaal[macro] / portions, macro), herkomst: "geschat", betrouwbaarheid }]))
    : null;
  return {
    perPortie,
    per100g: null,
    dekking: null,
    schatting: {
      basis,
      totaal: Object.fromEntries(MACRO_NAMES.map((macro) => [macro, totaal[macro] === null ? null : round(totaal[macro], macro)])),
      porties: portiesAi,
      gemaakt: new Date(now).toISOString(),
      betrouwbaarheid,
      toelichting: cleanLine(answer?.toelichting, 200) || null,
    },
  };
}

// ---------- Service ----------

/**
 * generate(model, body) posts to Gemini and returns the JSON answer (it throws on an error
 * status); usage.read() → entries and usage.change(fn) commit the usage file. store (for
 * "Gezonder maken"): recipe(id), settings(), variant(receptId) and saveVariant(variant).
 */
export function createAiService({ apiKey, model = DEFAULT_MODEL, generate, usage, store = null, uuid = randomUUID, now = () => Date.now(), onError = () => {} }) {
  async function status() {
    const maand = monthOf(now());
    const entries = await usage.read();
    return { beschikbaar: Boolean(apiKey), model, ...usageSummary(entries, maand) };
  }

  /** Reserve → call → record (BR-REC-33): one counted call; returns the answer and the new usage. */
  async function call(request, label) {
    const maand = monthOf(now());
    // Reserve first: if this commit fails, no call is made.
    await usage.change((entries) => reserveCall(entries, maand, label));
    let json;
    try {
      json = await generate(model, request);
    } catch (error) {
      await usage.change((entries) => recordCall(entries, maand, { ok: false })).catch(onError);
      if (error.upstreamStatus === 429) throw clientError(429, "De gratis AI-quota van Google zijn voor nu op. Probeer later opnieuw of ga handmatig verder.", "ai_quota");
      throw error;
    }
    const meta = json?.usageMetadata ?? {};
    const entries = await usage.change((current) => recordCall(current, maand, { ok: true, invoerTokens: meta.promptTokenCount, uitvoerTokens: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0) })).catch((error) => {
      onError(error);
      return null;
    });
    return { json, gebruik: entries ? usageSummary(entries, maand) : null };
  }

  const requireKey = () => {
    if (!apiKey) throw clientError(503, "AI is niet ingesteld op de server. Je kunt handmatig verder.", "ai_not_configured");
  };

  async function structure(input) {
    requireKey();
    const request = buildRequest(validateAiInput(input));
    const { json, gebruik } = await call(request, "AI-import");
    return { draft: parseAnswer(json), gebruik };
  }

  /**
   * "Gezonder maken" (BR-REC-77..82): a stored proposal is returned without a call; otherwise one
   * counted call, checked in code and stored in varianten.json. store gives the recipe, the
   * settings and the stored proposals and saves a new one.
   */
  async function healthier({ receptId, opnieuw = false } = {}) {
    if (!store) throw clientError(503, "AI is niet ingesteld op de server. Je kunt handmatig verder.", "ai_not_configured");
    if (typeof receptId !== "string" || !UUID.test(receptId)) throw clientError(400, "Ongeldig recept.");
    const id = receptId.toLowerCase();
    if (opnieuw !== true) {
      const stored = await store.variant(id);
      if (stored) return { variant: stored, gebruik: null, nieuw: false };
    }
    requireKey();
    const recipe = await store.recipe(id);
    if (!recipe) throw clientError(404, "Dit recept bestaat niet (meer).");
    if (!recipe.ingredienten.length) throw clientError(422, "Dit recept heeft nog geen ingrediënten.", "ai_no_variant");
    const settings = await store.settings();
    const rules = rulesOf(settings);
    const kcal = recipe.macros?.perPortie?.kcal?.waarde;
    // The app decides, not the AI: unknown kcal never allow a smaller portion (BR-REC-81).
    const magKleinerePortie = typeof kcal === "number" && kcal > thresholdOf(settings);
    const { json, gebruik } = await call(buildHealthierRequest({ recipe, rules, magKleinerePortie }), "Gezonder maken");
    const result = parseHealthierAnswer(json, { recipe, rules, magKleinerePortie });
    if (!result.ruilingen.length && !result.kleinerePortie) {
      const message = result.weggelaten
        ? `AI stelde alleen verboden ruilingen voor (${result.weggelaten}). Probeer opnieuw of pas de regels aan.`
        : "AI vond geen gezondere ruilingen voor dit recept.";
      throw clientError(422, message, "ai_no_variant");
    }
    const variant = { id: uuid(), receptId: id, gemaakt: new Date(now()).toISOString(), model, basis: ingredientsHash(recipe.ingredienten), ...result };
    // The stored list goes back too, so the browser shows it without reading GitHub again.
    const lijst = await store.saveVariant(variant);
    return { variant, gebruik, nieuw: true, lijst: lijst ?? null };
  }

  /** Piece weights (BR-REC-19a): one counted call for every piece ingredient without a weight. */
  async function pieceWeights(input) {
    const ingredienten = validatePieceInput(input);
    requireKey();
    const { json, gebruik } = await call(buildPieceRequest(ingredienten), "Stukgewichten");
    const gewichten = parsePieceAnswer(json, ingredienten);
    if (!gewichten.length) throw clientError(422, "AI kon geen gewicht per stuk schatten. Geef het zelf in.", "ai_no_weight");
    return { gewichten, gebruik };
  }

  /**
   * The AI estimate of a recipe's macros (BR-REC-63): one counted call for the whole recipe,
   * stored in the recipe unless its ingredients changed meanwhile or you typed your own values.
   */
  async function estimateMacros({ receptId } = {}) {
    if (!store?.saveMacros) throw clientError(503, "AI is niet ingesteld op de server.", "ai_not_configured");
    if (typeof receptId !== "string" || !UUID.test(receptId)) throw clientError(400, "Ongeldig recept.");
    const recipe = await store.recipe(receptId.toLowerCase());
    if (!recipe) throw clientError(404, "Dit recept bestaat niet (meer).");
    if (!recipe.ingredienten.some((ingredient) => (ingredient.tekstOrigineel || ingredient.naam?.waarde))) throw clientError(422, "Dit recept heeft nog geen ingrediënten.", "ai_no_macros");
    if (Object.values(recipe.macros?.perPortie ?? {}).some((value) => value?.herkomst === "handmatig")) throw clientError(409, "Dit recept heeft eigen voedingswaarden; die worden niet vervangen.", "ai_own_values");
    requireKey();
    const basis = ingredientsHash(recipe.ingredienten);
    const { json, gebruik } = await call(buildMacroRequest(recipe), "Voedingswaarden");
    const macros = parseMacroAnswer(json, recipe, { basis, now: now() });
    const lijst = await store.saveMacros(recipe.id, macros);
    return { macros, gebruik, lijst: lijst ?? null };
  }

  async function changeLimit(waarde) {
    const entries = await usage.change((current) => setLimit(current, waarde));
    return { beschikbaar: Boolean(apiKey), model, ...usageSummary(entries, monthOf(now())) };
  }

  return { status, structure, healthier, pieceWeights, estimateMacros, changeLimit };
}
