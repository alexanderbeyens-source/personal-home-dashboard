import { useState } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { HEALTH_URL } from "../components/HealthPanel";
import { ActivityList } from "../components/health";
import { HeartRateZones, LinkList, RangePicker, RecoverySummary, TrainingBalance, Trends, WeekOverview, hasBalance, type HealthRangeDays } from "../components/health-insights";
import { Panel, ResourceState } from "../components/Panel";
import { useLiveResource } from "../hooks/useLiveResource";
import type { HealthData } from "../types";

export function HealthPage(props: PageProps) {
  const resource = useLiveResource<HealthData>(HEALTH_URL, 30 * 60 * 1000, `${HEALTH_URL}?refresh=1`, { keep: true });
  const [range, setRange] = useState<HealthRangeDays>(14);
  const data = resource.data;
  return (
    <AppShell {...props} wide title="Gezondheid" intro={<p>Slaap, hartslag en activiteit van je Garmin, via intervals.icu. Ontbrekende waarden worden niet als nul getoond.</p>}>
      {data?.warnings.length ? (
        <div className="notice-list" role="status">
          {data.warnings.map((warning) => <p key={warning.source}><strong>{warning.source}:</strong> {warning.message}</p>)}
        </div>
      ) : null}
      <div className="page-grid">
        <Panel title="Vandaag en deze week" icon="heart" className="span-12" resource={resource} stale={data?.stale}>
          {data ? (
            <>
              <RecoverySummary data={data} />
              <h3 className="health-subtitle">Laatste 7 dagen</h3>
              <WeekOverview data={data} />
              <HeartRateZones data={data} />
              <a className="source-link" href={data.sourceUrl} target="_blank" rel="noopener noreferrer">{data.source}</a>
            </>
          ) : resource.notConfigured ? (
            <p className="empty-state">Er is nog geen gezondheidsbron gekoppeld. Zie de README voor de stappen met intervals.icu.</p>
          ) : (
            <ResourceState loading={resource.loading} empty="Geen gezondheidsdata beschikbaar." />
          )}
        </Panel>
        {data && (
          <>
            <div className="span-12"><RangePicker value={range} onChange={setRange} /></div>
            <Panel title="Trends" eyebrow={`Laatste ${range} dagen`} icon="trend" className="span-12" resource={resource} refreshable={false}>
              <Trends data={data} range={range} />
            </Panel>
            {hasBalance(data) && (
              <Panel title="Trainingsbalans" eyebrow={`Laatste ${range} dagen`} icon="trend" className="span-12" resource={resource} refreshable={false}>
                <TrainingBalance data={data} range={range} />
              </Panel>
            )}
            <Panel title="Activiteiten" eyebrow="Laatste 30 dagen" icon="trend" className="span-12" resource={resource} refreshable={false}>
              {data.activities.length ? <ActivityList activities={data.activities} detailed /> : <p className="empty-state">Geen activiteiten in de laatste 30 dagen.</p>}
            </Panel>
            <Panel title="Verbanden" eyebrow="Eerste versie" icon="trend" className="span-12" resource={resource} refreshable={false}>
              <LinkList data={data} />
            </Panel>
          </>
        )}
      </div>
    </AppShell>
  );
}
