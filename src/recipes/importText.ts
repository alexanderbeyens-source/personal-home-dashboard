// Pasted recipe text (an Instagram or TikTok caption, or text copied from a site or a screenshot
// with Live Text) → title, ingredient lines, step lines and portions. Deterministic rules, no
// AI: what the rules cannot place stays out of the recipe and remains visible as the original
// text during review, so nothing is invented.

import type { Recipe, RecipeConcept, RecipeImportDraft } from "../types";
import { shortId, sourceTypeFromUrl } from "./recipes";
import { parseIngredients, parseSteps } from "./units";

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

/** Same link, ignoring the protocol, "www.", a trailing slash and tracking parameters. */
export function sameSource(a: string | null, b: string | null) {
  const key = (value: string | null) => {
    if (!value) return null;
    try {
      const url = new URL(value);
      return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
    } catch {
      return value.trim().toLowerCase();
    }
  };
  const left = key(a);
  return left !== null && left === key(b);
}
