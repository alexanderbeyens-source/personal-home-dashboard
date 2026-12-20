import { useEffect, useId, useRef, useState } from "react";
import { showToast } from "../components/Toast";
import { useWakeLock } from "../recipes/useWakeLock";
import {
  KG_STEP,
  counters,
  formatKg,
  formatSeconds,
  formatSet,
  parseNumber,
  validKg,
  validReps,
  type FitnessDoc,
  type Session,
  type WorkoutSet,
} from "./model";
import type { RestTimer } from "./useRestTimer";
import type { FitnessState } from "./useFitness";

/** A number field with big − and + buttons on both sides (easy with one thumb between sets). */
export function Stepper({ label, value, onChange, step, decimal, unit, invalid }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  step: number;
  decimal: boolean;
  unit?: string;
  invalid?: boolean;
}) {
  const id = useId();
  const shift = (direction: 1 | -1) => {
    const current = parseNumber(value) ?? 0;
    const next = Math.max(decimal ? 0 : 1, Math.round((current + direction * step) * 100) / 100);
    onChange(String(next).replace(".", ","));
  };
  return (
    <div className={`fit-stepper${invalid ? " is-invalid" : ""}`}>
      <label htmlFor={id}>{label}{unit && <span className="fit-stepper-unit"> ({unit})</span>}</label>
      <div className="fit-stepper-row">
        <button type="button" className="fit-step" aria-label={`${label}: ${step.toLocaleString("nl-BE")} minder`} onClick={() => shift(-1)}>−</button>
        <div className="fit-stepper-field">
          <input
            id={id}
            type="text"
            inputMode={decimal ? "decimal" : "numeric"}
            enterKeyHint="done"
            autoComplete="off"
            value={value}
            aria-invalid={invalid || undefined}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => onChange(event.target.value.replace(/[^\d.,]/g, ""))}
          />
        </div>
        <button type="button" className="fit-step" aria-label={`${label}: ${step.toLocaleString("nl-BE")} meer`} onClick={() => shift(1)}>+</button>
      </div>
    </div>
  );
}

/** Weight and reps as text fields (so "52,5" can be typed), checked the way the server checks them. */
export function useSetFields(initial: { kg: number; reps: number } | null) {
  const [kg, setKg] = useState(() => (initial ? String(initial.kg).replace(".", ",") : ""));
  const [reps, setReps] = useState(() => (initial ? String(initial.reps) : ""));
  const kgValue = parseNumber(kg);
  const repsValue = parseNumber(reps);
  return {
    kg,
    reps,
    setKg,
    setReps,
    reset: (value: { kg: number; reps: number } | null) => {
      setKg(value ? String(value.kg).replace(".", ",") : "");
      setReps(value ? String(value.reps) : "");
    },
    kgValue,
    repsValue,
    kgOk: validKg(kgValue),
    repsOk: validReps(repsValue),
  };
}

/** One logged set: tap to change or delete it. */
export function SetRow({ set, number, record, onEdit }: { set: WorkoutSet; number: number; record: boolean; onEdit: (set: WorkoutSet) => void }) {
  return (
    <li>
      <button type="button" className="fit-set-row" onClick={() => onEdit(set)}>
        <span className="fit-set-number">Set {number}</span>
        <span className="fit-set-value">{formatSet(set)}</span>
        {record && <span className="fit-badge">Record</span>}
        <span className="fit-set-edit"><span aria-hidden="true">›</span><span className="visually-hidden">Wijzigen</span></span>
      </button>
    </li>
  );
}

/** Change or delete a set (a dialog; deleting can be undone from the message that follows). */
export function SetEditor({ target, state, exerciseName, onClose }: {
  target: { session: Session; set: WorkoutSet } | null;
  state: FitnessState;
  exerciseName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fields = useSetFields(target ? target.set : null);
  const { reset } = fields;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (target) {
      reset(target.set);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) dialog.close();
    // Only when another set is opened: the rest timer re-renders every 250 ms, and that must not
    // undo what you are typing.
  }, [target?.set.id]);

  const save = () => {
    if (!target || !fields.kgOk || !fields.repsOk) return;
    const changes: { kg?: number; reps?: number } = {};
    if (fields.kgValue !== target.set.kg) changes.kg = fields.kgValue!;
    if (fields.repsValue !== target.set.reps) changes.reps = fields.repsValue!;
    if (Object.keys(changes).length) state.updateSet(target.session.id, target.set.id, changes);
    onClose();
  };

  const remove = () => {
    if (!target) return;
    const { session, set } = target;
    state.deleteSet(session.id, set.id);
    onClose();
    showToast({ message: `Set verwijderd (${formatSet(set)})`, onUndo: () => state.restoreSet(session.id, set) });
  };

  return (
    <dialog
      ref={ref}
      className="confirm-dialog fit-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {target && (
        <form className="confirm-inner" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <h2 id={titleId}>Set wijzigen · {exerciseName}</h2>
          <div className="fit-inputs">
            <Stepper label="Gewicht" unit="kg" value={fields.kg} onChange={fields.setKg} step={KG_STEP} decimal invalid={!fields.kgOk} />
            <Stepper label="Reps" value={fields.reps} onChange={fields.setReps} step={1} decimal={false} invalid={!fields.repsOk} />
          </div>
          {(!fields.kgOk || !fields.repsOk) && <p className="book-error" role="alert">{!fields.kgOk ? "Gewicht: een getal tussen 0 en 1000 kg." : "Reps: een geheel getal vanaf 1."}</p>}
          <div className="confirm-actions fit-dialog-actions">
            <button type="button" className="button-danger" onClick={remove}>Verwijderen</button>
            <span className="fit-spacer" />
            <button type="button" className="button-ghost" onClick={onClose}>Annuleren</button>
            <button type="submit" className="button-primary" disabled={!fields.kgOk || !fields.repsOk}>Opslaan</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/** The big rest timer: skip, pause, +30 s. Keeps the screen on while it runs, where the browser can. */
export function RestTimerCard({ timer }: { timer: RestTimer }) {
  const runningVisible = timer.left !== null && !timer.paused && !timer.done;
  const wake = useWakeLock(runningVisible);
  if (timer.left === null) return null;
  const fraction = timer.total > 0 ? Math.min(1, Math.max(0, timer.left / timer.total)) : 0;
  return (
    <section className={`fit-timer${timer.done ? " is-done" : ""}${timer.paused ? " is-paused" : ""}`} aria-label="Rusttimer">
      <div className="fit-timer-head">
        <p className="fit-timer-label">{timer.done ? "Rust voorbij: volgende set!" : timer.paused ? "Rust gepauzeerd" : "Rust"}</p>
        <p className="fit-timer-time" role="timer" aria-live="off">{formatSeconds(timer.left)}</p>
      </div>
      <div className="fit-timer-bar" aria-hidden="true"><span style={{ width: `${fraction * 100}%` }} /></div>
      {/* Screen readers hear only the end, not every second. */}
      <p className="visually-hidden" aria-live="assertive">{timer.done ? "Rust voorbij." : ""}</p>
      <div className="fit-timer-actions">
        {!timer.done && (timer.paused
          ? <button type="button" className="button-secondary" onClick={timer.resume}>Verder</button>
          : <button type="button" className="button-secondary" onClick={timer.pause}>Pauze</button>)}
        <button type="button" className="button-secondary" onClick={() => timer.add(30)}>+30 s</button>
        <button type="button" className="button-secondary" onClick={timer.skip}>{timer.done ? "Sluiten" : "Overslaan"}</button>
      </div>
      {runningVisible && wake === "aan" && <p className="fit-timer-note">Het scherm blijft aan tot de rust voorbij is.</p>}
    </section>
  );
}

/** Sessions this week and this month. */
export function Counters({ doc, today }: { doc: FitnessDoc; today: string }) {
  const { week, month } = counters(doc, today);
  const done = doc.sessies.filter((session) => session.sets.length > 0).length;
  return (
    <div className="fit-counters">
      <div className="fit-counter"><span className="fit-counter-value">{week}</span><span className="fit-counter-label">{week === 1 ? "sessie" : "sessies"} deze week</span></div>
      <div className="fit-counter"><span className="fit-counter-value">{month}</span><span className="fit-counter-label">{month === 1 ? "sessie" : "sessies"} deze maand</span></div>
      <div className="fit-counter"><span className="fit-counter-value">{done}</span><span className="fit-counter-label">in totaal</span></div>
    </div>
  );
}

export function RecordLine({ record }: { record: { kg: number; reps: number } | undefined }) {
  return record
    ? <span className="fit-record">Record <strong>{formatKg(record.kg)} × {record.reps}</strong></span>
    : <span className="fit-record is-none">Nog geen record</span>;
}
