import { useEffect, useState, type ReactNode } from "react";
import { formatNumber, formatTime } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import { mergeGarminExtra, readGarminExtra, storeGarminExtra } from "../garmin-extra";
import type { GarminData, GarminExtraData, GarminExtraResults, LiveResource } from "../types";
import { ActivityList, formatDuration, relativeDay } from "./health";
import { Panel, ResourceState } from "./Panel";

export const GARMIN_URL = "/api/garmin";
export const GARMIN_EXTRA_URL = "/api/garmin/extra";

const STRESS_LABELS = { calm: "rustig", balanced: "in balans", stressful: "stressvol", very_stressful: "erg stressvol" };
const HRV_LABELS = { POOR: "zwak", LOW: "laag", UNBALANCED: "uit balans", BALANCED: "in balans" };
const minutesText = (minutes: number) => formatDuration(minutes * 60);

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
  const { sleep, tonight, bodyBattery, steps, restingHr, stress, intensity, activities, today } = data;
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
        {tonight && (
          <Metric
            title="Aanbevolen bedtijd"
            value={tonight.bedtimeFrom ?? tonight.bedtimeTo ?? (tonight.needMinutes !== null ? minutesText(tonight.needMinutes) : null)}
            unit={tonight.bedtimeFrom && tonight.bedtimeTo ? `tot ${tonight.bedtimeTo}` : undefined}
            details={["komende nacht", tonight.needMinutes !== null ? `slaapbehoefte ${minutesText(tonight.needMinutes)}` : null]}
            empty="Niet beschikbaar"
          />
        )}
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
        <Metric
          title="Stress"
          value={stress && formatNumber(stress.value, 0)}
          unit="/100"
          details={stress ? [relativeDay(stress.date, today), "gemiddeld", stress.level && STRESS_LABELS[stress.level]] : []}
          empty="Niet beschikbaar"
        />
        <Metric
          title="Rusthartslag"
          value={restingHr && formatNumber(restingHr.value, 0)}
          unit="bpm"
          details={restingHr ? [relativeDay(restingHr.date, today)] : []}
          empty="Niet beschikbaar"
        />
        <Metric
          title="Intensiteit"
          value={intensity && formatNumber(intensity.minutes, 0)}
          unit="min"
          details={intensity ? ["sinds maandag", intensity.goal !== null ? `weekdoel ${formatNumber(intensity.goal, 0)}` : null] : []}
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

type Item<Id extends keyof GarminExtraResults> = GarminExtraResults[Id];

// Not fetched yet is something else than fetched and empty in Garmin.
const emptyText = (item: Item<keyof GarminExtraResults>) => (item ? "Geen waarde in Garmin" : "Nog niet opgehaald");
const signed = (value: number) => `${value > 0 ? "+" : ""}${formatNumber(value, 1)}`;

function Extra({ items, resource, explained }: { items: GarminExtraResults; resource: LiveResource<GarminExtraData>; explained: boolean }) {
  const { data, error } = resource;
  const today = data?.today ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Brussels" }).format(new Date());
  const hrv = items.hrv?.value ?? null;
  const vo2 = items.vo2Max?.value ?? null;
  const vo2Main = vo2?.general ?? vo2?.cycling ?? null;
  const age = items.fitnessAge?.value ?? null;
  const weight = items.weight?.value ?? null;
  const fetched = Object.values(items).flatMap((item) => (item ? [item.fetchedAt] : [])).sort();
  const part = (label: string, value: number | null, unit: string) => (value !== null ? `${label} ${formatNumber(value, 1)}${unit}` : null);
  // A problem with Garmin as a whole is already explained at the top of the card.
  const notices = data?.warnings.filter(({ source }) => !(explained && source === "Garmin")) ?? (error ? [{ source: "Herstel en lichaam", message: error }] : []);
  return (
    <>
      <h3 className="health-subtitle">Herstel en lichaam</h3>
      {notices.length > 0 && (
        <div className="notice-list" role="status">
          {notices.map((notice) => <p key={notice.source}><strong>{notice.source}:</strong> {notice.message}</p>)}
        </div>
      )}
      <div className="metric-grid compact garmin-metrics">
        <Metric
          title="Gewicht"
          value={weight && formatNumber(weight.kg, 1)}
          unit="kg"
          details={weight ? [
            relativeDay(weight.date, today),
            weight.change ? `${signed(weight.change.kg)} kg sinds ${relativeDay(weight.change.since, today)}` : null,
            part("vet", weight.fatPercent, "%"), part("spieren", weight.muscleKg, " kg"), part("water", weight.waterPercent, "%"),
            part("bot", weight.boneKg, " kg"), part("BMI", weight.bmi, ""),
          ] : []}
          empty={items.weight ? "Geen meting in de laatste 30 dagen" : emptyText(items.weight)}
        />
        <Metric
          title="HRV"
          value={hrv && formatNumber(hrv.lastNight, 0)}
          unit="ms"
          details={hrv ? [
            relativeDay(hrv.date, today),
            hrv.status && HRV_LABELS[hrv.status],
            hrv.weekly !== null ? `gem. 7 d ${formatNumber(hrv.weekly, 0)}` : null,
            hrv.normalLow !== null && hrv.normalHigh !== null ? `normaal ${formatNumber(hrv.normalLow, 0)}–${formatNumber(hrv.normalHigh, 0)}` : null,
          ] : []}
          empty={emptyText(items.hrv)}
        />
        <Metric
          title="VO2max"
          value={vo2Main && formatNumber(vo2Main.value, 1)}
          details={vo2Main ? [
            relativeDay(vo2Main.date, today),
            vo2?.general ? (vo2.cycling ? `fietsen ${formatNumber(vo2.cycling.value, 1)}` : null) : "fietsen",
          ] : []}
          empty={emptyText(items.vo2Max)}
        />
        <Metric
          title="Fitnessleeftijd"
          value={age && formatNumber(age.value, 0)}
          unit="jaar"
          details={age ? [
            age.actualAge !== null ? `echte leeftijd ${formatNumber(age.actualAge, 0)}` : null,
            age.achievable !== null ? `haalbaar ${formatNumber(age.achievable, 0)}` : null,
          ] : []}
          empty={emptyText(items.fitnessAge)}
        />
      </div>
      <p className="metric-note">
        {[
          fetched.length ? `Opgehaald ${relativeDay(fetched[0].slice(0, 10), today)} om ${formatTime(fetched[0])}` : null,
          data && data.usedToday !== null ? `vandaag ${data.usedToday} van ${data.maxPerDay} keer ververst` : null,
          data?.nextFrom ? `opnieuw vanaf ${data.nextFrom}` : null,
        ].filter(Boolean).join(" · ")}
      </p>
    </>
  );
}

export function GarminPanel() {
  const resource = useLiveResource<GarminData>(GARMIN_URL, 30 * 60 * 1000, `${GARMIN_URL}?refresh=1`);
  // The server decides whether this may ask Garmin; the last values stay on this device, because
  // the server forgets them when it sleeps and may not ask again right away.
  const extra = useLiveResource<GarminExtraData>(GARMIN_EXTRA_URL, 30 * 60 * 1000);
  const [items, setItems] = useState(readGarminExtra);
  const received = extra.data?.items;
  useEffect(() => {
    if (!received) return;
    const merged = mergeGarminExtra(readGarminExtra(), received);
    storeGarminExtra(merged);
    setItems(merged);
  }, [received]);
  const hasExtra = extra.data !== null || Object.values(items).some(Boolean);
  const refresh = async () => { await Promise.all([resource.refresh(), extra.refresh()]); };
  return (
    <Panel title="Garmin" eyebrow="Slaap, energie en training" icon="trend" className="garmin-panel" resource={{ ...resource, refresh }} stale={resource.data?.stale} keepContentOnError={hasExtra}>
      {resource.data ? (
        <Content data={resource.data} />
      ) : resource.notConfigured ? (
        <p className="empty-state">Maak in Garmin Connect een persoonlijke API-sleutel en stel die op de server in als GARMIN_API_KEY.</p>
      ) : resource.loading || !resource.error ? (
        <ResourceState loading={resource.loading} reserve="garmin" empty="Geen Garmin-gegevens beschikbaar." />
      ) : null}
      {!resource.notConfigured && !resource.loading && hasExtra && <Extra items={items} resource={extra} explained={Boolean(resource.error) || Boolean(resource.data?.warnings.some(({ source }) => source === "Garmin"))} />}
    </Panel>
  );
}
