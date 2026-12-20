import { useState } from "react";
import { LOCALE } from "../format";
import { useElementWidth } from "../hooks/useElementWidth";
import { formatKg, formatSessionDay, type progress } from "./model";

type Point = ReturnType<typeof progress>[number];

const HEIGHT = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 44 };

function ticksFor(min: number, max: number) {
  // One value (or all the same): give it room above and below, so it sits in the middle.
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1);
    min = Math.max(0, min - pad);
    max += pad;
  }
  const span = max - min;
  const rough = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough) ?? rough;
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = low; value <= high + 1e-9; value += step) ticks.push(Math.round(value * 100) / 100);
  return { low, high: high === low ? low + step : high, ticks };
}

const shortDate = (day: string) => new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

/**
 * The heaviest set per session of one exercise, oldest left. One line in the accent colour;
 * a session with a new record gets a larger ring, so it does not depend on colour alone. Tap or
 * hover a point for its value; the same numbers are in the table below.
 */
export function ProgressChart({ points, today, label, metric = "kg" }: { points: Point[]; today: string; label: string; metric?: "kg" | "reps" }) {
  // Body-weight exercises (always 0 kg) show the most reps instead.
  const value = (point: Point) => (metric === "kg" ? point.kg : point.reps);
  const format = (amount: number) => (metric === "kg" ? formatKg(amount) : `${amount} reps`);
  const [ref, width] = useElementWidth<HTMLDivElement>(600);
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  if (points.length === 0) return <p className="empty-state">Nog geen sets voor deze oefening.</p>;

  const values = points.map(value);
  const { low, high, ticks } = ticksFor(Math.min(...values), Math.max(...values));
  const innerW = Math.max(40, width - PAD.left - PAD.right);
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const y = (kg: number) => PAD.top + innerH - ((kg - low) / (high - low)) * innerH;
  const line = points.map((point, index) => `${x(index)},${y(value(point))}`).join(" ");
  // A few date labels, never overlapping: first, last and some in between.
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 70))));
  const shown = active !== null ? points[active] : null;
  const first = points[0];
  const last = points.at(-1)!;

  const pick = (clientX: number, target: SVGSVGElement) => {
    const box = target.getBoundingClientRect();
    const position = ((clientX - box.left) / box.width) * width;
    let best = 0;
    for (let index = 1; index < points.length; index += 1) if (Math.abs(x(index) - position) < Math.abs(x(best) - position)) best = index;
    setActive(best);
  };

  return (
    <div className="fit-chart">
      <p className="fit-chart-summary" aria-live="polite">
        {shown ? (
          <>
            <strong>{metric === "kg" ? `${formatKg(shown.kg)} × ${shown.reps}` : format(shown.reps)}</strong> · {formatSessionDay(shown.datum, today)}
            {shown.record && <span className="fit-badge">Record</span>}
          </>
        ) : (
          <>
            <strong>{format(value(last))}</strong> laatste keer
            {points.length > 1 && <> · {format(value(first))} op {shortDate(first.datum)}</>}
          </>
        )}
      </p>
      <div ref={ref} className="fit-chart-canvas">
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={`${metric === "kg" ? "Zwaarste gewicht" : "Meeste reps"} per sessie voor ${label}: van ${format(value(first))} op ${shortDate(first.datum)} tot ${format(value(last))} op ${shortDate(last.datum)}, ${points.length} sessies.`}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget)}
          onPointerDown={(event) => pick(event.clientX, event.currentTarget)}
          onPointerLeave={(event) => { if (event.pointerType === "mouse") setActive(null); }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="fit-grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text className="fit-axis" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">{tick.toLocaleString(LOCALE)}</text>
            </g>
          ))}
          {points.map((point, index) => (index % labelEvery === 0 || index === points.length - 1) && (index === points.length - 1 || points.length - 1 - index >= labelEvery / 2) ? (
            <text key={`d${point.sessieId}`} className="fit-axis" x={x(index)} y={HEIGHT - 8} textAnchor={points.length === 1 ? "middle" : index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}>{shortDate(point.datum)}</text>
          ) : null)}
          {points.length > 1 && <polyline className="fit-line" points={line} />}
          {active !== null && <line className="fit-cursor" x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + innerH} />}
          {points.map((point, index) => (
            <circle
              key={point.sessieId}
              className={`fit-dot${point.record ? " is-record" : ""}${index === active ? " is-active" : ""}`}
              cx={x(index)}
              cy={y(value(point))}
              r={point.record ? 6 : 4.5}
            />
          ))}
        </svg>
      </div>
      <p className="fit-chart-legend"><span className="fit-legend-ring" aria-hidden="true" /> grotere ring = nieuw record die sessie</p>
      <button type="button" className="button-ghost fit-table-toggle" aria-expanded={table} onClick={() => setTable((value) => !value)}>
        {table ? "Tabel verbergen" : "Als tabel tonen"}
      </button>
      {table && (
        <table className="fit-table">
          <caption className="visually-hidden">{metric === "kg" ? "Zwaarste set" : "Meeste reps"} per sessie voor {label}</caption>
          <thead><tr><th scope="col">Datum</th><th scope="col">{metric === "kg" ? "Zwaarste set" : "Meeste reps"}</th><th scope="col">Record</th></tr></thead>
          <tbody>
            {[...points].reverse().map((point) => (
              <tr key={point.sessieId}>
                <td>{formatSessionDay(point.datum, today)}</td>
                <td>{metric === "kg" ? `${formatKg(point.kg)} × ${point.reps}` : format(point.reps)}</td>
                <td>{point.record ? "Ja" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
