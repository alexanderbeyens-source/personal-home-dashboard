import { useEffect, useId, useState } from "react";
import type { Food, FoodSearchResult, LibraryEntry, MacroKey, RecipeIngredient } from "../types";
import { formatNumber } from "./scale";
import { MACRO_KEYS, entryFromFood, entryFromManual, incompleteNotes, manualSummary, preferredKey, sourceName, type IngredientStatus, type MacroResult, type ManualInput } from "./nutrition";
import { herkomstLabel } from "./recipes";
import { searchFoods, type NutritionState } from "./useNutrition";

const MACRO_LABELS = { kcal: "kcal", eiwit: "eiwit", koolhydraten: "koolh.", vet: "vet" } as const;

function foodLine(food: Food) {
  const values = MACRO_KEYS.map((macro) => (food.per100g[macro] === null ? null : `${formatNumber(food.per100g[macro]!)} ${macro === "kcal" ? "kcal" : `g ${MACRO_LABELS[macro]}`}`)).filter(Boolean);
  return values.join(" · ");
}

const MANUAL_FIELDS: { key: MacroKey; label: string }[] = [
  { key: "kcal", label: "kcal" },
  { key: "eiwit", label: "Eiwit (g)" },
  { key: "koolhydraten", label: "Koolhydraten (g)" },
  { key: "vet", label: "Vet (g)" },
];

const shown = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value).replace(".", ","));
/** "" → null (empty is not 0, BR-REC-57); anything that is not a number → NaN. */
const parsed = (value: string) => (value.trim() ? Number(value.trim().replace(",", ".")) : null);

/** Own values per 100 g or per portion of the product (BR-REC-56..60). */
function ManualForm({ current, pieceUnit, piece, onPiece, busy, onSave, onCancel }: {
  current: LibraryEntry | null;
  pieceUnit: boolean;
  /** The "Gewicht per stuk" field of the linker, shown here unless 1 piece is 1 portion. */
  piece: string;
  onPiece: (value: string) => void;
  busy: boolean;
  onSave: (invoer: ManualInput, pieceIsPortion: boolean) => string | null;
  onCancel: () => void;
}) {
  const typed = current?.bron.type === "handmatig" ? current.invoer : undefined;
  const [basis, setBasis] = useState<ManualInput["basis"]>(typed?.basis ?? "100g");
  const [gram, setGram] = useState(shown(typed?.portieGram));
  const [name, setName] = useState(typed?.portieNaam ?? "");
  const [values, setValues] = useState<Record<MacroKey, string>>(() => Object.fromEntries(MANUAL_FIELDS.map(({ key }) => [key, shown(typed?.waarden[key])])) as Record<MacroKey, string>);
  // "1 stuk = 1 portie": on by default when no own piece weight is known yet (BR-REC-60).
  const [pieceIsPortion, setPieceIsPortion] = useState(!current?.stukgewicht || (typed?.basis === "portie" && typed.portieGram === current.stukgewicht));
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  function submit() {
    const waarden = Object.fromEntries(MANUAL_FIELDS.map(({ key }) => [key, parsed(values[key])])) as Record<MacroKey, number | null>;
    if (waarden.kcal === null) return setError("kcal is verplicht. Eiwit, koolhydraten en vet mag je leeg laten.");
    const wrong = MANUAL_FIELDS.find(({ key }) => waarden[key] !== null && (!Number.isFinite(waarden[key]) || waarden[key]! < 0));
    if (wrong) return setError(`${wrong.label}: geef een getal, bv. 12,5.`);
    const portieGram = basis === "portie" ? parsed(gram) : null;
    if (basis === "portie" && (portieGram === null || !Number.isFinite(portieGram) || portieGram <= 0 || portieGram > 5000)) {
      return setError("Geef het gewicht van één portie in gram; het staat op de verpakking.");
    }
    setError(onSave({ basis, portieGram, portieNaam: basis === "portie" ? name.trim().slice(0, 60) || null : null, waarden }, basis === "portie" && pieceUnit && pieceIsPortion));
  }

  return (
    <fieldset className="recipe-linker-manual">
      <legend>Eigen voedingswaarden</legend>
      <div className="recipe-segmented" role="radiogroup" aria-label="Waarden gelden">
        <button type="button" role="radio" aria-checked={basis === "100g"} className={basis === "100g" ? "is-active" : undefined} onClick={() => setBasis("100g")}>Per 100 g</button>
        <button type="button" role="radio" aria-checked={basis === "portie"} className={basis === "portie" ? "is-active" : undefined} onClick={() => setBasis("portie")}>Per portie</button>
      </div>
      {basis === "portie" && (
        <div className="recipe-linker-fields">
          <label htmlFor={`${id}-gram`}>Gewicht van 1 portie (g)
            <input id={`${id}-gram`} inputMode="decimal" value={gram} maxLength={7} placeholder="bv. 60" onChange={(event) => { setGram(event.target.value); setError(null); }} />
          </label>
          <label htmlFor={`${id}-name`}>Naam van de portie (optioneel)
            <input id={`${id}-name`} value={name} maxLength={60} placeholder="bv. 1 wrap" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setName(event.target.value)} />
          </label>
        </div>
      )}
      <div className="recipe-linker-fields">
        {MANUAL_FIELDS.map(({ key, label }) => (
          <label key={key} htmlFor={`${id}-${key}`}>{label}{key === "kcal" ? " *" : ""}
            <input
              id={`${id}-${key}`} inputMode="decimal" value={values[key]} maxLength={7} required={key === "kcal"}
              onChange={(event) => { setValues({ ...values, [key]: event.target.value }); setError(null); }}
            />
          </label>
        ))}
      </div>
      {basis === "portie" && pieceUnit && (
        <label className="recipe-check"><input type="checkbox" checked={pieceIsPortion} onChange={(event) => setPieceIsPortion(event.target.checked)} /> 1 stuk = 1 portie</label>
      )}
      {pieceUnit && !(basis === "portie" && pieceIsPortion) && (
        <label className="recipe-linker-piece" htmlFor={`${id}-piece`}>
          Gewicht per stuk (g)
          <input id={`${id}-piece`} inputMode="decimal" value={piece} maxLength={6} placeholder="bv. 150" onChange={(event) => { onPiece(event.target.value); setError(null); }} />
        </label>
      )}
      <p className="recipe-help">* Verplicht. Laat leeg wat je niet weet: leeg is niet 0. Dit geldt voor elk recept met dit ingrediënt en vervangt een koppeling met NEVO of Open Food Facts.</p>
      {error && <p className="book-error" role="alert">{error}</p>}
      <div className="recipe-linker-actions">
        <button className="button-primary" type="button" onClick={submit} disabled={busy}>{busy ? "Bewaren…" : "Bewaar eigen waarden"}</button>
        <button className="button-ghost" type="button" onClick={onCancel} disabled={busy}>Terug naar zoeken</button>
      </div>
    </fieldset>
  );
}

/** Search NEVO and Open Food Facts for one ingredient and link the chosen food, or enter own values. */
export function Linker({ ingredient, status, nutrition, onDone }: { ingredient: RecipeIngredient; status: IngredientStatus; nutrition: NutritionState; onDone: () => void }) {
  // A new link is stored under the Dutch name; an existing one keeps its key.
  const key = status.state === "gekoppeld" || status.state === "gewicht-onbekend" ? status.key : preferredKey(ingredient.naam.waarde) ?? ("key" in status ? status.key : "");
  const [query, setQuery] = useState(key || ingredient.naam.waarde);
  const [result, setResult] = useState<FoodSearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pieceUnit = !ingredient.eenheid || ["stuk", "teentje"].includes(ingredient.eenheid.waarde);
  const current = "entry" in status ? status.entry : null;
  const [piece, setPiece] = useState(current?.stukgewicht ? String(current.stukgewicht).replace(".", ",") : "");
  const pieceId = useId();
  const [manual, setManual] = useState(current?.bron.type === "handmatig");

  async function search(alsOff = false) {
    if (query.trim().length < 2) return setError("Geef minstens twee letters.");
    setBusy(true);
    setError(null);
    try {
      setResult(await searchFoods(query.trim(), alsOff));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Opzoeken lukt nu niet.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (manual) return;
    void search();
    // Search once for the ingredient name when the linker opens.
  }, []);

  function pieceWeight(): number | null | false {
    if (!piece.trim()) return null;
    const value = Number(piece.trim().replace(",", "."));
    if (!Number.isFinite(value) || value <= 0 || value > 10000) {
      setError("Gewicht per stuk: geef een getal in gram.");
      return false;
    }
    return value;
  }

  async function save(entry: LibraryEntry) {
    setBusy(true);
    setError(null);
    try {
      await nutrition.link([entry]);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Koppelen is mislukt.");
    } finally {
      setBusy(false);
    }
  }

  function saveManual(invoer: ManualInput, pieceIsPortion: boolean): string | null {
    const weight = pieceIsPortion ? invoer.portieGram : pieceUnit ? pieceWeight() : current?.stukgewicht ?? null;
    if (weight === false) return null;
    void save(entryFromManual(key || query.trim().toLowerCase(), invoer, weight));
    return null;
  }

  function choose(food: Food) {
    const weight = pieceWeight();
    if (weight === false) return;
    void save(entryFromFood(key || query.trim().toLowerCase(), food, result?.nevo.versie ?? null, weight));
  }

  const groups: { title: string; foods: Food[] | null; empty: string }[] = result ? [
    { title: "NEVO", foods: result.nevo.beschikbaar ? result.nevoResultaten : [], empty: result.nevo.beschikbaar ? "Geen NEVO-resultaten." : "De NEVO-tabel staat nog niet in je data-repository (zie de uitleg in docs/recepten.md)." },
    { title: "Open Food Facts", foods: result.offOvergeslagen ? [] : result.offResultaten, empty: result.offOvergeslagen ? "Niet gezocht: voor groenten, fruit en dergelijke volstaat NEVO." : result.offResultaten === null ? "Open Food Facts is nu niet bereikbaar." : "Geen producten gevonden." },
  ] : [];

  return (
    <div className="recipe-linker">
      {/* Not a <form>: this sits inside the recipe form, so Enter searches here instead of saving. */}
      <div className="recipe-linker-search" role="search">
        <label>
          Zoek een voedingsmiddel voor "{ingredient.naam.waarde}"
          <input
            type="search" value={query} maxLength={80} autoComplete="off" enterKeyHint="search"
            // The iPhone keyboard turns "ui" into "uit": a search term is not a sentence.
            autoCorrect="off" autoCapitalize="none" spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void search(); } }}
          />
        </label>
        <button className="button-ghost" type="button" onClick={() => { setManual(false); void search(); }} disabled={busy}>{busy && !manual ? "Zoeken…" : "Zoeken"}</button>
      </div>
      {manual ? (
        <ManualForm current={current} pieceUnit={pieceUnit} piece={piece} onPiece={(value) => { setPiece(value); setError(null); }} busy={busy} onSave={saveManual} onCancel={() => { setManual(false); if (!result) void search(); }} />
      ) : (
        <button className="button-ghost recipe-linker-own" type="button" onClick={() => setManual(true)}>Niet gevonden? Zelf waarden ingeven</button>
      )}
      {pieceUnit && !manual && (
        <label className="recipe-linker-piece" htmlFor={pieceId}>
          Gewicht per stuk (g)
          <input id={pieceId} inputMode="decimal" value={piece} maxLength={6} placeholder="bv. 150" onChange={(event) => setPiece(event.target.value)} />
        </label>
      )}
      {current && pieceUnit && !manual && (
        <button className="button-ghost" type="button" disabled={busy} onClick={() => { const weight = pieceWeight(); if (weight !== false) void save({ ...current, stukgewicht: weight }); }}>
          Alleen het gewicht per stuk bewaren
        </button>
      )}
      {!manual && groups.map((group) => (
        <div key={group.title} className="recipe-linker-group">
          <h4>{group.title}</h4>
          {group.foods && group.foods.length ? (
            <ul>
              {group.foods.map((food) => (
                <li key={`${food.bron}-${food.code}-${food.naam}`}>
                  <button type="button" onClick={() => choose(food)} disabled={busy}>
                    <strong>{food.naam}{food.merk && food.merk.toLowerCase() !== food.winkel?.toLowerCase() ? ` · ${food.merk}` : ""}{food.winkel && <span className="recipe-shop"> {food.winkel}</span>}</strong>
                    <small>per 100 g: {foodLine(food) || "geen waarden"}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="recipe-muted">{group.empty}</p>}
          {group.title === "Open Food Facts" && result?.offOvergeslagen && (
            <button className="button-ghost" type="button" onClick={() => void search(true)} disabled={busy}>Toch zoeken in Open Food Facts</button>
          )}
          {group.title === "Open Food Facts" && !result?.offOvergeslagen && (result?.offResultaten?.length ?? 0) > 0 && (
            <p className="recipe-help">Eerst Delhaize en AH, dan producten uit België en Nederland. Open Food Facts wordt door vrijwilligers aangevuld: niet elk product staat erin.</p>
          )}
        </div>
      ))}
      {error && <p className="book-error" role="alert">{error}</p>}
      <button className="button-ghost" type="button" onClick={onDone}>Sluiten</button>
    </div>
  );
}

function statusText(status: IngredientStatus | undefined) {
  if (!status || status.state === "zonder-hoeveelheid") return { tone: "is-muted", text: "zonder hoeveelheid, telt niet mee" };
  if (status.state === "niet-gekoppeld") return { tone: "is-open", text: "niet gekoppeld" };
  if (status.state === "gewicht-onbekend") return { tone: "is-open", text: `${status.entry.bron.type === "handmatig" ? `Eigen waarden · ${manualSummary(status.entry) ?? status.entry.naam}` : status.entry.bron.naam ?? status.entry.naam} · gewicht onbekend` };
  const weight = status.weight;
  // Own values: what was typed instead of a food name (BR-REC-62).
  const name = status.entry.bron.type === "handmatig" ? `Eigen waarden · ${manualSummary(status.entry) ?? status.entry.naam}` : `${status.entry.bron.naam ?? status.entry.naam} · ${sourceName(status.entry)}`;
  const label = herkomstLabel({ herkomst: weight.herkomst, betrouwbaarheid: weight.betrouwbaarheid });
  return {
    tone: status.automatisch ? "is-auto" : "is-linked",
    text: `${name} · ${weight.grams === 0 ? "telt niet mee" : `${formatNumber(weight.grams)} g${weight.herkomst === "geschat" || weight.herkomst === "omgerekend" ? ` (${label})` : ""}`}${status.automatisch ? " · automatisch gekoppeld" : ""}`,
  };
}

/**
 * Below the ingredients in the editor: per ingredient what it is linked to and how much it
 * weighs, the coverage, and the calculated macros per portion. Linking happens here.
 */
export function NutritionPanel({ ingredients, result, portions, nutrition }: { ingredients: RecipeIngredient[]; result: MacroResult; portions: number | null; nutrition: NutritionState }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!ingredients.length) return null;
  const totals = result.totaal;
  // Ingredients whose weight is unknown are left out of the coverage too: say so.
  const unweighed = [...result.status.values()].filter((status) => status.state === "gewicht-onbekend" || (status.state === "niet-gekoppeld" && !status.weight)).length;
  const divide = portions && portions > 0 ? portions : null;
  // BR-REC-61: a total that misses an ingredient's value says so, and which one.
  const incomplete = incompleteNotes(result.ontbrekend, result.zonderWaarde);
  return (
    <section className="book-wide recipe-nutrition" aria-labelledby="recipe-nutrition-title">
      <h3 id="recipe-nutrition-title">Voedingswaarden</h3>
      <p className="recipe-help">
        Koppel elk ingrediënt één keer aan een voedingsmiddel; daarna gebeurt het in elk recept vanzelf.
        {nutrition.nevo && !nutrition.nevo.beschikbaar && " De NEVO-tabel staat nog niet in je data-repository; zoeken kan wel in Open Food Facts."}
      </p>
      {nutrition.error && <p className="book-error">{nutrition.error}</p>}
      <ul className="recipe-nutrition-list">
        {ingredients.map((ingredient) => {
          const status = result.status.get(ingredient.id);
          const { tone, text } = statusText(status);
          const canLink = status && status.state !== "zonder-hoeveelheid";
          return (
            <li key={ingredient.id} className={tone}>
              <div className="recipe-nutrition-row">
                <span><strong>{ingredient.naam.waarde}</strong> <small>{text}</small></span>
                {canLink && (
                  <button type="button" className="button-ghost" aria-expanded={open === ingredient.id} onClick={() => setOpen(open === ingredient.id ? null : ingredient.id)}>
                    {status.state === "gekoppeld" && !status.automatisch ? "Wijzig" : status.state === "gekoppeld" ? "Controleer" : "Koppelen"}
                  </button>
                )}
              </div>
              {open === ingredient.id && status && <Linker ingredient={ingredient} status={status} nutrition={nutrition} onDone={() => setOpen(null)} />}
            </li>
          );
        })}
      </ul>
      <div className="recipe-nutrition-total" role="status" aria-live="polite">
        {totals ? (
          <>
            <p>
              <strong>{divide ? "Per portie" : "Totaal"}:</strong>{" "}
              {MACRO_KEYS.map((macro) => result.zonderWaarde.includes(macro) ? `${macro === "kcal" ? "kcal" : MACRO_LABELS[macro]} onbekend` : `${formatNumber(Math.round((totals[macro] / (divide ?? 1)) * (macro === "kcal" ? 1 : 10)) / (macro === "kcal" ? 1 : 10))} ${macro === "kcal" ? "kcal" : `g ${MACRO_LABELS[macro]}`}${result.ontbrekend[macro].length ? " (onvolledig)" : ""}`).join(" · ")}
            </p>
            {incomplete.length > 0 && <p className="recipe-muted">{incomplete.join(" ")}</p>}
            <p className="recipe-muted">
              {result.dekking !== null && `Gebaseerd op ${Math.round(result.dekking * 100)} % van het gewicht. `}
              {unweighed > 0 && `${unweighed} ${unweighed === 1 ? "ingrediënt heeft" : "ingrediënten hebben"} nog geen gewicht en ${unweighed === 1 ? "telt" : "tellen"} niet mee. `}
              Betrouwbaarheid: {herkomstLabel({ herkomst: result.herkomst, betrouwbaarheid: result.betrouwbaarheid })}. Gewichtsverlies bij het koken is niet meegerekend.
            </p>
          </>
        ) : <p className="recipe-muted">Nog geen macro's: koppel de ingrediënten met een hoeveelheid.</p>}
      </div>
    </section>
  );
}
