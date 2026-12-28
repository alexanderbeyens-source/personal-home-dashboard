import { useState, type ReactNode } from "react";
import { brusselsDate } from "../../shared/taken-herhaling.js";
import { formatTime } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import { RECIPES_URL } from "../recipes/recipes";
import { formatNumber } from "../recipes/scale";
import { usePlanning } from "../recipes/usePlanning";
import { QuickAdd } from "../tasks/QuickAdd";
import { TaskDetail } from "../tasks/TaskDetail";
import { TaskList, useTaskActions } from "../tasks/TaskList";
import { openOn, overdue, type Task } from "../tasks/model";
import { useTaken } from "../tasks/useTaken";
import { agendaToday, mealsOn } from "../today";
import type { CalendarData, HealthData, LiveResource, RecipesData } from "../types";
import { AgendaEvent, formatShortDate } from "./agenda";
import { relativeDay } from "./health";
import { recoveryText } from "./health-insights";
import { Icon } from "./Icon";
import { EmptyState, ErrorState, ResourceState, resourceStatus } from "./Panel";

const MAX_EVENTS = 5;
const MAX_TASKS = 5;

/**
 * One part of the card with its own loading and error state, so a source that fails never hides
 * the others and never reads as "nothing planned". `ready`: there is something to show, from the
 * server or from this device.
 */
function TodayPart({ title, aside, resource, ready, reserve, notConfigured, compact = false, children }: {
  title: string;
  aside?: ReactNode;
  resource: LiveResource<unknown>;
  ready: boolean;
  reserve?: string;
  /** Explanation while the source is not linked. */
  notConfigured?: string;
  /** A single line (Eten, Herstel): the title stands in front of it on wide enough cards. */
  compact?: boolean;
  children: ReactNode;
}) {
  // The copy on this device while the server is unreachable: the page's banner already says so.
  const copy = ready && resource.data === null && Boolean(resource.unreachable);
  const status = copy ? { tone: "neutral", detail: "Kopie van dit toestel." } : resourceStatus(resource, false, Date.now());
  const busy = resource.loading || resource.refreshing;
  const failed = !ready && resource.error !== null && !resource.notConfigured;
  const id = `vandaag-${title.toLowerCase()}`;
  const retry = (
    <button type="button" className="button-ghost" onClick={() => void resource.refresh()} disabled={busy}>
      {busy ? "Bezig…" : "Opnieuw proberen"}
    </button>
  );
  return (
    <section className={`today-part${compact ? " is-compact" : ""}`} aria-labelledby={id}>
      <header className="today-head">
        <h3 id={id}>{title}</h3>
        {aside}
      </header>
      <p className="visually-hidden" role="status" aria-live="polite">{status.detail}</p>
      <div className="today-body">
        {ready && (status.tone === "warning" || status.tone === "error") && (
          <p className={`today-alert tone-${status.tone}`}>{status.detail}{!resource.unreachable && <> {retry}</>}</p>
        )}
        {ready ? children
          : resource.notConfigured ? <EmptyState message={notConfigured ?? "Niet geconfigureerd op de server"} />
          : failed && resource.unreachable ? <EmptyState message="Niet geladen." />
          : failed && compact ? <p className="today-alert tone-error">Laden mislukt. {retry}</p>
          : failed ? <ErrorState message={resource.error ?? ""} onRetry={() => void resource.refresh()} busy={busy} />
          : <ResourceState loading lines={compact ? 1 : 3} reserve={reserve} empty="" />}
      </div>
    </section>
  );
}

/** A line that opens a page; the arrow shows that it is a link. */
function TodayLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="today-link" href={href}><span>{children}</span><Icon name="next" size={15} /></a>;
}

function TodayAgenda({ now }: { now: Date }) {
  const agenda = useLiveResource<CalendarData>("/api/calendar", 5 * 60 * 1000, "/api/calendar?refresh=1", { keep: true });
  const { events, next } = agendaToday(agenda.data?.events ?? [], now);
  const unavailable = agenda.data?.calendars?.filter((calendar) => calendar.status === "unavailable") ?? [];
  const first = next?.events[0];
  return (
    <TodayPart
      title="Agenda"
      resource={agenda}
      ready={agenda.data !== null}
      reserve="today-agenda"
      notConfigured="Voeg de openbare ICS-links van je agenda's toe aan de serveromgeving om je afspraken hier te zien."
      aside={agenda.data && (
        <button type="button" className="icon-button panel-refresh" aria-label="Agenda vernieuwen" title="Agenda vernieuwen" disabled={agenda.refreshing} onClick={() => void agenda.refresh()}>
          <Icon name="refresh" size={16} />
        </button>
      )}
    >
      {unavailable.length > 0 && <p className="inline-warning">Niet geladen: {unavailable.map((calendar) => calendar.name).join(", ")}</p>}
      {events.length ? (
        <ul className="agenda-events">
          {events.slice(0, MAX_EVENTS).map((event) => <AgendaEvent key={event.id ?? `${event.start}-${event.title}`} event={event} />)}
        </ul>
      ) : (
        <p className="empty-state">{unavailable.length ? "Geen afspraken meer vandaag in de agenda's die wel geladen zijn." : "Geen afspraken meer vandaag."}</p>
      )}
      {events.length > MAX_EVENTS && <p className="agenda-more">+{events.length - MAX_EVENTS} meer vandaag</p>}
      {/* What comes next opens the agenda: one line instead of two. */}
      {next && first ? (
        <TodayLink href="/agenda">
          <span className="today-next">
            <strong>{next.label === "Morgen" ? "Morgen" : `${next.label} ${formatShortDate(next.key)}`}</strong>
            {` · ${first.allDay ? "hele dag" : formatTime(first.start)} ${first.title}${next.events.length > 1 ? ` (+${next.events.length - 1})` : ""}`}
          </span>
        </TodayLink>
      ) : <TodayLink href="/agenda">Volledige agenda</TodayLink>}
    </TodayPart>
  );
}

/** Overdue first, then today, tickable (docs/taken.md). */
function TodayTasks({ csrfToken }: { csrfToken: string }) {
  const state = useTaken(csrfToken);
  const actions = useTaskActions(state);
  const [openId, setOpenId] = useState<string | null>(null);
  const tasks = state.tasks ?? [];
  const late = overdue(tasks, state.today);
  const list = [...late, ...openOn(tasks, state.today)];
  return (
    <TodayPart
      title="Taken"
      resource={state.resource}
      ready={state.tasks !== null}
      reserve="today-tasks"
      notConfigured="Koppel de data-repository om je taken hier te zien en af te vinken."
      aside={state.tasks && <span className="section-aside">{list.length} open{late.length > 0 && ` · ${late.length} achterstallig`}</span>}
    >
      {state.error && <p className="task-error" role="alert">{state.error}</p>}
      <TaskList tasks={list.slice(0, MAX_TASKS)} state={state} actions={actions} onOpen={(task: Task) => setOpenId(task.id)} showDate empty="Niets gepland voor vandaag." />
      <div className="today-actions">
        <details className="task-add-toggle">
          <summary><Icon name="plus" size={16} /> Taak toevoegen</summary>
          <QuickAdd state={state} defaultDate={state.today} compact />
        </details>
        <TodayLink href="/taken">{list.length > MAX_TASKS ? `Alle taken (+${list.length - MAX_TASKS})` : "Alle taken"}</TodayLink>
      </div>
      <TaskDetail taskId={openId} state={state} actions={actions} onClose={() => setOpenId(null)} onOpen={(task) => setOpenId(task.id)} />
      {actions.dialog}
    </TodayPart>
  );
}

/** What the week planning says for today; hidden while the data repository is not linked. */
function TodayMeals({ csrfToken, now }: { csrfToken: string; now: Date }) {
  const planning = usePlanning(csrfToken);
  const recipes = useLiveResource<RecipesData>(RECIPES_URL, 15 * 60 * 1000);
  if (planning.resource.notConfigured) return null;
  const { meals, dinner } = mealsOn(planning.items ?? [], recipes.data?.recipes ?? null, planning.today ?? brusselsDate(now.getTime()));
  return (
    <TodayPart title="Eten" compact resource={planning.resource} ready={planning.items !== null}>
      {meals.map((meal) => {
        const text = <>{meal.label !== "Diner" && <><small>{`${meal.label} ·`}</small>{" "}</>}{meal.title}{" "}<small>{`· ${formatNumber(meal.portions)} ${meal.portions === 1 ? "portie" : "porties"}`}</small></>;
        return meal.href ? <TodayLink key={meal.id} href={meal.href}>{text}</TodayLink> : <p key={meal.id} className="today-line">{text}</p>;
      })}
      {!dinner && <TodayLink href="/recepten/week"><span className="today-muted">Nog geen avondeten gepland</span></TodayLink>}
    </TodayPart>
  );
}

/** Only the conclusion; the card Gezondheid has the values. Hidden while Garmin is not linked. */
function TodayRecovery({ health }: { health: LiveResource<HealthData> }) {
  if (health.notConfigured) return null;
  const data = health.data;
  const date = data?.insights.recovery?.date;
  return (
    <TodayPart title="Herstel" compact resource={health} ready={data !== null}>
      {data && (
        <TodayLink href="/gezondheid">
          {recoveryText(data).title}
          {(data.stale || (date && date !== data.today)) && (
            <>{" "}<small>· {[date && date !== data.today ? relativeDay(date, data.today) : null, data.stale ? "verouderd" : null].filter(Boolean).join(" · ")}</small></>
          )}
        </TodayLink>
      )}
    </TodayPart>
  );
}

/** The first card of the Overzicht: appointments, tasks, food and recovery of today. */
export function TodayPanel({ csrfToken, now, health }: { csrfToken: string; now: Date; health: LiveResource<HealthData> }) {
  return (
    <section className="panel today-panel" aria-labelledby="panel-vandaag">
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="panel-icon" aria-hidden="true"><Icon name="calendar" size={18} /></span>
          <h2 id="panel-vandaag">Vandaag</h2>
        </div>
      </header>
      <div className="panel-body">
        <TodayAgenda now={now} />
        <TodayTasks csrfToken={csrfToken} />
        <TodayMeals csrfToken={csrfToken} now={now} />
        <TodayRecovery health={health} />
      </div>
    </section>
  );
}
