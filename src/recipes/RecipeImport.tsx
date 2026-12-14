import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Recipe, RecipeImportDraft } from "../types";
import { reviewFromImport, sameSource, type ReviewInput } from "./importText";
import { HerkomstLegend } from "./parts";
import { compressPhoto } from "./photo";
import { RecipeEditor, type PhotoChoice, type ReviewOptions } from "./RecipeEditor";
import type { NutritionState } from "./useNutrition";
import { newId } from "./recipes";
import { fetchSourcePhoto, importLink } from "./useConcepts";

/**
 * Step 1 of an import: paste a link and/or the text of a recipe. A link to a page with recipe
 * data goes straight to the review; for Instagram, TikTok without caption and pages without
 * recipe data the app explains what to paste (the link is kept as the source).
 */
export function RecipeImport({ csrfToken, recipes, onReview, onOpenRecipe, onCancel }: {
  csrfToken: string;
  recipes: Recipe[];
  onReview: (review: ReviewInput) => void;
  onOpenRecipe: (id: string) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<RecipeImportDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const textHelp = useId();

  const link = draft?.bron.url ?? url.trim();
  const existing = link ? recipes.find((recipe) => sameSource(recipe.bron.url, link)) : undefined;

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
        onReview(reviewFromImport(result, "", value, newId()));
        return;
      }
      setDraft(result);
      if (result.tekst && !text.trim()) setText(result.tekst);
      // Show what to paste and put the cursor where it goes.
      window.setTimeout(() => textRef.current?.focus(), 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "De link kon niet opgehaald worden.");
    } finally {
      setBusy(false);
    }
  }

  function process() {
    if (!text.trim()) {
      setError("Plak eerst de tekst van het recept.");
      textRef.current?.focus();
      return;
    }
    const currentDraft = draft && draft.bron.url && (sameSource(draft.bron.url, url.trim()) || !url.trim()) ? draft : null;
    onReview(reviewFromImport(currentDraft, text, url, newId()));
  }

  return (
    <div className="recipe-import">
      <form className="recipe-import-step" onSubmit={(event) => void fetchLink(event)}>
        <label>
          Link naar het recept
          <input type="url" inputMode="url" value={url} placeholder="Dagelijkse Kost, een receptensite, TikTok of Instagram" maxLength={2000} onChange={(event) => { setUrl(event.target.value); setError(null); }} />
        </label>
        <button className="button-primary" type="submit" disabled={busy}>{busy ? "Ophalen…" : "Ophalen"}</button>
      </form>

      {existing && (
        <p className="notice-list recipe-import-notice" role="status">
          <span><strong>Dit recept staat al in je recepten:</strong> {existing.titel.waarde}.</span>{" "}
          <button type="button" className="button-ghost" onClick={() => onOpenRecipe(existing.id)}>Open het</button>
        </p>
      )}
      {draft?.melding && <p className="notice-list recipe-import-notice" role="status">{draft.melding}</p>}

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
          {" "}Een screenshot? Open hem in Foto's, houd de tekst ingedrukt, kies "Kopieer" en plak hier. Screenshots automatisch lezen komt in een volgende fase.
        </p>
        <div className="book-actions">
          <button className="button-primary" type="button" onClick={process}>Verwerken</button>
          <button className="button-ghost" type="button" onClick={onCancel}>Annuleren</button>
        </div>
      </div>

      {error && <p className="book-error" role="alert">{error}</p>}
    </div>
  );
}

/** A short line on where the values come from, so the review shows the origin at a glance. */
function originSummary(recipe: Recipe) {
  const all = [recipe.titel, recipe.porties, recipe.tijden.voorbereiding, recipe.tijden.totaal, ...recipe.ingredienten.flatMap((ingredient) => [ingredient.naam, ingredient.hoeveelheid]), ...recipe.stappen.map((step) => step.tekst)].filter(Boolean);
  const converted = recipe.ingredienten.filter((ingredient) => ingredient.hoeveelheid?.herkomst === "omgerekend").length + recipe.stappen.filter((step) => step.tekst.herkomst === "omgerekend").length;
  const fromSource = all.some((value) => value!.herkomst === "bron" || value!.herkomst === "omgerekend");
  const parts = [
    `${recipe.ingredienten.length} ${recipe.ingredienten.length === 1 ? "ingrediënt" : "ingrediënten"}`,
    `${recipe.stappen.length} ${recipe.stappen.length === 1 ? "stap" : "stappen"}`,
  ];
  return `${fromSource ? "Gelezen uit de bron" : "Niets gelezen uit de bron"}: ${parts.join(", ")}${converted ? `; ${converted} ${converted === 1 ? "waarde" : "waarden"} omgerekend naar metrisch` : ""}.`;
}

type SourcePhotoState = { state: "geen" } | { state: "laden" } | { state: "klaar"; photo: PhotoChoice } | { state: "fout"; error: string };

/**
 * Step 2: the review. The recipe opens in the editor with every value and its origin; it is
 * only saved on "Goedkeuren". The source photo is fetched and compressed in the meantime.
 */
export function RecipeReview({ review, csrfToken, nutrition, onApprove, onLater, onReject, onCancel }: {
  review: ReviewInput;
  csrfToken: string;
  nutrition: NutritionState;
  onApprove: (recipe: Recipe, photo: PhotoChoice | undefined) => void;
  onLater?: ReviewOptions["onLater"];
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
        review={{ initialPhoto, onLater, onReject }}
        nutrition={nutrition}
      />
      <HerkomstLegend />
    </div>
  );
}
