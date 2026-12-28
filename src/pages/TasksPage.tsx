import { useEffect, useState } from "react";
import { addDays } from "../../shared/taken-herhaling.js";
import { AppShell, type PageProps } from "../components/AppShell";
import { Panel, ResourceState } from "../components/Panel";
import { SyncStatus } from "../recipes/SyncStatus";
import { CalendarView } from "../tasks/CalendarView";
import { QuickAdd } from "../tasks/QuickAdd";
import { TaskDetail } from "../tasks/TaskDetail";
import { DayHeading, TaskList, useTaskActions, type TaskActions } from "../tasks/TaskList";
import { allLabels, completed, completedText, dayTitle, openOn, overdue, withLabel, withoutDate, type Task } from "../tasks/model";
import { useTaken, type TakenState } from "../tasks/useTaken";

// Tab Taken (docs/taken.md): Vandaag, Binnenkort, Kalender, Labels and Afgewerkt, each with its
// own address (/taken, /taken/binnenkort, …) so the back button and a bookmark work.

const VIEWS = [
  { id: "vandaag", path: "/taken", label: "Vandaag" },
  { id: "binnenkort", path: "/taken/binnenkort", label: "Binnenkort" },
  { id: "kalender", path: "/taken/kalender", label: "Kalender" },
  { id: "labels", path: "/taken/labels", label: "Labels" },
  { id: "afgewerkt", path: "/taken/afgewerkt", label: "Afgewerkt" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const UPCOMING_DAYS = 14;

/** "Donderdag 17 december": the title of Vandaag, so the word is not repeated three times. */
function fullDate(day: string) {
  const text = new Intl.DateTimeFormat("nl-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function viewFromPath(path: string): { view: View; label: string | null } {
  const clean = path.replace(/\/+$/, "");
  const label = clean.match(/^\/taken\/labels\/([a-z0-9-]{1,40})$/)?.[1] ?? null;
  if (label) return { view: "labels", label };
  return { view: VIEWS.find((entry) => entry.path === clean)?.id ?? "vandaag", label: null };
}

export function TasksPage(props: PageProps) {
  const state = useTaken(props.csrfToken);
  const actions = useTaskActions(state);
  const [route, setRoute] = useState(() => viewFromPath(window.location.pathname));
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const onPop = () => setRoute(viewFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setRoute(viewFromPath(path));
  };
  const open = (task: Task) => setOpenId(task.id);
  const { resource } = state;

  return (
    <AppShell {...props} title="Taken" intro={<p>Wijzigingen staan binnen enkele seconden op je andere toestellen.</p>}>
      <nav className="book-tabs taak-tabs" aria-label="Weergaven">
        {VIEWS.map((entry) => (
          <button key={entry.id} type="button" className={route.view === entry.id ? "is-active" : undefined} aria-current={route.view === entry.id ? "page" : undefined} onClick={() => go(entry.path)}>
            {entry.label}
          </button>
        ))}
      </nav>
      <SyncStatus state={state} />
      <Panel title={route.view === "vandaag" ? fullDate(state.today) : VIEWS.find((entry) => entry.id === route.view)?.label ?? "Taken"} icon="check" className="taak-panel" resource={resource} refreshable={false} keepContentOnError={Boolean(state.tasks)} fromDevice={state.fromDevice}>
        {!state.tasks ? (
          resource.notConfigured ? (
            <p className="empty-state">De takenlijst is nog niet gekoppeld: Northstar heeft GITHUB_DATA_TOKEN en GITHUB_DATA_REPO nodig.</p>
          ) : (
            <ResourceState loading={resource.loading} reserve="tasks" empty="De taken zijn momenteel niet beschikbaar." />
          )
        ) : (
          <ViewBody view={route.view} label={route.label} state={state} actions={actions} onOpen={open} go={go} />
        )}
      </Panel>
      <TaskDetail taskId={openId} state={state} actions={actions} onClose={() => setOpenId(null)} onOpen={open} />
      {actions.dialog}
    </AppShell>
  );
}

function ViewBody({ view, label, state, actions, onOpen, go }: { view: View; label: string | null; state: TakenState; actions: TaskActions; onOpen: (task: Task) => void; go: (path: string) => void }) {
  const tasks = state.tasks ?? [];
  const { today } = state;
  const shared = { state, actions, onOpen };

  if (view === "vandaag") {
    const late = overdue(tasks, today);
    const now = openOn(tasks, today);
    return (
      <>
        <QuickAdd state={state} defaultDate={today} />
        {late.length > 0 && (
          <>
            <DayHeading day={null} title="Achterstallig" count={late.length} {...shared} />
            <TaskList tasks={late} {...shared} showDate />
          </>
        )}
        <DayHeading day={today} title={dayTitle(today, today)} count={now.length} {...shared} />
        <TaskList tasks={now} day={today} {...shared} empty={late.length ? "Niets meer gepland voor vandaag." : "Niets gepland voor vandaag. Voeg hierboven een taak toe."} />
      </>
    );
  }

  if (view === "binnenkort") {
    const days = Array.from({ length: UPCOMING_DAYS }, (_, index) => addDays(today, index));
    const loose = withoutDate(tasks);
    return (
      <>
        <QuickAdd state={state} />
        {days.map((day) => <UpcomingDay key={day} day={day} {...shared} />)}
        <DayHeading day={null} title="Zonder datum" count={loose.length} {...shared} />
        <TaskList tasks={loose} day={null} {...shared} empty="Geen taken zonder datum." />
      </>
    );
  }

  if (view === "kalender") return <CalendarView {...shared} />;

  if (view === "labels") {
    const labels = allLabels(tasks);
    return (
      <>
        <div className="recipe-chips taak-label-chips" role="group" aria-label="Labels">
          {labels.length === 0 && <p className="taak-empty">Nog geen labels. Typ bijvoorbeeld @telefoon bij een taak.</p>}
          {labels.map(([name, count]) => (
            <button key={name} type="button" className={`recipe-chip${label === name ? " is-active" : ""}`} aria-pressed={label === name} onClick={() => go(label === name ? "/taken/labels" : `/taken/labels/${name}`)}>
              @{name} <span className="recipe-chip-count">{count}</span>
            </button>
          ))}
        </div>
        {label && (
          <>
            <h3 className="taak-day">@{label}</h3>
            <TaskList tasks={withLabel(tasks, label)} {...shared} showDate empty="Geen open taken met dit label." />
          </>
        )}
      </>
    );
  }

  return <CompletedView {...shared} />;
}

function UpcomingDay({ day, state, actions, onOpen }: { day: string; state: TakenState; actions: TaskActions; onOpen: (task: Task) => void }) {
  const [adding, setAdding] = useState(false);
  const tasks = openOn(state.tasks ?? [], day);
  return (
    <div className="taak-upcoming-day">
      <DayHeading day={day} title={dayTitle(day, state.today)} count={tasks.length} state={state} actions={actions}>
        <button type="button" className="button-ghost taak-day-add" aria-expanded={adding} onClick={() => setAdding((value) => !value)}>
          + taak<span className="visually-hidden"> op {dayTitle(day, state.today)}</span>
        </button>
      </DayHeading>
      {adding && <QuickAdd state={state} defaultDate={day} compact autoFocus onAdded={() => setAdding(false)} />}
      <TaskList tasks={tasks} day={day} state={state} actions={actions} onOpen={onOpen} />
    </div>
  );
}

function CompletedView({ state, actions, onOpen }: { state: TakenState; actions: TaskActions; onOpen: (task: Task) => void }) {
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(50);
  const list = completed(state.tasks ?? [], search);
  const groups: { day: string; tasks: Task[] }[] = [];
  for (const task of list.slice(0, shown)) {
    const day = completedText(task.voltooid) || "Onbekende datum";
    const last = groups.at(-1);
    if (last?.day === day) last.tasks.push(task);
    else groups.push({ day, tasks: [task] });
  }
  return (
    <>
      <label className="taak-search">
        <span className="visually-hidden">Zoeken in afgewerkte taken</span>
        <input type="search" value={search} placeholder="Zoeken in titel en notities" onChange={(event) => setSearch(event.target.value)} />
      </label>
      {groups.length === 0 && <p className="taak-empty">{search ? "Geen afgewerkte taken gevonden." : "Nog geen afgewerkte taken."}</p>}
      {groups.map((group) => (
        <div key={group.day}>
          <h3 className="taak-day">{group.day}</h3>
          <TaskList tasks={group.tasks} state={state} actions={actions} onOpen={onOpen} />
        </div>
      ))}
      {list.length > shown && <button type="button" className="button-ghost taak-more" onClick={() => setShown((value) => value + 50)}>Meer tonen ({list.length - shown})</button>}
    </>
  );
}
