import { Panel, ResourceState } from "../components/Panel";
import { dayTitle, lateText, newsletterBlock, type Task } from "./model";
import { useTaken } from "./useTaken";

/**
 * The block "Taken" in the daily newsletter (BR-TAAK-19): overdue (oldest first), today (by time)
 * and the next 3 days. It is read live from the task list, so it is never out of date, and only
 * shown with the newest edition: an older edition does not show today's tasks.
 */
export function NewsletterTasks({ csrfToken }: { csrfToken: string }) {
  const state = useTaken(csrfToken);
  const block = state.tasks ? newsletterBlock(state.tasks, state.today) : null;
  const empty = block && !block.overdue.length && !block.today.length && block.days.every((entry) => !entry.tasks.length);
  return (
    <Panel title="Taken" icon="check" className="span-12" resource={state.resource} moreHref="/taken" moreLabel="Naar Taken" refreshable={false} keepContentOnError={Boolean(state.tasks)}>
      {!block ? (
        <ResourceState loading={state.resource.loading} empty="De taken zijn momenteel niet beschikbaar." />
      ) : empty ? (
        <p className="empty-state">Geen taken gepland.</p>
      ) : (
        <div className="taak-newsletter">
          {block.overdue.length > 0 && <Group title="Achterstallig" tasks={block.overdue} today={state.today} late />}
          {block.today.length > 0 && <Group title="Vandaag" tasks={block.today} today={state.today} />}
          {block.days.filter((entry) => entry.tasks.length).map((entry) => (
            <Group key={entry.day} title={dayTitle(entry.day, state.today)} tasks={entry.tasks} today={state.today} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Group({ title, tasks, today, late = false }: { title: string; tasks: Task[]; today: string; late?: boolean }) {
  return (
    <section>
      <h3 className="taak-day">{title}</h3>
      <ul className="newsletter-bullets">
        {tasks.map((task) => (
          <li key={task.id}>
            {task.tijd && <strong>{task.tijd} </strong>}
            {task.titel}
            {late && task.datum && <span className="taak-late"> · {lateText(task.datum, today)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
