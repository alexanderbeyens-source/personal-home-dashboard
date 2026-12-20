import { useMemo, useState } from "react";
import { useConfirm } from "../components/ConfirmDialog";
import {
  exercisesInSession,
  formatClock,
  formatDuration,
  formatSessionDay,
  openSession,
  recordSetIds,
  type FitnessDoc,
  type Session,
  type WorkoutSet,
} from "./model";
import { Counters, SetEditor, SetRow } from "./parts";
import type { FitnessState } from "./useFitness";

const PAGE = 20;

/** Earlier sessions, newest first; open one to see its exercises and sets (and fix a set). */
export function HistoryView({ state, doc, go }: { state: FitnessState; doc: FitnessDoc; go: (path: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const records = useMemo(() => recordSetIds(doc), [doc]);
  const sessions = useMemo(() => [...doc.sessies].reverse().filter((session) => session.sets.length || !session.einde), [doc]);

  return (
    <>
      <Counters doc={doc} today={state.today} />
      {sessions.length === 0 && <p className="empty-state">Nog geen sessies. Start er een op het tabblad Training.</p>}
      <ul className="fit-history">
        {sessions.slice(0, shown).map((session) => (
          <SessionItem key={session.id} session={session} doc={doc} state={state} records={records} open={openId === session.id} onToggle={() => setOpenId((current) => (current === session.id ? null : session.id))} go={go} />
        ))}
      </ul>
      {sessions.length > shown && <button type="button" className="button-secondary is-block" onClick={() => setShown((value) => value + PAGE)}>Meer tonen ({sessions.length - shown})</button>}
    </>
  );
}

function SessionItem({ session, doc, state, records, open, onToggle, go }: {
  session: Session;
  doc: FitnessDoc;
  state: FitnessState;
  records: Set<string>;
  open: boolean;
  onToggle: () => void;
  go: (path: string) => void;
}) {
  const [editing, setEditing] = useState<WorkoutSet | null>(null);
  const { ask, dialog } = useConfirm();
  const groups = exercisesInSession(session);
  const hasRecord = session.sets.some((set) => records.has(set.id));
  const name = (id: string) => doc.oefeningen.find((exercise) => exercise.id === id)?.naam ?? "Onbekende oefening";
  const running = !session.einde;
  const otherOpen = openSession(doc);
  const detailId = `fit-sessie-${session.id}`;

  const remove = async () => {
    const ok = await ask({
      title: "Sessie verwijderen?",
      message: `${formatSessionDay(session.datum, state.today)}: ${session.sets.length} sets gaan definitief weg.`,
      confirm: "Verwijderen",
      cancel: "Behouden",
      destructive: true,
    });
    if (ok) state.deleteSession(session.id);
  };

  return (
    <li className={`fit-history-item${open ? " is-open" : ""}`}>
      <button type="button" className="fit-history-head" aria-expanded={open} aria-controls={detailId} onClick={onToggle}>
        <span className="fit-history-day">
          {formatSessionDay(session.datum, state.today)}
          {hasRecord && <span className="fit-badge">Record</span>}
          {running && <span className="fit-badge is-live">Bezig</span>}
        </span>
        <span className="fit-history-meta">
          {formatClock(session.start)}
          {session.einde ? `–${formatClock(session.einde)} · ${formatDuration(Date.parse(session.einde) - Date.parse(session.start))}` : ""}
          {" · "}{groups.length} {groups.length === 1 ? "oefening" : "oefeningen"} · {session.sets.length} {session.sets.length === 1 ? "set" : "sets"}
        </span>
      </button>
      {open && (
        <div id={detailId} className="fit-history-detail">
          {groups.map((group) => (
            <div key={group.oefeningId} className="fit-history-exercise">
              <h3>{name(group.oefeningId)}</h3>
              <ol className="fit-sets">
                {group.sets.map((set, index) => <SetRow key={set.id} set={set} number={index + 1} record={records.has(set.id)} onEdit={setEditing} />)}
              </ol>
            </div>
          ))}
          <div className="fit-history-actions">
            {running
              ? <button type="button" className="button-secondary" onClick={() => go("/fitness")}>Naar de training</button>
              : !otherOpen && <button type="button" className="button-secondary" onClick={() => { state.reopenSession(session.id); go("/fitness"); }}>Sessie hervatten</button>}
            <button type="button" className="button-danger" onClick={() => void remove()}>Sessie verwijderen</button>
          </div>
        </div>
      )}
      <SetEditor target={editing ? { session, set: editing } : null} state={state} exerciseName={editing ? name(editing.oefeningId) : ""} onClose={() => setEditing(null)} />
      {dialog}
    </li>
  );
}
