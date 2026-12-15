// The filters of the recipe list, in a panel (BR-REC-53): a sheet from the bottom on a phone, a
// side panel on larger screens. Status, favourites, sorting and tags are all here, so the list
// itself starts with only the search field (UX report UC01). Every count says what a tap shows;
// a tag that would show nothing is dimmed. A native <dialog>: focus, Escape and the background
// are handled by the browser.

import { useEffect, useRef } from "react";
import type { TagCategorie } from "../types";
import type { RecipeSort, RecipeStatus } from "./recipes";
import { TAG_CATEGORIES, tagLabel } from "./tags";

export interface TagOption {
  naam: string;
  categorie: TagCategorie;
  /** How many recipes a tap on this tag would show (with the other filters). */
  count: number;
}

export const STATUS_OPTIONS: { key: RecipeStatus; label: string }[] = [
  { key: "alle", label: "Alles" },
  { key: "gegeten", label: "Gegeten" },
  { key: "proberen", label: "Nog te proberen" },
];

export const SORT_OPTIONS: { key: RecipeSort; label: string }[] = [
  { key: "nieuwste", label: "Laatst toegevoegd" },
  { key: "score", label: "Hoogste score" },
  { key: "lang-niet", label: "Lang niet meer gemaakt" },
  { key: "titel", label: "Titel A–Z" },
  { key: "tijd", label: "Snelste eerst" },
];

export function FilterPanel({ open, options, selected, status, statusCounts, favorites, favoriteCount, sort, resultCount, onToggle, onStatus, onFavorites, onSort, onClear, onClose }: {
  open: boolean;
  options: TagOption[];
  selected: string[];
  status: RecipeStatus;
  statusCounts: Record<RecipeStatus, number>;
  favorites: boolean;
  favoriteCount: number;
  sort: RecipeSort;
  /** How many recipes the current filters show. */
  resultCount: number;
  onToggle: (naam: string) => void;
  onStatus: (status: RecipeStatus) => void;
  onFavorites: (value: boolean) => void;
  onSort: (sort: RecipeSort) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const groups = TAG_CATEGORIES
    .map((category) => ({ ...category, options: options.filter((option) => option.categorie === category.key).sort((a, b) => a.naam.localeCompare(b.naam, "nl")) }))
    .filter((group) => group.options.length > 0);
  const active = selected.length > 0 || status !== "alle" || favorites;

  return (
    <dialog
      ref={ref}
      className="recipe-filter-panel"
      aria-labelledby="recipe-filter-title"
      onClose={onClose}
      // A tap on the dimmed background closes the panel.
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="recipe-filter-inner">
        <header className="recipe-filter-head">
          <h2 id="recipe-filter-title">Filters</h2>
          <button type="button" className="button-ghost" onClick={onClose}>Sluiten</button>
        </header>

        <fieldset className="recipe-filter-group">
          <legend>Status</legend>
          <div className="recipe-segmented recipe-status-filter" role="radiogroup" aria-label="Status">
            {STATUS_OPTIONS.map((option) => (
              <button key={option.key} type="button" role="radio" aria-checked={status === option.key} className={status === option.key ? "is-active" : undefined} onClick={() => onStatus(option.key)}>
                {option.label} <span className="recipe-chip-count">{statusCounts[option.key]}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="recipe-filter-group">
          <legend>Favorieten</legend>
          <div className="recipe-filter-options">
            <button type="button" className={`recipe-chip${favorites ? " is-active" : ""}`} aria-pressed={favorites} disabled={!favorites && favoriteCount === 0} onClick={() => onFavorites(!favorites)}>
              Alleen favorieten <span className="recipe-chip-count">{favoriteCount}</span>
            </button>
          </div>
        </fieldset>

        <label className="recipe-filter-group recipe-filter-sort">
          Sorteren
          <select value={sort} onChange={(event) => onSort(event.target.value as RecipeSort)}>
            {SORT_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
          </select>
        </label>

        {groups.length > 0 && <p className="recipe-help">Tags: binnen een groep volstaat één; over groepen heen moeten ze allemaal kloppen.</p>}
        {groups.map((group) => (
          <fieldset key={group.key} className="recipe-filter-group">
            <legend>{group.label}</legend>
            <div className="recipe-filter-options">
              {group.options.map((option) => {
                const on = selected.includes(option.naam);
                const none = !on && option.count === 0;
                return (
                  <button key={option.naam} type="button" className={`recipe-chip${on ? " is-active" : ""}${none ? " is-dimmed" : ""}`} aria-pressed={on} disabled={none} onClick={() => onToggle(option.naam)}>
                    {tagLabel(option.naam)} <span className="recipe-chip-count" aria-label={`${option.count} recepten`}>{option.count}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
        <footer className="recipe-filter-foot">
          <button type="button" className="button-ghost" onClick={onClear} disabled={!active}>Wis filters</button>
          <button type="button" className="button-primary" onClick={onClose}>{resultCount === 1 ? "Toon 1 recept" : `Toon ${resultCount} recepten`}</button>
        </footer>
      </div>
    </dialog>
  );
}
