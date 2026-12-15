// The shopping list (v2, fase 1b; docs/recepten.md §15): one list per category in shop order,
// a large tick box per line, and what is ticked off sinks to "In je kar". It works from the copy on
// the device when the server sleeps or there is no network; changes are saved later.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { LibraryEntry, Recipe } from "../types";
import { Sheet } from "./Sheet";
import { PlanStatus } from "./WeekPlanner";
import { newId } from "./recipes";
import { DEFAULT_PANTRY } from "./pantry";
import { dayLabel, itemsOfDay, weekDays, type PlanItem } from "./planning";
import { variantRecipe, type Variant } from "./healthier";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  addOperations,
  contributionLabel,
  contributionsFor,
  groupedList,
  guessCategory,
  looseItem,
  pantryOf,
  quantityOf,
  rememberedCategories,
  shareText,
  sourcesOf,
  splitPantry,
  type KeyedContribution,
  type RecipeRequest,
  type ShopCategory,
  type ShoppingItem,
} from "./shopping";
import type { SettingsState, ShoppingState } from "./useShopping";

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type CategoryOf = (key: string) => { categorie: ShopCategory; herkomst: "geschat" | "handmatig" };

/** Your corrections, then NEVO, then the word list (BR-REC-72). */
export function useCategoryOf(library: Map<string, LibraryEntry>, settings: SettingsState): CategoryOf {
  const remembered = useMemo(() => rememberedCategories(settings.items ?? []), [settings.items]);
  return useCallback((key: string) => guessCategory(key, library, remembered), [library, remembered]);
}

/** The shared pantry; until it is on the server, the default one. */
export function usePantry(settings: SettingsState) {
  return useMemo(() => pantryOf(settings.items ?? []) ?? DEFAULT_PANTRY, [settings.items]);
}

/**
 * Puts recipe ingredients on the list, without the pantry and without what is on it already
 * (BR-REC-69..71), and says what happened.
 */
export function addToList(shopping: ShoppingState, entries: KeyedContribution[], pantry: string[], categoryOf: CategoryOf) {
  const { toAdd, inPantry } = splitPantry(entries, pantry);
  const { operations, ingredients } = addOperations(shopping.items ?? [], toAdd, newId, categoryOf);
  shopping.change(operations);
  const skipped = [...new Set(inPantry.map((entry) => entry.key))];
  const added = ingredients ? `${ingredients} ${ingredients === 1 ? "ingrediënt" : "ingrediënten"} op de boodschappenlijst gezet.` : "Alles stond al op de boodschappenlijst.";
  return skipped.length ? `${added} Niet toegevoegd (basisvoorraad): ${skipped.join(", ")}.` : added;
}

/** "Maak boodschappenlijst": the days of the week with dishes, all ticked; the pantry apart. */
export function MakeListSheet({ monday, planItems, recipes, variants, shopping, pantry, categoryOf, onDone, onClose }: {
  monday: string;
  planItems: PlanItem[];
  recipes: Recipe[];
  /** Healthier proposals per recipe: a dish planned as "gezonder" uses its swaps (fase 2). */
  variants?: Map<string, Variant>;
  shopping: ShoppingState;
  pantry: string[];
  categoryOf: CategoryOf;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const days = weekDays(monday);
  const byId = useMemo(() => new Map(recipes.map((recipe) => [recipe.id, recipe])), [recipes]);
  const withDishes = days.filter((day) => itemsOfDay(planItems, day).some((item) => byId.has(item.receptId)));
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(withDishes));
  const [extra, setExtra] = useState<Set<string>>(new Set());

  const requests: RecipeRequest[] = planItems
    .filter((item) => chosen.has(item.datum) && byId.has(item.receptId))
    .map((item): RecipeRequest => {
      const recipe = byId.get(item.receptId)!;
      const variant = item.versie === "gezonder" ? variants?.get(item.receptId) : undefined;
      return { recipe: variant ? variantRecipe(recipe, variant) : recipe, porties: item.porties, soort: "planning", datum: item.datum, moment: item.moment };
    });
  const entries = contributionsFor(requests);
  const { toAdd, inPantry } = splitPantry(entries, pantry);
  const pantryKeys = [...new Set(inPantry.map((entry) => entry.key))];
  const selected = [...toAdd, ...inPantry.filter((entry) => extra.has(entry.key))];
  const preview = addOperations(shopping.items ?? [], selected, newId, categoryOf);

  function add() {
    shopping.change(preview.operations);
    onDone(preview.ingredients ? `${preview.ingredients} ${preview.ingredients === 1 ? "ingrediënt" : "ingrediënten"} op de boodschappenlijst gezet.` : "Alles stond al op de boodschappenlijst.");
  }

  return (
    <Sheet
      open
      title="Maak boodschappenlijst"
      onClose={onClose}
      footer={(
        <button type="button" className="button-primary is-block" disabled={preview.ingredients === 0} onClick={add}>
          {preview.ingredients === 0 ? "Alles staat al op de lijst" : `Voeg ${preview.ingredients} ${preview.ingredients === 1 ? "ingrediënt" : "ingrediënten"} toe${preview.newLines ? ` (${preview.newLines} ${preview.newLines === 1 ? "nieuwe lijn" : "nieuwe lijnen"})` : ""}`}
        </button>
      )}
    >
      <fieldset className="shop-days">
        <legend>Voor welke dagen?</legend>
        {days.map((day) => {
          const has = withDishes.includes(day);
          return (
            <label key={day} className={has ? undefined : "is-empty"}>
              <input
                type="checkbox"
                disabled={!has}
                checked={chosen.has(day)}
                onChange={() => setChosen((current) => {
                  const next = new Set(current);
                  if (next.has(day)) next.delete(day);
                  else next.add(day);
                  return next;
                })}
              />
              {capitalize(dayLabel(day))}{!has && <small> · niets gepland</small>}
            </label>
          );
        })}
      </fieldset>
      {pantryKeys.length > 0 && (
        <div className="shop-pantry">
          <p className="recipe-help">Niet op de lijst (basisvoorraad):</p>
          <ul>
            {pantryKeys.map((key) => (
              <li key={key}>
                <button
                  type="button"
                  className={`recipe-chip${extra.has(key) ? " is-active" : ""}`}
                  aria-pressed={extra.has(key)}
                  onClick={() => setExtra((current) => {
                    const next = new Set(current);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })}
                >
                  {extra.has(key) ? `${key} · toch toevoegen` : key}
                </button>
              </li>
            ))}
          </ul>
          <p className="recipe-help">Tik op een ingrediënt om het toch toe te voegen.</p>
        </div>
      )}
    </Sheet>
  );
}

/** One line: the tick box, and the text that opens the details. */
function ShoppingRow({ item, onCheck, onOpen }: { item: ShoppingItem; onCheck: (value: boolean) => void; onOpen: () => void }) {
  const { tekst, omgerekend, optioneel } = quantityOf(item.bijdragen);
  const sources = sourcesOf(item.bijdragen);
  const notes = [sources, optioneel ? "optioneel" : null, omgerekend ? "omgerekend" : null].filter(Boolean).join(" · ");
  return (
    <li className={`shop-row${item.afgevinkt ? " is-checked" : ""}`}>
      <label className="shop-check">
        <input type="checkbox" checked={item.afgevinkt} onChange={(event) => onCheck(event.target.checked)} aria-label={`${item.naam} ${item.afgevinkt ? "terugzetten" : "afvinken"}`} />
      </label>
      <button type="button" className="shop-line" onClick={onOpen} aria-label={`Details van ${item.naam}`}>
        <span className="shop-name"><strong>{item.naam}</strong>{tekst && <span> {tekst}</span>}</span>
        {notes && <small>{notes}</small>}
      </button>
    </li>
  );
}

/** Details of a line: where it comes from, the shop category (remembered) and delete. */
function ItemSheet({ item, onCategory, onDelete, onClose }: { item: ShoppingItem; onCategory: (value: ShopCategory) => void; onDelete: () => void; onClose: () => void }) {
  const [category, setCategory] = useState<ShopCategory>(item.categorie);
  const { tekst } = quantityOf(item.bijdragen);
  return (
    <Sheet
      open
      title={item.naam}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="button-ghost" onClick={onDelete}>Verwijderen</button>
          <button type="button" className="button-primary" onClick={() => { if (category !== item.categorie) onCategory(category); onClose(); }}>Bewaren</button>
        </>
      )}
    >
      {tekst && <p className="plan-chosen"><strong>{tekst}</strong></p>}
      <ul className="shop-sources">
        {item.bijdragen.map((entry) => (
          <li key={entry.sleutel}>
            <span>{contributionLabel(entry)}</span>
            {entry.soort !== "los" && <small>{entry.tekst}{entry.optioneel ? " · optioneel" : ""}{entry.omgerekend ? " · omgerekend" : ""}</small>}
          </li>
        ))}
      </ul>
      <label className="shop-category">
        Winkelcategorie{item.categorieHerkomst === "geschat" && category === item.categorie ? " (geschat)" : ""}
        <select value={category} onChange={(event) => setCategory(event.target.value as ShopCategory)}>
          {CATEGORIES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      {item.key && <p className="recipe-help">Je keuze wordt onthouden voor {item.key}.</p>}
    </Sheet>
  );
}

const UNDO_MS = 5000;

export function ShoppingList({ shopping, settings, categoryOf }: { shopping: ShoppingState; settings: SettingsState; categoryOf: CategoryOf }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState<ShoppingItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // "Lijst leegmaken" waits 5 s, so "Ongedaan maken" needs nothing from the server.
  const [clearing, setClearing] = useState<{ ids: string[]; label: string } | null>(null);
  const clearTimer = useRef<number | null>(null);
  const clearingRef = useRef(clearing);
  clearingRef.current = clearing;
  const { change } = shopping;

  const commitClear = useCallback(() => {
    if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    clearTimer.current = null;
    const pending = clearingRef.current;
    if (pending) change([{ type: "deleteMany", ids: pending.ids }]);
    setClearing(null);
  }, [change]);
  // Leaving the screen within the 5 s still clears the list.
  useEffect(() => () => {
    if (clearTimer.current !== null) {
      window.clearTimeout(clearTimer.current);
      const pending = clearingRef.current;
      if (pending) change([{ type: "deleteMany", ids: pending.ids }]);
    }
  }, [change]);

  const hidden = useMemo(() => new Set(clearing?.ids ?? []), [clearing]);
  const items = (shopping.items ?? []).filter((item) => !hidden.has(item.id));
  const { groups, open: toGet, inCart } = groupedList(items);
  const now = () => new Date().toISOString();

  function clear(ids: string[], label: string) {
    if (clearing) commitClear();
    setNotice(null);
    setClearing({ ids, label });
    clearTimer.current = window.setTimeout(commitClear, UNDO_MS);
  }

  function undo() {
    if (clearTimer.current !== null) window.clearTimeout(clearTimer.current);
    clearTimer.current = null;
    setClearing(null);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const item = looseItem(text, newId(), categoryOf);
    if (!item) return;
    change([{ type: "add", item }]);
    setText("");
    setNotice(null);
  }

  async function share() {
    const body = shareText(items);
    setNotice(null);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Boodschappen", text: body });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(body);
      setNotice("Gekopieerd: plak de lijst waar je wilt.");
    } catch {
      setNotice("Delen lukte niet op dit toestel.");
    }
  }

  return (
    <div className="shop-list">
      <div className="shop-head">
        <h3 aria-live="polite">{toGet === 0 ? "Niets te halen" : `${toGet} te halen`}</h3>
      </div>
      <PlanStatus planning={shopping} />
      <form className="shop-add" onSubmit={add}>
        <label className="visually-hidden" htmlFor="shop-add-input">Iets toevoegen</label>
        <input id="shop-add-input" type="text" value={text} onChange={(event) => setText(event.target.value)} placeholder="Iets toevoegen, bv. 2 rollen wc-papier" maxLength={80} autoComplete="off" autoCorrect="off" enterKeyHint="done" />
        <button type="submit" className="button-primary" aria-label="Toevoegen" disabled={!text.trim()}>+</button>
      </form>
      {clearing && (
        <p className="plan-status" role="status">
          {clearing.label}{" "}
          <button type="button" className="button-ghost" onClick={undo}>Ongedaan maken</button>
        </p>
      )}
      {notice && <p className="recipe-help" role="status">{notice}</p>}
      {groups.length === 0 && inCart.length === 0 ? (
        <p className="empty-state">De lijst is leeg. Maak een lijst vanuit je week, of typ hierboven iets.</p>
      ) : groups.length === 0 ? (
        <p className="empty-state">Alles zit in je kar.</p>
      ) : (
        groups.map((group) => (
          <section key={group.id} className="shop-group" aria-label={group.label}>
            <h4>{group.label}</h4>
            <ul>
              {group.items.map((item) => (
                <ShoppingRow key={item.id} item={item} onOpen={() => setOpen(item)} onCheck={(value) => change([{ type: "check", id: item.id, afgevinkt: value, tijdstip: now() }])} />
              ))}
            </ul>
          </section>
        ))
      )}
      {inCart.length > 0 && (
        <details className="shop-cart">
          <summary>In je kar ({inCart.length})</summary>
          <ul>
            {inCart.map((item) => (
              <ShoppingRow key={item.id} item={item} onOpen={() => setOpen(item)} onCheck={(value) => change([{ type: "check", id: item.id, afgevinkt: value, tijdstip: now() }])} />
            ))}
          </ul>
          <button type="button" className="button-ghost" onClick={() => clear(inCart.map((item) => item.id), `${inCart.length} afgevinkte ${inCart.length === 1 ? "lijn" : "lijnen"} verwijderd.`)}>Afgevinkte verwijderen</button>
        </details>
      )}
      {items.length > 0 && (
        <div className="plan-week-foot">
          <button type="button" className="button-ghost" onClick={() => void share()}>Delen</button>
          <button
            type="button"
            className="button-ghost"
            onClick={() => { if (window.confirm(`De hele lijst leegmaken (${items.length} ${items.length === 1 ? "lijn" : "lijnen"})?`)) clear(items.map((item) => item.id), "Lijst leeggemaakt."); }}
          >
            Lijst leegmaken
          </button>
        </div>
      )}
      {open && (
        <ItemSheet
          key={open.id}
          item={open}
          onCategory={(categorie) => {
            change([{ type: "update", id: open.id, categorie, tijdstip: now() }]);
            if (open.key) settings.change([{ type: "setCategory", key: open.key, categorie }]);
            setNotice(`${open.naam} staat nu bij ${CATEGORY_LABEL[categorie]}.`);
          }}
          onDelete={() => { change([{ type: "delete", id: open.id }]); setOpen(null); }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
