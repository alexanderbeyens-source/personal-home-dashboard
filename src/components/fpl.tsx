import { useEffect, useState } from "react";
import { LOCALE } from "../format";
import type { FplSummary, FplTeamFixture } from "../types";

// BR-FPL-06: all FPL times are shown in Europe/Brussels, whatever the device's time zone.
export const FPL_TIMEZONE = "Europe/Brussels";
export const FPL_URL = "/api/fpl";
export const FPL_DETAILS_URL = "/api/fpl/details";

const deadlineFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: FPL_TIMEZONE, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const timeFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: FPL_TIMEZONE, hour: "2-digit", minute: "2-digit" });
const numberFormat = new Intl.NumberFormat(LOCALE);

export const formatDeadline = (iso: string) => deadlineFormat.format(new Date(iso));
export const formatBrusselsTime = (iso: string) => timeFormat.format(new Date(iso));
export const formatCount = (value: number) => numberFormat.format(value);

export type DeadlineState =
  | { kind: "none" }
  | { kind: "passed" }
  | { kind: "countdown"; days: number; hours: number; minutes: number };

/** Scenario "Countdown naar de deadline": days, hours and minutes; "Deadline voorbij" once it has passed. */
export function deadlineState(deadline: string | null | undefined, now: number): DeadlineState {
  if (!deadline) return { kind: "none" };
  const remaining = Date.parse(deadline) - now;
  if (!Number.isFinite(remaining)) return { kind: "none" };
  if (remaining <= 0) return { kind: "passed" };
  const totalMinutes = Math.floor(remaining / 60_000);
  return { kind: "countdown", days: Math.floor(totalMinutes / 1440), hours: Math.floor((totalMinutes % 1440) / 60), minutes: totalMinutes % 60 };
}

export function countdownLabel(state: Extract<DeadlineState, { kind: "countdown" }>) {
  const parts = [];
  if (state.days) parts.push(`${state.days} ${state.days === 1 ? "dag" : "dagen"}`);
  if (state.days || state.hours) parts.push(`${state.hours} u`);
  parts.push(`${state.minutes} min`);
  return parts.join(" ");
}

export function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function RankArrow({ change }: { change: "up" | "down" | "same" | null }) {
  if (change === "up") return <span className="fpl-arrow is-up" aria-label="gestegen" title="gestegen">▲</span>;
  if (change === "down") return <span className="fpl-arrow is-down" aria-label="gedaald" title="gedaald">▼</span>;
  if (change === "same") return <span className="fpl-arrow" aria-label="gelijk" title="gelijk">=</span>;
  return null;
}

/** BR-FPL-07: FDR 1–2 groen, 3 grijs, 4 oranje, 5 rood; the number stays visible for accessibility. */
export function FixtureChip({ fixture }: { fixture: FplTeamFixture }) {
  const difficulty = Math.min(5, Math.max(1, Math.round(fixture.difficulty || 3)));
  return (
    <span className={`fdr fdr-${difficulty}`} title={`${fixture.home ? "Thuis" : "Uit"} tegen ${fixture.opponent}, moeilijkheid ${difficulty}`}>
      {fixture.opponent} ({fixture.home ? "T" : "U"}) <small>{difficulty}</small>
    </span>
  );
}

export function DeadlineBlock({ next, now }: { next: FplSummary["gameweek"]["next"]; now: number }) {
  const state = deadlineState(next?.deadline, now);
  if (!next || state.kind === "none") {
    // Scenario "Seizoensstart of pauze"
    return <div className="fpl-deadline"><strong>Geen speelronde gepland</strong></div>;
  }
  return (
    <div className="fpl-deadline">
      <span className="fpl-label">Deadline GW {next.id} · {formatDeadline(next.deadline)}</span>
      {state.kind === "passed"
        ? <strong>Deadline voorbij</strong>
        : <strong className="fpl-countdown" aria-live="polite">{countdownLabel(state)}</strong>}
    </div>
  );
}

export function FplOverview({ data, now }: { data: FplSummary; now: number }) {
  const current = data.gameweek.current;
  return (
    <>
      <DeadlineBlock next={data.gameweek.next} now={now} />
      <dl className="fpl-stats">
        {current && (
          <div>
            <dt>GW {current.id}{current.live ? " · live" : ""}</dt>
            <dd>{current.points !== null ? `${current.points} pt` : "–"}</dd>
          </div>
        )}
        <div><dt>Totaal</dt><dd>{data.team.totalPoints !== null ? `${formatCount(data.team.totalPoints)} pt` : "–"}</dd></div>
        <div>
          <dt>Algemene rang</dt>
          <dd>{data.team.overallRank !== null ? formatCount(data.team.overallRank) : "–"} <RankArrow change={data.team.rankChange} /></dd>
        </div>
        {data.mainLeague && (
          <div>
            <dt>{data.mainLeague.name}</dt>
            <dd>{data.mainLeague.rank !== null ? `${data.mainLeague.rank}e` : "–"} <RankArrow change={data.mainLeague.rankChange} /></dd>
          </div>
        )}
      </dl>
      {data.injuredStarters.length > 0 && (
        <p className="fpl-warning" role="note">
          <strong>Let op:</strong> {data.injuredStarters.map((player) => `${player.name} (${player.statusLabel.toLowerCase()}${player.chance !== null ? `, ${player.chance}%` : ""})`).join(", ")}
        </p>
      )}
      {data.stale && <p className="fpl-meta">Verouderd · bijgewerkt om {formatBrusselsTime(data.updatedAt)}</p>}
    </>
  );
}
