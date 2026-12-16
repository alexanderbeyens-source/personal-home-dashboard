import { useState } from "react";
import { formatScore } from "../books/books";
import { Icon } from "../components/Icon";
import type { Recipe, Veld } from "../types";
import { HERKOMST_UITLEG, herkomstLabel, needsLabel } from "./recipes";

type Origin = Pick<Veld<unknown>, "herkomst" | "betrouwbaarheid" | "origineel">;

const RELIABILITY_DOTS = { laag: 1, midden: 2, hoog: 3 } as const;

/**
 * A small label next to values that were converted, translated or estimated (UX report UC05):
 * one label for a line ("omgerekend · vertaald"), an estimate with 1–3 dots for how sure it is,
 * and the literal original. A tap shows what the label means. Literal and own values get no
 * label: that keeps the screen calm.
 */
export function HerkomstLabels({ values, showOriginal = true, plain = false }: { values: (Origin | null | undefined)[]; showOriginal?: boolean; /** Inside a <label>: no button, it would take the field's label. */ plain?: boolean }) {
  const [open, setOpen] = useState(false);
  const shown: Origin[] = [];
  for (const value of values) if (value && needsLabel(value) && !shown.some((entry) => entry.herkomst === value.herkomst)) shown.push(value);
  if (!shown.length) return null;
  const originals = showOriginal ? [...new Set(values.filter((value): value is Origin => Boolean(value && needsLabel(value) && value.origineel)).map((value) => value.origineel!))] : [];
  const estimate = shown.find((value) => value.herkomst === "geschat");
  const dots = estimate?.betrouwbaarheid ? RELIABILITY_DOTS[estimate.betrouwbaarheid] : 0;
  const tone = estimate && shown.length === 1 ? "is-estimated" : "is-converted";
  const text = shown.map((value) => herkomstLabel({ herkomst: value.herkomst })).join(" · ");
  return (
    <span className="recipe-origin-wrap">
      {plain ? (
        <span className={`recipe-origin ${tone}`} title={shown.map((value) => HERKOMST_UITLEG[value.herkomst]).join(" ")}>
          {text}{estimate?.betrouwbaarheid ? ` · ${estimate.betrouwbaarheid}` : ""}
        </span>
      ) : (
        <button type="button" className={`recipe-origin ${tone}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {text}
          {dots > 0 && (
            <span className="recipe-origin-dots" aria-label={`betrouwbaarheid ${estimate!.betrouwbaarheid}`}>
              <span aria-hidden="true">{"●".repeat(dots)}{"○".repeat(3 - dots)}</span>
            </span>
          )}
        </button>
      )}
      {originals.length > 0 && <span className="recipe-origin-original"> ({originals.join(" · ")})</span>}
      {open && (
        <span className="recipe-origin-pop" role="note">
          {shown.map((value) => HERKOMST_UITLEG[value.herkomst]).join(" ")}
          {estimate?.betrouwbaarheid && ` Betrouwbaarheid: ${estimate.betrouwbaarheid}.`}
        </span>
      )}
    </span>
  );
}

export function HerkomstLabel({ value, showOriginal = true, plain = false }: { value: Origin | null | undefined; showOriginal?: boolean; plain?: boolean }) {
  return <HerkomstLabels values={[value]} showOriginal={showOriginal} plain={plain} />;
}

export function HerkomstLegend() {
  return (
    <details className="recipe-legend">
      <summary>Wat betekenen de labels?</summary>
      <dl>
        <div><dt><span className="recipe-origin is-converted">omgerekend</span></dt><dd>{HERKOMST_UITLEG.omgerekend}</dd></div>
        <div><dt><span className="recipe-origin is-converted">vertaald</span></dt><dd>{HERKOMST_UITLEG.vertaald}</dd></div>
        <div><dt><span className="recipe-origin is-estimated">geschat <span aria-hidden="true">●●○</span></span></dt><dd>{HERKOMST_UITLEG.geschat} De bolletjes zeggen hoe zeker de schatting is: ●○○ laag, ●●○ midden, ●●● hoog.</dd></div>
        <div><dt>zonder label</dt><dd>Letterlijk uit de bron, of door jou ingevuld: wat je zelf invult, krijgt geen label.</dd></div>
      </dl>
      <p className="recipe-help">Tik op een label voor uitleg.</p>
    </details>
  );
}

export function photoUrl(recipe: Pick<Recipe, "id" | "foto">) {
  return recipe.foto ? `/api/recepten/foto/${recipe.id}?v=${encodeURIComponent(recipe.foto.pad.slice(-24))}` : null;
}

export function RecipePhoto({ recipe, preview, size = "card" }: { recipe: Pick<Recipe, "id" | "foto" | "titel">; preview?: string | null; size?: "card" | "hero" | "thumb" }) {
  const src = preview !== undefined ? preview : photoUrl(recipe);
  // Without a photo the detail shows no placeholder at all (UX report UC04).
  if (!src && size === "hero") return null;
  if (!src) {
    return (
      <div className={`recipe-photo is-${size} is-empty`} aria-hidden="true">
        <Icon name="pot" size={size === "card" ? 28 : 22} />
      </div>
    );
  }
  return <img className={`recipe-photo is-${size}`} src={src} alt="" loading={size === "hero" ? "eager" : "lazy"} decoding="async" />;
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return null;
  return <span className="recipe-score" aria-label={`Score ${formatScore(score)} op 10`}>{formatScore(score)}</span>;
}
