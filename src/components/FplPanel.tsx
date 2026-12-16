import { useLiveResource } from "../hooks/useLiveResource";
import type { FplSummary } from "../types";
import { FPL_URL, FplOverview, useMinuteClock } from "./fpl";
import { Panel, ResourceState } from "./Panel";

// FPL widget on the start page: deadline countdown, points, rank, main mini-league and injured
// starters. Tapping it opens the FPL tab. A failing FPL API never blocks the rest of the dashboard.
export function FplPanel() {
  const resource = useLiveResource<FplSummary>(FPL_URL, 2 * 60 * 1000, `${FPL_URL}?refresh=1`);
  const now = useMinuteClock();
  if (resource.notConfigured) return null;
  const data = resource.data;
  return (
    <Panel
      title="FPL"
      eyebrow={data?.team.name ?? "Fantasy Premier League"}
      icon="trophy"
      className="fpl-panel"
      resource={resource}
      stale={data?.stale}
      moreHref="/fpl"
      moreLabel="Volledig FPL-overzicht"
    >
      {data ? (
        <a className="fpl-widget-link" href="/fpl" aria-label="FPL-tab openen">
          <FplOverview data={data} now={now} />
        </a>
      ) : resource.error ? (
        <p className="empty-state">FPL tijdelijk niet beschikbaar.</p>
      ) : (
        <ResourceState loading={resource.loading} reserve="fpl" empty="FPL tijdelijk niet beschikbaar." />
      )}
    </Panel>
  );
}
