// Recipe import from a link (phase 2, docs/recepten.md). No AI: the server only reads what the
// source itself publishes.
// - Dagelijkse Kost and most recipe sites: schema.org "Recipe" data (JSON-LD) in the page.
// - TikTok: the public oEmbed endpoint (no login, no key). It may or may not return the caption;
//   without one the app asks to paste it.
// - Instagram: captions are only available to approved Meta apps, so the server does not fetch
//   anything and the app asks to paste the caption.
// The result is a draft: lines of text and a few numbers. The browser parses the lines with the
// same parser as typed recipes (src/recipes/units.ts) and always shows a review step; nothing is
// saved until the owner approves it.

import { linkError, parsePublicUrl } from "./safe-fetch.js";

const MAX_INGREDIENTS = 100;
const MAX_STEPS = 60;

export function sourceTypeOf(url) {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am") return "instagram";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com") || host === "tiktokv.com" || host.endsWith(".tiktokv.com")) return "tiktok";
  if (host === "dagelijksekost.vrt.be" || host === "dagelijksekost.een.be" || host.endsWith(".dagelijksekost.vrt.be")) return "dagelijksekost";
  return "website";
}

// ---------- Text helpers ----------

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", deg: "°", frac12: "½", frac14: "¼", frac34: "¾",
  eacute: "é", egrave: "è", euml: "ë", ecirc: "ê", aacute: "á", agrave: "à", auml: "ä", iuml: "ï", ouml: "ö", uuml: "ü", ccedil: "ç", times: "×",
};

export function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (match, code) => {
    if (code[0] === "#") {
      const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(number) && number > 0 && number < 0x110000 ? String.fromCodePoint(number) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Plain, single-line text: tags removed, entities decoded, whitespace collapsed. */
export function cleanText(value, max) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = decodeEntities(String(value).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, max) : null;
}

// ---------- JSON-LD ----------

const typeIncludes = (node, type) => (Array.isArray(node?.["@type"]) ? node["@type"] : [node?.["@type"]]).some((entry) => String(entry ?? "").toLowerCase() === type.toLowerCase());

function* walk(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 6) return;
  if (Array.isArray(node)) {
    for (const entry of node) yield* walk(entry, depth + 1);
    return;
  }
  yield node;
  if (node["@graph"]) yield* walk(node["@graph"], depth + 1);
  if (node.mainEntity) yield* walk(node.mainEntity, depth + 1);
}

/** The first schema.org Recipe in the JSON-LD blocks of a page, or null. */
export function findJsonLdRecipe(html) {
  const pattern = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    let json;
    try {
      json = JSON.parse(match[1].trim().replace(/^<!--|-->$/g, ""));
    } catch {
      continue;
    }
    for (const node of walk(json)) if (typeIncludes(node, "Recipe")) return node;
  }
  return null;
}

/** "PT1H30M" → 90 (minutes); null when absent or not a duration. */
export function isoMinutes(value) {
  if (typeof value !== "string") return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(value.trim());
  if (!match || !match.slice(1).some(Boolean)) return null;
  const [, days, hours, minutes, seconds] = match.map((part) => Number(part ?? 0));
  const total = Math.round(days * 1440 + hours * 60 + minutes + seconds / 60);
  return total > 0 && total <= 2880 ? total : null;
}

/** recipeYield "4", "4 personen", ["4", "4 porties"], 4 → 4. */
export function yieldNumber(value) {
  for (const entry of Array.isArray(value) ? value : [value]) {
    const match = /(\d+(?:[.,]\d+)?)/.exec(String(entry ?? ""));
    if (!match) continue;
    const number = Number(match[1].replace(",", "."));
    if (number >= 0.5 && number <= 100) return number;
  }
  return null;
}

function firstUrl(value, base) {
  for (const entry of Array.isArray(value) ? value : [value]) {
    const candidate = typeof entry === "string" ? entry : entry?.url ?? entry?.contentUrl ?? entry?.["@id"];
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate, base);
      if (url.protocol === "https:" || url.protocol === "http:") return url.toString().slice(0, 2000);
    } catch {
      // try the next one
    }
  }
  return null;
}

function authorName(value) {
  for (const entry of Array.isArray(value) ? value : [value]) {
    const name = cleanText(typeof entry === "string" ? entry : entry?.name, 100);
    if (name) return name;
  }
  return null;
}

/** Steps from recipeInstructions: a text, a list of texts, HowToStep or HowToSection items. */
export function instructionLines(value) {
  const lines = [];
  const add = (entry) => {
    if (lines.length >= MAX_STEPS || entry === null || entry === undefined) return;
    if (typeof entry === "string") {
      // One string can hold all steps, one per line or paragraph.
      for (const part of decodeEntities(entry).split(/<\/p>|<br\s*\/?>|\r?\n/i)) {
        const text = cleanText(part, 2000);
        if (text && lines.length < MAX_STEPS) lines.push(text);
      }
      return;
    }
    if (Array.isArray(entry)) return entry.forEach(add);
    if (typeIncludes(entry, "HowToSection") || Array.isArray(entry.itemListElement)) return add(entry.itemListElement);
    add(typeof entry.text === "string" ? entry.text : entry.name);
  };
  add(value);
  return lines;
}

/** A draft from a schema.org Recipe node. */
export function draftFromJsonLd(node, pageUrl) {
  const ingredients = (Array.isArray(node.recipeIngredient) ? node.recipeIngredient : Array.isArray(node.ingredients) ? node.ingredients : [])
    .map((entry) => cleanText(entry, 300))
    .filter(Boolean)
    .slice(0, MAX_INGREDIENTS);
  const prep = isoMinutes(node.prepTime);
  const cook = isoMinutes(node.cookTime);
  const total = isoMinutes(node.totalTime) ?? (prep !== null || cook !== null ? (prep ?? 0) + (cook ?? 0) || null : null);
  return {
    titel: cleanText(node.name ?? node.headline, 200),
    auteur: authorName(node.author),
    ingredienten: ingredients,
    stappen: instructionLines(node.recipeInstructions),
    porties: yieldNumber(node.recipeYield),
    tijden: { voorbereiding: prep, totaal: total },
    fotoUrl: firstUrl(node.image, pageUrl) ?? firstUrl(node.thumbnailUrl, pageUrl),
  };
}

function metaContent(html, property) {
  const escaped = property.replace(/[.:]/g, "\\$&");
  const pattern = new RegExp(`<meta\\b[^>]*(?:property|name)\\s*=\\s*["']${escaped}["'][^>]*>`, "i");
  const tag = pattern.exec(html)?.[0];
  const content = tag ? /content\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag) : null;
  return content ? content[2] ?? content[3] ?? null : null;
}

// ---------- Importer ----------

function emptyDraft(url, type) {
  return {
    bron: { type, url: url.toString().slice(0, 2000), auteur: null },
    titel: null,
    ingredienten: [],
    stappen: [],
    porties: null,
    tijden: { voorbereiding: null, totaal: null },
    fotoUrl: null,
    tekst: null,
    gestructureerd: false,
    melding: null,
  };
}

/**
 * fetchPage(url) → { url, status, contentType, body: Buffer } (a public-only fetch, see
 * safe-fetch.js); fetchJson(url) → parsed JSON or throws.
 */
export function createRecipeImporter({ fetchPage, fetchJson }) {
  async function importTikTok(url, draft) {
    let canonical = url;
    // Data exports and share sheets use other forms of the same video (tiktokv.com/share/video/1,
    // m.tiktok.com/v/1.html). oEmbed only accepts tiktok.com/@user/video/1; an empty user works.
    const number = /\/share\/video\/(\d{6,25})|\/v\/(\d{6,25})\.html/.exec(url.pathname);
    if (number) canonical = new URL(`https://www.tiktok.com/@/video/${number[1] ?? number[2]}`);
    // Short links (vm.tiktok.com/…) redirect to the full video address that oEmbed needs.
    if (!/\/video\/\d+/.test(canonical.pathname)) {
      try {
        const page = await fetchPage(url, { accept: "text/html", maxBytes: 1024 * 1024 });
        const target = new URL(page.url);
        if (sourceTypeOf(target) === "tiktok") canonical = target;
      } catch {
        // keep the original link
      }
    }
    // Share links carry tracking parameters; the video address alone is the source.
    if (/\/video\/\d+/.test(canonical.pathname)) canonical = new URL(`${canonical.origin}${canonical.pathname}`);
    draft.bron.url = canonical.toString().slice(0, 2000);
    let oembed = null;
    try {
      oembed = await fetchJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(canonical.toString())}`);
    } catch {
      oembed = null;
    }
    const caption = typeof oembed?.title === "string" ? oembed.title.replace(/\r\n?/g, "\n").trim().slice(0, 20000) : "";
    draft.bron.auteur = cleanText(oembed?.author_name, 100);
    // With the maker known, the link becomes the usual one (tiktok.com/@maker/video/1).
    const maker = typeof oembed?.author_unique_id === "string" && /^[\w.]{1,40}$/.test(oembed.author_unique_id) ? oembed.author_unique_id : null;
    if (maker && canonical.pathname.startsWith("/@/video/")) {
      canonical = new URL(`https://www.tiktok.com/@${maker}${canonical.pathname.slice(2)}`);
      draft.bron.url = canonical.toString();
    }
    draft.fotoUrl = firstUrl(oembed?.thumbnail_url, canonical);
    if (caption) {
      draft.tekst = caption;
      draft.melding = "De caption komt van TikTok. Controleer of ze het hele recept bevat; lange captions kunnen ingekort zijn.";
    } else {
      draft.melding = "TikTok gaf de caption niet mee. Kopieer de caption in de TikTok-app en plak ze hieronder.";
    }
    return draft;
  }

  async function importPage(url, draft) {
    const page = await fetchPage(url, { accept: "text/html,application/xhtml+xml", maxBytes: 3 * 1024 * 1024 });
    if (page.status === 404 || page.status === 410) throw linkError("Deze pagina bestaat niet (meer).");
    if (page.status === 401 || page.status === 403) throw linkError("Deze website laat het ophalen niet toe. Kopieer het recept en plak het hieronder.", { code: "blocked" });
    if (page.status < 200 || page.status >= 300) {
      const error = new Error("De website gaf een foutmelding.");
      error.status = 502;
      error.upstreamStatus = page.status;
      throw error;
    }
    if (!/html|xml/.test(page.contentType)) throw linkError("Deze link is geen webpagina.");
    const html = page.body.toString("utf8");
    const finalUrl = new URL(page.url);
    draft.bron.url = finalUrl.toString().slice(0, 2000);
    if (draft.bron.type === "website") draft.bron.type = sourceTypeOf(finalUrl);

    const node = findJsonLdRecipe(html);
    if (node) {
      const fromLd = draftFromJsonLd(node, finalUrl);
      Object.assign(draft, {
        titel: fromLd.titel,
        ingredienten: fromLd.ingredienten,
        stappen: fromLd.stappen,
        porties: fromLd.porties,
        tijden: fromLd.tijden,
        fotoUrl: fromLd.fotoUrl,
        gestructureerd: fromLd.ingredienten.length > 0 || fromLd.stappen.length > 0,
      });
      draft.bron.auteur = fromLd.auteur;
    }
    if (!draft.gestructureerd) {
      draft.titel ??= cleanText(decodeEntities(metaContent(html, "og:title") ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""), 200);
      draft.fotoUrl ??= firstUrl(decodeEntities(metaContent(html, "og:image") ?? ""), finalUrl);
      draft.melding = "Op deze pagina staan geen receptgegevens die de app kan lezen. Kopieer de ingrediënten en de bereiding en plak ze hieronder.";
    }
    return draft;
  }

  /** Imports a pasted link into a draft. Throws a 400 error with a Dutch message for bad links. */
  async function importUrl(raw) {
    const url = parsePublicUrl(raw);
    const type = sourceTypeOf(url);
    const draft = emptyDraft(url, type);
    if (type === "instagram") {
      // Share links carry tracking parameters (?igsh=…); the post address alone is the source.
      draft.bron.url = `${url.origin}${url.pathname}`.slice(0, 2000);
      draft.melding = "Instagram laat niet toe dat apps captions ophalen. Kopieer de caption in de Instagram-app en plak ze hieronder; de link wordt bewaard als bron.";
      return draft;
    }
    if (type === "tiktok") return importTikTok(url, draft);
    return importPage(url, draft);
  }

  return { importUrl };
}

/** Recognises an image by its first bytes; returns its MIME type or null. */
export function imageType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 8 && buffer.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buffer.length > 6 && /^GIF8[79]a$/.test(buffer.toString("ascii", 0, 6))) return "image/gif";
  if (buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp" && /^(avif|avis)$/.test(buffer.toString("ascii", 8, 12))) return "image/avif";
  return null;
}
