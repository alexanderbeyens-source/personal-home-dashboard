import { useState } from "react";
import { addDays, daysBetween, mondayOf } from "../../shared/taken-herhaling.js";
import { LOCALE } from "../format";
import { DRAG_TYPE, type TaskActions } from "./TaskList";
import { byDayOrder, type Task } from "./model";
import type { TakenState } from "./useTaken";

const WEEKDAY_NAMES = ["ma", "di", "wo", "do", "vr", "za", "zo"];
const monthTitle = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
const dayNumber = (day: string) => Number(day.slice(8, 10));

function monthStart(day: string) {
  return `${day.slice(0, 7)}-01`;
}

function shiftMonth(day: string, months: number) {
  const [year, month] = day.split("-").map(Number);
  const index = year * 12 + month - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** Week and month view of the tasks with a date; drag a task to another day to move it (BR-TAAK-17). */
export function CalendarView({ state, actions, onOpen }: { state: TakenState; actions: TaskActions; onOpen: (task: Task) => void }) {
  const { today } = state;
  const [mode, setMode] = useState<"week" | "maand">("week");
  const [anchor, setAnchor] = useState(today);
  const tasks = (state.tasks ?? []).filter((task) => !task.verwijderd && task.status !== "klaar" && task.datum);

  const days = mode === "week"
    ? Array.from({ length: 7 }, (_, index) => addDays(mondayOf(anchor), index))
    : (() => {
        const first = mondayOf(monthStart(anchor));
        // Monday before the 1st up to the Sunday after the last day: whole weeks.
        const lastSunday = addDays(mondayOf(addDays(shiftMonth(anchor, 1), -1)), 6);
        return Array.from({ length: daysBetween(first, lastSunday) + 1 }, (_, index) => addDays(first, index));
      })();
  const byDay = new Map<string, Task[]>();
  for (const task of tasks) {
    const list = byDay.get(task.datum!) ?? [];
    list.push(task);
    byDay.set(task.datum!, list);
  }

  const title = mode === "week"
    ? `Week van ${new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${days[0]}T12:00:00Z`))}`
    : monthTitle.format(new Date(`${monthStart(anchor)}T12:00:00Z`));
  const step = (direction: number) => setAnchor(mode === "week" ? addDays(anchor, 7 * direction) : shiftMonth(anchor, direction));
  const month = anchor.slice(0, 7);

  return (
    <div className={`taak-calendar is-${mode}`}>
      <div className="taak-calendar-bar">
        <div className="recipe-segmented" role="group" aria-label="Weergave">
          <button type="button" className={mode === "week" ? "is-active" : undefined} aria-pressed={mode === "week"} onClick={() => setMode("week")}>Week</button>
          <button type="button" className={mode === "maand" ? "is-active" : undefined} aria-pressed={mode === "maand"} onClick={() => setMode("maand")}>Maand</button>
        </div>
        <div className="taak-calendar-nav">
          <button type="button" className="button-ghost" aria-label={mode === "week" ? "Vorige week" : "Vorige maand"} onClick={() => step(-1)}>‹</button>
          <button type="button" className="button-ghost" onClick={() => setAnchor(today)}>Vandaag</button>
          <button type="button" className="button-ghost" aria-label={mode === "week" ? "Volgende week" : "Volgende maand"} onClick={() => step(1)}>›</button>
        </div>
        <h3 className="taak-calendar-title" aria-live="polite">{title}</h3>
      </div>
      {mode === "maand" && (
        <div className="taak-calendar-weekdays" aria-hidden="true">{WEEKDAY_NAMES.map((name) => <span key={name}>{name}</span>)}</div>
      )}
      <ol className="taak-calendar-grid">
        {days.map((day) => (
          <CalendarDay
            key={day}
            day={day}
            label={mode === "week" ? `${WEEKDAY_NAMES[(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7]} ${dayNumber(day)}` : String(dayNumber(day))}
            tasks={(byDay.get(day) ?? []).sort(byDayOrder)}
            isToday={day === today}
            outside={mode === "maand" && day.slice(0, 7) !== month}
            compact={mode === "maand"}
            state={state}
            actions={actions}
            onOpen={onOpen}
          />
        ))}
      </ol>
      <p className="taak-calendar-help">Taken zonder datum en afgewerkte taken staan niet in de kalender. Sleep een taak naar een andere dag om ze te verplaatsen.</p>
    </div>
  );
}

function CalendarDay({ day, label, tasks, isToday, outside, compact, state, actions, onOpen }: {
  day: string;
  label: string;
  tasks: Task[];
  isToday: boolean;
  outside: boolean;
  compact: boolean;
  state: TakenState;
  actions: TaskActions;
  onOpen: (task: Task) => void;
}) {
  const [over, setOver] = useState(false);
  const shown = compact ? tasks.slice(0, 3) : tasks;
  const full = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  return (
    <li
      className={`taak-cal-day${isToday ? " is-today" : ""}${outside ? " is-outside" : ""}${over ? " is-drop" : ""}`}
      aria-label={`${full}: ${tasks.length === 0 ? "geen taken" : tasks.length === 1 ? "1 taak" : `${tasks.length} taken`}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const task = state.tasks?.find((entry) => entry.id === event.dataTransfer.getData(DRAG_TYPE));
        if (!task) return;
        event.preventDefault();
        actions.move(task, day);
      }}
    >
      <span className="taak-cal-date">{label}</span>
      <ul>
        {shown.map((task) => (
          <li key={task.id}>
            <button
              type="button"
              className={`taak-cal-task${task.status === "bezig" ? " is-busy" : ""}`}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG_TYPE, task.id);
                event.dataTransfer.effectAllowed = "move";
              }}
              onClick={() => onOpen(task)}
            >
              {task.tijd && <span className="taak-cal-time">{task.tijd}</span>} {task.titel}
            </button>
          </li>
        ))}
        {tasks.length > shown.length && <li className="taak-cal-more">+{tasks.length - shown.length}</li>}
      </ul>
    </li>
  );
}
