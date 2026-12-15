// "Vandaag gemaakt" (BR-REC-51), in the detail screen and at the end of the cooking mode:
// counts once per day, marks the recipe as eaten, and asks for an optional score.

import { useState, type FormEvent } from "react";
import { formatScore } from "../books/books";
import type { Recipe } from "../types";
import { parseScoreInput } from "./recipes";

export function MadeToday({ recipe, today, onMade, label = "Vandaag gemaakt", showDone = true }: {
  recipe: Recipe;
  today: string;
  onMade: (score: number | null) => void;
  /** The button text, e.g. "Ja, vandaag gemaakt" in the cooking mode. */
  label?: string;
  /** Say that it was counted today; off where the status line already says so. */
  showDone?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState(recipe.score !== null ? formatScore(recipe.score) : "");
  const [error, setError] = useState<string | null>(null);

  if (recipe.gemaakt.laatst === today && !open) {
    if (!showDone) return null;
    return <p className="recipe-made-done" role="status">Vandaag gemaakt{recipe.gemaakt.aantal > 1 ? ` · ${recipe.gemaakt.aantal} keer in totaal` : ""}.</p>;
  }
  if (!open) {
    return <button type="button" className="button-ghost" onClick={() => setOpen(true)}>{label}</button>;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseScoreInput(score);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    onMade(parsed.score);
    setOpen(false);
  }

  return (
    <form className="recipe-made-form" onSubmit={submit} aria-label="Vandaag gemaakt">
      <label>
        Score <span className="recipe-muted">(optioneel, 0–10)</span>
        <input inputMode="decimal" value={score} maxLength={4} autoFocus onChange={(event) => { setScore(event.target.value); setError(null); }} aria-invalid={error ? true : undefined} />
      </label>
      {error && <p className="book-error" role="alert">{error}</p>}
      {!recipe.gegeten && <p className="recipe-help">Het recept gaat van "Nog te proberen" naar "Gegeten".</p>}
      <div className="book-actions">
        <button type="submit" className="button-primary">Bewaren</button>
        <button type="button" className="button-ghost" onClick={() => { setOpen(false); setError(null); }}>Annuleren</button>
      </div>
    </form>
  );
}
