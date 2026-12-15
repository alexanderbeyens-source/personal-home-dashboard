import { formatScore } from "../books/books";
import type { Recipe, Veld } from "../types";
import { HERKOMST_UITLEG, herkomstLabel, needsLabel } from "./recipes";

/**
 * Small label next to a value that was converted or estimated, with the literal original
 * ("240 ml · omgerekend (1 cup)"). Literal and own values get no label: that keeps the screen
 * calm, and the legend below a recipe explains the labels.
 */
export function HerkomstLabel({ value, showOriginal = true }: { value: Pick<Veld<unknown>, "herkomst" | "betrouwbaarheid" | "origineel"> | null | undefined; showOriginal?: boolean }) {
  if (!value || !needsLabel(value)) return null;
  const tone = value.herkomst === "geschat" ? "is-estimated" : "is-converted";
  return (
    <span className={`recipe-origin ${tone}`} title={HERKOMST_UITLEG[value.herkomst]}>
      {herkomstLabel(value)}
      {showOriginal && value.origineel && <span className="recipe-origin-original"> ({value.origineel})</span>}
    </span>
  );
}

export function HerkomstLegend() {
  return (
    <details className="recipe-legend">
      <summary>Wat betekenen de labels?</summary>
      <dl>
        <div><dt><span className="recipe-origin is-converted">omgerekend</span></dt><dd>{HERKOMST_UITLEG.omgerekend}</dd></div>
        <div><dt><span className="recipe-origin is-converted">vertaald</span></dt><dd>{HERKOMST_UITLEG.vertaald}</dd></div>
        <div><dt><span className="recipe-origin is-estimated">geschat · hoog/midden/laag</span></dt><dd>{HERKOMST_UITLEG.geschat} De betrouwbaarheid zegt hoe zeker de schatting is.</dd></div>
        <div><dt>zonder label</dt><dd>Letterlijk uit de bron of door jou ingevuld.</dd></div>
      </dl>
    </details>
  );
}

export function photoUrl(recipe: Pick<Recipe, "id" | "foto">) {
  return recipe.foto ? `/api/recepten/foto/${recipe.id}?v=${encodeURIComponent(recipe.foto.pad.slice(-24))}` : null;
}

export function RecipePhoto({ recipe, preview, size = "card" }: { recipe: Pick<Recipe, "id" | "foto" | "titel">; preview?: string | null; size?: "card" | "hero" | "thumb" }) {
  const src = preview !== undefined ? preview : photoUrl(recipe);
  if (!src) {
    return (
      <div className={`recipe-photo is-${size} is-empty`} aria-hidden="true">
        <span>{recipe.titel.waarde.trim().charAt(0).toUpperCase()}</span>
      </div>
    );
  }
  return <img className={`recipe-photo is-${size}`} src={src} alt="" loading={size === "hero" ? "eager" : "lazy"} decoding="async" />;
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return null;
  return <span className="recipe-score" aria-label={`Score ${formatScore(score)} op 10`}>{formatScore(score)}</span>;
}
