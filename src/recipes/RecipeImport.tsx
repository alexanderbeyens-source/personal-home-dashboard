import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { Recipe, RecipeImportDraft } from "../types";
import { reviewFromAi, reviewFromImport, sameSource, type ReviewInput } from "./importText";
import { HerkomstLegend } from "./parts";
import { compressPhoto, compressScreenshot } from "./photo";
import { AiError, aiAvailability, aiImport, setAiLimit, useAiStatus } from "./useAi";
import { RecipeEditor, type PhotoChoice, type ReviewOptions } from "./RecipeEditor";
import type { NutritionState } from "./useNutrition";
import { newId } from "./recipes";
import { fetchSourcePhoto, importLink } from "./useConcepts";

/**
 * Step 1 of an import: paste a link and/or the text of a recipe. A link to a page with recipe
 * data goes straight to the review; for Instagram, TikTok without caption and pages without
 * recipe data the app explains what to paste (the link is kept as the source).
 */
export type ImportMode = "link" | "tekst" | "screenshots";

const MODES: { key: ImportMode; label: string }[] = [
  { key: "link", label: "Link" },
  { key: "tekst", label: "Tekst" },
  { key: "screenshots", label: "Screenshots" },
];

/** "januari": the month after `maand` ("2026-12"), when the AI credit is back on the 1st. */
export function nextMonthName(maand: string) {
  const [year, month] = maand.split("-").map(Number);
  if (!year || !month) return null;
  const next = new Date(Date.UTC(month === 12 ? year + 1 : year, month % 12, 1));
  return new Intl.DateTimeFormat("nl-BE", { month: "long", timeZone: "UTC" }).format(next);
}

export function RecipeImport({ csrfToken, recipes, onReview: emit, onOpenRecipe, onCancel, onBulk, basis, initialMode = "link" }: {
  csrfToken: string;
  /** Which way to import is open first (the "Recept toevoegen" sheet chooses it). */
  initialMode?: ImportMode;
  recipes: Recipe[];
  onReview: (review: ReviewInput) => void;
  onOpenRecipe: (id: string) => void;
  onCancel: () => void;
  /** Opens the bulk import (phase 6). */
  onBulk?: () => void;
  /**
   * Filling in a concept that only has its link (bulk import): the review keeps the concept's id,
   * source and photo, so approving removes it from the queue and "later" updates it.
   */
  basis?: { conceptId: string; recipe: Recipe; fotoUrl: string | null };
}) {
  const reviewId = () => basis?.recipe.id ?? newId();
  const onReview = (review: ReviewInput) => {
    if (!basis) return emit(review);
    const source = basis.recipe.bron;
    const bron = review.recipe.bron.url ? { ...review.recipe.bron, auteur: review.recipe.bron.auteur ?? source.auteur } : source;
    emit({ ...review, conceptId: basis.conceptId, fotoUrl: review.fotoUrl ?? basis.fotoUrl, recipe: { ...review.recipe, bron } });
  };
  const [url, setUrl] = useState(basis?.recipe.bron.url ?? "");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<RecipeImportDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const textHelp = useId();
  const [shots, setShots] = useState<{ id: string; preview: string; data: string; type: string }[]>([]);
  const [shotsBusy, setShotsBusy] = useState<{ done: number; total: number } | null>(null);
  const [mode, setMode] = useState<ImportMode>(basis ? "tekst" : initialMode);
  const ai = useAiStatus();
  const availability = aiAvailability(ai.data);
  const creditBack = ai.data ? nextMonthName(ai.data.maand) : null;
  // At the limit: screenshots cannot be read, so they are not offered; text and links still work.
  const limitReached = Boolean(ai.data && ai.data.beschikbaar && ai.data.limiet > 0 && ai.data.gebruikt >= ai.data.limiet);

  const link = draft?.bron.url ?? url.trim();
  const existing = link ? recipes.find((recipe) => recipe.id !== basis?.recipe.id && sameSource(recipe.bron.url, link)) : undefined;

  async function fetchLink(event?: FormEvent) {
    event?.preventDefault();
    const value = url.trim();
    if (!value) return setError("Plak eerst een link.");
    setBusy(true);
    setError(null);
    setDraft(null);
    try {
      const result = await importLink(value, csrfToken);
      if (result.gestructureerd) {
        onReview(reviewFromImport(result, "", value, reviewId()));
        return;
      }
      setDraft(result);
      if (result.tekst && !text.trim()) setText(result.tekst);
      // Show what to paste and put the cursor where it goes.
      setMode("tekst");
      window.setTimeout(() => textRef.current?.focus(), 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "De link kon niet opgehaald worden.");
    } finally {
      setBusy(false);
    }
  }

  const currentDraft = () => (draft && draft.bron.url && (sameSource(draft.bron.url, url.trim()) || !url.trim()) ? draft : null);

  function process() {
    if (!text.trim()) {
      setError(shots.length ? "Zonder AI kan de app screenshots niet lezen. Kopieer de tekst uit de screenshot (Live Text) en plak ze hier." : "Plak eerst de tekst van het recept.");
      textRef.current?.focus();
      return;
    }
    onReview(reviewFromImport(currentDraft(), text, url, reviewId()));
  }

  async function chooseShots(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (!files.length) return;
    if (shots.length + files.length > 4) {
      setError("Hoogstens 4 screenshots per recept.");
      return;
    }
    setShotsBusy({ done: 0, total: files.length });
    setError(null);
    try {
      const added: typeof shots = [];
      for (const [index, file] of files.entries()) {
        setShotsBusy({ done: index, total: files.length });
        const compressed = await compressScreenshot(file);
        added.push({ id: newId(), preview: compressed.preview, data: compressed.data, type: compressed.type });
      }
      setShots((current) => [...current, ...added]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Een screenshot kon niet gelezen worden.");
    } finally {
      setShotsBusy(null);
    }
  }

  /** One AI call; on any AI problem the manual review opens with what the rules could read (BR-REC-34). */
  async function readWithAi() {
    if (!text.trim() && !shots.length) {
      setError("Plak een tekst of kies een screenshot.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await aiImport({ tekst: text, afbeeldingen: shots.map(({ type, data }) => ({ type, data })) }, csrfToken);
      onReview(reviewFromAi(result.draft, currentDraft(), text, url, reviewId()));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "AI is nu niet beschikbaar.";
      if (caught instanceof AiError && caught.code) {
        const manual = reviewFromImport(currentDraft(), text, url, reviewId());
        onReview({ ...manual, melding: `${message} ${text.trim() ? "Hieronder staat wat de app zelf kon lezen." : "Vul het recept zelf in; de tekst uit een screenshot kopieer je met Live Text."}` });
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
      void ai.refresh();
    }
  }

  const linkLabel = draft?.bron.type === "instagram" ? "de post" : draft?.bron.type === "tiktok" ? "de video" : "de pagina";
  const creditText = creditBack ? ` tot 1 ${creditBack}` : "";

  return (
    <div className="recipe-import" aria-busy={busy}>
      {busy && <div className="recipe-progress" role="status"><span className="loader" /> {mode === "link" ? "Link ophalen…" : "Het recept wordt gelezen… dit kan even duren."}</div>}

      {!basis && (
        <div className="recipe-segmented recipe-import-modes" role="group" aria-label="Hoe wil je importeren?">
          {MODES.map((entry) => (
            <button
              key={entry.key}
              type="button"
              aria-pressed={mode === entry.key}
              className={mode === entry.key ? "is-active" : undefined}
              onClick={() => { setMode(entry.key); setError(null); }}
            >
              {entry.label}
            </button>
          ))}
        </div>
      )}

      {mode === "link" && (
        <form className="recipe-import-step" onSubmit={(event) => void fetchLink(event)}>
          <label>
            Link naar het recept
            <input type="url" inputMode="url" value={url} placeholder="Dagelijkse Kost, een receptensite, TikTok of Instagram" maxLength={2000} onChange={(event) => { setUrl(event.target.value); setError(null); }} />
          </label>
          <button className="button-primary" type="submit" disabled={busy}>{busy ? "Ophalen…" : "Ophalen"}</button>
        </form>
      )}

      {existing && (
        <p className="notice-list recipe-import-notice" role="status">
          <span><strong>Dit recept staat al in je recepten:</strong> {existing.titel.waarde}.</span>{" "}
          <button type="button" className="button-ghost" onClick={() => onOpenRecipe(existing.id)}>Open het</button>
        </p>
      )}
      {draft?.melding && (
        <div className="notice-list recipe-import-notice" role="status">
          <p>{draft.melding}</p>
          <div className="book-actions">
            {draft.bron.url && <a className="button-ghost" href={draft.bron.url} target="_blank" rel="noreferrer">Open {linkLabel}</a>}
            {mode !== "tekst" && <button type="button" className="button-ghost" onClick={() => { setMode("tekst"); window.setTimeout(() => textRef.current?.focus(), 0); }}>Tekst plakken</button>}
            {mode !== "screenshots" && !limitReached && availability.ok && <button type="button" className="button-ghost" onClick={() => setMode("screenshots")}>Screenshots kiezen</button>}
          </div>
        </div>
      )}

      {mode === "tekst" && (
        <div className="recipe-import-step">
          <label>
            Tekst van het recept
            <textarea
              ref={textRef}
              value={text}
              rows={10}
              onChange={(event) => { setText(event.target.value); setError(null); }}
              placeholder={"Plak hier de caption of de tekst van het recept.\n\nIngrediënten:\n200 g pasta\n2 el olijfolie\n\nBereiding:\n1. Kook de pasta…"}
              aria-describedby={textHelp}
            />
          </label>
          <p id={textHelp} className="recipe-help">
            De app herkent kopjes als "Ingrediënten" en "Bereiding", hoeveelheden en genummerde stappen. Je controleert alles voor het bewaard wordt.
          </p>
        </div>
      )}

      {mode === "screenshots" && (
        <div className="recipe-import-step">
          {limitReached ? (
            <p className="notice-list recipe-import-notice" role="status">
              Je AI-tegoed is op{creditText}. Screenshots lezen kan alleen met AI. Handmatig werkt gewoon: open de screenshot in Foto's, houd de tekst ingedrukt, kies "Kopieer" en plak ze bij{" "}
              <button type="button" className="recipe-link-button" onClick={() => setMode("tekst")}>Tekst</button>.
            </p>
          ) : (
            <>
              <div className="recipe-shots-head">
                <span>Screenshots <span className="recipe-muted">(hoogstens 4)</span></span>
                <label className={`button-ghost recipe-file${shots.length >= 4 || !availability.ok ? " is-disabled" : ""}`}>
                  {shotsBusy ? `Beeld ${shotsBusy.done + 1} van ${shotsBusy.total} verkleinen…` : "Screenshots kiezen"}
                  <input type="file" accept="image/*" multiple onChange={(event) => void chooseShots(event)} disabled={Boolean(shotsBusy) || shots.length >= 4 || !availability.ok} />
                </label>
              </div>
              {shots.length > 0 && (
                <ul className="recipe-shots" aria-label="Gekozen screenshots">
                  {shots.map((shot, index) => (
                    <li key={shot.id}>
                      <img src={shot.preview} alt={`Screenshot ${index + 1}`} />
                      <button type="button" aria-label={`Screenshot ${index + 1} weghalen`} onClick={() => setShots((current) => current.filter((entry) => entry.id !== shot.id))}>×</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="recipe-help">
                {availability.ok
                  ? "De AI leest de screenshots. Je controleert alles voor het bewaard wordt."
                  : `${availability.reden ?? (ai.error ? "AI is nu niet beschikbaar." : "AI-status laden…")} Zonder AI: open de screenshot in Foto's, houd de tekst ingedrukt, kies "Kopieer" en plak ze bij Tekst.`}
              </p>
            </>
          )}
        </div>
      )}

      <div className="book-actions">
        {mode !== "link" && availability.ok && (mode === "tekst" || shots.length > 0) && (
          <button className="button-primary" type="button" onClick={() => void readWithAi()} disabled={busy || Boolean(shotsBusy)}>{busy ? "AI leest…" : "Lezen met AI"}</button>
        )}
        {mode === "tekst" && (
          <button className={availability.ok ? "button-ghost" : "button-primary"} type="button" onClick={process} disabled={busy}>{availability.ok ? "Verwerken zonder AI" : "Verwerken"}</button>
        )}
        <button className="button-ghost" type="button" onClick={onCancel}>Annuleren</button>
      </div>

      {ai.data?.beschikbaar && ai.data.limiet > 0 && (
        <p className="recipe-help">
          {limitReached ? `Je AI-tegoed is op${creditText}. Handmatig werkt gewoon.` : `AI deze maand: ${ai.data.gebruikt} van ${ai.data.limiet}.`}
        </p>
      )}

      {error && <p className="book-error" role="alert">{error}</p>}

      {onBulk && (
        <p className="recipe-help recipe-bulk-link">
          Veel recepten tegelijk? <button type="button" className="recipe-link-button" onClick={onBulk}>Importeer je opgeslagen video's</button>
        </p>
      )}
    </div>
  );
}

/** The monthly limit and this month's use; free Gemini input may be used by Google (BR-REC-33). */
export function AiSettings({ status, csrfToken, canSetLimit, onChanged }: { status: NonNullable<ReturnType<typeof useAiStatus>["data"]>; csrfToken: string; canSetLimit: boolean; onChanged: () => void }) {
  const [value, setValue] = useState(String(status.limiet));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const id = useId();
  useEffect(() => setValue(String(status.limiet)), [status.limiet]);

  async function save(event: FormEvent) {
    event.preventDefault();
    const limiet = Number(value.trim());
    if (!Number.isInteger(limiet) || limiet < 0 || limiet > 1000) return setMessage("Geef een geheel getal tussen 0 en 1000.");
    setBusy(true);
    setMessage(null);
    try {
      await setAiLimit(limiet, csrfToken);
      setMessage("Bewaard.");
      onChanged();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Bewaren is mislukt.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="recipe-ai-settings">
      <summary>AI deze maand: {status.gebruikt} van {status.limiet}{status.beschikbaar ? "" : " · niet ingesteld"}</summary>
      {canSetLimit && (
        <form className="recipe-ai-limit" onSubmit={(event) => void save(event)}>
          <label htmlFor={id}>Maandlimiet (0 = AI uit)</label>
          <input id={id} inputMode="numeric" value={value} maxLength={4} onChange={(event) => setValue(event.target.value)} />
          <button className="button-ghost" type="submit" disabled={busy}>{busy ? "Bewaren…" : "Bewaren"}</button>
        </form>
      )}
      {message && <p className="recipe-help" role="status">{message}</p>}
      <p className="recipe-help">
        Model: {status.model}. De gratis versie van Gemini kost niets, maar Google mag wat je stuurt gebruiken om zijn diensten te verbeteren: stuur geen persoonlijke gegevens. Is de limiet bereikt, dan werkt alles verder zonder AI.
        {status.mislukt > 0 && ` ${status.mislukt} mislukte ${status.mislukt === 1 ? "poging telde" : "pogingen telden"} niet mee.`}
      </p>
    </details>
  );
}

/** A short line on where the values come from, so the review shows the origin at a glance. */
function originSummary(recipe: Recipe) {
  const all = [recipe.titel, recipe.porties, recipe.tijden.voorbereiding, recipe.tijden.totaal, ...recipe.ingredienten.flatMap((ingredient) => [ingredient.naam, ingredient.hoeveelheid]), ...recipe.stappen.map((step) => step.tekst)].filter(Boolean);
  const converted = recipe.ingredienten.filter((ingredient) => ingredient.hoeveelheid?.herkomst === "omgerekend").length + recipe.stappen.filter((step) => step.tekst.herkomst === "omgerekend").length;
  const fromSource = all.some((value) => value!.herkomst === "bron" || value!.herkomst === "omgerekend" || value!.herkomst === "vertaald");
  const translated = recipe.ingredienten.filter((ingredient) => ingredient.naam.herkomst === "vertaald").length;
  const parts = [
    `${recipe.ingredienten.length} ${recipe.ingredienten.length === 1 ? "ingrediënt" : "ingrediënten"}`,
    `${recipe.stappen.length} ${recipe.stappen.length === 1 ? "stap" : "stappen"}`,
  ];
  return `${fromSource ? "Gelezen uit de bron" : "Niets gelezen uit de bron"}: ${parts.join(", ")}${converted ? `; ${converted} ${converted === 1 ? "waarde" : "waarden"} omgerekend naar metrisch` : ""}${translated ? `; ${translated} ${translated === 1 ? "ingrediënt" : "ingrediënten"} vertaald naar het Nederlands` : ""}.`;
}

type SourcePhotoState = { state: "geen" } | { state: "laden" } | { state: "klaar"; photo: PhotoChoice } | { state: "fout"; error: string };

/**
 * Step 2: the review. The recipe opens in the editor with every value and its origin; it is
 * only saved on "Goedkeuren". The source photo is fetched and compressed in the meantime.
 */
export function RecipeReview({ review, csrfToken, nutrition, tagSuggestions, onApprove, onLater, onAutoSave, onReject, onCancel }: {
  review: ReviewInput;
  tagSuggestions?: string[];
  csrfToken: string;
  nutrition: NutritionState;
  onApprove: (recipe: Recipe, photo: PhotoChoice | undefined) => void;
  onLater?: ReviewOptions["onLater"];
  onAutoSave?: ReviewOptions["onAutoSave"];
  onReject?: () => void;
  onCancel: () => void;
}) {
  const [sourcePhoto, setSourcePhoto] = useState<SourcePhotoState>(review.fotoUrl ? { state: "laden" } : { state: "geen" });

  useEffect(() => {
    if (!review.fotoUrl) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const blob = await fetchSourcePhoto(review.fotoUrl!, csrfToken);
        const compressed = await compressPhoto(blob);
        if (!cancelled) setSourcePhoto({ state: "klaar", photo: { data: compressed.data, preview: compressed.preview, herkomst: "bron" } });
      } catch (caught) {
        if (!cancelled) setSourcePhoto({ state: "fout", error: caught instanceof Error ? caught.message : "De foto van de bron kon niet geladen worden." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [review.fotoUrl, csrfToken]);

  const initialPhoto = sourcePhoto.state === "klaar" ? sourcePhoto.photo : null;

  return (
    <div className="recipe-review">
      <div className="notice-list recipe-import-notice" role="status">
        <p><strong>Controleer het recept.</strong> {originSummary(review.recipe)} Er wordt pas iets bewaard als je op "Goedkeuren" tikt.</p>
        {review.melding && <p>{review.melding}</p>}
        {sourcePhoto.state === "laden" && <p>Foto van de bron laden…</p>}
        {sourcePhoto.state === "fout" && <p>{sourcePhoto.error} Je kunt zelf een foto kiezen.</p>}
      </div>
      {review.tekst && (
        <details className="recipe-original">
          <summary>Originele tekst</summary>
          <pre>{review.tekst}</pre>
        </details>
      )}
      <RecipeEditor
        recipe={review.recipe}
        onSave={onApprove}
        onCancel={onCancel}
        review={{ initialPhoto, onLater, onAutoSave, onReject, suggestedCuisine: review.suggestie ?? null }}
        nutrition={nutrition}
        tagSuggestions={tagSuggestions}
      />
      <HerkomstLegend />
    </div>
  );
}
