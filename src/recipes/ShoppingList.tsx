// The shopping list (v2, fase 1b; docs/recepten.md §15): one list per category in shop order,
// a large tick box per line, and what is ticked off sinks to "In je kar". It works from the copy on
// the device when the server sleeps or there is no network; changes are saved later.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { LibraryEntry, Recipe } from "../types";
import { Icon } from "../components/Icon";
import { showToast } from "../components/Toast";
import { Sheet } from "./Sheet";
import { SyncStatus } from "./SyncStatus";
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
  shortSourcesOf,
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
  return skipped.length ? `${added} Niet op de lijst: ${skipped.join(", ")} (basisvoorraad).` : added;
}

/** "Maak boodschappenlijst": the days of the week with dishes, all ticked; the pantry apart. */
export function MakeListSheet({ monday, planItems, recipes, variants, shopping, pantry, categoryOf, onDone, onClose, onSettings }: {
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
  /** Opens Instellingen, where the pantry is changed. */
  onSettings?: () => void;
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
    const left = pantryKeys.filter((key) => !extra.has(key));
    const added = preview.ingredients ? `${preview.ingredients} ${preview.ingredients === 1 ? "ingrediënt" : "ingrediënten"} op de boodschappenlijst gezet.` : "Alles stond al op de boodschappenlijst.";
    onDone(left.length ? `${added} Niet op de lijst: ${left.join(", ")} (basisvoorraad).` : added);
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
          <p className="recipe-help">Niet op de lijst: {pantryKeys.join(", ")} (basisvoorraad).</p>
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
          <p className="recipe-help">
            Tik op een ingrediënt om het toch toe te voegen.
            {onSettings && <> <button type="button" className="recipe-link-button" onClick={onSettings}>Basisvoorraad aanpassen</button></>}
          </p>
        </div>
      )}
    </Sheet>
  );
}

/** One line: the tick box, and the text that opens the details. */
const SETTLE_MS = 1000;

function ShoppingRow({ item, onCheck, onOpen }: { item: ShoppingItem; onCheck: (value: boolean) => void; onOpen: () => void }) {
  const { tekst, omgerekend, optioneel } = quantityOf(item.bijdragen);
  const sources = shortSourcesOf(item.bijdragen);
  const notes = [sources, optioneel ? "optioneel" : null, omgerekend ? "omgerekend" : null].filter(Boolean).join(" · ");
  // A ticked line stays in place, struck through, for a second before it moves to "In je kar":
  // you see that it worked, and a wrong tap is easy to undo (UX report UC20).
  const [settling, setSettling] = useState(false);
  const timer = useRef<number | null>(null);
  const onCheckRef = useRef(onCheck);
  onCheckRef.current = onCheck;
  useEffect(() => () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      onCheckRef.current(true);
    }
  }, []);
  function toggle(value: boolean) {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      setSettling(false);
      if (!value) return;
    }
    if (value && !item.afgevinkt) {
      setSettling(true);
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setSettling(false);
        onCheckRef.current(true);
      }, SETTLE_MS);
      return;
    }
    onCheck(value);
  }
  const checked = item.afgevinkt || settling;
  return (
    <li className={`shop-row${checked ? " is-checked" : ""}`}>
      <label className="shop-check">
        <input type="checkbox" checked={checked} onChange={(event) => toggle(event.target.checked)} aria-label={`${item.naam} ${checked ? "terugzetten" : "afvinken"}`} />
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
  const choose = (value: ShopCategory) => {
    if (value === category) return;
    setCategory(value);
    onCategory(value);
  };
  return (
    <Sheet
      open
      title={item.naam}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="button-ghost is-danger" onClick={onDelete}>Verwijderen</button>
          <button type="button" className="button-primary" onClick={onClose}>Klaar</button>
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
      <fieldset className="shop-category">
        <legend>Winkelcategorie{item.categorieHerkomst === "geschat" && category === item.categorie ? " (geschat)" : ""}</legend>
        <div className="recipe-chips">
          {CATEGORIES.map((entry) => (
            <button key={entry.id} type="button" className={`recipe-chip${category === entry.id ? " is-active" : ""}`} aria-pressed={category === entry.id} onClick={() => choose(entry.id)}>
              {entry.label}
            </button>
          ))}
        </div>
      </fieldset>
      {item.key && <p className="recipe-help">Je keuze wordt meteen bewaard en onthouden voor {item.key}.</p>}
    </Sheet>
  );
}

export function ShoppingList({ shopping, settings, categoryOf, onSettings }: { shopping: ShoppingState; settings: SettingsState; categoryOf: CategoryOf; onSettings?: () => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState<ShoppingItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Clearing waits 5 s behind a toast, so "Ongedaan maken" needs nothing from the server.
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const { change } = shopping;

  const hidden = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const items = (shopping.items ?? []).filter((item) => !hidden.has(item.id));
  const { groups, open: toGet, inCart } = groupedList(items);
  const now = () => new Date().toISOString();

  function clear(ids: string[], label: string) {
    setNotice(null);
    setHiddenIds((current) => [...current, ...ids]);
    const show = () => setHiddenIds((current) => current.filter((id) => !ids.includes(id)));
    showToast({
      message: label,
      onUndo: show,
      onExpire: () => {
        change([{ type: "deleteMany", ids }]);
        show();
      },
    });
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
        if (inCart.length) setNotice(`Gedeeld. ${inCart.length} al in je kar, niet gedeeld.`);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(body);
      setNotice(`Gekopieerd: plak de lijst waar je wilt.${inCart.length ? ` (${inCart.length} al in je kar, niet gedeeld.)` : ""}`);
    } catch {
      setNotice("Delen lukte niet op dit toestel.");
    }
  }

  return (
    <div className="shop-list">
      <div className="shop-head">
        <h3 aria-live="polite">{shopping.items === null ? "Lijst laden…" : toGet === 0 ? "Niets te halen" : `${toGet} te halen`}</h3>
        {onSettings && (
          <button type="button" className="icon-button" aria-label="Instellingen: basisvoorraad en categorieën" title="Instellingen" onClick={onSettings}>
            <Icon name="settings" size={20} />
          </button>
        )}
      </div>
      <SyncStatus state={shopping} />
      <form className="shop-add" onSubmit={add}>
        <label className="visually-hidden" htmlFor="shop-add-input">Iets toevoegen</label>
        <input id="shop-add-input" type="text" value={text} onChange={(event) => setText(event.target.value)} placeholder="Iets toevoegen, bv. 2 rollen wc-papier" maxLength={80} autoComplete="off" autoCorrect="off" enterKeyHint="done" />
        <button type="submit" className="button-primary" aria-label="Toevoegen" disabled={!text.trim()}>+</button>
      </form>
      {notice && <p className="recipe-help" role="status">{notice}</p>}
      {shopping.items === null ? (
        <p className="empty-state" role="status"><span className="loader" /> Lijst laden…</p>
      ) : groups.length === 0 && inCart.length === 0 ? (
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
        </details>
      )}
      {inCart.length > 0 && (
        <button type="button" className="button-ghost shop-cart-clear" onClick={() => clear(inCart.map((item) => item.id), `${inCart.length} afgevinkte ${inCart.length === 1 ? "lijn" : "lijnen"} verwijderd.`)}>Afgevinkte verwijderen</button>
      )}
      {items.length > 0 && (
        <div className="plan-week-foot">
          <button type="button" className="button-ghost" onClick={() => void share()}>Delen</button>
          <button
            type="button"
            className="button-ghost"
            onClick={() => clear(items.map((item) => item.id), `Lijst leeggemaakt (${items.length} ${items.length === 1 ? "lijn" : "lijnen"}).`)}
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
            showToast({ message: `${open.naam} staat nu bij ${CATEGORY_LABEL[categorie]}.` });
          }}
          onDelete={() => { clear([open.id], `${open.naam} verwijderd.`); setOpen(null); }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
