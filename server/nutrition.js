// Nutrition data for the recipes (phase 3, docs/recepten.md §7). Two free sources:
// - NEVO (Nederlands Voedingsstoffenbestand, RIVM): the owner downloads the CSV after accepting
//   RIVM's terms and uploads it into the private data repository (recepten/import/). It is never
//   in the public app repository. The server reads it from there and keeps it in memory.
// - Open Food Facts (open data): only for products without a good NEVO match. Only the search
//   term leaves the server.
// The server only looks foods up; the browser links ingredients and calculates the macros
// (src/recipes/nutrition.ts), so every number stays traceable to a food and a weight.

export const NEVO_DIR = "import";
const NEVO_FILE = /nevo[^/]*\.csv$/i;
const MACRO_COLUMNS = { kcal: "ENERCC", eiwit: "PROT", koolhydraten: "CHO", vet: "FAT" };

function configError(message, reason) {
  const error = new Error(message);
  error.status = 502;
  error.kind = "config";
  error.code = "invalid_config";
  error.reason = reason;
  return error;
}

// ---------- Text ----------

/** Lower case, no accents, only letters, digits and single spaces. */
export function normalizeFoodName(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---------- NEVO CSV ----------

function splitCsvLine(line, delimiter) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells.map((entry) => entry.trim());
}

const parseAmount = (value) => {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!text || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

/** Decodes the upload: UTF-8 (with or without BOM), or Windows-1252/Latin-1 as RIVM files can be. */
export function decodeNevo(buffer) {
  const utf8 = buffer.toString("utf8").replace(/^﻿/, "");
  return utf8.includes("�") ? buffer.toString("latin1") : utf8;
}

/**
 * Parses the NEVO-online CSV: one row per food, nutrient columns named by their INFOODS code
 * (ENERCC kcal, PROT eiwit, CHO koolhydraten, FAT vet), values per 100 g. The delimiter (| ; , or
 * tab) and the header names are detected, so small changes between NEVO versions do not matter.
 */
export function parseNevoCsv(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.trim());
  if (lines.length < 2) throw configError("Het NEVO-bestand is leeg.", "nevo-empty");
  const delimiter = ["|", ";", "\t", ","].map((candidate) => [candidate, lines[0].split(candidate).length]).sort((a, b) => b[1] - a[1])[0][0];
  const header = splitCsvLine(lines[0], delimiter).map((cell) => cell.replace(/^﻿/, ""));
  const find = (test) => header.findIndex((cell) => test(cell));
  const code = (name) => find((cell) => cell.toUpperCase() === name || cell.toUpperCase().startsWith(`${name} `) || cell.toUpperCase().startsWith(`${name}(`));
  const columns = {
    code: find((cell) => /nevo.?code/i.test(cell)),
    naam: find((cell) => /voedingsmiddelnaam|dutch food name/i.test(cell)),
    naamEn: find((cell) => /engelse naam|^food name|english/i.test(cell)),
    groep: find((cell) => /voedingsmiddelgroep|food group/i.test(cell) && !/code/i.test(cell)),
    synoniem: find((cell) => /synoniem|synonym/i.test(cell)),
    versie: find((cell) => /nevo.?versie|nevo.?version/i.test(cell)),
    ...Object.fromEntries(Object.entries(MACRO_COLUMNS).map(([key, name]) => [key, code(name)])),
  };
  const missing = ["naam", "kcal", "eiwit", "koolhydraten", "vet"].filter((key) => columns[key] < 0);
  if (missing.length) throw configError("Het NEVO-bestand werd niet herkend: de kolommen voor naam en ENERCC, PROT, CHO en FAT ontbreken.", "nevo-columns");

  let versie = null;
  const foods = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delimiter);
    const naam = cells[columns.naam]?.trim();
    if (!naam) continue;
    versie ??= columns.versie >= 0 ? cells[columns.versie] || null : null;
    const per100g = Object.fromEntries(Object.keys(MACRO_COLUMNS).map((key) => [key, parseAmount(cells[columns[key]])]));
    foods.push({
      bron: "nevo",
      code: columns.code >= 0 ? cells[columns.code] || null : null,
      naam: naam.slice(0, 150),
      naamEn: columns.naamEn >= 0 ? (cells[columns.naamEn] || null)?.slice(0, 150) ?? null : null,
      groep: columns.groep >= 0 ? (cells[columns.groep] || null)?.slice(0, 80) ?? null : null,
      synoniemen: columns.synoniem >= 0 ? (cells[columns.synoniem] ?? "").split(/[;/,]/).map((entry) => entry.trim()).filter(Boolean).slice(0, 10) : [],
      per100g,
    });
  }
  if (!foods.length) throw configError("Het NEVO-bestand bevat geen voedingsmiddelen.", "nevo-empty");
  return { versie, foods };
}

// ---------- Search ----------

// "gem" is how NEVO abbreviates "gemiddeld" (average): "Paprika rauw gem".
const RAW = new Set(["rauw", "onbereid", "vers", "verse", "gemiddeld", "gem", "raw", "fresh"]);
/** Belgian words NEVO (Dutch) names differently. */
const BELGIAN = {
  look: "knoflook", selder: "selderij", witloof: "witlof", boontjes: "sperziebonen", pompelmoes: "grapefruit", princessenbonen: "sperziebonen",
  // Keep in step with BELGIAN_NL in src/recipes/translate.ts.
  ajuin: "ui", ajuinen: "ui", ajuintje: "ui", ajuintjes: "ui", patat: "aardappel", patatten: "aardappel", hesp: "ham", confituur: "jam", kippenwit: "kipfilet",
};
/** NEVO groups of fresh produce: for these NEVO is the first choice (owner's decision). */
export const PRODUCE_GROUPS = new Set(["Groente", "Fruit", "Aardappelen en knolgewassen", "Peulvruchten", "Kruiden en specerijen", "Noten en zaden"]);
const PREPARED = new Set(["blik", "glas", "blikglas", "gekookt", "gebakken", "gefrituurd", "gegrild", "gestoofd", "bereid", "ingeblikt", "gedroogd", "gepaneerd", "gerookt", "diepvries", "cooked", "fried"]);

const tokens = (value) => normalizeFoodName(value).split(" ").filter(Boolean);

/** Dutch plural → singular candidates: "uien" → "ui", "tomaten" → "tomaat", "eieren" → "ei". */
function singular(word) {
  const forms = new Set([word]);
  if (word === "eieren") return [word, "ei"];
  if (/[^aeiou]s$/.test(word) || /'s$/.test(word)) forms.add(word.replace(/'?s$/, ""));
  if (word.endsWith("en") && word.length >= 4) {
    const stem = word.slice(0, -2);
    forms.add(stem);
    // tomaten → tomaat, uien → ui: double the vowel back, undo the doubled consonant.
    if (/[^aeiou][aeiou][^aeiou]$/.test(stem)) forms.add(stem.replace(/([aeiou])([^aeiou])$/, "$1$1$2"));
    if (/([^aeiou])\1$/.test(stem)) forms.add(stem.slice(0, -1));
    if (stem.endsWith("i")) forms.add(stem);
  }
  return [...forms];
}

/**
 * How well a food fits a search term (0–100). The whole name scores highest, then a name that
 * starts with the term and only adds words like "rauw"; prepared variants rank lower.
 */
export function matchScore(query, food) {
  const words = tokens(query).map((word) => BELGIAN[word] ?? word);
  if (!words.length) return 0;
  // "verse peterselie" searches for "peterselie": fresh is what NEVO calls raw anyway.
  const variant = words.some((word) => !RAW.has(word)) ? words.filter((word) => !RAW.has(word)) : words;
  // Raw or prepared is read from the food's own name too: a synonym may leave it out.
  const ownWords = tokens(food.naam);
  const names = [food.naam, ...(food.synoniemen ?? []), ...(food.naamEn ? [food.naamEn] : [])];
  let best = 0;
  for (const [index, name] of names.entries()) {
    const nameWords = tokens(name);
    const fromSynonym = index > 0;
    let score = 0;
    if (nameWords.length === variant.length && startsWith(nameWords, variant)) score = fromSynonym ? 92 : 100;
    else if (startsWith(nameWords, variant)) {
      const extra = nameWords.slice(variant.length);
      score = extra.every((word) => RAW.has(word)) ? 96 : 78 - Math.min(extra.length, 6) * 2;
    } else if (variant.length > 1 && sameWord(nameWords[0], variant.at(-1)) && variant.slice(0, -1).every((word) => nameWords.slice(1).some((nameWord) => sameWord(nameWord, word)))) {
      // NEVO puts the noun first: "rode paprika" is "Paprika rode rauw".
      const extra = nameWords.slice(1).filter((nameWord) => !variant.some((word) => sameWord(nameWord, word)));
      score = extra.every((word) => RAW.has(word)) ? 96 : 78 - Math.min(extra.length, 6) * 2;
    } else if (variant.every((word) => nameWords.some((nameWord) => sameWord(nameWord, word)))) score = 60 - Math.min(nameWords.length, 8);
    else if (variant.every((word) => nameWords.some((nameWord) => nameWord.startsWith(word) && word.length >= 3))) score = 40 - Math.min(nameWords.length, 8);
    if (score && score < 100) {
      // Vegetables, fruit and the like: the NEVO product itself goes before sauces, drinks or
      // sweets that only carry its name ("appel" → the apple, not apple syrup).
      if (score >= 70 && PRODUCE_GROUPS.has(food.groep)) score += 10;
      if ([...nameWords, ...ownWords].some((word) => RAW.has(word))) score += 3;
      if ([...nameWords, ...ownWords].some((word) => PREPARED.has(word))) score -= 6;
      if (fromSynonym) score -= 2;
      score = Math.min(99, score);
    }
    best = Math.max(best, score);
  }
  return best;
}

/** Same word, also when one is the plural of the other ("aardappelen" = "aardappel"). */
function sameWord(a, b) {
  return a === b || singular(a).includes(b) || singular(b).includes(a);
}

function startsWith(nameWords, variant) {
  return variant.length <= nameWords.length && variant.every((word, index) => sameWord(nameWords[index], word));
}

/** The best foods for a term, best first. */
export function searchFoods(foods, query, limit = 8) {
  return foods
    .map((food) => ({ food, score: matchScore(query, food) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.food.naam.length - b.food.naam.length)
    .slice(0, limit);
}

/** A match is "zeker" (linked automatically) when it fits almost exactly and nothing comes close. */
export function proposal(foods, query) {
  const results = searchFoods(foods, query, 3);
  const [first, second] = results;
  const zeker = Boolean(first && first.score >= 92 && (!second || first.score - second.score >= 4));
  return { zeker, kandidaten: results.map((entry) => ({ ...entry.food, score: entry.score })) };
}

// ---------- Open Food Facts ----------

/** A product from the Open Food Facts search API, with macros per 100 g (or null when unknown). */
export function offFood(hit) {
  const nutriments = hit?.nutriments ?? {};
  const value = (key) => {
    const number = Number(nutriments[key]);
    return Number.isFinite(number) && number >= 0 ? Math.round(number * 10) / 10 : null;
  };
  const naam = String(hit?.product_name_nl || hit?.product_name || "").trim().slice(0, 150);
  const code = typeof hit?.code === "string" && /^\d{4,20}$/.test(hit.code) ? hit.code : null;
  if (!naam || !code) return null;
  const per100g = { kcal: value("energy-kcal_100g"), eiwit: value("proteins_100g"), koolhydraten: value("carbohydrates_100g"), vet: value("fat_100g") };
  if (Object.values(per100g).every((entry) => entry === null)) return null;
  const brands = (Array.isArray(hit.brands) ? hit.brands : String(hit.brands ?? "").split(","))
    .map((brand) => String(brand).replace(/^[a-z]{2}:/, "").trim())
    .filter(Boolean);
  const stores = (Array.isArray(hit.stores) ? hit.stores : String(hit.stores ?? "").split(",")).map((store) => String(store).trim());
  return { bron: "off", code, naam, merk: brands[0]?.slice(0, 60) ?? null, winkel: shopOf([...brands, ...stores]), groep: null, synoniemen: [], naamEn: null, per100g };
}

/** The owner's shops (house brand or shop in Open Food Facts): Delhaize and Albert Heijn. */
export function shopOf(names) {
  const keys = names.map((name) => normalizeFoodName(String(name).replace(/^[a-z]{2}:/, "")).replace(/[\s-]+/g, " "));
  if (keys.some((key) => key === "delhaize" || key.startsWith("delhaize "))) return "Delhaize";
  if (keys.some((key) => key === "ah" || key === "albert heijn" || key.startsWith("ah ") || key.startsWith("albert heijn "))) return "AH";
  return null;
}

// Search filters of search.openfoodfacts.org (tested on 15 December 2026).
export const OFF_SHOPS = '(brands:"xx:delhaize" OR brands:"xx:ah" OR brands:"xx:albert-heijn")';
export const OFF_REGION = '(countries:"en:belgium" OR countries:"en:netherlands")';

/** The term as plain words: the search syntax characters are removed, so a term cannot change the filter. */
export function offTerm(value) {
  return String(value ?? "").replace(/[()[\]{}:"'^~*?\\/!+&|<>=-]+/g, " ").replace(/\b(AND|OR|NOT)\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

// ---------- Service ----------

/**
 * listDir() → [{ name, sha, size, type }] of recepten/import/ (empty when the folder does not
 * exist); readBlob(sha) → Buffer; searchOff(query) → raw hits.
 */
export function createNutritionService({ listDir, readBlob, searchOff, now = () => Date.now(), nevoTtlMs = 6 * 60 * 60 * 1000, checkTtlMs = 10 * 60 * 1000, onError = () => {} }) {
  let nevo = null; // { sha, file, versie, foods, checkedAt }
  let loading = null;
  const offCache = new Map();

  async function loadNevo() {
    if (nevo && now() - nevo.checkedAt < checkTtlMs) return nevo;
    if (loading) return loading;
    loading = (async () => {
      try {
        const entries = (await listDir()).filter((entry) => entry.type === "file" && NEVO_FILE.test(entry.name));
        // The newest version sorts last by name (NEVO2021…, NEVO2023…).
        const file = entries.sort((a, b) => a.name.localeCompare(b.name)).at(-1);
        if (!file) {
          nevo = { sha: null, file: null, versie: null, foods: [], checkedAt: now() };
          return nevo;
        }
        if (nevo?.sha === file.sha && now() - nevo.loadedAt < nevoTtlMs) {
          nevo = { ...nevo, checkedAt: now() };
          return nevo;
        }
        const parsed = parseNevoCsv(decodeNevo(await readBlob(file.sha)));
        nevo = { sha: file.sha, file: file.name, versie: parsed.versie, foods: parsed.foods, checkedAt: now(), loadedAt: now() };
        return nevo;
      } catch (error) {
        // Keep the last good table when GitHub is briefly unavailable.
        if (nevo?.foods.length && error.code !== "invalid_config") {
          onError(error);
          return nevo;
        }
        throw error;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  const status = (table) => ({ beschikbaar: table.foods.length > 0, versie: table.versie, aantal: table.foods.length });

  /**
   * Open Food Facts in the owner's order: Delhaize and Albert Heijn first, then products sold in
   * Belgium or the Netherlands, then the rest (only when the first two give too little).
   */
  async function offSearch(query) {
    const term = offTerm(query);
    const key = normalizeFoodName(term);
    const cached = offCache.get(key);
    if (cached && cached.expiresAt > now()) return cached.value;
    if (!term) return [];
    const rounds = await Promise.allSettled([searchOff(`${term} AND ${OFF_SHOPS}`), searchOff(`${term} AND ${OFF_REGION}`)]);
    const found = [];
    const add = (hits) => {
      for (const food of hits.map(offFood).filter(Boolean)) if (!found.some((entry) => entry.code === food.code)) found.push(food);
    };
    for (const round of rounds) if (round.status === "fulfilled") add(round.value);
    let failed = rounds.every((round) => round.status === "rejected");
    if (found.length < 6) {
      try {
        add(await searchOff(term));
        failed = false;
      } catch (error) {
        if (failed) {
          onError(error);
          return null;
        }
      }
    }
    if (failed) {
      onError(rounds[0].reason);
      return null;
    }
    // The shops' own products first, the order of the rounds otherwise.
    const value = [...found.filter((food) => food.winkel), ...found.filter((food) => !food.winkel)].slice(0, 8);
    if (offCache.size > 300) offCache.delete(offCache.keys().next().value);
    offCache.set(key, { value, expiresAt: now() + 24 * 60 * 60 * 1000 });
    return value;
  }

  /**
   * Search for one term: NEVO first, Open Food Facts as a supplement. For fresh produce with a
   * good NEVO match Open Food Facts is not asked, unless the owner asks for it (alsOff).
   */
  async function search(query, { alsOff = false } = {}) {
    const term = String(query ?? "").trim().slice(0, 80);
    if (term.length < 2) {
      const error = new Error("Geef minstens twee letters.");
      error.status = 400;
      throw error;
    }
    const table = await loadNevo();
    const nevoResultaten = searchFoods(table.foods, term, 8).map((entry) => ({ ...entry.food, score: entry.score }));
    const best = nevoResultaten[0];
    const nevoVolstaat = !alsOff && Boolean(best && best.score >= 90 && PRODUCE_GROUPS.has(best.groep));
    return {
      query: term,
      nevo: status(table),
      nevoResultaten,
      // null: Open Food Facts was not reachable (shown as such, not as "no results").
      offResultaten: nevoVolstaat ? [] : await offSearch(term),
      offOvergeslagen: nevoVolstaat,
    };
  }

  /** The best NEVO candidates for several ingredient names at once (for automatic linking). */
  async function suggest(names) {
    const table = await loadNevo();
    const voorstellen = {};
    for (const name of names.slice(0, 100)) {
      const term = String(name ?? "").trim().slice(0, 80);
      if (term) voorstellen[term] = proposal(table.foods, term);
    }
    return { nevo: status(table), voorstellen };
  }

  return { search, suggest, status: async () => status(await loadNevo()) };
}
