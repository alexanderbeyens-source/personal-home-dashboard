import { useMemo, useState } from "react";
import { LOCALE } from "../format";
import {
  DEFAULT_REST_SECONDS,
  GROUPS,
  MAX_REST_SECONDS,
  MIN_REST_SECONDS,
  formatSeconds,
  personalRecords,
  sameName,
  type Exercise,
  type FitnessDoc,
} from "./model";
import { RecordLine } from "./parts";
import { NewExerciseForm } from "./TrainingView";
import type { FitnessState } from "./useFitness";

const REST_PRESETS = [60, 90, 120, 180];

/** Your machines and exercises (rename, hide, add) and the default rest time. */
export function ExercisesView({ state, doc }: { state: FitnessState; doc: FitnessDoc }) {
  const records = useMemo(() => personalRecords(doc), [doc]);
  const [adding, setAdding] = useState(false);
  const visible = doc.oefeningen.filter((exercise) => !exercise.verborgen);
  const hidden = doc.oefeningen.filter((exercise) => exercise.verborgen);
  const groups = useMemo(() => {
    const map = new Map<string, Exercise[]>();
    for (const exercise of visible) map.set(exercise.groep || "Andere", [...(map.get(exercise.groep || "Andere") ?? []), exercise]);
    const order = (group: string) => (GROUPS.includes(group) ? GROUPS.indexOf(group) : GROUPS.length);
    return [...map.entries()].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b, LOCALE));
  }, [visible]);

  return (
    <>
      <RestSetting state={state} doc={doc} />
      <section className="fit-exercises" aria-labelledby="fit-exercises-title">
        <h2 id="fit-exercises-title">Oefeningen en toestellen</h2>
        <p className="fit-hint">Pas namen aan naar de toestellen in jouw fitness. Verbergen haalt een oefening uit de keuzelijst; je historiek blijft bewaard.</p>
        {adding
          ? <NewExerciseForm state={state} doc={doc} submitLabel="Toevoegen" onDone={() => setAdding(false)} />
          : <button type="button" className="button-secondary is-block" onClick={() => setAdding(true)}>+ Nieuwe oefening</button>}
        {groups.map(([group, list]) => (
          <div key={group}>
            <h3 className="fit-group">{group}</h3>
            <ul className="fit-exercise-list">
              {[...list].sort((a, b) => a.naam.localeCompare(b.naam, LOCALE)).map((exercise) => (
                <ExerciseRow key={exercise.id} exercise={exercise} doc={doc} state={state} record={records.get(exercise.id)} />
              ))}
            </ul>
          </div>
        ))}
        {hidden.length > 0 && (
          <>
            <h3 className="fit-group">Verborgen</h3>
            <ul className="fit-exercise-list">
              {hidden.map((exercise) => (
                <li key={exercise.id} className="fit-exercise-row">
                  <span className="fit-choice-name is-muted">{exercise.naam}</span>
                  <button type="button" className="button-ghost" onClick={() => state.updateExercise(exercise.id, { verborgen: false })}>Terugzetten</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

function ExerciseRow({ exercise, doc, state, record }: { exercise: Exercise; doc: FitnessDoc; state: FitnessState; record: { kg: number; reps: number } | undefined }) {
  const [editing, setEditing] = useState(false);
  const [naam, setNaam] = useState(exercise.naam);
  const [groep, setGroep] = useState(exercise.groep || "Andere");
  const clean = naam.replace(/\s+/g, " ").trim();
  const clash = doc.oefeningen.some((other) => other.id !== exercise.id && sameName(other.naam, clean));
  const ok = Boolean(clean) && clean.length <= 60 && !clash;

  if (!editing) {
    return (
      <li className="fit-exercise-row">
        <span className="fit-exercise-name">
          <span className="fit-choice-name">{exercise.naam}</span>
          <RecordLine record={record} />
        </span>
        <button type="button" className="button-ghost" onClick={() => { setNaam(exercise.naam); setGroep(exercise.groep || "Andere"); setEditing(true); }}>
          Wijzigen<span className="visually-hidden"> {exercise.naam}</span>
        </button>
      </li>
    );
  }

  const save = () => {
    if (!ok) return;
    const changes: { naam?: string; groep?: string } = {};
    if (clean !== exercise.naam) changes.naam = clean;
    if (groep !== exercise.groep) changes.groep = groep;
    if (Object.keys(changes).length) state.updateExercise(exercise.id, changes);
    setEditing(false);
  };

  return (
    <li className="fit-exercise-row is-editing">
      <form className="fit-new" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <label className="fit-field">
          <span>Naam</span>
          <input type="text" value={naam} autoFocus maxLength={80} onChange={(event) => setNaam(event.target.value)} />
        </label>
        <label className="fit-field">
          <span>Spiergroep</span>
          <select value={groep} onChange={(event) => setGroep(event.target.value)}>
            {[...new Set([...GROUPS, groep])].map((group) => <option key={group}>{group}</option>)}
          </select>
        </label>
        {clash && <p className="book-error" role="alert">Die naam bestaat al.</p>}
        <div className="fit-new-actions">
          <button type="button" className="button-danger" onClick={() => { state.updateExercise(exercise.id, { verborgen: true }); setEditing(false); }}>Verbergen</button>
          <span className="fit-spacer" />
          <button type="button" className="button-ghost" onClick={() => setEditing(false)}>Annuleren</button>
          <button type="submit" className="button-primary" disabled={!ok}>Opslaan</button>
        </div>
      </form>
    </li>
  );
}

function RestSetting({ state, doc }: { state: FitnessState; doc: FitnessDoc }) {
  const current = doc.instellingen.rustSeconden;
  const set = (seconds: number) => {
    const clamped = Math.min(MAX_REST_SECONDS, Math.max(MIN_REST_SECONDS, seconds));
    if (clamped !== current) state.setRest(clamped);
  };
  return (
    <section className="fit-rest-setting" aria-labelledby="fit-rest-title">
      <h2 id="fit-rest-title">Rusttijd tussen sets</h2>
      <div className="fit-rest-row">
        <button type="button" className="fit-step" aria-label="15 seconden korter" disabled={current <= MIN_REST_SECONDS} onClick={() => set(current - 15)}>−</button>
        <output className="fit-rest-value" aria-live="polite">{formatSeconds(current)}</output>
        <button type="button" className="fit-step" aria-label="15 seconden langer" disabled={current >= MAX_REST_SECONDS} onClick={() => set(current + 15)}>+</button>
      </div>
      <div className="recipe-chips fit-rest-presets" role="group" aria-label="Snel kiezen">
        {REST_PRESETS.map((seconds) => (
          <button key={seconds} type="button" className={`recipe-chip${current === seconds ? " is-active" : ""}`} aria-pressed={current === seconds} onClick={() => set(seconds)}>
            {formatSeconds(seconds)}
          </button>
        ))}
      </div>
      <p className="fit-hint">Standaard {formatSeconds(DEFAULT_REST_SECONDS)}. De timer start vanzelf na elke opgeslagen set.</p>
    </section>
  );
}
