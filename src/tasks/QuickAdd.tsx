import { useId, useMemo, useState, type FormEvent } from "react";
import { brusselsMinutes } from "../../shared/taken-herhaling.js";
import { Icon } from "../components/Icon";
import { shortDay } from "./model";
import { parseQuickAdd, type Part } from "./parse";
import type { TakenState } from "./useTaken";

const KIND_LABELS: Record<Part["kind"], string> = { datum: "Datum", tijd: "Tijd", herhaling: "Herhaling", label: "Label" };

/**
 * One field for a new task in plain Dutch (BR-TAAK-09/10). What is recognised shows below it as
 * chips; tap one to keep those words in the title. `defaultDate` is used when no date is typed
 * (the list for a day adds to that day).
 */
export function QuickAdd({ state, defaultDate = null, compact = false, autoFocus = false, onAdded }: {
  state: TakenState;
  defaultDate?: string | null;
  compact?: boolean;
  autoFocus?: boolean;
  onAdded?: () => void;
}) {
  const [text, setText] = useState("");
  const [ignored, setIgnored] = useState<string[]>([]);
  const inputId = useId();
  const hintId = useId();
  const parsed = useMemo(
    () => (text.trim() ? parseQuickAdd(text, { today: state.today, nowMinutes: brusselsMinutes(Date.now()), ignored }) : null),
    [text, ignored, state.today],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!parsed) return;
    const datum = parsed.datum ?? defaultDate;
    state.add({ titel: parsed.titel.slice(0, 500), datum, tijd: datum ? parsed.tijd : null, herhaling: parsed.herhaling, labels: parsed.labels });
    setText("");
    setIgnored([]);
    onAdded?.();
  }

  const datum = parsed?.datum ?? (parsed ? defaultDate : null);
  return (
    <form className={`taak-add${compact ? " is-compact" : ""}`} onSubmit={submit}>
      <label htmlFor={inputId} className="visually-hidden">Nieuwe taak</label>
      <div className="taak-add-row">
        <input
          id={inputId}
          type="text"
          value={text}
          maxLength={600}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="Nieuwe taak, bv. Bel mama morgen 18u @telefoon"
          aria-describedby={hintId}
          onChange={(event) => {
            setText(event.target.value);
            if (!event.target.value.trim()) setIgnored([]);
          }}
        />
        <button type="submit" className="button-primary" disabled={!parsed}>
          <Icon name="plus" size={16} /> Toevoegen
        </button>
      </div>
      <div id={hintId} className="taak-add-parsed" aria-live="polite">
        {parsed ? (
          <>
            <span className="taak-add-preview">
              <strong>{parsed.titel}</strong>
              {datum && <> · {shortDay(datum, state.today)}</>}
              {!parsed.datum && defaultDate && <> (standaard)</>}
            </span>
            {parsed.parts.map((part) => (
              <button
                key={`${part.kind}-${part.text}`}
                type="button"
                className="taak-part"
                title="Tik om als gewone tekst te houden"
                onClick={() => setIgnored((current) => [...current, part.text])}
              >
                <span className="taak-part-kind">{KIND_LABELS[part.kind]}</span> {part.text} <span aria-hidden="true">×</span>
                <span className="visually-hidden">, als tekst houden</span>
              </button>
            ))}
          </>
        ) : (
          !compact && <span className="taak-add-help">Herkent vandaag, morgen, weekdagen, 24/12, 18u, elke maandag, elke 3 dagen na voltooien en @label.</span>
        )}
      </div>
    </form>
  );
}
