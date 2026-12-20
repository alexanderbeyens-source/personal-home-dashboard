import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "../components/ConfirmDialog";
import { showToast } from "../components/Toast";
import { readStored, writeStored } from "../recipes/useSyncedOps";
import {
  GROUPS,
  KG_STEP,
  exerciseChoices,
  exercisesInSession,
  formatClock,
  formatDuration,
  formatKg,
  formatSessionDay,
  formatSet,
  openSession,
  personalRecords,
  prefill,
  previousTime,
  recordSetIds,
  sameName,
  wouldBeRecord,
  type Exercise,
  type FitnessDoc,
  type Session,
  type WorkoutSet,
} from "./model";
import { Counters, RecordLine, RestTimerCard, SetEditor, SetRow, Stepper, useSetFields } from "./parts";
import type { FitnessState } from "./useFitness";
import type { RestTimer } from "./useRestTimer";

/** The exercise you are on, so it is still chosen after closing the app. */
const CHOICE_KEY = "northstar:fitness-keuze";

function useChoice(session: Session | null) {
  const [choice, setChoice] = useState<{ sessieId: string; oefeningId: string } | null>(() => readStored(CHOICE_KEY, null));
  const current = session && choice?.sessieId === session.id ? choice.oefeningId : null;
  const choose = (oefeningId: string | null) => {
    const next = session && oefeningId ? { sessieId: session.id, oefeningId } : null;
    writeStored(CHOICE_KEY, next);
    setChoice(next);
  };
  return [current, choose] as const;
}

/** Ticks every 20 s for "bezig sinds … · 42 min". */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 20000);
    const onVisible = () => setNow(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

export function TrainingView({ state, doc, timer, go }: { state: FitnessState; doc: FitnessDoc; timer: RestTimer; go: (path: string) => void }) {
  const session = openSession(doc);
  const [oefeningId, choose] = useChoice(session);
  const { ask, dialog } = useConfirm();
  const now = useMinuteClock();
  const exercise = doc.oefeningen.find((entry) => entry.id === oefeningId) ?? null;

  if (!session) {
    const last = [...doc.sessies].reverse().find((entry) => entry.einde && entry.sets.length);
    return (
      <div className="fit-start">
        <button type="button" className="button-primary fit-start-button" onClick={() => { state.startSession(); timer.skip(); }}>
          Sessie starten
        </button>
        <p className="fit-start-hint">Start de sessie als je in de fitness aankomt. Ze blijft bewaard als je de app sluit.</p>
        <Counters doc={doc} today={state.today} />
        {last && (
          <p className="fit-last">
            Vorige sessie: {formatSessionDay(last.datum, state.today)} · {exercisesInSession(last).length} oefeningen, {last.sets.length} sets.{" "}
            <button type="button" className="fit-link" onClick={() => go("/fitness/historiek")}>Bekijk historiek</button>
          </p>
        )}
      </div>
    );
  }

  const end = async () => {
    if (!session.sets.length) {
      const remove = await ask({ title: "Sessie stoppen?", message: "Je logde nog geen sets. De lege sessie wordt niet bewaard.", confirm: "Stoppen", cancel: "Verder trainen" });
      if (!remove) return;
      state.deleteSession(session.id);
    } else {
      const ok = await ask({
        title: "Sessie afsluiten?",
        message: `${exercisesInSession(session).length} oefeningen, ${session.sets.length} sets in ${formatDuration(now - Date.parse(session.start))}.`,
        confirm: "Afsluiten",
        cancel: "Verder trainen",
      });
      if (!ok) return;
      state.endSession(session.id);
      showToast({ message: "Sessie afgesloten. Goed bezig!" });
    }
    timer.skip();
    choose(null);
  };

  return (
    <>
      <div className="fit-session-bar">
        <p>
          <strong>Sessie bezig</strong> sinds {formatClock(session.start)} · {formatDuration(now - Date.parse(session.start))}
          <span className="fit-session-count"> · {session.sets.length} {session.sets.length === 1 ? "set" : "sets"}</span>
        </p>
        <button type="button" className="button-ghost" onClick={() => void end()}>Sessie afsluiten</button>
      </div>
      {exercise
        ? <ExerciseLogger key={exercise.id} state={state} doc={doc} session={session} exercise={exercise} timer={timer} onSwitch={() => choose(null)} />
        : (
          <>
            <RestTimerCard timer={timer} />
            <ExercisePicker state={state} doc={doc} onPick={choose} />
          </>
        )}
      <SessionSoFar doc={doc} session={session} current={oefeningId} onPick={choose} />
      {dialog}
    </>
  );
}

function ExerciseLogger({ state, doc, session, exercise, timer, onSwitch }: { state: FitnessState; doc: FitnessDoc; session: Session; exercise: Exercise; timer: RestTimer; onSwitch: () => void }) {
  const fields = useSetFields(prefill(doc, exercise.id, session.id));
  const [editing, setEditing] = useState<WorkoutSet | null>(null);
  const records = useMemo(() => personalRecords(doc), [doc]);
  const recordIds = useMemo(() => recordSetIds(doc), [doc]);
  const sets = session.sets.filter((set) => set.oefeningId === exercise.id);
  const before = previousTime(doc, exercise.id, session.id);
  const valid = fields.kgOk && fields.repsOk;

  const save = () => {
    if (!valid) return;
    const kg = fields.kgValue!;
    const reps = fields.repsValue!;
    const record = wouldBeRecord(doc, exercise.id, kg);
    state.addSet(session.id, { oefeningId: exercise.id, kg, reps });
    timer.start(doc.instellingen.rustSeconden);
    if (record) showToast({ message: `Nieuw record! ${formatKg(kg)} op ${exercise.naam}`, duration: 5000 });
  };

  return (
    <section className="fit-logger" aria-labelledby="fit-logger-title">
      <div className="fit-logger-head">
        <div>
          <h2 id="fit-logger-title">{exercise.naam}</h2>
          <RecordLine record={records.get(exercise.id)} />
        </div>
        <button type="button" className="button-ghost" onClick={onSwitch}>Andere oefening</button>
      </div>
      {before && (
        <p className="fit-before">
          Vorige keer ({formatSessionDay(before.datum, state.today).toLowerCase()}): {before.sets.map(formatSet).join(" · ")}
        </p>
      )}
      <form className="fit-entry" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <div className="fit-inputs">
          <Stepper label="Gewicht" unit="kg" value={fields.kg} onChange={fields.setKg} step={KG_STEP} decimal invalid={fields.kg !== "" && !fields.kgOk} />
          <Stepper label="Reps" value={fields.reps} onChange={fields.setReps} step={1} decimal={false} invalid={fields.reps !== "" && !fields.repsOk} />
        </div>
        {fields.kg !== "" && !fields.kgOk && <p className="book-error" role="alert">Gewicht: een getal tussen 0 en 1000 kg (0 voor lichaamsgewicht).</p>}
        {fields.reps !== "" && !fields.repsOk && <p className="book-error" role="alert">Reps: een geheel getal vanaf 1.</p>}
        <button type="submit" className="button-primary fit-save" disabled={!valid}>
          Set {sets.length + 1} opslaan
        </button>
      </form>
      {/* Right under the save button, where your thumb just tapped. */}
      <RestTimerCard timer={timer} />
      {sets.length > 0 && (
        <ol className="fit-sets" aria-label={`Sets van ${exercise.naam} in deze sessie`}>
          {sets.map((set, index) => <SetRow key={set.id} set={set} number={index + 1} record={recordIds.has(set.id)} onEdit={setEditing} />)}
        </ol>
      )}
      <SetEditor target={editing ? { session, set: editing } : null} state={state} exerciseName={exercise.naam} onClose={() => setEditing(null)} />
    </section>
  );
}

function ExercisePicker({ state, doc, onPick }: { state: FitnessState; doc: FitnessDoc; onPick: (id: string) => void }) {
  const { recent, byGroup } = useMemo(() => exerciseChoices(doc), [doc]);
  const records = useMemo(() => personalRecords(doc), [doc]);
  const [adding, setAdding] = useState(false);

  const button = (exercise: Exercise) => {
    const record = records.get(exercise.id);
    return (
      <li key={exercise.id}>
        <button type="button" className="fit-choice" onClick={() => onPick(exercise.id)}>
          <span className="fit-choice-name">{exercise.naam}</span>
          {record && <span className="fit-choice-record">{formatKg(record.kg)} × {record.reps}</span>}
        </button>
      </li>
    );
  };

  return (
    <section className="fit-picker" aria-labelledby="fit-picker-title">
      <h2 id="fit-picker-title">Kies een oefening</h2>
      {recent.length > 0 && (
        <>
          <h3 className="fit-group">Recent</h3>
          <ul className="fit-choices">{recent.map(button)}</ul>
        </>
      )}
      {byGroup.map(([group, list]) => (
        <div key={group}>
          <h3 className="fit-group">{group}</h3>
          <ul className="fit-choices">{list.map(button)}</ul>
        </div>
      ))}
      {adding
        ? <NewExerciseForm state={state} doc={doc} onDone={(id) => { setAdding(false); if (id) onPick(id); }} />
        : <button type="button" className="button-secondary is-block" onClick={() => setAdding(true)}>+ Nieuwe oefening</button>}
    </section>
  );
}

/** A new machine or exercise: it is chosen at once and stays in the list for next time. */
export function NewExerciseForm({ state, doc, onDone, submitLabel = "Toevoegen en kiezen" }: { state: FitnessState; doc: FitnessDoc; onDone: (id: string | null) => void; submitLabel?: string }) {
  const [naam, setNaam] = useState("");
  const [groep, setGroep] = useState("Andere");
  const clean = naam.replace(/\s+/g, " ").trim();
  const existing = doc.oefeningen.find((exercise) => sameName(exercise.naam, clean));
  const tooLong = clean.length > 60;

  const submit = () => {
    if (!clean || tooLong) return;
    if (existing) {
      // Same name: use the one you already have (and show it again if it was hidden).
      if (existing.verborgen) state.updateExercise(existing.id, { verborgen: false });
      onDone(existing.id);
      return;
    }
    onDone(state.addExercise(clean, groep));
  };

  return (
    <form className="fit-new" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <label className="fit-field">
        <span>Naam</span>
        <input type="text" value={naam} autoFocus maxLength={80} enterKeyHint="done" placeholder="bv. Hip thrust machine" onChange={(event) => setNaam(event.target.value)} />
      </label>
      <label className="fit-field">
        <span>Spiergroep</span>
        <select value={groep} onChange={(event) => setGroep(event.target.value)}>
          {GROUPS.map((group) => <option key={group}>{group}</option>)}
        </select>
      </label>
      {existing && <p className="fit-hint">“{existing.naam}” staat al in je lijst{existing.verborgen ? " (verborgen)" : ""}; die wordt gebruikt.</p>}
      {tooLong && <p className="book-error" role="alert">Hoogstens 60 tekens.</p>}
      <div className="fit-new-actions">
        <button type="button" className="button-ghost" onClick={() => onDone(null)}>Annuleren</button>
        <button type="submit" className="button-primary" disabled={!clean || tooLong}>{existing ? "Kiezen" : submitLabel}</button>
      </div>
    </form>
  );
}

/** What you did so far in this session; tap an exercise to go back to it. */
function SessionSoFar({ doc, session, current, onPick }: { doc: FitnessDoc; session: Session; current: string | null; onPick: (id: string) => void }) {
  const groups = exercisesInSession(session);
  if (!groups.length) return null;
  const name = (id: string) => doc.oefeningen.find((exercise) => exercise.id === id)?.naam ?? "Onbekende oefening";
  return (
    <section className="fit-sofar" aria-labelledby="fit-sofar-title">
      <h2 id="fit-sofar-title">Deze sessie</h2>
      <ul>
        {groups.map((group) => (
          <li key={group.oefeningId}>
            <button type="button" className={`fit-sofar-item${group.oefeningId === current ? " is-current" : ""}`} aria-current={group.oefeningId === current || undefined} onClick={() => onPick(group.oefeningId)}>
              <span className="fit-choice-name">{name(group.oefeningId)}</span>
              <span className="fit-sofar-sets">{group.sets.map(formatSet).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
