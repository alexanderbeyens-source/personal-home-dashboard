// "Gezonder maken" (v2, fase 2; docs/recepten.md §16): one sheet under the recipe detail. The AI
// proposes swaps once (counted against the monthly limit); the app computes every number itself
// and you switch each swap on or off. The forbidden swaps and the portion threshold are edited in
// the same sheet, so the rest of the app stays as it is.

import { Icon } from "../components/Icon";
import { Linker } from "./NutritionPanel";
import { computeMacros } from "./nutrition";
import { useConfirm } from "../components/ConfirmDialog";
import { useEffect, useMemo, useState } from "react";
import type { MacroKey, Recipe } from "../types";
import { HerkomstLabel } from "./parts";
import { Sheet } from "./Sheet";
import { SyncStatus } from "./SyncStatus";
import { formatNumber } from "./scale";
import { libraryResolver } from "./nutrition";
import {
  GOAL_LABELS,
  compareMacros,
  rulesOf,
  ruleWords,
  staleVariant,
  thresholdOf,
  type ForbiddenRule,
  type MacroValues,
  type Variant,
  variantIngredients,
} from "./healthier";
import { AiError, aiAvailability, aiHealthier, useAiStatus } from "./useAi";
import type { NutritionState } from "./useNutrition";
import type { SettingsState } from "./useShopping";
import type { VariantsState } from "./useVariants";

const MACROS: { key: MacroKey; label: string; unit: string }[] = [
  { key: "kcal", label: "Energie", unit: "kcal" },
  { key: "eiwit", label: "Eiwit", unit: "g" },
  { key: "koolhydraten", label: "Koolhydraten", unit: "g" },
  { key: "vet", label: "Vet", unit: "g" },
];

const rounded = (value: number, macro: MacroKey) => (macro === "kcal" ? Math.round(value) : Math.round(value * 10) / 10);
const amount = (value: number | null | undefined, macro: MacroKey, unit: string) => (value === null || value === undefined ? null : `${formatNumber(rounded(value, macro))} ${unit}`);

function signed(value: number, macro: MacroKey, unit: string) {
  const round = rounded(value, macro);
  if (round === 0) return `± 0 ${unit}`;
  return `${round > 0 ? "+" : "−"}${formatNumber(Math.abs(round))} ${unit}`;
}

/** "−255 kcal · +5,5 g eiwit": the two numbers that matter most. */
function effectText(effect: MacroValues | null | undefined) {
  if (!effect) return "effect onbekend";
  const parts = (["kcal", "eiwit"] as MacroKey[]).filter((macro) => effect[macro] !== null).map((macro) => `${signed(effect[macro]!, macro, macro === "kcal" ? "kcal" : "g")}${macro === "eiwit" ? " eiwit" : ""}`);
  return parts.length ? parts.join(" · ") : "effect onbekend";
}

/** The rules for "Gezonder maken" (BR-REC-80), on the Instellingen screen. */
export function RulesBlock({ settings }: { settings: SettingsState }) {
  const rules = rulesOf(settings.items ?? undefined);
  const threshold = thresholdOf(settings.items ?? undefined);
  const [van, setVan] = useState("");
  const [naar, setNaar] = useState("");
  const [kcal, setKcal] = useState(String(threshold));
  const [error, setError] = useState<string | null>(null);

  function addRule() {
    const fromWords = ruleWords(van);
    const toWords = ruleWords(naar);
    if (!fromWords.length || !toWords.length) {
      setError("Vul in wat je nooit wilt vervangen en waardoor.");
      return;
    }
    const base = fromWords[0].normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "regel";
    let id = base;
    for (let index = 2; rules.some((rule) => rule.id === id); index += 1) id = `${base}-${index}`;
    const rule: ForbiddenRule = { id, van: fromWords, naar: toWords, tekst: null };
    settings.change([{ type: "setForbidden", regels: [...rules, rule].slice(0, 20) }]);
    setVan("");
    setNaar("");
    setError(null);
  }

  function saveThreshold() {
    const value = Number(kcal);
    if (!Number.isInteger(value) || value < 300 || value > 2000) {
      setError("De portiedrempel is een geheel getal tussen 300 en 2000 kcal.");
      return;
    }
    setError(null);
    if (value !== threshold) settings.change([{ type: "setThreshold", kcal: value }]);
  }

  return (
    <div className="healthier-rules">
      <p className="recipe-help">De AI houdt zich aan deze regels, en de app controleert ze ook zelf.</p>
      <ul>
        {rules.map((rule) => (
          <li key={rule.id}>
            <span>Vervang nooit <strong>{rule.van.join(", ")}</strong> door <strong>{rule.naar.join(", ")}</strong></span>
            <button type="button" className="button-ghost" aria-label={`Regel over ${rule.van[0]} verwijderen`} onClick={() => settings.change([{ type: "setForbidden", regels: rules.filter((entry) => entry.id !== rule.id) }])}>Verwijderen</button>
          </li>
        ))}
        {rules.length === 0 && <li className="recipe-muted">Geen verboden ruilingen.</li>}
      </ul>
      <div className="healthier-rule-form">
        <label>Vervang nooit<input value={van} placeholder="bv. rijst, basmati" onChange={(event) => setVan(event.target.value)} /></label>
        <label>door<input value={naar} placeholder="bv. bloemkoolrijst" onChange={(event) => setNaar(event.target.value)} /></label>
        <button type="button" className="button-ghost" disabled={rules.length >= 20} onClick={addRule}>Regel toevoegen</button>
      </div>
      <label className="healthier-threshold">
        Kleinere portie voorstellen vanaf
        <span><input type="number" inputMode="numeric" min={300} max={2000} step={10} value={kcal} onChange={(event) => setKcal(event.target.value)} onBlur={saveThreshold} /> kcal per portie</span>
      </label>
      {error && <p className="book-error" role="alert">{error}</p>}
    </div>
  );
}

export function HealthierSheet({ recipe, variants, settings, nutrition, csrfToken, onPlan, onSaveOwn, onClose, onSettings }: {
  recipe: Recipe;
  variants: VariantsState;
  settings: SettingsState;
  nutrition: NutritionState;
  csrfToken: string;
  /** "Plan deze versie in". */
  onPlan: () => void;
  /** "Opslaan als eigen recept". */
  onSaveOwn: (variant: Variant) => void;
  onClose: () => void;
  /** Opens Instellingen, where the rules are changed. */
  onSettings?: () => void;
}) {
  const ai = useAiStatus();
  const availability = aiAvailability(ai.data);
  const { ask, dialog: confirmDialog } = useConfirm();
  const [fresh, setFresh] = useState<Variant | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stored = variants.byRecipe.get(recipe.id) ?? null;
  // The list is the source of truth (it shows unsaved switches); a just-made proposal until it is in.
  const variant = stored && (!fresh || stored.id === fresh.id || stored.gemaakt > fresh.gemaakt) ? stored : fresh;
  const resolve = useMemo(() => libraryResolver(nutrition.library, nutrition.proposals), [nutrition.library, nutrition.proposals]);
  const comparison = useMemo(() => (variant ? compareMacros(recipe, variant, resolve) : null), [recipe, variant, resolve]);
  const { propose } = nutrition;
  // "Koppel nu": the first new ingredient whose macros are unknown, linked right here (UX report UC24).
  const [linking, setLinking] = useState(false);
  const unlinked = useMemo(() => {
    if (!variant || !comparison?.nieuweNamen.length) return null;
    const ingredients = variantIngredients(recipe, variant);
    const result = computeMacros(ingredients, resolve);
    const ingredient = ingredients.find((entry) => comparison.nieuweNamen.includes(entry.naam.waarde));
    const status = ingredient ? result.status.get(ingredient.id) : undefined;
    return ingredient && status ? { ingredient, status } : null;
  }, [recipe, variant, comparison, resolve]);
  const [more, setMore] = useState(false);
  const wanted = comparison?.nieuweNamen.join("|") ?? "";
  useEffect(() => {
    if (wanted) propose(wanted.split("|"));
  }, [wanted, propose]);
  const left = ai.data ? Math.max(0, ai.data.limiet - ai.data.gebruikt) : null;
  const byId = new Map(recipe.ingredienten.map((ingredient) => [ingredient.id, ingredient]));

  async function make(opnieuw: boolean) {
    if (opnieuw && !(await ask({ title: "Nieuw voorstel maken?", message: `Een nieuw voorstel vervangt dit voorstel en gebruikt 1 AI-aanroep${left !== null ? ` (nog ${left} deze maand)` : ""}.`, confirm: "Nieuw voorstel", cancel: "Dit voorstel houden" }))) return;
    setBusy(true);
    setError(null);
    try {
      const result = await aiHealthier(recipe.id, opnieuw, csrfToken);
      if (result.lijst) variants.accept(result.lijst);
      setFresh(result.variant);
      if (result.nieuw) void ai.refresh();
    } catch (caught) {
      setError(caught instanceof AiError ? caught.message : "AI is nu niet beschikbaar.");
      if (caught instanceof AiError && caught.code === "ai_limit") void ai.refresh();
    } finally {
      setBusy(false);
    }
  }

  const toggle = (ruilingId: string, aan: boolean) => variant && variants.change([{ type: "toggle", variantId: variant.id, ruilingId, aan }]);
  const reliability = comparison ? { herkomst: comparison.herkomst, betrouwbaarheid: comparison.betrouwbaarheid } : null;

  return (
    <Sheet
      open
      title="Gezonder maken"
      onClose={onClose}
      footer={variant ? (
        <div className="healthier-actions">
          <button type="button" className="button-primary" onClick={onPlan}>Plan deze versie in</button>
          <button type="button" className="icon-button" aria-label="Meer: eigen recept of opnieuw" aria-expanded={more} onClick={() => setMore((value) => !value)}>
            <Icon name="more" size={22} />
          </button>
          {more && (
            <div className="healthier-more">
              <button type="button" className="button-ghost" onClick={() => onSaveOwn(variant)}>Opslaan als eigen recept</button>
              <button type="button" className="button-ghost" disabled={busy || !availability.ok} onClick={() => void make(true)}>{busy ? "Bezig…" : "Nieuw voorstel (1 AI-aanroep)"}</button>
            </div>
          )}
        </div>
      ) : undefined}
    >
      <p className="plan-chosen"><strong>{recipe.titel.waarde}</strong></p>
      {!variant && (
        <div className="healthier-intro">
          <p>Vraag een gezondere versie aan AI: minder kcal en meer eiwit, met dezelfde smaak. De app rekent de macro's zelf uit.</p>
          <p className="recipe-help">1 aanroep{left !== null ? ` (nog ${left} deze maand)` : ""}.</p>
          <button type="button" className="button-primary" disabled={busy || !availability.ok} onClick={() => void make(false)}>{busy ? "Voorstel maken…" : "Maak voorstel"}</button>
          {!availability.ok && availability.reden && <p className="recipe-help" role="status">AI niet beschikbaar: {availability.reden}</p>}
        </div>
      )}
      {error && <p className="book-error" role="alert">{error}</p>}
      {variant && comparison && (
        <>
          {staleVariant(recipe, variant) && <p className="plan-status is-waiting" role="status">Het recept is gewijzigd sinds dit voorstel. Kijk de ruilingen na of genereer opnieuw.</p>}
          {comparison.origineel && comparison.aangepast && comparison.origineel.kcal !== null && comparison.aangepast.kcal !== null && (
            <p className="healthier-summary" role="status">
              <strong>{signed(comparison.aangepast.kcal - comparison.origineel.kcal, "kcal", "kcal")}</strong>
              {comparison.origineel.eiwit !== null && comparison.aangepast.eiwit !== null && <> · <strong>{signed(comparison.aangepast.eiwit - comparison.origineel.eiwit, "eiwit", "g")}</strong> eiwit</>}
              {" "}{comparison.perPortie ? "per portie" : "voor het hele recept"}
            </p>
          )}
          <section aria-labelledby="healthier-compare">
            <h3 id="healthier-compare" className="healthier-heading">{comparison.perPortie ? "Per portie" : "Voor het hele recept"}</h3>
            {comparison.origineel ? (
              <div className="recipe-macros-scroll">
                <table className="recipe-macros healthier-table">
                  <thead>
                    <tr>
                      <th scope="col"><span className="visually-hidden">Voedingsstof</span></th>
                      <th scope="col">Origineel</th>
                      <th scope="col">Aangepast</th>
                      <th scope="col">Verschil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {MACROS.map((macro) => {
                      const before = comparison.origineel?.[macro.key] ?? null;
                      const after = comparison.aangepast?.[macro.key] ?? null;
                      return (
                        <tr key={macro.key}>
                          <th scope="row">{macro.label}</th>
                          <td>{amount(before, macro.key, macro.unit) ?? <span className="recipe-muted">onbekend</span>}</td>
                          <td>{amount(after, macro.key, macro.unit) ?? <span className="recipe-muted">onbekend</span>}</td>
                          <td>{before !== null && after !== null ? signed(after - before, macro.key, macro.unit) : <span className="recipe-muted">onbekend</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="recipe-help">Nog geen macro's: koppel eerst de ingrediënten van het recept (Bewerken).</p>}
            <p className="recipe-macro-note">
              Herkomst: <HerkomstLabel value={reliability} />
              {comparison.onvolledig && " · onvolledig: een nieuw ingrediënt is nog niet gekoppeld en telt niet mee."}
              {unlinked && !linking && <>{" "}<button type="button" className="recipe-link-button" onClick={() => setLinking(true)}>Koppel {unlinked.ingredient.naam.waarde} nu</button></>}
            </p>
          </section>
          <section aria-labelledby="healthier-swaps">
            <h3 id="healthier-swaps" className="healthier-heading">Ruilingen</h3>
            <ul className="healthier-swaps">
              {variant.ruilingen.map((swap) => {
                const original = swap.origineelId ? byId.get(swap.origineelId) : null;
                return (
                  <li key={swap.id}>
                    <label className="healthier-switch">
                      <input type="checkbox" role="switch" checked={swap.aan} onChange={(event) => toggle(swap.id, event.target.checked)} />
                      <span>
                        <strong>{swap.origineelId === null ? <>Toevoegen: {swap.nieuw}</> : original ? <>{original.naam.waarde} → {swap.nieuw}</> : <>{swap.nieuw} <span className="recipe-muted">(ingrediënt niet meer in het recept)</span></>}</strong>
                        <small>{effectText(comparison.effecten.get(swap.id))}{swap.doelen.length > 0 && ` · ${swap.doelen.map((goal) => GOAL_LABELS[goal]).join(", ")}`}</small>
                        {swap.uitleg && <small>{swap.uitleg}</small>}
                      </span>
                    </label>
                  </li>
                );
              })}
              {variant.kleinerePortie && (
                <li>
                  <label className="healthier-switch">
                    <input type="checkbox" role="switch" checked={variant.kleinerePortie.aan} onChange={(event) => toggle("portie", event.target.checked)} />
                    <span>
                      <strong>Kleinere portie (×{formatNumber(variant.kleinerePortie.factor)}) <span className="recipe-muted">(optioneel)</span></strong>
                      <small>{effectText(comparison.effecten.get("portie"))}</small>
                      {variant.kleinerePortie.uitleg && <small>{variant.kleinerePortie.uitleg}</small>}
                    </span>
                  </label>
                </li>
              )}
            </ul>
            {variant.weggelaten > 0 && (
              <p className="recipe-help">
                {variant.weggelatenNamen?.length
                  ? `Weggelaten (verboden ruiling): ${variant.weggelatenNamen.join("; ")}.`
                  : `${variant.weggelaten} ${variant.weggelaten === 1 ? "voorstel" : "voorstellen"} weggelaten: verboden ruiling.`}
              </p>
            )}
            <SyncStatus state={variants} />
          </section>
          {!availability.ok && availability.reden && <p className="recipe-help" role="status">Opnieuw genereren kan nu niet: {availability.reden}</p>}
        </>
      )}
      {linking && unlinked && (
        <div className="healthier-linker">
          <Linker ingredient={unlinked.ingredient} status={unlinked.status} nutrition={nutrition} onDone={() => setLinking(false)} />
        </div>
      )}
      {onSettings && (
        <p className="recipe-help">
          {rulesOf(settings.items ?? undefined).length} {rulesOf(settings.items ?? undefined).length === 1 ? "verboden ruiling" : "verboden ruilingen"}.{" "}
          <button type="button" className="recipe-link-button" onClick={onSettings}>Regels aanpassen</button>
        </p>
      )}
      {confirmDialog}
    </Sheet>
  );
}
