import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import type { Recipe } from "../types";
import { canonical, ingredientSuggestions, matchingSuggestions, whatCanIMake, type MatchState } from "./pantry";

const STORAGE_KEY = "northstar.recepten.maken";

interface Settings {
  selected: string[];
  minimum: number;
  /** Only the old pantry of this browser, kept until it is moved to the server once (useSettings). */
  pantry?: unknown[];
}

const DEFAULTS: Settings = { selected: [], minimum: 3 };

/** Your choice is kept on this device, so it is there again next time (BR-REC-31). */
function loadSettings(): Settings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<Settings> | null;
    if (!stored) return DEFAULTS;
    const list = (value: unknown, fallback: string[]) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string").slice(0, 100) : fallback);
    const minimum = typeof stored.minimum === "number" && stored.minimum >= 1 && stored.minimum <= 10 ? Math.round(stored.minimum) : DEFAULTS.minimum;
    // The pantry that used to be stored here too is kept for the one-time move to the server (useSettings).
    return { ...(Array.isArray(stored.pantry) ? { pantry: stored.pantry } : {}), selected: list(stored.selected, []), minimum };
  } catch {
    return DEFAULTS;
  }
}

const MISSING_SHOWN = 5;

const STATE_TEXT: Record<Exclude<MatchState, "voorraad">, { mark: string; label: string }> = {
  heb: { mark: "✓", label: "heb je" },
  bijna: { mark: "≈", label: "bijna: iets gelijkaardigs" },
  mist: { mark: "✗", label: "ontbreekt" },
};

/** An input that adds names as chips, with suggestions from your own recipes. */
export function IngredientPicker({ label, values, suggestions, onChange, placeholder }: { label: string; values: string[]; suggestions: string[]; onChange: (values: string[]) => void; placeholder: string }) {
  const [text, setText] = useState("");
  const id = useId();
  const typed = text.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60);
  const matches = matchingSuggestions(text, suggestions, values);

  // Kept as you typed it ("kippenborst"); matching uses the canonical name, so no double chips.
  function add(name: string) {
    const clean = name.trim().toLowerCase().replace(/\s+/g, " ");
    const key = canonical(clean);
    if (key && !values.some((value) => canonical(value) === key)) onChange([...values, clean]);
    setText("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (text.trim()) add(text);
    }
  }

  return (
    <div className="recipe-picker">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown} placeholder={placeholder} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" maxLength={60} />
      {matches.length > 0 && (
        <ul className="recipe-picker-suggestions" aria-label="Suggesties">
          {matches.map((name) => <li key={name}><button type="button" onClick={() => add(name)}>{name}</button></li>)}
        </ul>
      )}
      {typed && !matches.includes(typed) && !values.some((value) => canonical(value) === canonical(typed)) && (
        <button type="button" className="button-ghost recipe-picker-add" onClick={() => add(text)}>"{typed}" toevoegen</button>
      )}
      {values.length > 0 && (
        <ul className="recipe-picker-chosen" aria-label={`Gekozen: ${label.replace(/\?$/, "")}`}>
          {values.map((name) => (
            <li key={name}>
              {name}
              <button type="button" aria-label={`${name} weghalen`} onClick={() => onChange(values.filter((entry) => entry !== name))}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WhatCanIMake({ recipes, libraryKeys, pantry, onSettings, onAddMissing, onOpen, onBack }: {
  recipes: Recipe[];
  libraryKeys: Iterable<string>;
  /** The shared pantry (instellingen.json, BR-REC-76). */
  pantry: string[];
  /** Opens Instellingen, where the pantry is changed. */
  onSettings: () => void;
  /** "Ontbrekende op lijst": the missing ingredients of a recipe on the shopping list. */
  onAddMissing?: (recipe: Recipe, ingredientIds: string[]) => string;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const { selected, minimum } = settings;
  const [added, setAdded] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const update = (changes: Partial<Settings>) => setSettings((current) => ({ ...current, ...changes }));

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Private mode: the choice is simply not remembered.
    }
  }, [settings]);

  const suggestions = useMemo(() => ingredientSuggestions(recipes, libraryKeys), [recipes, libraryKeys]);
  // "Iets nieuws": only recipes you have not eaten yet (BR-REC-55); not remembered, a choice per visit.
  const [onlyNew, setOnlyNew] = useState(false);
  const results = useMemo(() => whatCanIMake(onlyNew ? recipes.filter((recipe) => !recipe.gegeten) : recipes, selected, pantry, minimum), [recipes, selected, pantry, minimum, onlyNew]);

  return (
    <div className="recipe-make">
      <button type="button" className="button-ghost recipe-back" onClick={onBack}>← Alle recepten</button>
      <IngredientPicker label="Wat heb je in huis?" values={selected} suggestions={suggestions} onChange={(values) => update({ selected: values })} placeholder="bv. kipfilet, paprika" />
      <div className="recipe-make-settings">
        <div className="recipe-stepper" role="group" aria-label="Minimum aantal ingrediënten">
          <span>Minstens</span>
          <button type="button" className="button-ghost" aria-label="Eén minder" disabled={minimum <= 1} onClick={() => update({ minimum: minimum - 1 })}>−</button>
          <output aria-live="polite">{minimum}</output>
          <button type="button" className="button-ghost" aria-label="Eén meer" disabled={minimum >= 10} onClick={() => update({ minimum: minimum + 1 })}>+</button>
          <span>van je ingrediënten (✓ of ≈)</span>
        </div>
        <button type="button" className={`recipe-chip${onlyNew ? " is-active" : ""}`} aria-pressed={onlyNew} onClick={() => setOnlyNew((value) => !value)}>Iets nieuws</button>
        {selected.length > 0 && <button type="button" className="button-ghost" onClick={() => update({ selected: [] })}>Alles wissen</button>}
      </div>
      <p className="recipe-help recipe-pantry-line">
        Basisvoorraad telt niet mee ({pantry.length}: {pantry.slice(0, 4).join(", ")}{pantry.length > 4 ? ", …" : ""}).{" "}
        <button type="button" className="recipe-link-button" onClick={onSettings}>Aanpassen</button>
      </p>

      <p className="visually-hidden" role="status" aria-live="polite">{selected.length ? `${results.length} recepten` : ""}</p>
      {!selected.length ? (
        <p className="empty-state">Kies wat je in huis hebt; recepten met minstens {minimum} daarvan verschijnen hier.</p>
      ) : !results.length ? (
        <p className="empty-state">Geen {onlyNew ? "nieuw " : ""}recept met minstens {minimum} van je ingrediënten. Verlaag het aantal{onlyNew ? ", zet \"Iets nieuws\" uit" : ""} of voeg ingrediënten toe.</p>
      ) : (
        <ul className="recipe-make-results">
          {results.map((match) => {
            const counted = match.ingredients.filter((entry) => entry.state !== "voorraad");
            const shown = (state: MatchState, optional = false) => [...new Set(counted.filter((entry) => entry.state === state && entry.ingredient.optioneel === optional).map((entry) => entry.ingredient.naam.waarde))];
            return (
              <li key={match.recipe.id}>
                <a href={`/recepten/${match.recipe.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); onOpen(match.recipe.id); }}>
                  <strong>{match.recipe.titel.waarde}{!match.recipe.gegeten && <span className="recipe-status-badge">Nog te proberen</span>}</strong>
                  <small>
                    {match.have} ✓{match.close > 0 && ` · ${match.close} bijna`} · {match.missing === 0 ? "niets ontbreekt" : `${match.missing} ontbreken`}
                  </small>
                </a>
                <ul className="recipe-make-ingredients">
                  {(["heb", "bijna", "mist"] as const).map((state) => {
                    // Long recipes: the first missing ones, and how many more.
                    const names = shown(state);
                    const visible = state === "mist" && !open[match.recipe.id] ? names.slice(0, MISSING_SHOWN) : names;
                    return [
                      ...visible.map((name) => (
                        <li key={`${state}-${name}`} className={`is-${state}`}>
                          <span aria-hidden="true">{STATE_TEXT[state].mark}</span> {name}<span className="visually-hidden"> ({STATE_TEXT[state].label})</span>
                        </li>
                      )),
                      ...(visible.length < names.length ? [
                        <li key={`${state}-meer`}><button type="button" className="recipe-link-button" onClick={() => setOpen((current) => ({ ...current, [match.recipe.id]: true }))}>+{names.length - visible.length} meer</button></li>,
                      ] : []),
                    ];
                  })}
                  {shown("heb", true).concat(shown("bijna", true)).map((name) => <li key={`opt-${name}`} className="is-heb"><span aria-hidden="true">✓</span> {name} <small>(optioneel)</small></li>)}
                  {shown("mist", true).map((name) => <li key={`optmist-${name}`} className="is-optional"><span aria-hidden="true">–</span> {name} <small>(optioneel, ontbreekt)</small></li>)}
                </ul>
                {onAddMissing && match.missing > 0 && (added[match.recipe.id]
                  ? <p className="recipe-help" role="status">{added[match.recipe.id]}</p>
                  : <button type="button" className="button-ghost recipe-make-shop" onClick={() => setAdded((current) => ({ ...current, [match.recipe.id]: onAddMissing(match.recipe, match.ingredients.filter((entry) => entry.state === "mist" && !entry.ingredient.optioneel).map((entry) => entry.ingredient.id)) }))}>Ontbrekende op lijst</button>)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
