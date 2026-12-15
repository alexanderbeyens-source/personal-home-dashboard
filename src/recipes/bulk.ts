import type { Recipe, RecipeConcept, RecipeImportDraft } from "../types";
import { reviewFromImport, sourceKey, type ReviewInput } from "./importText";

export { sourceKey };

// Bulk import (phase 6, docs/recepten.md §10): the links in the data export of Instagram ("saved
// posts") or TikTok ("favorite videos"), or links you paste. Every link becomes a concept in
// "Te beoordelen" after the same import as a single link; nothing goes to recepten.json before
// you approve it.

export type BulkSource = "tiktok" | "instagram" | "website";

export interface BulkLink {
  url: string;
  type: BulkSource;
  /** One key per video or post, whatever the form of its link (see sourceKey). */
  key: string;
  /** The maker as the export names it (Instagram), else null. */
  auteur: string | null;
  /** When you saved it (YYYY-MM-DD), when the export says so. */
  bewaardOp: string | null;
}

export const MAX_BULK_LINKS = 500;
/** Links per request to the server, and concepts per commit (server: MAX_BULK_CONCEPTS). */
export const BULK_BATCH = 10;

function typeOf(url: URL): BulkSource {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (/(^|\.)tiktokv?\.com$/.test(host)) return "tiktok";
  if (/(^|\.)instagram\.com$/.test(host) || host === "instagr.am") return "instagram";
  return "website";
}

/** A link as the bulk import uses it, or null for anything that is no web address. */
export function bulkLink(raw: string, extra: { auteur?: string | null; bewaardOp?: string | null } = {}): BulkLink | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const type = typeOf(url);
  const key = sourceKey(url.toString());
  if (!key) return null;
  // Social links: only videos and posts (not profiles, sounds or hashtags).
  if (type !== "website" && !key.startsWith(`${type}:`) && !/^(vm|vt)\./.test(url.hostname)) return null;
  const auteur = extra.auteur && /^[\w.]{1,40}$/.test(extra.auteur) ? extra.auteur : null;
  return { url: url.toString().slice(0, 2000), type, key, auteur, bewaardOp: extra.bewaardOp ?? null };
}

function dayOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 1e9) {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
  }
  return null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const URL_PATTERN = /https?:\/\/[^\s"'<>\\)\]]+/g;

/**
 * Links in a data export (parsed JSON).
 * - TikTok: only the lists of favourite videos ("FavoriteVideoList"); a full TikTok export also
 *   holds your watch history and likes, which are not recipes you kept.
 * - Instagram: every link to a post or reel, with the maker ("title") and the moment you saved it
 *   ("timestamp") from the same entry. saved_posts.json only holds saved posts.
 */
export function linksFromExport(data: unknown): BulkLink[] {
  const found: BulkLink[] = [];

  const walk = (node: unknown, context: { auteur: string | null; bewaardOp: string | null }, depth: number) => {
    if (depth > 12) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, context, depth + 1);
      return;
    }
    if (!isRecord(node)) {
      if (typeof node === "string") {
        for (const raw of node.match(URL_PATTERN) ?? []) {
          const link = bulkLink(raw, context);
          if (link?.type === "instagram") found.push(link);
        }
      }
      return;
    }
    const here = {
      auteur: typeof node.title === "string" ? node.title : context.auteur,
      bewaardOp: dayOf(node.timestamp) ?? context.bewaardOp,
    };
    for (const [key, value] of Object.entries(node)) {
      if (/^favorite\s*video\s*list$/i.test(key.replace(/[_-]/g, " ")) && Array.isArray(value)) {
        for (const item of value) {
          if (!isRecord(item)) continue;
          const raw = item.Link ?? item.link ?? item.VideoLink ?? item.url;
          const link = typeof raw === "string" ? bulkLink(raw, { bewaardOp: dayOf(item.Date ?? item.date) }) : null;
          if (link?.type === "tiktok") found.push(link);
        }
        continue;
      }
      walk(value, here, depth + 1);
    }
  };

  walk(data, { auteur: null, bewaardOp: null }, 0);
  return found;
}

/**
 * Links in text: pasted links (one per line or mixed with text) or a TXT export such as
 * TikTok's "Favorite Videos.txt" ("Date: …" followed by "Link: …").
 */
export function linksFromText(text: string): BulkLink[] {
  const found: BulkLink[] = [];
  let date: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const day = /^\s*date:\s*(.+)$/i.exec(line);
    if (day) date = dayOf(day[1]);
    for (const raw of line.match(URL_PATTERN) ?? []) {
      const link = bulkLink(raw.replace(/[.,;]+$/, ""), { bewaardOp: date });
      if (link) found.push(link);
    }
  }
  return found;
}

/** Reads an export file: JSON when it parses, else text. */
export function linksFromFile(content: string): BulkLink[] {
  const trimmed = content.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return linksFromExport(JSON.parse(trimmed));
    } catch {
      // not JSON after all: read the links in the text
    }
  }
  return linksFromText(content);
}

export interface BulkPlan {
  nieuw: BulkLink[];
  /** Already in your recipes or waiting for review. */
  alAanwezig: number;
  /** The same link more than once in what you chose. */
  dubbel: number;
  /** More than MAX_BULK_LINKS new links: the rest waits for a next run. */
  teVeel: number;
  perType: Record<BulkSource, number>;
}

/** What a run would do: new links only, each once, in the order of the export. */
export function planBulk(links: BulkLink[], recipes: Recipe[], concepts: RecipeConcept[]): BulkPlan {
  const known = new Set([...recipes.map((recipe) => recipe.bron.url), ...concepts.map((concept) => concept.recept.bron.url)].map(sourceKey).filter(Boolean));
  const seen = new Set<string>();
  const nieuw: BulkLink[] = [];
  let alAanwezig = 0;
  let dubbel = 0;
  for (const link of links) {
    if (seen.has(link.key)) {
      dubbel += 1;
      continue;
    }
    seen.add(link.key);
    if (known.has(link.key)) alAanwezig += 1;
    else nieuw.push(link);
  }
  const kept = nieuw.slice(0, MAX_BULK_LINKS);
  const perType: Record<BulkSource, number> = { tiktok: 0, instagram: 0, website: 0 };
  for (const link of kept) perType[link.type] += 1;
  return { nieuw: kept, alAanwezig, dubbel, teVeel: nieuw.length - kept.length, perType };
}

const LONG_DATE = new Intl.DateTimeFormat("nl-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A provisional name for a link without recipe text, labelled "geschat · laag" until you change it. */
export function provisionalTitle(link: BulkLink, auteur: string | null) {
  const kind = link.type === "tiktok" ? "TikTok-video" : link.type === "instagram" ? "Instagram-post" : "Recept";
  const who = auteur ? ` van ${auteur.startsWith("@") || /\s/.test(auteur) ? auteur : `@${auteur}`}` : "";
  const when = link.bewaardOp ? ` (bewaard op ${LONG_DATE.format(new Date(`${link.bewaardOp}T00:00:00Z`))})` : "";
  return `${kind}${who}${when}`.slice(0, 200);
}

export const LINK_ONLY_NOTICE = "Van deze link heeft de app alleen het adres. Open de video of post, kopieer de caption of maak een screenshot, en tik op \"Tekst of screenshot toevoegen\".";

export type BulkOutcome =
  | { soort: "recept"; review: ReviewInput }
  | { soort: "alleen-link"; review: ReviewInput }
  | { soort: "geen-recept"; link: BulkLink; titel: string }
  | { soort: "mislukt"; link: BulkLink; fout: string };

/**
 * What one imported link becomes (BR-REC-37):
 * - a page with recipe data, or a caption with at least one ingredient: a concept with the recipe;
 * - no caption (Instagram, TikTok without caption): a concept with only the link;
 * - a caption without ingredients (the recipe is only spoken in the video): skipped, unless you
 *   chose to keep those as links too;
 * - a link that failed: reported, so you can try it again.
 */
export function bulkOutcome(link: BulkLink, draft: RecipeImportDraft | null, fout: string | null, id: string, keepWithoutRecipe = false): BulkOutcome {
  if (!draft) return { soort: "mislukt", link, fout: fout ?? "Deze link kon niet gelezen worden." };
  const review = reviewFromImport(draft, "", link.url, id);
  const recipe = review.recipe;
  const auteur = recipe.bron.auteur ?? link.auteur;
  recipe.bron = { ...recipe.bron, auteur };
  const hasRecipe = recipe.ingredienten.length > 0;
  if (hasRecipe) {
    if (!recipe.titel.waarde) recipe.titel = { waarde: provisionalTitle(link, auteur), herkomst: "geschat", betrouwbaarheid: "laag" };
    return { soort: "recept", review: { ...review, melding: draft.melding } };
  }
  if (review.tekst && !keepWithoutRecipe) return { soort: "geen-recept", link, titel: recipe.titel.waarde || provisionalTitle(link, auteur) };
  // Only the link: the caption is kept as source text, the steps parsed from it are dropped. A
  // title the source gave (a web page) stays; otherwise a provisional name.
  if (!recipe.titel.waarde) recipe.titel = { waarde: provisionalTitle(link, auteur), herkomst: "geschat", betrouwbaarheid: "laag" };
  recipe.stappen = [];
  return { soort: "alleen-link", review: { ...review, melding: review.tekst ? "In de tekst van deze video staat geen ingrediëntenlijst; het recept wordt misschien alleen verteld. Vul het zelf in of kies een screenshot." : LINK_ONLY_NOTICE } };
}

/** A concept without ingredients and steps: only the link is known so far. */
export function isLinkOnly(concept: Pick<RecipeConcept, "recept">) {
  return concept.recept.ingredienten.length === 0 && concept.recept.stappen.length === 0;
}
