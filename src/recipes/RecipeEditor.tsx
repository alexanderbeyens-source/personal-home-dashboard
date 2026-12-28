import { BEFORE_NAVIGATE_EVENT } from "../navigation";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { showToast } from "../components/Toast";
import { useConfirm } from "../components/ConfirmDialog";
import type { Betrouwbaarheid, LibraryEntry, MacroKey, Macros, Recipe, RecipeIngredient, RecipeTag, Veld } from "../types";
import { formatScore } from "../books/books";
import { HerkomstLabel, HerkomstLabels, RecipePhoto } from "./parts";
import { compressPhoto } from "./photo";
import { formatNumber, formatQuantity } from "./scale";
import { belgianToday, newId, parseScoreInput, shortId, sourceTypeFromUrl } from "./recipes";
import { ingredientsToText, parseIngredients, parseSteps, stepsToText } from "./units";
import { computeMacros, libraryResolver, preferredKey, recipeMacros, withLinks } from "./nutrition";
import { NutritionPanel } from "./NutritionPanel";
import { estimateStale, macrosFromEstimate } from "./estimate";
import { autoTags, categoryOf, tagLabel } from "./tags";
import { translateName } from "./translate";
import type { NutritionState } from "./useNutrition";

const MACRO_FIELDS: { key: MacroKey; label: string; unit: string }[] = [
  { key: "kcal", label: "Energie", unit: "kcal" },
  { key: "eiwit", label: "Eiwit", unit: "g" },
  { key: "koolhydraten", label: "Koolhydraten", unit: "g" },
  { key: "vet", label: "Vet", unit: "g" },
];

const numberText = (value: number | null | undefined) => (typeof value === "number" ? String(value).replace(".", ",") : "");

function parseNumberInput(value: string, label: string, { min, max, integer = false }: { min: number; max: number; integer?: boolean }): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  const number = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    return { ok: false, error: `${label}: geef een getal tussen ${min} en ${max}${integer ? " (zonder komma)" : ""}.` };
  }
  return { ok: true, value: number };
}

/** An unchanged value keeps its origin; a new or changed value becomes "handmatig" (BR-REC-01). */
function keepOrManual<T>(previous: Veld<T> | null | undefined, value: T | null): Veld<T> | null {
  if (value === null) return null;
  if (previous && previous.waarde === value) return previous;
  return { waarde: value, herkomst: "handmatig" };
}

/** The stored field while the form still shows its value: its label stays accurate until you edit it. */
function unchanged<T>(field: Veld<T> | null | undefined, text: string) {
  if (!field) return null;
  const shown = typeof field.waarde === "number" ? numberText(field.waarde) : String(field.waarde);
  return shown === text.trim() ? field : null;
}

interface FormState {
  titel: string;
  url: string;
  porties: string;
  voorbereiding: string;
  totaal: string;
  ingredienten: string;
  stappen: string;
  macros: Record<MacroKey, string>;
  /** Your own tags (lower case); automatic tags are computed. */
  tags: string[];
  notities: string;
  /** null until you choose (a new recipe or an import, BR-REC-49). */
  gegeten: boolean | null;
  laatst: string;
  aantal: string;
  score: string;
  favoriet: boolean;
}

/** One line about the macros: the AI estimate per portion, or what happens when you save (BR-REC-63). */
function EstimateSummary({ recipe, ingredients, portions, calculating }: { recipe: Recipe | null; ingredients: RecipeIngredient[]; portions: number | null; calculating: boolean }) {
  if (calculating) return <p className="book-wide recipe-help">Voedingswaarden: berekend uit de gekoppelde ingrediënten hieronder.</p>;
  const estimate = recipe?.macros.schatting ?? null;
  if (!estimate) return <p className="book-wide recipe-help">Voedingswaarden: AI schat ze na het bewaren (1 AI-aanroep). Eigen waarden hieronder gaan altijd voor.</p>;
  const kcal = macrosFromEstimate(estimate, portions).perPortie?.kcal?.waarde ?? null;
  const changed = estimateStale({ macros: recipe!.macros, ingredienten: ingredients });
  return (
    <p className="book-wide recipe-help">
      Voedingswaarden: AI-schatting{kcal !== null ? `, ≈ ${formatNumber(kcal)} kcal ${portions || estimate.porties ? "per portie" : "in totaal"}` : ""}.
      {changed ? " De ingrediënten zijn gewijzigd: na het bewaren schat AI opnieuw (1 AI-aanroep)." : ""}
    </p>
  );
}

function initialForm(recipe: Recipe | null, askStatus: boolean): FormState {
  // Only values you typed yourself are form input; calculated ones are recalculated.
  const own = (value: Veld<number> | null | undefined) => (value?.herkomst === "handmatig" ? value : null);
  const perPortie = recipe?.macros.perPortie;
  const macros = perPortie && { kcal: own(perPortie.kcal), eiwit: own(perPortie.eiwit), koolhydraten: own(perPortie.koolhydraten), vet: own(perPortie.vet) };
  return {
    titel: recipe?.titel.waarde ?? "",
    url: recipe?.bron.url ?? "",
    porties: numberText(recipe?.porties?.waarde),
    voorbereiding: numberText(recipe?.tijden.voorbereiding?.waarde),
    totaal: numberText(recipe?.tijden.totaal?.waarde),
    ingredienten: recipe ? ingredientsToText(recipe.ingredienten) : "",
    stappen: recipe ? stepsToText(recipe.stappen) : "",
    macros: { kcal: numberText(macros?.kcal?.waarde), eiwit: numberText(macros?.eiwit?.waarde), koolhydraten: numberText(macros?.koolhydraten?.waarde), vet: numberText(macros?.vet?.waarde) },
    tags: recipe?.tags.filter((tag) => tag.herkomst === "handmatig").map((tag) => tag.naam) ?? [],
    notities: recipe?.notities ?? "",
    // An import is usually something you have not made yet (UX report UC02); a recipe you type asks.
    gegeten: askStatus ? (recipe ? false : null) : recipe?.gegeten ?? null,
    laatst: askStatus ? "" : recipe?.gemaakt.laatst ?? "",
    aantal: askStatus || !recipe?.gemaakt.aantal ? "" : String(recipe.gemaakt.aantal),
    score: recipe?.score !== null && recipe?.score !== undefined ? formatScore(recipe.score) : "",
    favoriet: recipe?.favoriet ?? false,
  };
}

/** A part of the form that folds away, so a long recipe stays easy to check (UX report UC03). */
function EditorBlock({ id, title, open, onToggle, children }: { id: string; title: string; open: boolean; onToggle: (id: string, open: boolean) => void; children: ReactNode }) {
  return (
    <details className="book-wide recipe-editor-block" open={open} onToggle={(event) => { if (event.currentTarget.open !== open) onToggle(id, event.currentTarget.open); }}>
      <summary><h3>{title}</h3></summary>
      <div className="recipe-editor-block-body">{children}</div>
    </details>
  );
}

export interface PhotoChoice {
  data: string | null;
  preview: string | null;
  /** "bron" for the photo of an imported source, "eigen" for one you chose. */
  herkomst?: "bron" | "eigen";
}

/** The review step of an import: the recipe is not saved until "Goedkeuren". */
export interface ReviewOptions {
  /** The (compressed) photo of the source, once it is loaded. */
  initialPhoto?: PhotoChoice | null;
  /** "Later beoordelen": keep it in the review queue. */
  onLater?: (recipe: Recipe) => Promise<void>;
  /** The browser's back button during a review: keep it in the review queue, without asking. */
  onAutoSave?: (recipe: Recipe) => Promise<void>;
  /** "Niet bewaren": remove it from the review queue. */
  onReject?: () => void;
  /** A cuisine the AI suggested: offered as a tag, never added on its own. */
  suggestedCuisine?: { naam: string; betrouwbaarheid: Betrouwbaarheid } | null;
}

export function RecipeEditor({ recipe, onSave, onCancel, onDelete, currentPhoto, review, nutrition, tagSuggestions = [] }: {
  recipe: Recipe | null;
  /** Tags used in your other recipes, offered while typing a new one. */
  tagSuggestions?: string[];
  /** The ingredient library, to calculate macros (BR-REC-19…). */
  nutrition: NutritionState;
  /** The recipe to save, and a new photo choice (undefined = unchanged, data null = remove). */
  onSave: (recipe: Recipe, photo: PhotoChoice | undefined) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** Preview of a photo that is still waiting to be sent. */
  currentPhoto?: string | null;
  review?: ReviewOptions;
}) {
  const { ask, dialog: confirmDialog } = useConfirm();
  // A new recipe and every import ask whether you have eaten it; a saved recipe keeps its status.
  const askStatus = !recipe || Boolean(review);
  const initial = useMemo(() => initialForm(recipe, askStatus), [recipe, askStatus]);
  const [tagInput, setTagInput] = useState("");
  const [form, setForm] = useState<FormState>(initial);
  // "Nauwkeuriger berekenen" (linking per ingredient): open by itself only for a recipe that
  // already has such a calculation and no AI estimate (BR-REC-63).
  const hadCalculation = Boolean(recipe && !recipe.macros.schatting && recipe.macros.dekking !== null);
  const [calculate, setCalculate] = useState(false);
  const [photo, setPhoto] = useState<PhotoChoice | undefined>(undefined);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [laterBusy, setLaterBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removedAuto, setRemovedAuto] = useState<string[]>(recipe?.verwijderdeAutoTags ?? []);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Nutrition and tags fold away at first; everything opens when there is an error to show.
  const [closedBlocks, setClosedBlocks] = useState<string[]>(["voeding", "extra"]);
  const isOpen = (block: string) => !closedBlocks.includes(block);
  const toggleBlock = (block: string, open: boolean) => setClosedBlocks((current) => (open ? current.filter((entry) => entry !== block) : [...current, block]));
  const id = useMemo(() => recipe?.id ?? newId(), [recipe]);
  // An import under review is never saved yet, so leaving it always asks first.
  const dirty = Boolean(review) || photo !== undefined || JSON.stringify(form) !== JSON.stringify(initial)
    || JSON.stringify(removedAuto) !== JSON.stringify(recipe?.verwijderdeAutoTags ?? []);

  // The source photo arrives after the form opens; a photo you already chose wins.
  const initialPhoto = review?.initialPhoto;
  useEffect(() => {
    if (initialPhoto) setPhoto((current) => current ?? initialPhoto);
  }, [initialPhoto]);

  // Unsaved input is not lost by accident (closing the tab or reloading asks first).
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // A menu link then loads normally, so the browser asks the same question.
    const onBeforeNavigate = (event: Event) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener(BEFORE_NAVIGATE_EVENT, onBeforeNavigate);
    };
  }, [dirty]);

  // Going back with the browser during a review keeps the review (with your edits) under "Later
  // beoordelen" instead of losing it (UX report UC22). Buttons in the form mark it as finished.
  const finished = useRef(false);
  const buildRef = useRef<(options?: { requireStatus?: boolean }) => Recipe | null>(() => null);
  const onAutoSave = review?.onAutoSave;
  useEffect(() => {
    if (!onAutoSave) return undefined;
    const onPop = () => {
      if (finished.current) return;
      finished.current = true;
      const built = buildRef.current({ requireStatus: false });
      if (!built) return;
      onAutoSave(built)
        .then(() => showToast({ message: "Bewaard bij Later beoordelen" }))
        .catch(() => showToast({ message: "Het recept kon niet bewaard worden voor later." }));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [onAutoSave]);

  useEffect(() => {
    if (error) setClosedBlocks([]);
  }, [error]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  // "Ingrediënten vertalen" replaces the stored versions of the lines; unchanged lines keep them.
  const [translatedKeep, setTranslatedKeep] = useState<RecipeIngredient[] | null>(null);
  const ingredients = useMemo(() => parseIngredients(form.ingredienten, shortId, "handmatig", translatedKeep ?? recipe?.ingredienten ?? []), [form.ingredienten, recipe, translatedKeep]);
  const translatable = useMemo(() => ingredients.filter((ingredient) => ingredient.naam.herkomst !== "vertaald" && translateName(ingredient.naam.waarde)), [ingredients]);
  const translateAll = () => setTranslatedKeep(ingredients.map((ingredient) => {
    const dutch = ingredient.naam.herkomst === "vertaald" ? null : translateName(ingredient.naam.waarde);
    return dutch ? { ...ingredient, naam: { waarde: dutch, herkomst: "vertaald", origineel: ingredient.naam.waarde } } : ingredient;
  }));
  const steps = useMemo(() => parseSteps(form.stappen, "handmatig", recipe?.stappen ?? []), [form.stappen, recipe]);
  const convertedSteps = steps.filter((step) => step.tekst.herkomst === "omgerekend").length;
  const macroResult = useMemo(() => computeMacros(ingredients, libraryResolver(nutrition.library, nutrition.proposals)), [ingredients, nutrition.library, nutrition.proposals]);
  const portionsValue = useMemo(() => {
    const parsed = parseNumberInput(form.porties, "Porties", { min: 0.5, max: 100 });
    return parsed.ok ? parsed.value : null;
  }, [form.porties]);

  // Automatic tags as the recipe stands now (title, ingredients, calculated macros).
  const ownTagNames = form.tags;
  const liveAutoTags = useMemo(() => {
    const macros = recipeMacros(macroResult, portionsValue);
    return autoTags({ titel: { waarde: form.titel, herkomst: "handmatig" }, ingredienten: withLinks(ingredients, macroResult), macros }, nutrition.library)
      .filter((tag) => !ownTagNames.includes(tag.naam));
  }, [form.titel, ingredients, macroResult, portionsValue, nutrition.library, ownTagNames]);
  const activeAutoTags = liveAutoTags.filter((tag) => !removedAuto.includes(tag.naam));
  const removedShown = liveAutoTags.filter((tag) => removedAuto.includes(tag.naam));

  // Ask NEVO for a sure match for every ingredient that is not linked yet.
  const { propose } = nutrition;
  const unlinked = useMemo(() => {
    const names = new Set<string>();
    for (const ingredient of ingredients) {
      if (macroResult.status.get(ingredient.id)?.state !== "niet-gekoppeld") continue;
      const key = preferredKey(ingredient.naam.waarde);
      if (key) names.add(key);
    }
    return [...names].sort().join("\n");
  }, [ingredients, macroResult]);
  useEffect(() => {
    if (unlinked) propose(unlinked.split("\n"));
  }, [unlinked, propose]);

  const set = (key: Exclude<keyof FormState, "macros" | "favoriet" | "tags" | "gegeten">) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setError(null);
  };

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const compressed = await compressPhoto(file);
      setPhoto({ data: compressed.data, preview: compressed.preview, herkomst: "eigen" });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Deze foto kon niet gelezen worden.");
    } finally {
      setPhotoBusy(false);
    }
  }

  /** Adds the tags typed in the field ("snel, pittig" adds two). */
  function addTags(text: string) {
    const names = text.split(",").map((tag) => tag.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean);
    if (!names.length) return;
    if (names.some((naam) => naam.length > 40)) {
      setError("Een tag is hoogstens 40 tekens.");
      return;
    }
    setForm((current) => ({ ...current, tags: [...new Set([...current.tags, ...names])].slice(0, 30) }));
    // A tag you type yourself also brings back an automatic tag with that name.
    setRemovedAuto((current) => current.filter((naam) => !names.includes(naam)));
    setTagInput("");
    setError(null);
  }

  const chooseStatus = (gegeten: boolean) => {
    setForm((current) => ({ ...current, gegeten }));
    setError(null);
  };
  // Switching back to "nog te proberen" drops the score and the times made (BR-REC-49).
  const dropsOnSwitch = form.gegeten === false && (form.score.trim() !== "" || form.aantal.trim() !== "" || form.laatst !== "");
  const today = belgianToday();
  const unchosenSuggestions = tagSuggestions.filter((naam) => !ownTagNames.includes(naam) && !activeAutoTags.some((tag) => tag.naam === naam));

  /** The recipe as filled in, or null after showing what is wrong. "Later beoordelen" needs no status yet. */
  function build({ requireStatus = true } = {}): Recipe | null {
    const fail = (message: string) => {
      setError(message);
      return null;
    };
    if (!form.titel.trim()) return fail("Geef het recept een titel.");
    const url = form.url.trim();
    if (url && !/^https?:\/\/\S+$/i.test(url)) return fail("De bronlink moet met http:// of https:// beginnen.");
    const porties = parseNumberInput(form.porties, "Porties", { min: 0.5, max: 100 });
    if (!porties.ok) return fail(porties.error);
    const voorbereiding = parseNumberInput(form.voorbereiding, "Voorbereidingstijd", { min: 0, max: 2880, integer: true });
    if (!voorbereiding.ok) return fail(voorbereiding.error);
    const totaal = parseNumberInput(form.totaal, "Totale tijd", { min: 0, max: 2880, integer: true });
    if (!totaal.ok) return fail(totaal.error);
    if (requireStatus && form.gegeten === null) return fail("Kies of je dit recept al gegeten hebt.");
    const gegeten = form.gegeten === true;
    const score = gegeten ? parseScoreInput(form.score) : { ok: true as const, score: null };
    if (!score.ok) return fail(score.error);
    const aantal = gegeten ? parseNumberInput(form.aantal, "Aantal keer gemaakt", { min: 0, max: 9999, integer: true }) : { ok: true as const, value: null };
    if (!aantal.ok) return fail(aantal.error);
    const laatst = gegeten && form.laatst ? form.laatst : null;
    if (laatst && (!/^\d{4}-\d{2}-\d{2}$/.test(laatst) || laatst > today)) return fail("\"Laatst gemaakt\" kan niet in de toekomst liggen.");
    const gemaakt = { laatst, aantal: aantal.value ?? (laatst ? 1 : 0) };
    if (gemaakt.laatst && gemaakt.aantal === 0) gemaakt.aantal = 1;

    const previousMacros = recipe?.macros.perPortie ?? null;
    // BR-REC-63: the AI estimate is the default. Linking counts only when you opened "Nauwkeuriger
    // berekenen" or the recipe already had such a calculation; otherwise the estimate stays
    // (divided by the portions as they are now) or the macros stay empty until AI estimates them.
    const useCalculation = calculate || hadCalculation;
    const estimate = recipe?.macros.schatting ?? null;
    const calculated = useCalculation
      ? recipeMacros(macroResult, porties.value)
      : estimate ? macrosFromEstimate(estimate, porties.value) : { perPortie: null, per100g: null, dekking: null };
    const macros = {} as Macros;
    let ownMacros = false;
    for (const field of MACRO_FIELDS) {
      const parsed = parseNumberInput(form.macros[field.key], field.label, { min: 0, max: 20000 });
      if (!parsed.ok) return fail(parsed.error);
      // A value you typed wins; otherwise the calculated one (BR-REC-22).
      const own = previousMacros?.[field.key]?.herkomst === "handmatig" ? previousMacros[field.key] : null;
      if (parsed.value !== null) ownMacros = true;
      macros[field.key] = parsed.value !== null ? keepOrManual(own, parsed.value) : calculated.perPortie?.[field.key] ?? null;
    }
    const hasMacros = MACRO_FIELDS.some((field) => macros[field.key] !== null);

    // Your own tags (a name the rules also know keeps that category), then the automatic ones.
    // A tag still in the field counts too, so it is not lost when you forget "Toevoegen".
    const typed = tagInput.split(",").map((tag) => tag.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean);
    if (typed.some((naam) => naam.length > 40)) return fail("Een tag is hoogstens 40 tekens.");
    const ownTags: RecipeTag[] = [...new Set([...ownTagNames, ...typed])].map((naam) => ({ naam, categorie: categoryOf(naam), herkomst: "handmatig" }));
    const tags: RecipeTag[] = [...ownTags, ...activeAutoTags.filter((tag) => !typed.includes(tag.naam))].slice(0, 30);

    const sourceType = url ? (recipe?.bron.url === url ? recipe.bron.type : sourceTypeFromUrl(url)) : recipe && recipe.bron.type !== "eigen" && !recipe.bron.url ? recipe.bron.type : "eigen";
    return {
      id,
      titel: keepOrManual(recipe?.titel, form.titel.trim().replace(/\s+/g, " ")) as Veld<string>,
      bron: { type: sourceType, url: url || null, auteur: recipe?.bron.auteur ?? null, geimporteerdOp: recipe?.bron.geimporteerdOp ?? null },
      foto: recipe?.foto ?? null,
      porties: keepOrManual(recipe?.porties, porties.value),
      tijden: { voorbereiding: keepOrManual(recipe?.tijden.voorbereiding, voorbereiding.value), totaal: keepOrManual(recipe?.tijden.totaal, totaal.value) },
      ingredienten: withLinks(ingredients, macroResult),
      stappen: steps,
      // Per 100 g and the coverage only describe the calculation, so they go when you type your own values.
      macros: {
        perPortie: hasMacros ? macros : null,
        per100g: ownMacros ? null : calculated.per100g,
        dekking: ownMacros ? null : calculated.dekking,
        ...(!ownMacros && !useCalculation && estimate && hasMacros ? { schatting: estimate } : {}),
      },
      tags,
      // An automatic tag you removed does not come back, unless you type it yourself (BR-REC-28).
      verwijderdeAutoTags: removedAuto.filter((naam) => !ownTagNames.includes(naam) && !typed.includes(naam)).slice(0, 50),
      notities: form.notities.trim() || null,
      gegeten,
      gemaakt,
      score: score.score,
      favoriet: form.favoriet,
      aangemaakt: recipe?.aangemaakt ?? null,
      gewijzigd: recipe?.gewijzigd ?? null,
      varianten: [],
    };
  }

  /** Automatic NEVO links that this recipe uses are kept in the library, so they stay put. */
  function keepAutomaticLinks() {
    const entries = new Map<string, LibraryEntry>();
    for (const status of macroResult.status.values()) {
      if (status.state === "gekoppeld" && status.automatisch) entries.set(status.key, { ...status.entry, key: status.key, naam: status.key });
    }
    // Best effort: the recipe is saved either way, and the link is proposed again next time.
    if (entries.size) nutrition.link([...entries.values()]).catch(() => undefined);
  }

  buildRef.current = build;

  function submit(event: FormEvent) {
    event.preventDefault();
    const built = build();
    if (!built) return;
    finished.current = true;
    keepAutomaticLinks();
    onSave(built, photo);
  }

  async function later() {
    const built = build({ requireStatus: false });
    if (!built || !review?.onLater) return;
    finished.current = true;
    setLaterBusy(true);
    try {
      await review.onLater(built);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Bewaren voor later is mislukt.");
    } finally {
      setLaterBusy(false);
    }
  }

  async function cancel() {
    if (dirty) {
      const yes = await ask(review
        ? { title: "Recept niet bewaren?", message: "Dit recept is nog niet bewaard. Kies \"Later beoordelen\" om het te bewaren voor later.", confirm: "Weggooien", cancel: "Verder controleren", destructive: true }
        : { title: "Wijzigingen weggooien?", message: "Je wijzigingen zijn nog niet bewaard.", confirm: "Weggooien", cancel: "Verder bewerken", destructive: true });
      if (!yes) return;
    }
    finished.current = true;
    onCancel();
  }

  const shownPhoto = photo !== undefined ? photo.preview : currentPhoto;

  return (
    <form className="book-form recipe-editor" onSubmit={submit} aria-label={review ? "Geïmporteerd recept controleren" : recipe ? `${recipe.titel.waarde} bewerken` : "Nieuw recept"} noValidate>
      <EditorBlock id="basis" title="Basis" open={isOpen("basis")} onToggle={toggleBlock}>
      <label className="book-wide">Titel <HerkomstLabel value={unchanged(recipe?.titel, form.titel)} plain /><input value={form.titel} maxLength={200} onChange={set("titel")} autoComplete="off" required /></label>

      <div className="book-wide recipe-photo-field">
        <RecipePhoto recipe={{ id, foto: recipe?.foto ?? null, titel: { waarde: form.titel || "?", herkomst: "handmatig" } }} preview={shownPhoto} size="thumb" />
        <div className="recipe-photo-actions">
          <label className="button-ghost recipe-file">
            {photoBusy ? "Foto verkleinen…" : shownPhoto || recipe?.foto ? "Andere foto" : "Foto kiezen"}
            <input type="file" accept="image/*" onChange={(event) => void choosePhoto(event)} disabled={photoBusy} />
          </label>
          {(shownPhoto || (recipe?.foto && photo === undefined)) && (
            <button className="button-ghost" type="button" onClick={() => setPhoto({ data: null, preview: null })}>Foto weghalen</button>
          )}
        </div>
      </div>

      <label className="book-wide">Bronlink<input type="url" inputMode="url" value={form.url} maxLength={2000} placeholder="https://…" onChange={set("url")} /></label>
      <div className="recipe-form-row book-wide">
        <label>Porties <HerkomstLabel value={unchanged(recipe?.porties, form.porties)} plain /><input inputMode="decimal" value={form.porties} maxLength={5} placeholder="bv. 4" onChange={set("porties")} /></label>
        <label>Voorbereiding (min) <HerkomstLabel value={unchanged(recipe?.tijden.voorbereiding, form.voorbereiding)} plain /><input inputMode="numeric" value={form.voorbereiding} maxLength={4} onChange={set("voorbereiding")} /></label>
        <label>Totale tijd (min) <HerkomstLabel value={unchanged(recipe?.tijden.totaal, form.totaal)} plain /><input inputMode="numeric" value={form.totaal} maxLength={4} onChange={set("totaal")} /></label>
      </div>

      <fieldset className="book-wide recipe-status-field" aria-describedby={form.gegeten === null ? "recipe-status-help" : undefined}>
        <legend>Al gegeten?</legend>
        <div className="recipe-segmented" role="radiogroup" aria-label="Al gegeten?">
          <button type="button" role="radio" aria-checked={form.gegeten === true} className={form.gegeten === true ? "is-active" : undefined} onClick={() => chooseStatus(true)}>Ja, al gegeten</button>
          <button type="button" role="radio" aria-checked={form.gegeten === false} className={form.gegeten === false ? "is-active" : undefined} onClick={() => chooseStatus(false)}>Nog te proberen</button>
        </div>
        {form.gegeten === null && <p id="recipe-status-help" className="recipe-help">Kies er een: een score geef je pas als je het recept gegeten hebt.</p>}
        {dropsOnSwitch && <p className="recipe-help">Bij "Nog te proberen" worden de score en het aantal keer gemaakt weggehaald.</p>}
        {form.gegeten === true && (
          <div className="recipe-form-row">
            <label>Score (0–10)<input inputMode="decimal" value={form.score} maxLength={4} onChange={set("score")} /></label>
            <label>Laatst gemaakt<input type="date" value={form.laatst} max={today} onChange={set("laatst")} /></label>
            <label>Aantal keer<input inputMode="numeric" value={form.aantal} maxLength={4} placeholder="0" onChange={set("aantal")} /></label>
          </div>
        )}
      </fieldset>
      <label className="recipe-check">
        <input type="checkbox" checked={form.favoriet} onChange={(event) => setForm((current) => ({ ...current, favoriet: event.target.checked }))} />
        Favoriet
      </label>
      </EditorBlock>

      <EditorBlock id="ingredienten" title="Ingrediënten" open={isOpen("ingredienten")} onToggle={toggleBlock}>
      <label className="book-wide">
        Ingrediënten
        <textarea value={form.ingredienten} rows={8} onChange={set("ingredienten")} placeholder={"200 g spaghetti\n1 ui\n1 cup melk\nVoor de saus:\n2 el olijfolie"} aria-describedby="recipe-ingredients-help" />
      </label>
      <p id="recipe-ingredients-help" className="recipe-help book-wide">Eén ingrediënt per regel. Cups, oz, tbsp en lb worden metrisch. Een regel als "Voor de saus:" start een groep.</p>
      {ingredients.length > 0 && (
        <ul className="recipe-preview book-wide" aria-label="Zo leest de app je ingrediënten">
          {ingredients.map((ingredient) => (
            <li key={ingredient.id}>
              {ingredient.groep && <span className="recipe-preview-group">{ingredient.groep} · </span>}
              <strong>{formatQuantity(ingredient, 1)}</strong> {ingredient.naam.waarde}
              {ingredient.optioneel && <span className="recipe-muted"> (optioneel)</span>}
              {" "}<HerkomstLabels values={[ingredient.naam.herkomst === "vertaald" ? ingredient.naam : null, ingredient.hoeveelheid]} />
            </li>
          ))}
        </ul>
      )}
      {translatable.length > 0 && (
        <p className="recipe-help book-wide recipe-translate">
          {translatable.length === 1 ? "1 ingrediënt staat" : `${translatable.length} ingrediënten staan`} in het Engels ({translatable.slice(0, 3).map((ingredient) => ingredient.naam.waarde).join(", ")}{translatable.length > 3 ? ", …" : ""}).{" "}
          <button type="button" className="button-ghost" onClick={translateAll}>Ingrediënten vertalen</button>
        </p>
      )}

      </EditorBlock>

      <EditorBlock id="bereiding" title="Bereiding" open={isOpen("bereiding")} onToggle={toggleBlock}>
      <label className="book-wide">
        Bereiding
        <textarea value={form.stappen} rows={8} onChange={set("stappen")} placeholder={"Snij de ui fijn.\nBak de ui glazig in de olie.\n…"} aria-describedby="recipe-steps-help" />
      </label>
      <p id="recipe-steps-help" className="recipe-help book-wide">
        Eén stap per regel; nummers mogen, die vallen weg. {steps.length > 0 && `${steps.length} ${steps.length === 1 ? "stap" : "stappen"}.`}
        {convertedSteps > 0 && ` ${convertedSteps} ${convertedSteps === 1 ? "temperatuur" : "temperaturen"} omgerekend naar °C.`}
      </p>

      </EditorBlock>

      <EditorBlock id="voeding" title="Voedingswaarden" open={isOpen("voeding")} onToggle={toggleBlock}>
      <EstimateSummary recipe={recipe} ingredients={ingredients} portions={portionsValue} calculating={calculate || hadCalculation} />
      <details className="book-wide recipe-calculate" open={calculate || hadCalculation} onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open) setCalculate(true); }}>
        <summary>Nauwkeuriger berekenen (ingrediënten koppelen)</summary>
        <p className="recipe-help">Optioneel. Koppel je ingrediënten en bewaar je, dan vervangt die berekening de AI-schatting.</p>
        <NutritionPanel ingredients={ingredients} result={macroResult} portions={portionsValue} nutrition={nutrition} />
      </details>

      <fieldset className="book-wide recipe-macro-fields">
        <legend>Eigen macro's per portie <span className="recipe-muted">(optioneel; een ingevuld veld vervangt de AI-schatting of de berekening)</span></legend>
        {MACRO_FIELDS.map((field) => (
          <label key={field.key}>
            {field.label} ({field.unit})
            <input
              inputMode="decimal"
              value={form.macros[field.key]}
              maxLength={7}
              onChange={(event) => { setForm((current) => ({ ...current, macros: { ...current.macros, [field.key]: event.target.value } })); setError(null); }}
            />
          </label>
        ))}
      </fieldset>

      </EditorBlock>

      <EditorBlock id="extra" title="Tags en notities" open={isOpen("extra")} onToggle={toggleBlock}>
      <fieldset className="book-wide recipe-tag-editor" aria-describedby="recipe-tags-help">
        <legend>Tags</legend>
        {ownTagNames.length + activeAutoTags.length > 0 ? (
          <ul className="recipe-tag-list">
            {ownTagNames.map((naam) => (
              <li key={naam}>
                {tagLabel(naam)}
                <button type="button" aria-label={`Tag ${naam} weghalen`} onClick={() => setForm((current) => ({ ...current, tags: current.tags.filter((tag) => tag !== naam) }))}>×</button>
              </li>
            ))}
            {activeAutoTags.map((tag) => (
              <li key={tag.naam} className="is-auto">
                {tagLabel(tag.naam)}<span className="recipe-tag-auto">auto</span>
                <button type="button" aria-label={`Automatische tag ${tag.naam} weghalen`} onClick={() => setRemovedAuto((current) => [...new Set([...current, tag.naam])])}>×</button>
              </li>
            ))}
          </ul>
        ) : <p className="recipe-muted">Nog geen tags.</p>}
        <div className="recipe-tag-add">
          <label className="visually-hidden" htmlFor="recipe-tag-input">Tag toevoegen</label>
          <input
            id="recipe-tag-input"
            value={tagInput}
            list={unchosenSuggestions.length ? "recipe-tag-suggestions" : undefined}
            maxLength={120}
            placeholder="Tag toevoegen, bv. snel"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            onChange={(event) => { setTagInput(event.target.value); setError(null); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                addTags(tagInput);
              }
            }}
          />
          {unchosenSuggestions.length > 0 && (
            <datalist id="recipe-tag-suggestions">
              {unchosenSuggestions.map((naam) => <option key={naam} value={naam} />)}
            </datalist>
          )}
          <button type="button" className="button-ghost" onClick={() => addTags(tagInput)} disabled={!tagInput.trim()}>Toevoegen</button>
        </div>
        <p id="recipe-tags-help" className="recipe-help">"auto" volgt uit de titel, de ingrediënten en de macro's. Haal je er een weg, dan komt die niet terug.</p>
        {review?.suggestedCuisine && !ownTagNames.includes(review.suggestedCuisine.naam) && !liveAutoTags.some((tag) => tag.categorie === "keuken") && (
          <p className="recipe-help">
            AI stelt de keuken "{tagLabel(review.suggestedCuisine.naam)}" voor (geschat · {review.suggestedCuisine.betrouwbaarheid}).{" "}
            <button type="button" className="recipe-link-button" onClick={() => addTags(review.suggestedCuisine!.naam)}>Als tag toevoegen</button>
          </p>
        )}
        {removedShown.length > 0 && (
          <details className="recipe-tag-removed">
            <summary>Weggehaald ({removedShown.length})</summary>
            <ul>
              {removedShown.map((tag) => (
                <li key={tag.naam}>
                  {tagLabel(tag.naam)}{" "}
                  <button type="button" className="recipe-link-button" onClick={() => setRemovedAuto((current) => current.filter((naam) => naam !== tag.naam))}>terugzetten</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </fieldset>

      <label className="book-wide">Notities<textarea value={form.notities} maxLength={4000} rows={3} onChange={set("notities")} placeholder="Wat je de volgende keer anders doet…" /></label>
      </EditorBlock>

      {error && <p ref={errorRef} tabIndex={-1} className="book-error book-wide" role="alert">{error}</p>}
      <div className="book-actions book-wide recipe-editor-actions">
        <button className="button-primary" type="submit" disabled={photoBusy || laterBusy}>{review ? "Goedkeuren" : recipe ? "Opslaan" : "Recept bewaren"}</button>
        {review?.onLater && (
          <button className="button-ghost" type="button" onClick={() => void later()} disabled={photoBusy || laterBusy}>{laterBusy ? "Bewaren…" : "Later beoordelen"}</button>
        )}
        <button className="button-ghost" type="button" onClick={() => void cancel()}>Annuleren</button>
        {review?.onReject && (
          <button
            className="button-ghost is-danger"
            type="button"
            onClick={async () => {
              if (await ask({ title: "Niet bewaren?", message: "Dit geïmporteerde recept wordt weggegooid.", confirm: "Niet bewaren", cancel: "Verder controleren", destructive: true })) {
                finished.current = true;
                review.onReject?.();
              }
            }}
          >
            Niet bewaren
          </button>
        )}
        {onDelete && recipe && (
          <button
            className="button-ghost is-danger"
            type="button"
            onClick={async () => {
              // BR-REC-08
              if (await ask({ title: "Recept verwijderen?", message: `"${recipe.titel.waarde}" verdwijnt uit je recepten, met de foto.`, confirm: "Verwijderen", cancel: "Bewaren", destructive: true })) onDelete();
            }}
          >
            Verwijderen
          </button>
        )}
      </div>
      {confirmDialog}
    </form>
  );
}
