import { useEffect, useState } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { Panel, ResourceState } from "../components/Panel";
import { SyncStatus } from "../recipes/SyncStatus";
import { ExercisesView } from "../fitness/ExercisesView";
import { HistoryView } from "../fitness/HistoryView";
import { openSession } from "../fitness/model";
import { ProgressView } from "../fitness/ProgressView";
import { TrainingView } from "../fitness/TrainingView";
import { useFitness } from "../fitness/useFitness";
import { useRestTimer } from "../fitness/useRestTimer";

// Tab Fitness (docs/fitness.md): Training, Historiek, Progressie and Oefeningen, each with its own
// address (/fitness, /fitness/historiek, …) so the back button and a home-screen bookmark work.

const VIEWS = [
  { id: "training", path: "/fitness", label: "Training" },
  { id: "historiek", path: "/fitness/historiek", label: "Historiek" },
  { id: "progressie", path: "/fitness/progressie", label: "Progressie" },
  { id: "oefeningen", path: "/fitness/oefeningen", label: "Oefeningen" },
] as const;
type View = (typeof VIEWS)[number]["id"];

const viewFromPath = (path: string): View => VIEWS.find((entry) => entry.path === path.replace(/\/+$/, ""))?.id ?? "training";

export function FitnessPage(props: PageProps) {
  const state = useFitness(props.csrfToken);
  const timer = useRestTimer();
  const [view, setView] = useState(() => viewFromPath(window.location.pathname));

  useEffect(() => {
    const onPop = () => setView(viewFromPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setView(viewFromPath(path));
    window.scrollTo({ top: 0 });
  };

  const { resource, doc } = state;
  const running = doc ? openSession(doc) : null;
  const title = VIEWS.find((entry) => entry.id === view)?.label ?? "Fitness";

  return (
    <AppShell {...props} title="Fitness">
      <nav className="book-tabs fit-tabs" aria-label="Weergaven">
        {VIEWS.map((entry) => (
          <button key={entry.id} type="button" className={view === entry.id ? "is-active" : undefined} aria-current={view === entry.id ? "page" : undefined} onClick={() => go(entry.path)}>
            {entry.label}
            {entry.id === "training" && running && view !== "training" && <span className="fit-tab-dot" aria-label="sessie bezig" />}
          </button>
        ))}
      </nav>
      <SyncStatus state={state} />
      <Panel title={title} icon="dumbbell" className="fit-panel" resource={resource} refreshable={false} keepContentOnError={Boolean(doc)} fromDevice={state.fromDevice}>
        {!doc ? (
          resource.notConfigured ? (
            <p className="empty-state">Fitness is nog niet gekoppeld: Northstar heeft GITHUB_DATA_TOKEN en GITHUB_DATA_REPO nodig.</p>
          ) : (
            <ResourceState loading={resource.loading} reserve="tasks" empty="De fitnessgegevens zijn momenteel niet beschikbaar." />
          )
        ) : view === "training" ? (
          <TrainingView state={state} doc={doc} timer={timer} go={go} />
        ) : view === "historiek" ? (
          <HistoryView state={state} doc={doc} go={go} />
        ) : view === "progressie" ? (
          <ProgressView doc={doc} today={state.today} />
        ) : (
          <ExercisesView state={state} doc={doc} />
        )}
      </Panel>
    </AppShell>
  );
}
