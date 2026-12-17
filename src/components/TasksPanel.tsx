import { QuickAdd } from "../tasks/QuickAdd";
import { TaskDetail } from "../tasks/TaskDetail";
import { TaskList, useTaskActions } from "../tasks/TaskList";
import { openOn, overdue, type Task } from "../tasks/model";
import { useTaken } from "../tasks/useTaken";
import { Icon } from "./Icon";
import { Panel, ResourceState } from "./Panel";
import { useState } from "react";

const MAX_SHOWN = 8;

/** Widget "Vandaag" on the home page: overdue first, then today, at most 8, tickable (docs/taken.md). */
export function TasksPanel({ csrfToken }: { csrfToken: string }) {
  const state = useTaken(csrfToken);
  const actions = useTaskActions(state);
  const [openId, setOpenId] = useState<string | null>(null);
  const tasks = state.tasks ?? [];
  const list = [...overdue(tasks, state.today), ...openOn(tasks, state.today)];
  const shown = list.slice(0, MAX_SHOWN);
  const late = list.length - openOn(tasks, state.today).length;
  return (
    <Panel
      title="Taken"
      eyebrow={state.tasks ? `Vandaag · ${list.length} open${late ? ` · ${late} achterstallig` : ""}` : "Vandaag"}
      icon="check"
      className="tasks-panel"
      resource={state.resource}
      moreHref="/taken"
      moreLabel={list.length > MAX_SHOWN ? `+ ${list.length - MAX_SHOWN} meer` : "Alle taken"}
      refreshable={false}
      keepContentOnError={Boolean(state.tasks)}
    >
      {state.error && <p className="task-error" role="alert">{state.error}</p>}
      {state.tasks ? (
        <TaskList tasks={shown} state={state} actions={actions} onOpen={(task: Task) => setOpenId(task.id)} showDate empty="Niets gepland voor vandaag." />
      ) : state.resource.notConfigured ? (
        <p className="empty-state">Koppel de data-repository om je taken hier te zien en af te vinken.</p>
      ) : (
        <ResourceState loading={state.resource.loading} reserve="tasks" empty="De taken zijn momenteel niet beschikbaar." />
      )}
      {state.tasks && (
        <details className="task-add-toggle">
          <summary><Icon name="plus" size={16} /> Taak toevoegen</summary>
          <QuickAdd state={state} defaultDate={state.today} compact />
        </details>
      )}
      <TaskDetail taskId={openId} state={state} actions={actions} onClose={() => setOpenId(null)} onOpen={(task) => setOpenId(task.id)} />
      {actions.dialog}
    </Panel>
  );
}
