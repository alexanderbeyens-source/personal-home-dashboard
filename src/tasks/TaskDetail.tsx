import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { brusselsMinutes, firstOccurrence } from "../../shared/taken-herhaling.js";
import { Icon } from "../components/Icon";
import { STATUS_LABELS, childrenOf, completedText, type Status, type Task } from "./model";
import { parseQuickAdd } from "./parse";
import type { TaskActions } from "./TaskList";
import type { TakenState } from "./useTaken";

const LABEL = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Every field of one task, saved as you go (a field is saved when you leave it), with its
 * subtasks. A sheet from the bottom on the phone, a side panel from tablet width.
 */
export function TaskDetail({ taskId, state, actions, onClose, onOpen }: {
  taskId: string | null;
  state: TakenState;
  actions: TaskActions;
  onClose: () => void;
  onOpen: (task: Task) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const task = taskId ? state.tasks?.find((entry) => entry.id === taskId && !entry.verwijderd) ?? null : null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (task && !dialog.open) dialog.showModal();
    if (!task && dialog.open) dialog.close();
  }, [task]);

  return (
    <dialog ref={ref} className="taak-detail" aria-labelledby={titleId} onClose={onClose} onCancel={onClose}>
      {task && <DetailBody key={task.id} task={task} titleId={titleId} state={state} actions={actions} onClose={() => ref.current?.close()} onOpen={onOpen} />}
    </dialog>
  );
}

function DetailBody({ task, titleId, state, actions, onClose, onOpen }: {
  task: Task;
  titleId: string;
  state: TakenState;
  actions: TaskActions;
  onClose: () => void;
  onOpen: (task: Task) => void;
}) {
  const all = state.tasks ?? [];
  const children = childrenOf(all).get(task.id) ?? [];
  const parent = task.ouderId ? all.find((entry) => entry.id === task.ouderId) : null;
  const [titel, setTitel] = useState(task.titel);
  const [beschrijving, setBeschrijving] = useState(task.beschrijving);
  const [labels, setLabels] = useState(task.labels.join(", "));
  const [herhaling, setHerhaling] = useState(task.herhaling?.tekst ?? "");
  const [repeatError, setRepeatError] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [subtask, setSubtask] = useState("");
  const done = task.status === "klaar";

  // A change from another device shows here too, unless you are typing in that field.
  const focused = () => document.activeElement?.closest(".taak-detail") ? (document.activeElement as HTMLElement).dataset.field : undefined;
  useEffect(() => {
    if (focused() !== "titel") setTitel(task.titel);
    if (focused() !== "beschrijving") setBeschrijving(task.beschrijving);
    if (focused() !== "labels") setLabels(task.labels.join(", "));
    if (focused() !== "herhaling") setHerhaling(task.herhaling?.tekst ?? "");
  }, [task.titel, task.beschrijving, task.labels, task.herhaling]);

  function saveTitle() {
    const clean = titel.replace(/\s+/g, " ").trim();
    if (!clean) return setTitel(task.titel);
    if (clean !== task.titel) state.update(task.id, { titel: clean.slice(0, 500) });
  }

  function saveLabels() {
    const list = [...new Set(labels.split(/[\s,]+/).map((label) => label.trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
    const wrong = list.find((label) => !LABEL.test(label));
    if (wrong) return setLabelError(`"${wrong}": alleen kleine letters, cijfers en koppeltekens.`);
    setLabelError(null);
    if (list.join(",") !== task.labels.join(",")) state.update(task.id, { labels: list.slice(0, 20) });
  }

  function saveRepeat() {
    const text = herhaling.trim();
    if (!text) {
      setRepeatError(null);
      if (task.herhaling) state.update(task.id, { herhaling: null });
      return;
    }
    if (text === task.herhaling?.tekst) return;
    const parsed = parseQuickAdd(text, { today: state.today, nowMinutes: brusselsMinutes(Date.now()) });
    if (!parsed.herhaling) return setRepeatError("Niet herkend. Bijvoorbeeld: elke maandag, elke 2 weken, elke maand op de 15e, elke 3 dagen na voltooien.");
    setRepeatError(null);
    setHerhaling(parsed.herhaling.tekst);
    state.update(task.id, {
      herhaling: parsed.herhaling,
      ...(task.datum ? {} : { datum: firstOccurrence(parsed.herhaling.regel, state.today) }),
    });
  }

  function addSubtask(event: FormEvent) {
    event.preventDefault();
    if (!subtask.trim()) return;
    const parsed = parseQuickAdd(subtask, { today: state.today, nowMinutes: brusselsMinutes(Date.now()) });
    state.add({ titel: parsed.titel.slice(0, 500), ouderId: task.id, datum: parsed.datum, tijd: parsed.datum ? parsed.tijd : null, labels: parsed.labels, volgorde: (children.at(-1)?.volgorde ?? 0) + 1000 });
    setSubtask("");
  }

  function setStatus(status: Status) {
    if (status === task.status) return;
    if (status === "klaar") return void actions.toggle(task);
    if (done) actions.toggle(task); // reopen first
    if (status === "bezig") state.update(task.id, { status });
  }

  return (
    <div className="taak-detail-inner">
      <div className="taak-detail-head">
        <h2 id={titleId}>Taak</h2>
        <button type="button" className="icon-button" aria-label="Sluiten" onClick={onClose}><Icon name="close" size={18} /></button>
      </div>

      {parent && (
        <p className="taak-detail-parent">
          Subtaak van <button type="button" className="taak-link" onClick={() => onOpen(parent)}>{parent.titel}</button>
        </p>
      )}

      <label className="taak-field">
        <span>Titel</span>
        <input data-field="titel" type="text" value={titel} maxLength={500} onChange={(event) => setTitel(event.target.value)} onBlur={saveTitle} onKeyDown={(event) => event.key === "Enter" && (event.currentTarget as HTMLInputElement).blur()} />
      </label>

      <div className="taak-field" role="group" aria-label="Status">
        <span>Status</span>
        <div className="recipe-segmented">
          {(Object.keys(STATUS_LABELS) as Status[]).map((status) => (
            <button key={status} type="button" className={task.status === status ? "is-active" : undefined} aria-pressed={task.status === status} onClick={() => setStatus(status)}>
              {STATUS_LABELS[status]}
            </button>
          ))}
        </div>
        {done && task.voltooid && <small>Afgewerkt op {completedText(task.voltooid)}</small>}
      </div>

      <div className="taak-field-row">
        <label className="taak-field">
          <span>Datum</span>
          <input type="date" value={task.datum ?? ""} onChange={(event) => state.update(task.id, { datum: event.target.value || null })} />
        </label>
        <label className="taak-field">
          <span>Tijdstip</span>
          <input type="time" value={task.tijd ?? ""} disabled={!task.datum} onChange={(event) => state.update(task.id, { tijd: event.target.value || null })} />
        </label>
      </div>

      <label className="taak-field">
        <span>Herhaling</span>
        <input data-field="herhaling" type="text" value={herhaling} placeholder="bv. elke maandag" maxLength={100} aria-invalid={Boolean(repeatError)} onChange={(event) => setHerhaling(event.target.value)} onBlur={saveRepeat} onKeyDown={(event) => event.key === "Enter" && (event.currentTarget as HTMLInputElement).blur()} />
        {repeatError && <small className="taak-field-error" role="alert">{repeatError}</small>}
      </label>

      <label className="taak-field">
        <span>Labels</span>
        <input data-field="labels" type="text" value={labels} placeholder="bv. telefoon, thuis" aria-invalid={Boolean(labelError)} onChange={(event) => setLabels(event.target.value)} onBlur={saveLabels} />
        {labelError && <small className="taak-field-error" role="alert">{labelError}</small>}
      </label>

      <label className="taak-field">
        <span>Notities</span>
        <textarea data-field="beschrijving" rows={5} value={beschrijving} maxLength={10000} onChange={(event) => setBeschrijving(event.target.value)} onBlur={() => beschrijving !== task.beschrijving && state.update(task.id, { beschrijving })} />
      </label>

      {!task.ouderId && (
        <section className="taak-subtasks" aria-label="Subtaken">
          <h3>Subtaken {children.length > 0 && <span>{children.filter((child) => child.status === "klaar").length}/{children.length}</span>}</h3>
          <ul>
            {children.map((child) => (
              <li key={child.id} className={child.status === "klaar" ? "is-done" : undefined}>
                <input type="checkbox" checked={child.status === "klaar"} aria-label={`${child.titel} ${child.status === "klaar" ? "terug openzetten" : "afvinken"}`} onChange={() => void actions.toggle(child)} />
                <button type="button" className="taak-link" onClick={() => onOpen(child)}>{child.titel}</button>
              </li>
            ))}
          </ul>
          <form className="taak-subtask-add" onSubmit={addSubtask}>
            <input type="text" value={subtask} maxLength={600} placeholder="Subtaak toevoegen" aria-label="Nieuwe subtaak" onChange={(event) => setSubtask(event.target.value)} />
            <button type="submit" className="button-ghost" disabled={!subtask.trim()}>Toevoegen</button>
          </form>
        </section>
      )}

      <div className="taak-detail-foot">
        <button type="button" className="button-danger" onClick={() => { actions.remove(task); onClose(); }}>
          <Icon name="trash" size={16} /> Verwijderen{children.length ? " (met subtaken)" : ""}
        </button>
      </div>
    </div>
  );
}
