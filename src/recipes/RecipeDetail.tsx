import { useState, type FormEvent } from "react";
import { Icon } from "../components/Icon";
import { useConfirm } from "../components/ConfirmDialog";
import { formatScore } from "../books/books";
import { Sheet } from "./Sheet";
import type { LibraryEntry, MacroKey, Recipe, RecipeIngredient, RecipeTag } from "../types";
import { HerkomstLabel, HerkomstLabels, HerkomstLegend, RecipePhoto, ScoreBadge } from "./parts";
import { formatMinutes, parseScoreInput, sourceLabel, statusLabel } from "./recipes";
import { categoryOf, tagLabel } from "./tags";
import { basePortions, formatNumber, formatQuantity, macroTotals, nextPortions, scaleFactor, scaledName } from "./scale";
import type { PhotoStatus } from "./useRecipes";
import { incompleteNotes, missingMacros, suspiciousLink } from "./nutrition";
import { estimateStale } from "./estimate";

/** Where an AI estimate comes from, whether it is still up to date, and "Opnieuw schatten" (BR-REC-63). */
function EstimateNote({ recipe, estimate, unsaved }: { recipe: Recipe; estimate?: { busy: boolean; available: boolean; onEstimate: () => void }; unsaved: boolean }) {
  const schatting = recipe.macros.schatting!;
  const stale = estimateStale(recipe);
  return (
    <div className="recipe-estimate-note">
      <p className="recipe-macro-note">
        <strong>≈ AI-schatting</strong> voor het hele recept{recipe.porties ? `, gedeeld door ${formatNumber(recipe.porties.waarde)} ${recipe.porties.waarde === 1 ? "portie" : "porties"}` : ""} · betrouwbaarheid {schatting.betrouwbaarheid}.
        {schatting.toelichting && <> {schatting.toelichting}</>}
        {recipe.porties?.herkomst === "geschat" && " Het aantal porties is ook geschat."}
      </p>
      {stale && <p className="recipe-macro-note" role="status">De ingrediënten zijn gewijzigd sinds deze schatting.</p>}
      {estimate && (
        <p className="recipe-macro-note">
          <button type="button" className="recipe-link-button" disabled={estimate.busy || !estimate.available || unsaved} onClick={estimate.onEstimate}>
            {estimate.busy ? "Schatten…" : "Opnieuw schatten (1 AI-aanroep)"}
          </button>
          {!estimate.available && !estimate.busy && " · AI is nu niet beschikbaar of de limiet is bereikt."}
        </p>
      )}
    </div>
  );
}

/**
 * "Waar komen de kcal vandaan?": per linked ingredient its stored weight × the kcal of its food,
 * per portion, biggest first, with a reason to check a doubtful link (BR-REC-61a).
 */
function KcalBreakdown({ recipe, library, portions }: { recipe: Recipe; library: Map<string, LibraryEntry>; portions: number | null }) {
  const rows = recipe.ingredienten.flatMap((ingredient) => {
    const gram = ingredient.gramEquivalent?.waarde;
    const entry = ingredient.ingredientKey ? library.get(ingredient.ingredientKey) : undefined;
    if (!entry || !gram || entry.per100g.kcal === null) return [];
    const kcal = (entry.per100g.kcal * gram) / 100 / (portions ?? 1);
    return kcal >= 1 ? [{ ingredient, gram, kcal, check: suspiciousLink(ingredient.naam.waarde, ingredient.ingredientKey!, entry) }] : [];
  }).sort((a, b) => b.kcal - a.kcal);
  if (rows.length < 2) return null;
  const shown = rows.filter((row, index) => index < 5 || row.check);
  const rest = rows.filter((row) => !shown.includes(row)).reduce((sum, row) => sum + row.kcal, 0);
  const checks = rows.filter((row) => row.check).length;
  return (
    <details className="recipe-kcal-breakdown" open={checks > 0}>
      <summary>Waar komen de kcal vandaan?{checks > 0 ? ` · ${checks} om te controleren` : ""}</summary>
      <ul>
        {shown.map((row) => (
          <li key={row.ingredient.id}>
            <span>{row.ingredient.naam.waarde} <small>{formatNumber(Math.round(row.gram / (portions ?? 1)))} g</small>{row.check && <small className="recipe-kcal-check">Controleer: {row.check}</small>}</span>
            <strong>{formatNumber(Math.round(row.kcal))} kcal</strong>
          </li>
        ))}
        {rest >= 1 && <li><span>Rest ({rows.length - shown.length})</span><strong>{formatNumber(Math.round(rest))} kcal</strong></li>}
      </ul>
      <p className="recipe-macro-note">{portions ? `Per portie (het recept is voor ${formatNumber(portions)} ${portions === 1 ? "portie" : "porties"}).` : "Voor het hele recept."} Rauw gewicht van wat in het recept staat; pas een koppeling of gewicht aan via Bewerken.</p>
    </details>
  );
}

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

type MacroView = "portie" | "100g" | "totaal";

/** A score (0–10) in a small sheet: after "Vandaag gemaakt", or a tap on the score (UX report UC06). */
function ScoreSheet({ title, initial, help, submitLabel, onSubmit, onClose }: {
  title: string;
  initial: number | null;
  help?: string;
  submitLabel: string;
  onSubmit: (score: number | null) => void;
  onClose: () => void;
}) {
  const [score, setScore] = useState(initial !== null ? formatScore(initial) : "");
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseScoreInput(score);
    if (!parsed.ok) return setError(parsed.error);
    onSubmit(parsed.score);
  }
  return (
    <Sheet open title={title} onClose={onClose}>
      <form className="recipe-score-form" onSubmit={submit}>
        <label>
          Score <span className="recipe-muted">(optioneel, 0–10)</span>
          <input inputMode="decimal" value={score} maxLength={4} autoFocus onChange={(event) => { setScore(event.target.value); setError(null); }} aria-invalid={error ? true : undefined} />
        </label>
        {error && <p className="book-error" role="alert">{error}</p>}
        {help && <p className="recipe-help">{help}</p>}
        <button type="submit" className="button-primary is-block">{submitLabel}</button>
      </form>
    </Sheet>
  );
}

/** Tags without opening the whole editor: remove one, add one (UX report UC06). */
function TagSheet({ tags, onSave, onClose }: { tags: RecipeTag[]; onSave: (own: string[], removedAuto: string[]) => void; onClose: () => void }) {
  const [own, setOwn] = useState(() => tags.filter((tag) => tag.herkomst !== "auto").map((tag) => tag.naam));
  const [removed, setRemoved] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const autos = tags.filter((tag) => tag.herkomst === "auto" && !removed.includes(tag.naam) && !own.includes(tag.naam));
  function add(event: FormEvent) {
    event.preventDefault();
    const names = text.split(",").map((tag) => tag.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean);
    if (names.some((naam) => naam.length > 40)) return setError("Een tag is hoogstens 40 tekens.");
    setOwn((current) => [...new Set([...current, ...names])].slice(0, 30));
    setText("");
    setError(null);
  }
  return (
    <Sheet
      open
      title="Tags"
      onClose={onClose}
      footer={<button type="button" className="button-primary is-block" onClick={() => onSave(own, removed)}>Bewaren</button>}
    >
      <ul className="recipe-tag-list">
        {own.map((naam) => (
          <li key={naam}>
            {tagLabel(naam)}
            <button type="button" aria-label={`Tag ${naam} weghalen`} onClick={() => setOwn((current) => current.filter((entry) => entry !== naam))}>×</button>
          </li>
        ))}
        {autos.map((tag) => (
          <li key={tag.naam} className="is-auto">
            <span aria-hidden="true">✦ </span>{tagLabel(tag.naam)}<span className="visually-hidden"> (automatisch)</span>
            <button type="button" aria-label={`Automatische tag ${tag.naam} weghalen`} onClick={() => setRemoved((current) => [...current, tag.naam])}>×</button>
          </li>
        ))}
        {own.length + autos.length === 0 && <li className="recipe-muted">Nog geen tags.</li>}
      </ul>
      <form className="recipe-tag-add" onSubmit={add}>
        <label className="visually-hidden" htmlFor="detail-tag-input">Tag toevoegen</label>
        <input id="detail-tag-input" value={text} maxLength={120} placeholder="Tag toevoegen, bv. snel" autoComplete="off" autoCapitalize="none" enterKeyHint="done" onChange={(event) => { setText(event.target.value); setError(null); }} />
        <button type="submit" className="button-ghost" disabled={!text.trim()}>Toevoegen</button>
      </form>
      {error && <p className="book-error" role="alert">{error}</p>}
      <p className="recipe-help"><span aria-hidden="true">✦</span> = automatisch, uit de ingrediënten en de keuken. Een automatische tag die je weghaalt, komt niet terug.</p>
    </Sheet>
  );
}

export function RecipeDetail({ recipe, tags, today, library, unsaved, photoPreview, photoStatus, onEdit, onCook, onPlan, onShop, onHealthier, onToggleFavorite, onBack, onRetryPhoto, onMade, onScore, onTags, onDelete, basis, onOpenRecipe, recalculate, estimate }: {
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
  /** A tap on the score: change it without opening the editor. */
  onScore?: (score: number | null) => void;
  /** The tag sheet: your own tags and the automatic ones you removed. */
  onTags?: (tags: RecipeTag[], removedAuto: string[]) => void;
  onDelete?: () => void;
  /** The recipe this one is based on (a healthier variant), if it still exists. */
  basis?: Pick<Recipe, "id" | "titel"> | null;
  onOpenRecipe?: (id: string) => void;
  /** The library now links more of the ingredients than the stored macros (UX report UC08). */
  recalculate?: { dekking: number | null; onApply: () => void } | null;
  /** The AI estimate of the macros (BR-REC-63): "Opnieuw schatten" / "Schat voedingswaarden". */
  estimate?: { busy: boolean; available: boolean; onEstimate: () => void };
}) {
  const [more, setMore] = useState(false);
  const [scoreSheet, setScoreSheet] = useState<"made" | "score" | null>(null);
  const [tagSheet, setTagSheet] = useState(false);
  const [macroView, setMacroView] = useState<MacroView>("portie");
  const { ask, dialog: confirmDialog } = useConfirm();
  const madeToday = recipe.gemaakt.laatst === today;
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
      <div className={`recipe-hero${recipe.foto || photoPreview ? "" : " is-without-photo"}`}>
        <RecipePhoto recipe={recipe} preview={photoPreview} size="hero" />
        <div className="recipe-hero-text">
          <div className="recipe-title-row">
            <h2 id="recipe-title">{recipe.titel.waarde} <HerkomstLabel value={recipe.titel} showOriginal={false} /></h2>
            <button type="button" className={`icon-button recipe-fav${recipe.favoriet ? " is-active" : ""}`} aria-pressed={recipe.favoriet} aria-label={recipe.favoriet ? "Favoriet (tik om weg te halen)" : "Maak favoriet"} onClick={onToggleFavorite}>
              <Icon name="star" size={22} className={recipe.favoriet ? "is-filled" : undefined} />
            </button>
          </div>
          {basis && onOpenRecipe && (
            <p className="recipe-basis">
              Gebaseerd op{" "}
              <a href={`/recepten/${basis.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); onOpenRecipe(basis.id); }}>{basis.titel.waarde}</a>
            </p>
          )}
          <p className="recipe-status-line">
            {status && <span className={recipe.gegeten ? undefined : "recipe-status-badge"}>{status}</span>}
            {recipe.gemaakt.aantal > 0 && <span>{recipe.gemaakt.aantal === 1 ? "1 keer gemaakt" : `${recipe.gemaakt.aantal} keer gemaakt`}</span>}
            {onScore && recipe.gegeten ? (
              <button type="button" className="recipe-score-button" aria-label={recipe.score !== null ? `Score ${formatScore(recipe.score)} op 10, wijzigen` : "Score geven"} onClick={() => setScoreSheet("score")}>
                {recipe.score !== null ? <ScoreBadge score={recipe.score} /> : "Score geven"}
              </button>
            ) : <ScoreBadge score={recipe.score} />}
          </p>
          <p className="recipe-meta">
            {time && <span><Icon name="clock" size={15} /> {formatMinutes(time.waarde)} <HerkomstLabel value={time} showOriginal={false} /></span>}
            {recipe.bron.url
              ? <a href={recipe.bron.url} target="_blank" rel="noopener noreferrer">{sourceLabel(recipe)} ↗</a>
              : <span>{sourceLabel(recipe)}</span>}
            {recipe.bron.auteur && <span>{recipe.bron.auteur}</span>}
          </p>
          {(tags.length > 0 || onTags) && (
            <div className="recipe-tags-row">
              {tags.length > 0 && (
                <ul className="recipe-tags" aria-label="Tags">
                  {tags.map((tag) => (
                    <li key={tag.naam} className={tag.herkomst === "auto" ? "is-auto" : undefined}>
                      {tag.herkomst === "auto" && <span aria-hidden="true">✦ </span>}{tagLabel(tag.naam)}{tag.herkomst === "auto" && <span className="visually-hidden"> (automatisch)</span>}
                    </li>
                  ))}
                </ul>
              )}
              {onTags && <button type="button" className="recipe-link-button" onClick={() => setTagSheet(true)}>{tags.length ? "Tags wijzigen" : "Tags toevoegen"}</button>}
            </div>
          )}
          {unsaved && <p className="book-unsaved">niet opgeslagen</p>}
          {photoStatus?.state === "bezig" && <p className="recipe-help" role="status">Foto bewaren…</p>}
          {photoStatus?.state === "fout" && (
            <p className="book-error" role="alert">Foto niet bewaard: {photoStatus.error} <button type="button" className="button-ghost" onClick={onRetryPhoto}>Opnieuw proberen</button></p>
          )}
          {madeToday && <p className="recipe-made-done" role="status">Vandaag gemaakt{recipe.gemaakt.aantal > 1 ? ` · ${recipe.gemaakt.aantal} keer in totaal` : ""}.</p>}
          <div className="book-actions recipe-detail-actions">
            <button type="button" className="button-primary" onClick={() => onCook(portions)}><Icon name="flame" size={17} /> Kookmodus</button>
            {onPlan && <button type="button" className="button-ghost" onClick={() => onPlan(portions)}><Icon name="calendar" size={16} /> Plan in</button>}
            <button type="button" className="icon-button recipe-more" aria-label="Meer acties" aria-haspopup="dialog" onClick={() => setMore(true)}>
              <Icon name="more" size={22} />
            </button>
          </div>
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
                      {scaledName(ingredient, factor)}
                      {ingredient.optioneel && <span className="recipe-muted"> (optioneel)</span>}
                      {" "}<HerkomstLabels values={[ingredient.naam, ingredient.hoeveelheid]} />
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
                  {step.tekst.origineel && step.tekst.herkomst !== "bron"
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
            <div className="recipe-segmented recipe-macro-switch" role="radiogroup" aria-label="Macro's tonen">
              {perPortion && <button type="button" role="radio" aria-checked={macroView === "portie"} className={macroView === "portie" ? "is-active" : undefined} onClick={() => setMacroView("portie")}>Per portie</button>}
              {per100g && <button type="button" role="radio" aria-checked={macroView === "100g" || !perPortion} className={macroView === "100g" || !perPortion ? "is-active" : undefined} onClick={() => setMacroView("100g")}>Per 100 g</button>}
              {perPortion && totals && base !== null && <button type="button" role="radio" aria-checked={macroView === "totaal"} className={macroView === "totaal" ? "is-active" : undefined} onClick={() => setMacroView("totaal")}>Totaal</button>}
            </div>
            <dl className="recipe-macro-list">
              {MACROS.map((macro) => {
                const view: MacroView = !perPortion ? "100g" : macroView === "totaal" && !(totals && base !== null) ? "portie" : macroView === "100g" && !per100g ? "portie" : macroView;
                const value = view === "portie" ? perPortion?.[macro.key] ?? null : view === "100g" ? per100g?.[macro.key] ?? null : null;
                const number = view === "totaal" ? totals?.[macro.key] ?? null : value?.waarde ?? null;
                return (
                  <div key={macro.key}>
                    <dt>{macro.label}</dt>
                    <dd>
                      {number !== null ? <>{formatNumber(number)} {macro.unit}{view === "portie" && value && !sharedOrigin && <> <HerkomstLabel value={value} /></>}</> : <span className="recipe-muted">onbekend</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {macroView === "totaal" && totals && base !== null && <p className="recipe-macro-note">Totaal voor {formatNumber(portions)} {portions === 1 ? "portie" : "porties"}.</p>}
            {sharedOrigin && (sharedOrigin.herkomst === "geschat" || sharedOrigin.herkomst === "omgerekend") && <p className="recipe-macro-note">Herkomst: <HerkomstLabel value={sharedOrigin} /></p>}
            {incomplete.length > 0 && <p className="recipe-macro-note">{incomplete.join(" ")}</p>}
            {recipe.macros.schatting && <EstimateNote recipe={recipe} estimate={estimate} unsaved={unsaved} />}
            {recalculate && (
              <p className="recipe-macro-note recipe-recalculate" role="status">
                Er zijn nu meer ingrediënten gekoppeld{recalculate.dekking !== null ? ` (${Math.round(recalculate.dekking * 100)} %)` : ""}.{" "}
                <button type="button" className="recipe-link-button" onClick={recalculate.onApply}>Macro's bijwerken</button>
              </p>
            )}
            {calculated && library && !MACROS.some((macro) => perPortion?.[macro.key]?.herkomst === "handmatig") && <KcalBreakdown recipe={recipe} library={library} portions={base} />}
            {calculated && (
              <p className="recipe-macro-note">
                {recipe.macros.dekking !== null && <>Berekend op {Math.round(recipe.macros.dekking * 100)} % van het gewicht van de ingrediënten{recipe.macros.dekking < 1 ? "; de rest is niet gekoppeld en telt niet mee" : ""}. </>}
                Rauw gewicht: gewichtsverlies bij het koken is niet meegerekend.
                {!perPortion && " Vul de porties in om per portie te zien."}
                {sources.length > 0 && <> Bron: {sources.join(" · ")}.</>}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="empty-state">{estimate?.busy ? "AI schat de voedingswaarden…" : "Nog geen macro's."}</p>
            {estimate && recipe.ingredienten.length > 0 && !estimate.busy && (
              <p className="recipe-macro-note">
                <button type="button" className="button-ghost" disabled={!estimate.available || unsaved} onClick={estimate.onEstimate}>Schat voedingswaarden (1 AI-aanroep)</button>
                {!estimate.available && " AI is nu niet beschikbaar of de limiet is bereikt. Je kunt bij Bewerken ook zelf waarden ingeven."}
              </p>
            )}
          </>
        )}
      </section>

      {recipe.notities && (
        <section className="recipe-block" aria-labelledby="recipe-notes-title">
          <h3 id="recipe-notes-title">Notities</h3>
          <p className="recipe-notes">{recipe.notities}</p>
        </section>
      )}
      <HerkomstLegend />

      <Sheet open={more} title={recipe.titel.waarde} onClose={() => setMore(false)}>
        <ul className="recipe-more-list">
          {onShop && <li><button type="button" onClick={() => { setMore(false); onShop(portions); }}><Icon name="check" size={20} /> Op boodschappenlijst <small>{formatNumber(portions)} {portions === 1 ? "portie" : "porties"}</small></button></li>}
          {!madeToday && <li><button type="button" onClick={() => { setMore(false); setScoreSheet("made"); }}><Icon name="pot" size={20} /> Vandaag gemaakt</button></li>}
          {onHealthier && recipe.ingredienten.length > 0 && <li><button type="button" onClick={() => { setMore(false); onHealthier(); }}><Icon name="heart" size={20} /> Gezonder maken</button></li>}
          <li><button type="button" onClick={() => { setMore(false); onEdit(); }}><Icon name="book" size={20} /> Bewerken</button></li>
          {onDelete && (
            <li>
              <button
                type="button"
                className="is-danger"
                onClick={async () => {
                  setMore(false);
                  if (await ask({ title: "Recept verwijderen?", message: `"${recipe.titel.waarde}" verdwijnt uit je recepten, met de foto.`, confirm: "Verwijderen", cancel: "Bewaren", destructive: true })) onDelete();
                }}
              >
                <Icon name="trash" size={20} /> Verwijderen
              </button>
            </li>
          )}
        </ul>
      </Sheet>
      {scoreSheet === "made" && (
        <ScoreSheet
          title="Vandaag gemaakt"
          initial={recipe.score}
          help={!recipe.gegeten ? "Het recept gaat van \"Nog te proberen\" naar \"Gegeten\"." : undefined}
          submitLabel="Bewaren"
          onSubmit={(score) => { setScoreSheet(null); onMade(score); }}
          onClose={() => setScoreSheet(null)}
        />
      )}
      {scoreSheet === "score" && onScore && (
        <ScoreSheet title="Score" initial={recipe.score} submitLabel="Bewaren" onSubmit={(score) => { setScoreSheet(null); onScore(score); }} onClose={() => setScoreSheet(null)} />
      )}
      {tagSheet && onTags && (
        <TagSheet
          tags={tags}
          onSave={(own, removedAuto) => {
            setTagSheet(false);
            const autos = tags.filter((tag) => tag.herkomst === "auto" && !removedAuto.includes(tag.naam) && !own.includes(tag.naam));
            onTags([...own.map((naam): RecipeTag => ({ naam, categorie: categoryOf(naam), herkomst: "handmatig" })), ...autos].slice(0, 30), removedAuto);
          }}
          onClose={() => setTagSheet(false)}
        />
      )}
      {confirmDialog}
    </article>
  );
}
