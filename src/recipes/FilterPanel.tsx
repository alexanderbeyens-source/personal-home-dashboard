// The tag filters of the recipe list, in a panel (BR-REC-53): a sheet from the bottom on a
// phone, a side panel on larger screens. A native <dialog>, so focus, Escape and the
// background are handled by the browser.

import { useEffect, useRef } from "react";
import type { TagCategorie } from "../types";
import { TAG_CATEGORIES, tagLabel } from "./tags";

export interface TagOption {
  naam: string;
  categorie: TagCategorie;
  count: number;
}

export function FilterPanel({ open, options, selected, resultCount, onToggle, onClear, onClose }: {
  open: boolean;
  options: TagOption[];
  selected: string[];
  /** How many recipes the current filters show. */
  resultCount: number;
  onToggle: (naam: string) => void;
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
        <p className="recipe-help">Binnen een groep volstaat één tag; over groepen heen moeten ze allemaal kloppen.</p>
        {groups.length ? groups.map((group) => (
          <fieldset key={group.key} className="recipe-filter-group">
            <legend>{group.label}</legend>
            <div className="recipe-filter-options">
              {group.options.map((option) => {
                const active = selected.includes(option.naam);
                return (
                  <button key={option.naam} type="button" className={`recipe-chip${active ? " is-active" : ""}`} aria-pressed={active} onClick={() => onToggle(option.naam)}>
                    {tagLabel(option.naam)} <span className="recipe-chip-count" aria-label={`${option.count} recepten`}>{option.count}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )) : <p className="empty-state">Nog geen tags in je recepten.</p>}
        <footer className="recipe-filter-foot">
          <button type="button" className="button-ghost" onClick={onClear} disabled={!selected.length}>Wis tags</button>
          <button type="button" className="button-primary" onClick={onClose}>{resultCount === 1 ? "Toon 1 recept" : `Toon ${resultCount} recepten`}</button>
        </footer>
      </div>
    </dialog>
  );
}
