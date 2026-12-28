import { useState, type ReactNode } from "react";
import { LOCALE, formatNumber } from "../format";
import { useElementWidth } from "../hooks/useElementWidth";
import type { HealthData, HealthDay, HealthLink, HealthRange } from "../types";
import { formatDuration, pageMetrics, relativeDay } from "./health";
import { ScrollRegion } from "./ScrollRegion";

const shortDate = (date: string) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00`));
const joinDutch = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} en ${parts.at(-1)}`);
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T12:00:00Z`) / 86_400_000);

/* ---------- Herstel ---------- */

const POSITION_TEXT = {
  hrv: { lower: "je HRV ligt lager dan normaal", higher: "je HRV ligt hoger dan normaal" },
  restingHr: { lower: "je rusthartslag ligt lager dan normaal", higher: "je rusthartslag ligt hoger dan normaal" },
  sleepSeconds: { lower: "je sliep korter dan normaal", higher: "je sliep langer dan normaal" },
};
const RECOVERY_NAMES = { hrv: "HRV", restingHr: "rusthartslag", sleepSeconds: "slaap" };

export function recoveryText({ insights }: Pick<HealthData, "insights">) {
  const recovery = insights.recovery;
  if (!recovery) return { title: "Nog geen meting", text: "Er zijn nog geen waarden van vandaag of gisteren." };
  if (!recovery.compared) return { title: "Nog geen vergelijking", text: "Je normale bereik is bekend zodra er minstens 7 dagen gemeten zijn." };
  const different = recovery.items.flatMap((item) => (item.position === "lower" || item.position === "higher" ? [POSITION_TEXT[item.metric][item.position]] : []));
  const normal = recovery.items.filter((item) => item.position === "normal").map((item) => RECOVERY_NAMES[item.metric]);
  const sentence = different.length ? joinDutch(different) : `${joinDutch(normal)} ${normal.length === 1 ? "ligt" : "liggen"} in je normale bereik`;
  return {
    title: recovery.signals === 0 ? (recovery.compared > 1 ? "Goed hersteld" : "Niets opvallends") : recovery.signals === 1 ? "Eén aandachtspunt" : "Minder hersteld",
    text: `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`,
  };
}

export function RecoverySummary({ data }: { data: HealthData }) {
  const { title, text } = recoveryText(data);
  const date = data.insights.recovery?.date;
  return (
    <div className="recovery">
      <p className="kicker">Herstel{date ? ` · ${relativeDay(date, data.today)}` : ""}</p>
      <p className="recovery-title">{title}</p>
      <p className="recovery-text">{text}</p>
    </div>
  );
}

/* ---------- Week ---------- */

export function WeekOverview({ data }: { data: HealthData }) {
  const { current, previous } = data.insights.week;
  const rows = [
    { id: "activities", title: "Activiteiten", format: (value: number) => formatNumber(value, 0) },
    { id: "activeSeconds", title: "Tijd actief", format: formatDuration },
    { id: "sleepSeconds", title: "Slaap per nacht", format: formatDuration },
    { id: "steps", title: "Stappen per dag", format: (value: number) => formatNumber(value, 0) },
  ] as const;
  return (
    <>
      <div className="metric-grid week-grid">
        {rows.map(({ id, title, format }) => {
          const value = current[id];
          const before = previous[id];
          const difference = value !== null && before !== null ? value - before : null;
          return (
            <article key={id} className="metric-card">
              <header className="metric-head"><h4>{title}</h4></header>
              {value === null ? <p className="empty-state">Niet beschikbaar</p> : <p className="metric-value">{format(value)}</p>}
              {value !== null && before !== null && difference !== null && (
                <p className="metric-period">
                  {format(value) === format(before) ? "evenveel als" : `${format(Math.abs(difference))} ${difference > 0 ? "meer" : "minder"} dan`} de 7 dagen ervoor
                </p>
              )}
            </article>
          );
        })}
      </div>
      <p className="metric-note">{shortDate(current.from)} tot {shortDate(current.to)}. De stappen van vandaag tellen nog niet mee.</p>
    </>
  );
}

export function HeartRateZones({ data }: { data: HealthData }) {
  const zones = data.insights.zones;
  if (!zones) return null;
  const total = zones.seconds.reduce((sum, seconds) => sum + seconds, 0);
  const most = Math.max(...zones.seconds);
  return (
    <>
      <h3 className="health-subtitle">Hartslagzones · laatste {zones.days / 7} weken</h3>
      <ul className="zone-list">
        {zones.seconds.map((seconds, index) => (
          <li key={index}>
            <span>Zone {index + 1}</span>
            <span className="zone-track" aria-hidden="true"><span style={{ width: `${(seconds / most) * 100}%` }} /></span>
            <span className="zone-value">{formatDuration(seconds)} · {formatNumber((seconds / total) * 100, 0)} %</span>
          </li>
        ))}
      </ul>
      <p className="metric-note">Zone 1 is rustig, de hoogste zone is maximaal. Uit {zones.activities} {zones.activities === 1 ? "activiteit" : "activiteiten"} met hartslag.</p>
    </>
  );
}

/* ---------- Trends ---------- */

export const HEALTH_RANGES = [14, 30, 90] as const;
export type HealthRangeDays = (typeof HEALTH_RANGES)[number];

export function RangePicker({ value, onChange }: { value: HealthRangeDays; onChange: (days: HealthRangeDays) => void }) {
  return (
    <div className="segmented range-tabs" role="group" aria-label="Periode van de grafieken">
      {HEALTH_RANGES.map((days) => (
        <button key={days} type="button" className={`segment${value === days ? " is-active" : ""}`} aria-pressed={value === days} onClick={() => onChange(days)}>{days} dagen</button>
      ))}
    </div>
  );
}

export function daysInRange(data: HealthData, range: number) {
  const from = dayNumber(data.today) - range + 1;
  return data.days.filter((day) => dayNumber(day.date) >= from);
}

interface Series { name: string; values: { date: string; value: number }[]; second?: boolean }

/** Lines over real dates, on one scale. A gap of more than 3 days breaks the line. */
function TrendChart({ series, today, range, band, zero = false, format, label }: {
  series: Series[];
  today: string;
  range: number;
  band?: HealthRange | null;
  zero?: boolean;
  format: (value: number) => string;
  label: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [ref, width] = useElementWidth<HTMLDivElement>(300);
  const all = series.flatMap((item) => item.values);
  if (!all.length) return <p className="empty-state">Geen metingen in deze periode.</p>;
  const height = 130;
  const pad = { top: 10, right: 6, bottom: 22, left: 6 };
  const last = dayNumber(today);
  const first = last - range + 1;
  const limits = [...all.map((item) => item.value), ...(band ? [band.low, band.high] : []), ...(zero ? [0] : [])];
  const min = Math.min(...limits);
  const max = Math.max(...limits);
  const x = (date: string) => pad.left + ((dayNumber(date) - first) / (last - first)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (max === min ? 0.5 : 1 - (value - min) / (max - min)) * (height - pad.top - pad.bottom);
  const dates = [...new Set(all.map((item) => item.date))].sort();
  const shown = active && dates.includes(active) ? active : null;
  const at = (item: Series) => item.values.find((point) => point.date === shown);
  const bottom = height - pad.bottom;
  return (
    <div className="trend-chart">
      <p className="trend-readout">
        {shown
          ? <>{series.map((item) => { const point = at(item); return point && <strong key={item.name}>{series.length > 1 && `${item.name} `}{format(point.value)}</strong>; })}<span>{shortDate(shown)}</span></>
          : <span>{format(Math.min(...all.map((item) => item.value)))} tot {format(Math.max(...all.map((item) => item.value)))}</span>}
      </p>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label={label}
          onPointerLeave={() => setActive(null)}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const pointer = ((event.clientX - box.left) / (box.width || 1)) * width;
            setActive(dates.reduce((best, date) => (Math.abs(x(date) - pointer) < Math.abs(x(best) - pointer) ? date : best)));
          }}
        >
          {band && <rect className="trend-band" x={pad.left} width={width - pad.left - pad.right} y={y(band.high)} height={Math.max(1, y(band.low) - y(band.high))} />}
          <line className="imie-grid" x1={pad.left} x2={width - pad.right} y1={bottom} y2={bottom} />
          {zero && <line className="imie-baseline" x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} />}
          {shown && <line className="imie-cursor" x1={x(shown)} x2={x(shown)} y1={pad.top} y2={bottom} />}
          {series.map((item) => {
            const parts: Series["values"][] = [];
            for (const point of item.values) {
              const previous = parts.at(-1)?.at(-1);
              if (previous && dayNumber(point.date) - dayNumber(previous.date) <= 3) parts.at(-1)!.push(point);
              else parts.push([point]);
            }
            const end = item.values.at(-1);
            const current = shown ? at(item) : end;
            return (
              <g key={item.name} className={item.second ? "trend-second" : undefined}>
                {parts.map((part) => part.length === 1
                  ? <circle key={part[0].date} className="trend-point" cx={x(part[0].date)} cy={y(part[0].value)} r={3} />
                  : <polyline key={part[0].date} className="imie-line" points={part.map((point) => `${x(point.date).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")} />)}
                {current && <circle className="imie-dot" cx={x(current.date)} cy={y(current.value)} r={5} />}
              </g>
            );
          })}
          <text className="imie-axis" x={pad.left} y={height - 5}>{shortDate(new Date(first * 86_400_000).toISOString().slice(0, 10))}</text>
          <text className="imie-axis" x={width - pad.right} y={height - 5} textAnchor="end">vandaag</text>
        </svg>
      </div>
    </div>
  );
}

const points = (days: HealthDay[], pick: (day: HealthDay) => number | null) =>
  days.flatMap((day) => { const value = pick(day); return value === null ? [] : [{ date: day.date, value }]; });

export function Trends({ data, range }: { data: HealthData; range: HealthRangeDays }) {
  const days = daysInRange(data, range);
  const metrics = pageMetrics(data);
  return (
    <>
      <div className="trend-grid">
        {metrics.map((metric) => {
          const summary = data.summary[metric.id];
          const band = data.insights.ranges[metric.id];
          return (
            <article key={metric.id} className="metric-card">
              <header className="metric-head"><h4>{metric.title}</h4></header>
              {summary.value !== null && summary.date ? (
                <>
                  <p className="metric-value">{metric.format(summary.value)}{metric.unit && <small>{metric.unit}</small>}</p>
                  <p className="metric-period">
                    {relativeDay(summary.date, data.today)}
                    {band && ` · normaal ${metric.format(band.low)} tot ${metric.format(band.high)}`}
                  </p>
                  <TrendChart
                    series={[{ name: metric.title, values: points(days, (day) => day[metric.id]) }]}
                    today={data.today}
                    range={range}
                    band={band}
                    format={(value) => `${metric.format(value)}${metric.unit ? ` ${metric.unit}` : ""}`}
                    label={`${metric.title}, laatste ${range} dagen`}
                  />
                </>
              ) : <p className="empty-state">Niet beschikbaar</p>}
            </article>
          );
        })}
      </div>
      <p className="metric-note">De gekleurde band is je normale bereik: je gemiddelde van de voorbije 28 dagen, met je gewone schommeling erbij.</p>
      <details className="trend-table">
        <summary>Toon als tabel</summary>
        <ScrollRegion label="Dagwaarden">
          <table className="standings">
            <thead><tr><th scope="col">Dag</th>{metrics.map((metric) => <th key={metric.id} scope="col" className="num">{metric.title}</th>)}</tr></thead>
            <tbody>
              {[...days].reverse().map((day) => (
                <tr key={day.date}>
                  <th scope="row">{shortDate(day.date)}</th>
                  {metrics.map((metric) => { const value = day[metric.id]; return <td key={metric.id} className="num">{value === null ? "–" : metric.format(value)}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </>
  );
}

/* ---------- Trainingsbalans ---------- */

const form = (day: HealthDay) => (day.fitness !== null && day.fatigue !== null ? day.fitness - day.fatigue : null);
export const hasBalance = (data: HealthData) => data.days.some((day) => form(day) !== null && (day.fitness! > 0 || day.fatigue! > 0));

function formText(value: number) {
  if (value < -30) return "Je trainde veel meer dan je gewend bent. Plan wat rust in.";
  if (value < -10) return "Je traint meer dan je gewend bent en bouwt zo fitheid op.";
  if (value <= 5) return "Je training en rust zijn in evenwicht.";
  if (value <= 25) return "Je bent uitgerust.";
  return "Je trainde de laatste tijd weinig, waardoor je fitheid daalt.";
}

const signed = (value: number) => `${Math.round(value) > 0 ? "+" : ""}${formatNumber(Math.round(value) || 0, 0)}`;

export function TrainingBalance({ data, range }: { data: HealthData; range: HealthRangeDays }) {
  const latest = data.days.filter((day) => form(day) !== null).at(-1);
  if (!latest) return null;
  const days = daysInRange(data, range);
  const whole = (value: number) => formatNumber(value, 0);
  const latestForm = form(latest)!;
  return (
    <>
      <p className="recovery-text"><strong>Vorm {signed(latestForm)}</strong> · {relativeDay(latest.date, data.today)}. {formText(latestForm)}</p>
      <div className="trend-grid is-wide">
        <article className="metric-card">
          <header className="metric-head"><h4>Fitheid en vermoeidheid</h4></header>
          <ul className="trend-legend">
            <li><span className="trend-key" aria-hidden="true" />Fitheid {whole(latest.fitness!)}</li>
            <li><span className="trend-key is-second" aria-hidden="true" />Vermoeidheid {whole(latest.fatigue!)}</li>
          </ul>
          <TrendChart
            series={[
              { name: "Fitheid", values: points(days, (day) => day.fitness) },
              { name: "Vermoeidheid", values: points(days, (day) => day.fatigue), second: true },
            ]}
            today={data.today}
            range={range}
            format={whole}
            label={`Fitheid en vermoeidheid, laatste ${range} dagen`}
          />
        </article>
        <article className="metric-card">
          <header className="metric-head"><h4>Vorm</h4></header>
          <p className="metric-period">Boven de stippellijn ben je uitgerust, eronder vermoeid.</p>
          <TrendChart series={[{ name: "Vorm", values: points(days, form) }]} today={data.today} range={range} zero format={signed} label={`Vorm, laatste ${range} dagen`} />
        </article>
      </div>
      <p className="metric-note">Fitheid is je gemiddelde trainingsbelasting op lange termijn, vermoeidheid die van de laatste week. Vorm is het verschil. Berekend door intervals.icu.</p>
    </>
  );
}

/* ---------- Verbanden ---------- */

const LINKS: Record<string, { title: string; when: string; groups: [string, string]; text: (amount: string, more: boolean) => ReactNode }> = {
  "training-sleep": { title: "Training en slaap", when: "na een trainingsdag", groups: ["nachten na training", "andere nachten"], text: (amount, more) => `Na een trainingsdag slaap je gemiddeld ${amount} ${more ? "langer" : "korter"}.` },
  "training-hrv": { title: "Training en HRV", when: "na een trainingsdag", groups: ["dagen na training", "andere dagen"], text: (amount, more) => `Na een trainingsdag ligt je HRV gemiddeld ${amount} ${more ? "hoger" : "lager"}.` },
  "sleep-hrv": { title: "Slaap en HRV", when: "na een langere nacht", groups: ["langere nachten", "kortere nachten"], text: (amount, more) => `Na een langere nacht ligt je HRV gemiddeld ${amount} ${more ? "hoger" : "lager"}.` },
  "sleep-steps": { title: "Slaap en stappen", when: "na een langere nacht", groups: ["langere nachten", "kortere nachten"], text: (amount, more) => `Na een langere nacht zet je gemiddeld ${amount} ${more ? "meer" : "minder"}.` },
};

function linkAmount(link: HealthLink) {
  const value = Math.abs(link.difference ?? 0);
  if (link.metric === "sleepSeconds") return formatDuration(value);
  return `${formatNumber(value, 0)} ${link.metric === "hrv" ? "ms" : "stappen"}`;
}

export function LinkList({ data }: { data: HealthData }) {
  const { items, minPerGroup } = data.insights.links;
  return (
    <>
      <ul className="health-links">
        {items.filter((link) => LINKS[link.id]).map((link) => {
          const { title, when, groups, text } = LINKS[link.id];
          return (
            <li key={link.id}>
              <strong>{title}</strong>
              <span>
                {link.status === "clear" ? text(linkAmount(link), (link.difference ?? 0) > 0)
                  : link.status === "none" ? `Geen duidelijk verschil ${when}.`
                  : `Nog te weinig gegevens: minstens ${minPerGroup} dagen per groep nodig.`}
              </span>
              <small>{link.first} {groups[0]}, {link.second} {groups[1]}</small>
            </li>
          );
        })}
      </ul>
      <p className="metric-note">Uit de laatste 90 dagen. Een verband toont wat samen voorkomt, niet wat de oorzaak is.</p>
    </>
  );
}
