import { useMemo, useState } from "react";
import { LOCALE } from "../format";
import { readStored, writeStored } from "../recipes/useSyncedOps";
import { formatKg, formatSessionDay, personalRecords, progress, type FitnessDoc } from "./model";
import { Counters } from "./parts";
import { ProgressChart } from "./ProgressChart";

const EXERCISE_KEY = "northstar:fitness-grafiek";

/** Progress per exercise (heaviest weight per session) and the record of every exercise. */
export function ProgressView({ doc, today }: { doc: FitnessDoc; today: string }) {
  const records = useMemo(() => personalRecords(doc), [doc]);
  // Only exercises you actually did, most recently done first.
  const done = useMemo(() => {
    const last = new Map<string, string>();
    for (const session of doc.sessies) for (const set of session.sets) if ((last.get(set.oefeningId) ?? "") < set.tijd) last.set(set.oefeningId, set.tijd);
    return doc.oefeningen.filter((exercise) => last.has(exercise.id)).sort((a, b) => last.get(b.id)!.localeCompare(last.get(a.id)!));
  }, [doc]);
  const [chosen, setChosen] = useState<string | null>(() => readStored(EXERCISE_KEY, null));
  const exercise = done.find((entry) => entry.id === chosen) ?? done[0] ?? null;
  const points = useMemo(() => (exercise ? progress(doc, exercise.id) : []), [doc, exercise]);

  if (!exercise) {
    return (
      <>
        <Counters doc={doc} today={today} />
        <p className="empty-state">Nog geen sets gelogd. Na je eerste sessie zie je hier je progressie per oefening.</p>
      </>
    );
  }

  const record = records.get(exercise.id);
  const bodyWeight = points.every((point) => point.kg === 0);
  const sortedRecords = done.filter((entry) => records.has(entry.id)).sort((a, b) => a.naam.localeCompare(b.naam, LOCALE));

  return (
    <>
      <Counters doc={doc} today={today} />
      <section className="fit-progress" aria-labelledby="fit-progress-title">
        <h2 id="fit-progress-title" className="visually-hidden">Progressie</h2>
        <label className="fit-field">
          <span>Oefening</span>
          <select value={exercise.id} onChange={(event) => { setChosen(event.target.value); writeStored(EXERCISE_KEY, event.target.value); }}>
            {done.map((entry) => <option key={entry.id} value={entry.id}>{entry.naam}</option>)}
          </select>
        </label>
        <p className="fit-progress-record">
          {record ? <>Record: <strong>{formatKg(record.kg)} × {record.reps}</strong> op {formatSessionDay(record.datum, today).toLowerCase()}</> : "Zonder extra gewicht: hieronder zie je je reps per sessie."}
        </p>
        <h3 className="fit-group">{bodyWeight ? "Meeste reps per sessie" : "Zwaarste gewicht per sessie"}</h3>
        <ProgressChart points={points} today={today} label={exercise.naam} metric={bodyWeight ? "reps" : "kg"} />
      </section>
      {sortedRecords.length > 0 && (
        <section className="fit-records" aria-labelledby="fit-records-title">
          <h2 id="fit-records-title">Je records</h2>
          <ul>
            {sortedRecords.map((entry) => {
              const best = records.get(entry.id)!;
              return (
                <li key={entry.id}>
                  <span className="fit-choice-name">{entry.naam}</span>
                  <span><strong>{formatKg(best.kg)} × {best.reps}</strong> <span className="fit-muted">· {formatSessionDay(best.datum, today).toLowerCase()}</span></span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
