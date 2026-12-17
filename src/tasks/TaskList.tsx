import { useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from "react";
import { addDays, mondayOf } from "../../shared/taken-herhaling.js";
import { showToast } from "../components/Toast";
import { Icon } from "../components/Icon";
import { useConfirm } from "../components/ConfirmDialog";
import { isOverdue, lateText, orderBetween, shortDay, type Task } from "./model";
import type { TakenState } from "./useTaken";

// One task line with its tick box, plus the gestures of BR-TAAK-15/17: swipe right = done, swipe
// left = move (phone), drag to another place or day (desktop and iPad). Every change can be undone
// for 5 seconds (BR-TAAK-16).

const DRAG_TYPE = "application/x-northstar-taak";
const SWIPE_AT = 72;

/** Complete (with the question about open subtasks), move and delete, each with "Ongedaan maken". */
export function useTaskActions(state: TakenState) {
  const { ask, dialog } = useConfirm();
  const tasks = state.tasks ?? [];

  async function toggle(task: Task) {
    if (task.status === "klaar") {
      state.reopen(task.id);
      return;
    }
    const open = tasks.filter((other) => other.ouderId === task.id && !other.verwijderd && other.status !== "klaar");
    let subtaken = false;
    if (open.length) {
      // BR-TAAK-03: "Annuleren" changes nothing.
      subtaken = await ask({
        title: `Ook de ${open.length} open ${open.length === 1 ? "subtaak" : "subtaken"} afvinken?`,
        message: "De hoofdtaak en al haar subtaken worden dan klaar.",
        confirm: "Ja, alles afvinken",
        cancel: "Annuleren",
      });
      if (!subtaken) return;
    }
    state.complete(task, subtaken);
    showToast({ message: task.herhaling ? "Taak afgewerkt · de volgende staat al klaar" : "Taak afgewerkt", onUndo: () => state.reopen(task.id) });
  }

  function move(task: Task, datum: string | null, volgorde?: number) {
    const before = { datum: task.datum, tijd: task.tijd, volgorde: task.volgorde };
    // BR-TAAK-17: the time stays when the day changes.
    state.update(task.id, { datum, ...(volgorde !== undefined ? { volgorde } : {}) });
    if (datum !== task.datum) {
      showToast({
        message: datum ? `Verplaatst naar ${shortDay(datum, state.today)}` : "Datum verwijderd",
        onUndo: () => state.update(task.id, before),
      });
    }
  }

  function remove(task: Task) {
    state.remove(task.id);
    showToast({ message: "Taak verwijderd", onUndo: () => state.restore(task.id) });
  }

  return { toggle, move, remove, dialog };
}

export type TaskActions = ReturnType<typeof useTaskActions>;

interface ListProps {
  tasks: Task[];
  state: TakenState;
  actions: TaskActions;
  onOpen: (task: Task) => void;
  /** The day this list stands for: dropping a task here gives it that date (null = no date). */
  day?: string | null;
  /** Show the date on each line (lists that mix days). */
  showDate?: boolean;
  empty?: ReactNode;
}

export function TaskList({ tasks, state, actions, onOpen, day, showDate = false, empty }: ListProps) {
  const [over, setOver] = useState<string | null>(null);
  const all = state.tasks ?? [];

  function dropOn(event: DragEvent, target: Task | null) {
    const id = event.dataTransfer.getData(DRAG_TYPE);
    setOver(null);
    if (!id) return;
    event.preventDefault();
    const task = all.find((entry) => entry.id === id);
    if (!task || task.id === target?.id) return;
    const others = tasks.filter((entry) => entry.id !== task.id);
    const at = target ? others.findIndex((entry) => entry.id === target.id) : others.length;
    const volgorde = orderBetween(others[at - 1], others[at]);
    actions.move(task, day === undefined ? task.datum : day, volgorde);
  }

  return (
    <ul
      className={`taak-list${over === "" ? " is-drop" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        if (over === null) setOver("");
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={(event) => dropOn(event, null)}
    >
      {tasks.length === 0 && empty && <li className="taak-empty">{empty}</li>}
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          state={state}
          actions={actions}
          onOpen={onOpen}
          showDate={showDate}
          dropBefore={over === task.id}
          onDragOverRow={() => setOver(task.id)}
          onDropRow={(event) => dropOn(event, task)}
        />
      ))}
    </ul>
  );
}

interface RowProps {
  task: Task;
  state: TakenState;
  actions: TaskActions;
  onOpen: (task: Task) => void;
  showDate: boolean;
  dropBefore: boolean;
  onDragOverRow: () => void;
  onDropRow: (event: DragEvent) => void;
}

export function TaskRow({ task, state, actions, onOpen, showDate, dropBefore, onDragOverRow, onDropRow }: RowProps) {
  const { today } = state;
  const all = state.tasks ?? [];
  const children = all.filter((other) => other.ouderId === task.id && !other.verwijderd);
  const doneChildren = children.filter((other) => other.status === "klaar").length;
  const parent = task.ouderId ? all.find((other) => other.id === task.ouderId) : null;
  const [offset, setOffset] = useState(0);
  const [moving, setMoving] = useState(false);
  const start = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const late = isOverdue(task, today);
  const passed = task.datum === today && task.tijd && task.status !== "klaar" && task.tijd < currentTime();
  const done = task.status === "klaar";

  // Swipe only with a finger; a mouse drags instead (HTML drag and drop).
  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse") return;
    start.current = { x: event.clientX, y: event.clientY, active: false };
  }
  function onPointerMove(event: PointerEvent) {
    const begin = start.current;
    if (!begin) return;
    const dx = event.clientX - begin.x;
    const dy = event.clientY - begin.y;
    if (!begin.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        start.current = null; // scrolling
        return;
      }
      if (Math.abs(dx) < 10) return;
      begin.active = true;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    }
    setOffset(Math.max(-120, Math.min(120, dx)));
  }
  function onPointerUp() {
    const begin = start.current;
    start.current = null;
    const distance = offset;
    setOffset(0);
    if (!begin?.active) return;
    if (distance >= SWIPE_AT && !done) void actions.toggle(task);
    else if (distance <= -SWIPE_AT) setMoving(true);
  }

  return (
    <li
      className={`taak-row${done ? " is-done" : ""}${task.status === "bezig" ? " is-busy" : ""}${dropBefore ? " is-drop-before" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.stopPropagation();
        onDragOverRow();
      }}
      onDrop={(event) => {
        event.stopPropagation();
        onDropRow(event);
      }}
    >
      <div className="taak-slide">
      <div className="taak-swipe" aria-hidden="true">
        <span className="taak-swipe-done"><Icon name="check" size={18} /> Klaar</span>
        <span className="taak-swipe-move">Verplaatsen <Icon name="calendar" size={18} /></span>
      </div>
      <div
        className="taak-line"
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}
        draggable={!done}
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAG_TYPE, task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setOffset(0);
        }}
      >
        <label className="taak-check">
          <input
            type="checkbox"
            checked={done}
            onChange={() => void actions.toggle(task)}
            aria-label={`${task.titel} ${done ? "terug openzetten" : "afvinken"}`}
          />
        </label>
        <button type="button" className="taak-open" onClick={() => onOpen(task)}>
          <span className="taak-title">{task.titel}</span>
          <span className="taak-meta">
            {task.status === "bezig" && <span className="taak-badge">Bezig</span>}
            {parent && <span>in {parent.titel}</span>}
            {showDate && task.datum && !late && task.datum !== today && <span>{shortDay(task.datum, today)}</span>}
            {late && task.datum && <span className="taak-late">{lateText(task.datum, today)}</span>}
            {task.tijd && <span className={passed ? "taak-late" : undefined}>{task.tijd}</span>}
            {task.herhaling && <span title={task.herhaling.tekst}>↻ {task.herhaling.tekst}</span>}
            {children.length > 0 && <span>{doneChildren}/{children.length}</span>}
            {task.labels.map((label) => <span key={label} className="taak-label">@{label}</span>)}
            {task.beschrijving && <span>notities</span>}
          </span>
        </button>
        <button type="button" className="icon-button taak-move-button" aria-label={`${task.titel} verplaatsen`} onClick={() => setMoving((value) => !value)}>
          <Icon name="calendar" size={16} />
        </button>
      </div>
      </div>
      {moving && <MoveBar task={task} today={today} onMove={(datum) => { setMoving(false); actions.move(task, datum); }} onClose={() => setMoving(false)} />}
    </li>
  );
}

function currentTime() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

/** The choices after a swipe to the left (BR-TAAK-15). */
export function MoveBar({ task, today, onMove, onClose }: { task: Task; today: string; onMove: (datum: string | null) => void; onClose: () => void }) {
  const nextMonday = addDays(mondayOf(today), 7);
  return (
    <div className="taak-movebar" role="group" aria-label={`${task.titel} verplaatsen`}>
      <button type="button" className="button-ghost" onClick={() => onMove(addDays(today, 1))}>Morgen</button>
      <button type="button" className="button-ghost" onClick={() => onMove(nextMonday)}>Volgende week</button>
      <label className="taak-movebar-date">
        <span>Datum kiezen</span>
        <input type="date" defaultValue={task.datum ?? ""} onChange={(event) => event.target.value && onMove(event.target.value)} />
      </label>
      {task.datum && <button type="button" className="button-ghost" onClick={() => onMove(null)}>Zonder datum</button>}
      <button type="button" className="button-ghost" onClick={onClose}>Annuleren</button>
    </div>
  );
}

/** A day heading that is also a place to drop a task (BR-TAAK-17). */
export function DayHeading({ day, title, count, state, actions, children }: { day: string | null; title: string; count?: number; state: TakenState; actions: TaskActions; children?: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <h3
      className={`taak-day${over ? " is-drop" : ""}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(DRAG_TYPE);
        const task = state.tasks?.find((entry) => entry.id === id);
        if (!task) return;
        event.preventDefault();
        actions.move(task, day);
      }}
    >
      <span>{title}</span>
      {count !== undefined && count > 0 && <span className="taak-day-count">{count}</span>}
      {children}
    </h3>
  );
}

export { DRAG_TYPE };
