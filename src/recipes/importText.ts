// Pasted recipe text (an Instagram or TikTok caption, or text copied from a site or a screenshot
// with Live Text) → title, ingredient lines, step lines and portions. Deterministic rules, no
// AI: what the rules cannot place stays out of the recipe and remains visible as the original
// text during review, so nothing is invented.

import type { AiDraft, Betrouwbaarheid, Recipe, RecipeConcept, RecipeImportDraft, Veld } from "../types";
import { shortId, sourceTypeFromUrl } from "./recipes";
import { cleanLine, convertTemperatures, parseIngredients, parseSteps } from "./units";

export interface SplitText {
  titel: string | null;
  ingredienten: string[];
  stappen: string[];
  porties: number | null;
}

const INGREDIENT_HEADER = /^(?:ingredi[eëé]nt(?:en|s)?|wat heb je nodig|wat je nodig hebt|benodigdheden|je hebt nodig|nodig|boodschappen(?:lijst)?|you(?:'ll| will)? need|what you need)\b(.*)$/i;
const STEP_HEADER = /^(?:bereiding(?:swijze)?|werkwijze|instructies|instructions|method|directions|steps|stappen|aan de slag|zo maak je (?:het|dit|ze)|how to(?: make)?(?: (?:it|this))?|preparation)\b(.*)$/i;
const PORTIONS = /(?:voor|serves|for)\s+(\d{1,2})\s*(?:personen|persoon|pers\.?|porties|portie|people|servings|mensen)\b|(\d{1,2})\s*(?:personen|porties|servings|pers\.)/i;
const NUMBERED_STEP = /^(?:(?:stap|step)\s*\d+\s*[:.)-]?|\d{1,2}\s*[.)](?=\s*\p{L}))\s*/iu;
const NUMBER_START = /^(?:\d|[½¼¾⅓⅔⅛])/;
// "een ui", "half citroen", "a pinch of salt": only short lines, so chatter stays out.
const WORD_QUANTITY = /^(?:een|één|half|halve|a|an|snufje|snuf|scheutje|handvol|takje|teentje|pinch|dash|beetje|zout|peper)\b/i;
const HASHTAGS_ONLY = /^(?:[#@][\p{L}\p{N}_.]+[\s,]*)+$/u;

/** Removes emoji, bullets and keycap numbers at the start; trailing hashtags at the end. */
export function cleanCaptionLine(line: string) {
  return line
    .replace(/[​-‍﻿]/g, "")
    .replace(/(\d)️?⃣/gu, "$1. ")
    .replace(/^[\s\p{Extended_Pictographic}️•·▪◦‣▸►▶→>*–—-]+/u, "")
    .replace(/(?:\s+#[\p{L}\p{N}_]+)+\s*$/u, "")
    .replace(/[\s\p{Extended_Pictographic}️]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function header(line: string, pattern: RegExp) {
  const match = pattern.exec(line.replace(/[:：]\s*$/, ""));
  if (!match) return false;
  // "Ingrediënten (4 personen)" is a heading; "Ingrediënten die je in de winkel vindt …" is not.
  const rest = match[1].replace(/[()[\]:,.-]/g, " ").trim();
  return rest.length <= 30;
}

const isIngredientLike = (line: string) => !NUMBERED_STEP.test(line) && ((NUMBER_START.test(line) && line.length <= 90) || (WORD_QUANTITY.test(line) && line.length <= 40));
const isStepLike = (line: string) => NUMBERED_STEP.test(line) || (line.length > 60 && /[.!]$/.test(line));

/** Steps that run over several lines are joined: a line without a number continues the previous step. */
function joinSteps(lines: string[]) {
  const numbered = lines.filter((line) => NUMBERED_STEP.test(line)).length >= 2;
  if (!numbered) return lines;
  const steps: string[] = [];
  for (const line of lines) {
    if (NUMBERED_STEP.test(line) || !steps.length) steps.push(line);
    else steps[steps.length - 1] = `${steps[steps.length - 1]} ${line}`;
  }
  return steps;
}

function titleFrom(line: string | undefined) {
  if (!line) return null;
  let title = line.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").replace(/\s+/g, " ").replace(/[.!:]+$/, "").trim();
  if (title.length > 120) title = title.split(/(?<=[.!?])\s/)[0].slice(0, 120).trim();
  return title || null;
}

/** Splits pasted text into title, ingredient lines and step lines. */
export function splitRecipeText(text: string): SplitText {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(cleanCaptionLine)
    .filter((line) => line && !HASHTAGS_ONLY.test(line));
  const portionsMatch = PORTIONS.exec(text);
  const porties = portionsMatch ? Number(portionsMatch[1] ?? portionsMatch[2]) || null : null;

  const ingredientStart = lines.findIndex((line) => header(line, INGREDIENT_HEADER));
  const stepStart = lines.findIndex((line, index) => index > ingredientStart && header(line, STEP_HEADER));

  if (ingredientStart >= 0) {
    const intro = lines.slice(0, ingredientStart);
    const ingredientLines = lines.slice(ingredientStart + 1, stepStart >= 0 ? stepStart : undefined);
    let stepLines = stepStart >= 0 ? lines.slice(stepStart + 1) : [];
    let ingredienten = ingredientLines;
    if (stepStart < 0) {
      // No steps heading: the ingredient list ends where the sentences begin.
      const end = ingredientLines.findIndex((line, index) => index > 0 && isStepLike(line) && !line.endsWith(":"));
      if (end > 0) {
        ingredienten = ingredientLines.slice(0, end);
        stepLines = ingredientLines.slice(end);
      }
    }
    return { titel: titleFrom(intro[0]), ingredienten, stappen: joinSteps(stepLines), porties };
  }

  // No ingredient heading: the first line is the title unless it starts with a number; then
  // ingredient-like lines (and "Voor de saus:" above them) and step-like lines are kept, the
  // rest (chatter) is left out. A steps heading, when there is one, ends the ingredients.
  const first = lines[0];
  const titel = first && !NUMBER_START.test(first) && !header(first, STEP_HEADER) ? titleFrom(first) : null;
  const start = titel ? 1 : 0;
  const end = stepStart >= 0 ? stepStart : lines.length;
  const ingredienten = lines.slice(start, end).filter((line, index, list) => isIngredientLike(line) || (line.endsWith(":") && line.length <= 40 && isIngredientLike(list[index + 1] ?? "")));
  const stepArea = stepStart >= 0 ? lines.slice(stepStart + 1) : lines.slice(start).filter((line) => isStepLike(line));
  return { titel, ingredienten, stappen: joinSteps(stepArea.filter((line) => !isIngredientLike(line) || stepStart >= 0)), porties };
}

/** What the review step starts from: a recipe that is not saved yet, plus what to show next to it. */
export interface ReviewInput {
  recipe: Recipe;
  /** Original text of the source, shown during review. */
  tekst: string | null;
  fotoUrl: string | null;
  melding: string | null;
  /** Set when the review comes from the "Te beoordelen" queue. */
  conceptId: string | null;
  /** A cuisine the AI suggested, offered as a tag you can add (phase 5). */
  suggestie?: { naam: string; betrouwbaarheid: Betrouwbaarheid } | null;
}

const veld = <T,>(waarde: T) => ({ waarde, herkomst: "bron" as const });

/**
 * A draft recipe from an import: structured data from the page, or the pasted text split into
 * lines. Every value read from the source gets herkomst "bron"; conversions get "omgerekend".
 */
export function reviewFromImport(draft: RecipeImportDraft | null, pastedText: string, typedUrl: string, id: string): ReviewInput {
  const text = pastedText.trim() || draft?.tekst?.trim() || "";
  const structured = Boolean(draft?.gestructureerd);
  const split = structured ? null : splitRecipeText(text);
  const ingredientLines = structured ? draft!.ingredienten : split!.ingredienten;
  const stepLines = structured ? draft!.stappen : split!.stappen;
  const titel = (structured ? draft!.titel : split!.titel ?? draft?.titel) ?? "";
  const porties = structured ? draft!.porties : split!.porties ?? draft?.porties ?? null;
  const url = draft?.bron.url ?? (typedUrl.trim() || null);

  const recipe: Recipe = {
    id,
    titel: { waarde: titel.slice(0, 200), herkomst: titel ? "bron" : "handmatig" },
    bron: {
      type: draft?.bron.type ?? (url ? sourceTypeFromUrl(url) : "tekst"),
      url,
      auteur: draft?.bron.auteur ?? null,
      geimporteerdOp: null,
    },
    foto: null,
    porties: porties ? veld(porties) : null,
    tijden: {
      voorbereiding: draft?.tijden.voorbereiding ? veld(draft.tijden.voorbereiding) : null,
      totaal: draft?.tijden.totaal ? veld(draft.tijden.totaal) : null,
    },
    ingredienten: parseIngredients(ingredientLines.join("\n"), shortId, "bron"),
    stappen: parseSteps(stepLines.join("\n"), "bron"),
    macros: { perPortie: null, per100g: null, dekking: null },
    tags: [],
    verwijderdeAutoTags: [],
    notities: null,
    gegeten: false,
    gemaakt: { laatst: null, aantal: 0 },
    score: null,
    favoriet: false,
    aangemaakt: null,
    gewijzigd: null,
    varianten: [],
  };
  return { recipe, tekst: text || null, fotoUrl: draft?.fotoUrl ?? null, melding: draft?.melding ?? null, conceptId: null };
}

export function reviewFromConcept(concept: RecipeConcept): ReviewInput {
  return { recipe: concept.recept, tekst: concept.tekst, fotoUrl: concept.fotoUrl, melding: concept.melding, conceptId: concept.id };
}

/** The body for "Later beoordelen": the recipe as reviewed so far, with its source material. */
export function conceptBody(recipe: Recipe, review: ReviewInput) {
  return { concept: { recept: { ...recipe, foto: null }, tekst: review.tekst, fotoUrl: review.fotoUrl, melding: review.melding } };
}

/** Same rules as sourceKey in server/recipes.js: TikTok by video number, Instagram by post code. */
export function sourceKey(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^(?:www|m|vm|vt)\./, "");
    const video = /\/video\/(\d{6,25})|\/v\/(\d{6,25})\.html/.exec(url.pathname);
    if ((host === "tiktok.com" || host === "tiktokv.com") && video) return `tiktok:${video[1] ?? video[2]}`;
    const post = /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,60})/.exec(url.pathname);
    if ((host === "instagram.com" || host === "instagr.am") && post) return `instagram:${post[1]}`;
    return `${host}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return value.trim().toLowerCase();
  }
}

/** Same source: the same TikTok video or Instagram post, or the same page (ignoring the protocol, "www.", a trailing slash and tracking parameters). */
export function sameSource(a: string | null, b: string | null) {
  const left = sourceKey(a);
  return left !== null && left === sourceKey(b);
}

/**
 * A draft read by the AI (phase 5). What the AI copied from the source is "bron"; what it says it
 * estimated is "geschat" with its reliability (BR-REC-32). Units are converted by the app, so a
 * converted amount still shows "omgerekend" and the original.
 */
const sameText = (a: string, b: string) => a.localeCompare(b, "nl", { sensitivity: "base" }) === 0;

/** Uses the Dutch name the AI gave for a line (label "vertaald", the source name kept as the original). */
function withDutchNames(ingredients: Recipe["ingredienten"], names: Record<string, string>): Recipe["ingredienten"] {
  const byLine = new Map(Object.entries(names).map(([line, name]) => [cleanLine(line), name.trim()]));
  return ingredients.map((ingredient) => {
    const dutch = byLine.get(cleanLine(ingredient.tekstOrigineel));
    const original = ingredient.naam.origineel ?? ingredient.naam.waarde;
    if (!dutch || sameText(dutch, original)) return ingredient;
    return { ...ingredient, naam: { waarde: dutch.slice(0, 80), herkomst: "vertaald", origineel: original } };
  });
}

/** Uses the Dutch steps the AI gave (label "vertaald", the source step kept as the original). */
export function withDutchSteps(steps: Recipe["stappen"], dutch: string[] | null | undefined): Recipe["stappen"] {
  if (!dutch || dutch.length !== steps.length) return steps;
  return steps.map((step, index) => {
    const text = cleanLine(dutch[index] ?? "");
    const original = step.tekst.origineel ?? step.tekst.waarde;
    if (!text || sameText(text, original)) return step;
    const converted = convertTemperatures(text);
    return { ...step, tekst: { waarde: converted.tekst.slice(0, 2000), herkomst: "vertaald" as const, origineel: original } };
  });
}

export function reviewFromAi(ai: AiDraft, linkDraft: RecipeImportDraft | null, pastedText: string, typedUrl: string, id: string): ReviewInput {
  const base = reviewFromImport(linkDraft ? { ...linkDraft, gestructureerd: true, ingredienten: ai.ingredienten, stappen: ai.stappen } : null, pastedText, typedUrl, id);
  const field = <T,>(waarde: T | null, key: keyof AiDraft["geschat"]): Veld<T> | null => {
    if (waarde === null || waarde === undefined) return null;
    const betrouwbaarheid = ai.geschat[key];
    return betrouwbaarheid ? { waarde, herkomst: "geschat", betrouwbaarheid } : { waarde, herkomst: "bron" };
  };
  const titel = field(ai.titel?.slice(0, 200) ?? null, "titel") ?? (base.recipe.titel.waarde ? base.recipe.titel : { waarde: "", herkomst: "handmatig" as const });
  const recipe: Recipe = {
    ...base.recipe,
    titel,
    bron: { ...base.recipe.bron, type: linkDraft?.bron.type ?? base.recipe.bron.type },
    porties: field(ai.porties, "porties"),
    tijden: { voorbereiding: field(ai.tijden.voorbereiding, "voorbereiding"), totaal: field(ai.tijden.totaal, "totaal") },
    ingredienten: withDutchNames(parseIngredients(ai.ingredienten.join("\n"), shortId, "bron"), ai.namenNl ?? {}),
    stappen: withDutchSteps(parseSteps(ai.stappen.join("\n"), "bron"), ai.stappenNl),
  };
  const notes = [
    "Gelezen met AI (Gemini): controleer alles, AI kan zich vergissen.",
    Object.keys(ai.geschat).length ? "Wat niet in de bron stond, heeft het label \"geschat\"." : null,
    ai.afgekapt ? "Het antwoord was te lang en is afgekapt: controleer het einde." : null,
    linkDraft?.melding && !linkDraft.gestructureerd ? null : linkDraft?.melding ?? null,
  ].filter(Boolean);
  return { ...base, recipe, melding: notes.join(" "), suggestie: ai.keuken };
}
