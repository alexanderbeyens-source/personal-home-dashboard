import { useState } from "react";
import { Icon } from "../components/Icon";
import type { LibraryEntry, MacroKey, Recipe, RecipeIngredient, RecipeTag } from "../types";
import { HerkomstLabel, HerkomstLegend, RecipePhoto, ScoreBadge } from "./parts";
import { MadeToday } from "./MadeToday";
import { formatMinutes, sourceLabel, statusLabel } from "./recipes";
import { tagLabel } from "./tags";
import { basePortions, formatNumber, formatQuantity, macroTotals, nextPortions, scaleFactor, scaledName } from "./scale";
import type { PhotoStatus } from "./useRecipes";
import { incompleteNotes, missingMacros } from "./nutrition";

const MACROS: { key: MacroKey; label: string; unit: string }[] = [
  { key: "kcal", label: "Energie", unit: "kcal" },
  { key: "eiwit", label: "Eiwit", unit: "g" },
  { key: "koolhydraten", label: "Koolhydraten", unit: "g" },
  { key: "vet", label: "Vet", unit: "g" },
];

/** Ingredients grouped under their heading ("Voor de saus"), in recipe order. */
export function groupIngredients(ingredients: RecipeIngredient[]) {
  const groups: { groep: string | null; items: RecipeIngredient[] }[] = [];
  for (const ingredient of ingredients) {
    const last = groups[groups.length - 1];
    if (last && last.groep === ingredient.groep) last.items.push(ingredient);
    else groups.push({ groep: ingredient.groep, items: [ingredient] });
  }
  return groups;
}

export function PortionStepper({ portions, onChange, base }: { portions: number; onChange: (value: number) => void; base: number | null }) {
  if (base === null) return <p className="recipe-help">Vul het aantal porties in bij Bewerken om te kunnen schalen.</p>;
  return (
    <div className="recipe-portions" role="group" aria-label="Aantal porties">
      <button type="button" className="icon-button" aria-label="Minder porties" disabled={portions <= 0.5} onClick={() => onChange(nextPortions(portions, -1))}>−</button>
      <output aria-live="polite"><strong>{formatNumber(portions)}</strong> {portions === 1 ? "portie" : "porties"}</output>
      <button type="button" className="icon-button" aria-label="Meer porties" disabled={portions >= 100} onClick={() => onChange(nextPortions(portions, 1))}>+</button>
      {portions !== base && <button type="button" className="button-ghost recipe-reset" onClick={() => onChange(base)}>Terug naar {formatNumber(base)}</button>}
    </div>
  );
}

export function RecipeDetail({ recipe, tags, today, library, unsaved, photoPreview, photoStatus, onEdit, onCook, onPlan, onShop, onHealthier, onToggleFavorite, onBack, onRetryPhoto, onMade }: {
  recipe: Recipe;
  today: string;
  onMade: (score: number | null) => void;
  /** Own and automatic tags, as the list shows them. */
  tags: RecipeTag[];
  /** The ingredient library, to name the sources of the calculated macros. */
  library?: Map<string, LibraryEntry>;
  unsaved: boolean;
  photoPreview: string | null | undefined;
  photoStatus: PhotoStatus | undefined;
  onEdit: () => void;
  onCook: (portions: number) => void;
  /** "Plan in" in the week planning (v2), with the portions shown. */
  onPlan?: (portions: number) => void;
  /** "Op boodschappenlijst" (v2, fase 1b), with the portions shown. */
  onShop?: (portions: number) => void;
  /** "Gezonder maken" (v2, fase 2): one quiet link under the macros. */
  onHealthier?: () => void;
  onToggleFavorite: () => void;
  onBack: () => void;
  onRetryPhoto: () => void;
}) {
  const base = basePortions(recipe);
  const [portions, setPortions] = useState(base ?? 1);
  const factor = scaleFactor(recipe, portions);
  const totals = macroTotals(recipe, portions);
  const perPortion = recipe.macros.perPortie;
  const per100g = recipe.macros.per100g;
  const calculated = per100g !== null || recipe.macros.dekking !== null;
  // One label for the whole table when every value has the same origin (the usual case for a calculation).
  const labels = new Set(MACROS.map((macro) => perPortion?.[macro.key]).filter(Boolean).map((value) => `${value!.herkomst}|${value!.betrouwbaarheid ?? ""}`));
  const sharedOrigin = labels.size === 1 ? MACROS.map((macro) => perPortion?.[macro.key]).find(Boolean) ?? null : null;
  // Name every source the linked ingredients use (NEVO asks for this attribution).
  const sources = [...new Set(recipe.ingredienten.flatMap((ingredient) => {
    const entry = ingredient.gramEquivalent && ingredient.ingredientKey ? library?.get(ingredient.ingredientKey) : undefined;
    if (!entry) return [];
    return [entry.bron.type === "nevo" ? `NEVO-online${entry.bron.versie ? ` ${entry.bron.versie}` : ""}, RIVM` : entry.bron.type === "off" ? "Open Food Facts" : "eigen waarden"];
  }))];
  // BR-REC-61: a calculated total that misses an ingredient's value says which one; an own value per portion is complete.
  const missing = library && calculated ? missingMacros(recipe.ingredienten, library) : null;
  if (missing) for (const macro of MACROS) if (perPortion?.[macro.key]?.herkomst === "handmatig") missing[macro.key] = [];
  const incomplete = missing ? incompleteNotes(missing, MACROS.filter((macro) => perPortion && !perPortion[macro.key]).map((macro) => macro.key)) : [];
  const time = recipe.tijden.totaal ?? recipe.tijden.voorbereiding;
  const status = statusLabel(recipe, today);

  return (
    <article className="recipe-detail" aria-labelledby="recipe-title">
      <div className="recipe-detail-top">
        <button type="button" className="button-ghost recipe-back" onClick={onBack}><span aria-hidden="true">←</span> Alle recepten</button>
      </div>
      <div className="recipe-hero">
        <RecipePhoto recipe={recipe} preview={photoPreview} size="hero" />
        <div className="recipe-hero-text">
          <div className="recipe-title-row">
            <h2 id="recipe-title">{recipe.titel.waarde} <HerkomstLabel value={recipe.titel} showOriginal={false} /></h2>
            <ScoreBadge score={recipe.score} />
          </div>
          {(status || recipe.gemaakt.aantal > 0) && (
            <p className="recipe-status-line">
              {status && <span className={recipe.gegeten ? undefined : "recipe-status-badge"}>{status}</span>}
              {recipe.gemaakt.aantal > 0 && <span>{recipe.gemaakt.aantal === 1 ? "1 keer gemaakt" : `${recipe.gemaakt.aantal} keer gemaakt`}</span>}
            </p>
          )}
          <p className="recipe-meta">
            {time && <span><Icon name="clock" size={15} /> {formatMinutes(time.waarde)} <HerkomstLabel value={time} showOriginal={false} /></span>}
            {recipe.bron.url
              ? <a href={recipe.bron.url} target="_blank" rel="noopener noreferrer">{sourceLabel(recipe)} ↗</a>
              : <span>{sourceLabel(recipe)}</span>}
            {recipe.bron.auteur && <span>{recipe.bron.auteur}</span>}
          </p>
          {tags.length > 0 && (
            <ul className="recipe-tags" aria-label="Tags">
              {tags.map((tag) => <li key={tag.naam}>{tagLabel(tag.naam)}</li>)}
            </ul>
          )}
          {unsaved && <p className="book-unsaved">niet opgeslagen</p>}
          {photoStatus?.state === "bezig" && <p className="recipe-help" role="status">Foto bewaren…</p>}
          {photoStatus?.state === "fout" && (
            <p className="book-error" role="alert">Foto niet bewaard: {photoStatus.error} <button type="button" className="button-ghost" onClick={onRetryPhoto}>Opnieuw proberen</button></p>
          )}
          <div className="book-actions recipe-detail-actions">
            <button type="button" className="button-primary" onClick={() => onCook(portions)}><Icon name="flame" size={17} /> Kookmodus</button>
            {onPlan && <button type="button" className="button-ghost" onClick={() => onPlan(portions)}><Icon name="calendar" size={16} /> Plan in</button>}
            {onShop && <button type="button" className="button-ghost" onClick={() => onShop(portions)}><Icon name="check" size={16} /> Op boodschappenlijst</button>}
            <button type="button" className={`button-ghost recipe-fav${recipe.favoriet ? " is-active" : ""}`} aria-pressed={recipe.favoriet} onClick={onToggleFavorite}>
              <Icon name="star" size={16} /> {recipe.favoriet ? "Favoriet" : "Maak favoriet"}
            </button>
            <button type="button" className="button-ghost" onClick={onEdit}>Bewerken</button>
          </div>
          <MadeToday recipe={recipe} today={today} onMade={onMade} showDone={false} />
        </div>
      </div>

      <div className="recipe-columns">
        <section className="recipe-block" aria-labelledby="recipe-ingredients-title">
          <div className="recipe-block-head">
            <h3 id="recipe-ingredients-title">Ingrediënten</h3>
            <PortionStepper portions={portions} onChange={setPortions} base={base} />
          </div>
          {recipe.ingredienten.length ? groupIngredients(recipe.ingredienten).map((group, index) => (
            <div key={`${group.groep ?? ""}-${index}`}>
              {group.groep && <h4 className="recipe-group">{group.groep}</h4>}
              <ul className="recipe-ingredients">
                {group.items.map((ingredient) => (
                  <li key={ingredient.id}>
                    <span className="recipe-amount">{formatQuantity(ingredient, factor)}</span>
                    <span>
                      {scaledName(ingredient, factor)}{" "}<HerkomstLabel value={ingredient.naam} />
                      {ingredient.optioneel && <span className="recipe-muted"> (optioneel)</span>}
                      {" "}<HerkomstLabel value={ingredient.hoeveelheid} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )) : <p className="empty-state">Nog geen ingrediënten.</p>}
        </section>

        <section className="recipe-block" aria-labelledby="recipe-steps-title">
          <h3 id="recipe-steps-title">Bereiding</h3>
          {recipe.stappen.length ? (
            <ol className="recipe-steps">
              {recipe.stappen.map((step, index) => (
                <li key={index}>
                  <span>{step.tekst.waarde}</span>
                  {step.tekst.herkomst === "omgerekend" && step.tekst.origineel
                    ? <span className="recipe-step-original"><HerkomstLabel value={step.tekst} showOriginal={false} /> origineel: {step.tekst.origineel}</span>
                    : <HerkomstLabel value={step.tekst} />}
                </li>
              ))}
            </ol>
          ) : <p className="empty-state">Nog geen bereidingsstappen.</p>}
        </section>
      </div>

      <section className="recipe-block" aria-labelledby="recipe-macros-title">
        <h3 id="recipe-macros-title">Macro's</h3>
        {perPortion || per100g ? (
          <>
            <div className="recipe-macros-scroll">
            <table className="recipe-macros">
              <thead>
                <tr>
                  <th scope="col"><span className="visually-hidden">Voedingsstof</span></th>
                  {perPortion && <th scope="col">Per portie</th>}
                  {perPortion && totals && base !== null && <th scope="col">Totaal ({formatNumber(portions)} {portions === 1 ? "portie" : "porties"})</th>}
                  {per100g && <th scope="col">Per 100 g</th>}
                </tr>
              </thead>
              <tbody>
                {MACROS.map((macro) => {
                  const value = perPortion?.[macro.key];
                  const per100 = per100g?.[macro.key];
                  const total = totals?.[macro.key];
                  return (
                    <tr key={macro.key}>
                      <th scope="row">{macro.label}</th>
                      {perPortion && <td>{value ? <>{formatNumber(value.waarde)} {macro.unit}{!sharedOrigin && <> <HerkomstLabel value={value} /></>}</> : <span className="recipe-muted">onbekend</span>}</td>}
                      {perPortion && totals && base !== null && <td>{total !== null && total !== undefined ? `${formatNumber(total)} ${macro.unit}` : <span className="recipe-muted">onbekend</span>}</td>}
                      {per100g && <td>{per100 ? `${formatNumber(per100.waarde)} ${macro.unit}` : <span className="recipe-muted">onbekend</span>}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            {sharedOrigin && (sharedOrigin.herkomst === "geschat" || sharedOrigin.herkomst === "omgerekend") && <p className="recipe-macro-note">Herkomst: <HerkomstLabel value={sharedOrigin} /></p>}
            {incomplete.length > 0 && <p className="recipe-macro-note">{incomplete.join(" ")}</p>}
            {calculated && (
              <p className="recipe-macro-note">
                {recipe.macros.dekking !== null && <>Berekend op {Math.round(recipe.macros.dekking * 100)} % van het gewicht van de ingrediënten{recipe.macros.dekking < 1 ? "; de rest is niet gekoppeld en telt niet mee" : ""}. </>}
                Rauw gewicht: gewichtsverlies bij het koken is niet meegerekend.
                {!perPortion && " Vul de porties in om per portie te zien."}
                {sources.length > 0 && <> Bron: {sources.join(" · ")}.</>}
              </p>
            )}
          </>
        ) : <p className="empty-state">Nog geen macro's. Koppel bij Bewerken de ingrediënten aan een voedingsmiddel, of vul zelf waarden per portie in.</p>}
        {onHealthier && recipe.ingredienten.length > 0 && <p className="recipe-healthier-link"><button type="button" className="recipe-link-button" onClick={onHealthier}>Gezonder maken</button></p>}
      </section>

      {recipe.notities && (
        <section className="recipe-block" aria-labelledby="recipe-notes-title">
          <h3 id="recipe-notes-title">Notities</h3>
          <p className="recipe-notes">{recipe.notities}</p>
        </section>
      )}
      <HerkomstLegend />
    </article>
  );
}
