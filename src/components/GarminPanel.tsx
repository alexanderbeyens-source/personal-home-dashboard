import type { ReactNode } from "react";
import { formatNumber, formatTime } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import type { GarminData } from "../types";
import { ActivityList, formatDuration, relativeDay } from "./health";
import { Panel, ResourceState } from "./Panel";

export const GARMIN_URL = "/api/garmin";

function Metric({ title, value, unit, details, empty }: { title: string; value: string | null; unit?: string; details: (string | null)[]; empty: string }) {
  return (
    <article className="metric-card">
      <header className="metric-head"><h3>{title}</h3></header>
      {value !== null ? (
        <>
          <p className="metric-value">{value}{unit && <small>{unit}</small>}</p>
          <p className="metric-period">{details.filter(Boolean).join(" · ")}</p>
        </>
      ) : <p className="empty-state">{empty}</p>}
    </article>
  );
}

function Content({ data }: { data: GarminData }): ReactNode {
  const { sleep, bodyBattery, steps, activities, today } = data;
  // Not loaded is something else than a night Garmin has no sleep for (yet).
  const sleepFailed = data.warnings.some(({ source }) => source === "Garmin" || source.includes("Slaap"));
  const phase = (label: string, seconds: number | null) => (seconds !== null ? `${label} ${formatDuration(seconds)}` : null);
  return (
    <>
      {data.warnings.length > 0 && (
        <div className="notice-list" role="status">
          {data.warnings.map((warning) => <p key={warning.message}><strong>{warning.source}:</strong> {warning.message}</p>)}
        </div>
      )}
      <div className="metric-grid compact garmin-metrics">
        <Metric
          title="Slaap"
          value={sleep && formatDuration(sleep.seconds)}
          details={sleep ? [relativeDay(sleep.date, today), phase("diep", sleep.deepSeconds), phase("licht", sleep.lightSeconds), phase("REM", sleep.remSeconds), phase("wakker", sleep.awakeSeconds)] : []}
          empty={sleepFailed ? "Niet beschikbaar" : "Nog geen slaap van vannacht"}
        />
        <Metric
          title="Body Battery"
          value={bodyBattery && formatNumber(bodyBattery.value, 0)}
          unit="/100"
          details={bodyBattery ? [
            relativeDay(bodyBattery.date, today),
            bodyBattery.highest !== null ? `hoogste ${formatNumber(bodyBattery.highest, 0)}` : null,
            bodyBattery.lowest !== null ? `laagste ${formatNumber(bodyBattery.lowest, 0)}` : null,
          ] : []}
          empty="Niet beschikbaar"
        />
        <Metric
          title="Stappen"
          value={steps && formatNumber(steps.value, 0)}
          details={steps ? [relativeDay(steps.date, today), steps.goal !== null ? `doel ${formatNumber(steps.goal, 0)}` : null] : []}
          empty="Niet beschikbaar"
        />
      </div>
      <h3 className="health-subtitle">Laatste activiteiten</h3>
      {activities?.length
        ? <ActivityList activities={activities} />
        : <p className="empty-state">{activities ? "Nog geen activiteiten in Garmin Connect." : "Niet beschikbaar"}</p>}
      <p className="metric-note">Garmin Connect · opgehaald om {formatTime(data.updatedAt)}</p>
    </>
  );
}

export function GarminPanel() {
  const resource = useLiveResource<GarminData>(GARMIN_URL, 30 * 60 * 1000, `${GARMIN_URL}?refresh=1`);
  return (
    <Panel title="Garmin" eyebrow="Slaap, energie en training" icon="trend" className="garmin-panel" resource={resource} stale={resource.data?.stale}>
      {resource.data ? (
        <Content data={resource.data} />
      ) : resource.notConfigured ? (
        <p className="empty-state">Maak in Garmin Connect een persoonlijke API-sleutel en stel die op de server in als GARMIN_API_KEY.</p>
      ) : (
        <ResourceState loading={resource.loading} reserve="garmin" empty="Geen Garmin-gegevens beschikbaar." />
      )}
    </Panel>
  );
}
