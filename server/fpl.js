// Fantasy Premier League (docs/northstar-uitbreidingen.md, hoofdstuk 2). The public, unofficially
// documented FPL API needs no login; the browser cannot call it (CORS), so the backend fetches a
// fixed set of endpoints, caches each one per BR-FPL-05 and serves two aggregated routes:
// /api/fpl (widget) and /api/fpl/details (tab). It is not an open proxy: only these endpoints,
// with a numeric team id and numeric league ids taken from FPL's own responses.

export const FPL_API = "https://fantasy.premierleague.com/api";
export const FPL_TIMEZONE = "Europe/Brussels";

const MINUTE = 60 * 1000;
export const FPL_TTL = {
  bootstrap: 30 * MINUTE,
  fixtures: 30 * MINUTE,
  liveDuringGameweek: 2 * MINUTE,
  liveIdle: 30 * MINUTE,
  standings: 10 * MINUTE,
};
const TRANSFER_HORIZON = 3;
const MAX_TRANSFERS = 10;
const MAX_TEAM_TRANSFERS = 6;
const MAX_GENERAL_PER_POSITION = 3;
const MIN_TRANSFER_GAIN = 0.5;
const UNAVAILABLE_STATUSES = new Set(["i", "s", "u", "n"]);
const FIXTURE_GRID_GAMEWEEKS = 5;

const POSITIONS = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };
const STATUS_LABELS = {
  a: "Beschikbaar",
  d: "Twijfelachtig",
  i: "Geblesseerd",
  s: "Geschorst",
  u: "Niet beschikbaar",
  n: "Niet speelgerechtigd",
};

function configError() {
  const error = new Error("De FPL-koppeling is ongeldig ingesteld.");
  error.status = 500;
  error.kind = "config";
  error.code = "invalid_config";
  error.reason = "invalid-team-id";
  return error;
}

/** BR-FPL-01: the team id comes from configuration, never from the code. */
export function fplConfigFromEnv(env) {
  const teamId = env.FPL_TEAM_ID?.trim();
  if (!teamId) return null;
  if (!/^\d{1,10}$/.test(teamId)) throw configError();
  const leagueName = env.FPL_MAIN_LEAGUE_NAME?.trim().slice(0, 100) || null;
  return { teamId: Number(teamId), leagueName };
}

// ---------- Captain score (BR-FPL-03/04) ----------

/** FDR 2 = 1,2; 3 = 1,0; 4 = 0,85; 5 = 0,7. FDR 1 (rare) counts like 2. */
export function fixtureFactor(difficulty, home) {
  const base = { 1: 1.2, 2: 1.2, 3: 1, 4: 0.85, 5: 0.7 }[difficulty];
  if (base === undefined) return 0;
  return base + (home ? 0.1 : 0);
}

/** chance_of_playing_next_round: empty means 100%. */
export function playingChance(element) {
  const value = element?.chance_of_playing_next_round;
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) / 100 : 1;
}

/**
 * BR-FPL-03: form × fixture factor × playing chance. With a double gameweek both fixtures add up;
 * with a blank gameweek the score is 0.
 */
export function captainScore(element, fixtures) {
  const form = Number.parseFloat(element?.form);
  if (!Number.isFinite(form) || form <= 0) return 0;
  const factor = fixtures.reduce((sum, fixture) => sum + fixtureFactor(fixture.difficulty, fixture.home), 0);
  return Math.round(form * factor * playingChance(element) * 100) / 100;
}

function formWord(form) {
  if (form >= 6) return "goede vorm";
  if (form >= 4) return "redelijke vorm";
  return "matige vorm";
}

function difficultyWord(difficulty) {
  if (difficulty <= 2) return "zwakke";
  if (difficulty === 3) return "gemiddelde";
  return "sterke";
}

export function captainReason(element, fixtures) {
  const form = Number.parseFloat(element.form);
  const parts = [formWord(form)];
  if (fixtures.length > 1) parts.push(`dubbele speelronde (${fixtures.map((fixture) => `${fixture.home ? "thuis" : "uit"} tegen ${fixture.opponent}`).join(", ")})`);
  else if (fixtures.length === 1) {
    const [fixture] = fixtures;
    parts.push(`${fixture.home ? "thuis" : "uit"} tegen ${difficultyWord(fixture.difficulty)} tegenstander ${fixture.opponent}`);
  }
  const chance = playingChance(element);
  if (chance < 1) parts.push(`${Math.round(chance * 100)}% kans om te spelen`);
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Top 3 captain picks from your own players for the given gameweek. BR-FPL-04: players with a
 * playing chance under 50% are left out. candidates: [{ element, fixtures }].
 */
export function captainTop3(candidates) {
  return candidates
    .filter(({ element }) => playingChance(element) >= 0.5)
    .map(({ element, fixtures }) => ({ element, fixtures, score: captainScore(element, fixtures) }))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.element.web_name.localeCompare(b.element.web_name))
    .slice(0, 3)
    .map(({ element, fixtures, score }) => ({
      id: element.id,
      name: element.web_name,
      score,
      form: Number.parseFloat(element.form),
      chance: Math.round(playingChance(element) * 100),
      reason: captainReason(element, fixtures),
    }));
}

// ---------- Transfer suggestions ----------

/** Price in millions (now_cost is in tenths). The public API has no selling price, so this is the buying price. */
export function playerPrice(element) {
  return Number.isFinite(element?.now_cost) ? element.now_cost / 10 : null;
}

function formOf(element) {
  const form = Number.parseFloat(element?.form);
  return Number.isFinite(form) && form > 0 ? form : 0;
}

/**
 * Outlook for the coming gameweeks: form × average fixture factor over TRANSFER_HORIZON gameweeks ×
 * playing chance. A blank gameweek counts as 0, a double gameweek counts twice.
 */
export function outlookScore(element, fixtures, horizon = TRANSFER_HORIZON) {
  const factor = fixtures.reduce((sum, fixture) => sum + fixtureFactor(fixture.difficulty, fixture.home), 0) / horizon;
  return Math.round(formOf(element) * factor * playingChance(element) * 100) / 100;
}

export function isUnavailable(element) {
  return UNAVAILABLE_STATUSES.has(element?.status) || playingChance(element) < 0.5;
}

function isPickable(element) {
  return !UNAVAILABLE_STATUSES.has(element.status) && playingChance(element) >= 0.75 && formOf(element) > 0 && playerPrice(element) !== null;
}

const formatNumber = (value, digits = 1) => value.toLocaleString("nl-BE", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const formatMoney = (value) => `£${formatNumber(value)}m`;

/**
 * At most 10 suggestions for the next gameweek: first swaps for your own squad (an unavailable
 * player, or a clearly better outlook at the same position within budget and the limit of three
 * players per club), then general picks with the best outlook that you do not own yet.
 * Each swap is judged on its own; the budget is the buying price of the player out plus the bank.
 */
export function transferSuggestions({ squad, elements, teams, fixturesFor, bank }) {
  const owned = new Set(squad.map((element) => element.id));
  const clubCount = new Map();
  for (const element of squad) clubCount.set(element.team, (clubCount.get(element.team) ?? 0) + 1);
  const scores = new Map();
  const score = (element) => {
    if (!scores.has(element.id)) scores.set(element.id, outlookScore(element, fixturesFor(element.team)));
    return scores.get(element.id);
  };
  const pool = elements
    .filter((element) => !owned.has(element.id) && isPickable(element))
    .sort((a, b) => score(b) - score(a) || (b.transfers_in_event ?? 0) - (a.transfers_in_event ?? 0) || a.id - b.id);

  const fits = (candidate, out) => {
    const budget = playerPrice(out) + (bank ?? 0);
    const clubAfter = (clubCount.get(candidate.team) ?? 0) - (candidate.team === out.team ? 1 : 0);
    return candidate.element_type === out.element_type && playerPrice(candidate) <= budget + 1e-9 && clubAfter < 3;
  };

  const player = (element) => ({
    id: element.id,
    name: element.web_name,
    team: teams.get(element.team)?.short_name ?? "?",
    position: POSITIONS[element.element_type] ?? "?",
    price: playerPrice(element),
    form: formOf(element),
    outlook: score(element),
    fixtures: fixturesFor(element.team).map(({ event, kickoff, home, opponent, difficulty }) => ({ event, kickoff, home, opponent, difficulty })),
    ...playerStatus(element),
  });

  // Squad swaps: unavailable players first, then the largest gain. Each player in is suggested once.
  const options = squad
    .filter((out) => playerPrice(out) !== null)
    .map((out) => {
      const candidates = pool.filter((candidate) => fits(candidate, out));
      const forced = isUnavailable(out);
      const gain = candidates.length ? score(candidates[0]) - score(out) : 0;
      return { out, candidates, forced, gain };
    })
    .filter((option) => option.candidates.length && (option.forced || option.gain >= MIN_TRANSFER_GAIN))
    .sort((a, b) => Number(b.forced) - Number(a.forced) || b.gain - a.gain);
  const used = new Set();
  const teamItems = [];
  for (const option of options) {
    if (teamItems.length >= MAX_TEAM_TRANSFERS) break;
    const candidate = option.candidates.find((element) => !used.has(element.id) && (option.forced || score(element) - score(option.out) >= MIN_TRANSFER_GAIN));
    if (!candidate) continue;
    used.add(candidate.id);
    const out = player(option.out);
    const reasons = [option.forced
      ? `${out.name}: ${out.statusLabel.toLowerCase()}${out.chance !== null ? ` (${out.chance}% kans om te spelen)` : ""}`
      : `Vooruitzicht ${formatNumber(score(candidate), 2)} tegenover ${formatNumber(score(option.out), 2)}`];
    if (bank !== null && bank !== undefined) reasons.push(`je houdt ${formatMoney(Math.max(0, playerPrice(option.out) + bank - playerPrice(candidate)))} over`);
    teamItems.push({ kind: "team", in: player(candidate), out, gain: Math.round((score(candidate) - score(option.out)) * 100) / 100, reason: reasons.join(" · ") });
  }

  // General picks fill the list up to 10, at most three per position for variety.
  const perPosition = new Map();
  const generalItems = [];
  for (const candidate of pool) {
    if (teamItems.length + generalItems.length >= MAX_TRANSFERS) break;
    if (used.has(candidate.id) || score(candidate) <= 0 || (clubCount.get(candidate.team) ?? 0) >= 3) continue;
    const count = perPosition.get(candidate.element_type) ?? 0;
    if (count >= MAX_GENERAL_PER_POSITION) continue;
    perPosition.set(candidate.element_type, count + 1);
    used.add(candidate.id);
    const reasons = [`Vooruitzicht ${formatNumber(score(candidate), 2)}`];
    if (Number.isFinite(candidate.transfers_in_event) && candidate.transfers_in_event > 0) reasons.push(`${candidate.transfers_in_event.toLocaleString("nl-BE")}× ingekocht deze speelronde`);
    const selected = Number.parseFloat(candidate.selected_by_percent);
    if (Number.isFinite(selected)) reasons.push(`${formatNumber(selected)}% van de managers`);
    generalItems.push({ kind: "algemeen", in: player(candidate), out: null, gain: null, reason: reasons.join(" · ") });
  }
  return [...teamItems, ...generalItems];
}

// ---------- Mapping helpers ----------

/** Current = the latest gameweek whose deadline has passed; next = the upcoming deadline. */
export function gameweeks(events, now) {
  const list = Array.isArray(events) ? events.filter((event) => Number.isInteger(event?.id)) : [];
  const current = list.find((event) => event.is_current)
    ?? [...list].reverse().find((event) => Date.parse(event.deadline_time) <= now)
    ?? null;
  const next = list.find((event) => event.is_next)
    ?? list.find((event) => Date.parse(event.deadline_time) > now)
    ?? null;
  return { current, next };
}

/**
 * BR-FPL-01: the main league is found by name among your classic mini-leagues (private leagues,
 * league_type "x"); when the name is not found, the first classic mini-league is used.
 */
export function classicMiniLeagues(entry) {
  const classic = Array.isArray(entry?.leagues?.classic) ? entry.leagues.classic : [];
  return classic.filter((league) => Number.isInteger(league?.id) && league.league_type === "x");
}

export function findMainLeague(entry, name) {
  const leagues = classicMiniLeagues(entry);
  if (!leagues.length) return null;
  const wanted = name ? name.trim().toLowerCase() : null;
  return (wanted && leagues.find((league) => String(league.name ?? "").trim().toLowerCase() === wanted)) || leagues[0];
}

export function rankChange(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  if (current < previous) return "up";
  if (current > previous) return "down";
  return "same";
}

function teamFixtures(fixtures, teamId, eventId) {
  return fixtures.filter((fixture) => fixture.event === eventId && (fixture.team_h === teamId || fixture.team_a === teamId));
}

function asTeamFixture(fixture, teamId, teams) {
  const home = fixture.team_h === teamId;
  const opponentId = home ? fixture.team_a : fixture.team_h;
  return {
    event: fixture.event,
    kickoff: fixture.kickoff_time ?? null,
    home,
    opponent: teams.get(opponentId)?.short_name ?? "?",
    difficulty: home ? fixture.team_h_difficulty : fixture.team_a_difficulty,
  };
}

function sortFixtures(fixtures) {
  return fixtures.slice().sort((a, b) => (a.event - b.event) || String(a.kickoff_time ?? "").localeCompare(String(b.kickoff_time ?? "")));
}

export function fixtureGrid(fixtures, teams, fromEvent, events) {
  if (!fromEvent) return { gameweeks: [], teams: [] };
  const gameweekIds = events.map((event) => event.id).filter((id) => id >= fromEvent).slice(0, FIXTURE_GRID_GAMEWEEKS);
  const relevant = fixtures.filter((fixture) => gameweekIds.includes(fixture.event));
  return {
    gameweeks: gameweekIds,
    teams: [...teams.values()]
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map((team) => ({
        id: team.id,
        name: team.name,
        shortName: team.short_name,
        cells: gameweekIds.map((eventId) => sortFixtures(teamFixtures(relevant, team.id, eventId)).map((fixture) => asTeamFixture(fixture, team.id, teams))),
      })),
  };
}

function isConcern(element) {
  return element.status !== "a" || playingChance(element) < 1;
}

function playerStatus(element) {
  return {
    status: element.status ?? "a",
    statusLabel: STATUS_LABELS[element.status] ?? "Onbekend",
    chance: element.chance_of_playing_next_round ?? null,
    news: typeof element.news === "string" && element.news.trim() ? element.news.trim().slice(0, 200) : null,
  };
}

// ---------- Service ----------

export function createFplService({ fetchJson, now = () => Date.now(), onError = () => {} }) {
  const cache = new Map();
  const inFlight = new Map();

  async function cached(key, ttlMs, url, { refresh = false } = {}) {
    const entry = cache.get(key);
    const ttl = typeof ttlMs === "function" ? ttlMs() : ttlMs;
    if (!refresh && entry && now() - entry.fetchedAt < ttl) return { value: entry.value, stale: false, fetchedAt: entry.fetchedAt };
    if (inFlight.has(key)) return inFlight.get(key);
    const request = (async () => {
      try {
        const value = await fetchJson(url);
        const fetchedAt = now();
        cache.set(key, { value, fetchedAt });
        return { value, stale: false, fetchedAt };
      } catch (error) {
        onError(key, error);
        // Scenario "FPL-API niet bereikbaar": the last cached data is shown, marked as stale.
        if (entry) return { value: entry.value, stale: true, fetchedAt: entry.fetchedAt };
        throw error;
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, request);
    return request;
  }

  async function optional(promise) {
    try {
      return await promise;
    } catch {
      return null;
    }
  }

  async function load({ teamId, leagueName }, { refresh = false, details = false } = {}) {
    const sources = [];
    const track = (result) => {
      if (result) sources.push(result);
      return result?.value ?? null;
    };

    const bootstrap = track(await cached("bootstrap", FPL_TTL.bootstrap, `${FPL_API}/bootstrap-static/`, { refresh }));
    const entry = track(await cached(`entry:${teamId}`, FPL_TTL.standings, `${FPL_API}/entry/${teamId}/`, { refresh }));
    if (!Array.isArray(bootstrap?.events) || !Array.isArray(bootstrap?.elements) || !entry) {
      const error = new Error("FPL returned an unexpected response.");
      error.status = 502;
      error.kind = "invalid-response";
      throw error;
    }

    const currentTime = now();
    const { current, next } = gameweeks(bootstrap.events, currentTime);
    const elements = new Map(bootstrap.elements.map((element) => [element.id, element]));
    const teams = new Map((bootstrap.teams ?? []).map((team) => [team.id, team]));
    const gameweekRunning = Boolean(current && !current.finished);

    const [fixturesResult, historyResult, picksResult, liveResult] = await Promise.all([
      optional(cached("fixtures", FPL_TTL.fixtures, `${FPL_API}/fixtures/`, { refresh })),
      optional(cached(`history:${teamId}`, FPL_TTL.standings, `${FPL_API}/entry/${teamId}/history/`, { refresh })),
      // BR-FPL-02: picks become public after the deadline, so the lineup shown is that of the
      // latest gameweek whose deadline has passed ("opstelling GW x").
      current ? optional(cached(`picks:${teamId}:${current.id}`, () => (gameweekRunning ? FPL_TTL.liveDuringGameweek : FPL_TTL.liveIdle), `${FPL_API}/entry/${teamId}/event/${current.id}/picks/`, { refresh })) : null,
      current ? optional(cached(`live:${current.id}`, () => (gameweekRunning ? FPL_TTL.liveDuringGameweek : FPL_TTL.liveIdle), `${FPL_API}/event/${current.id}/live/`, { refresh })) : null,
    ]);
    const fixtures = Array.isArray(track(fixturesResult)) ? fixturesResult.value : [];
    const history = track(historyResult);
    const picks = track(picksResult);
    const live = track(liveResult);
    const warnings = [];
    if (!fixturesResult) warnings.push("Wedstrijden tijdelijk niet beschikbaar.");
    if (current && !picksResult) warnings.push("Opstelling tijdelijk niet beschikbaar.");

    // Points of the latest or running gameweek; while it runs, computed from live points.
    let gameweekPoints = null;
    let pointsAreLive = false;
    const pickList = Array.isArray(picks?.picks) ? picks.picks : [];
    const liveElements = new Map((Array.isArray(live?.elements) ? live.elements : []).map((element) => [element.id, element]));
    if (current) {
      if (gameweekRunning && pickList.length && liveElements.size) {
        const transferCost = Number(picks?.entry_history?.event_transfers_cost) || 0;
        gameweekPoints = pickList.reduce((sum, pick) => sum + (Number(liveElements.get(pick.element)?.stats?.total_points) || 0) * (Number(pick.multiplier) || 0), 0) - transferCost;
        pointsAreLive = true;
      } else if (Number.isFinite(picks?.entry_history?.points)) {
        gameweekPoints = picks.entry_history.points - (Number(picks.entry_history.event_transfers_cost) || 0);
      } else if (Number.isFinite(entry.summary_event_points) && entry.current_event === current.id) {
        gameweekPoints = entry.summary_event_points;
      }
    }

    const historyRows = Array.isArray(history?.current) ? history.current : [];
    const lastRow = historyRows[historyRows.length - 1];
    const previousRow = historyRows[historyRows.length - 2];

    const mainLeague = findMainLeague(entry, leagueName);
    const lineupPlayers = pickList
      .filter((pick) => elements.has(pick.element))
      .sort((a, b) => a.position - b.position)
      .map((pick) => ({ pick, element: elements.get(pick.element) }));
    const injuredStarters = lineupPlayers
      .filter(({ pick, element }) => pick.position <= 11 && isConcern(element))
      .map(({ element }) => ({ id: element.id, name: element.web_name, ...playerStatus(element) }));

    const stale = sources.some((source) => source.stale);
    const oldest = sources.length ? Math.min(...sources.map((source) => source.fetchedAt)) : currentTime;
    const summary = {
      team: {
        name: typeof entry.name === "string" ? entry.name : null,
        totalPoints: Number.isFinite(entry.summary_overall_points) ? entry.summary_overall_points : null,
        overallRank: Number.isFinite(entry.summary_overall_rank) ? entry.summary_overall_rank : null,
        rankChange: rankChange(lastRow?.overall_rank, previousRow?.overall_rank),
      },
      gameweek: {
        current: current ? { id: current.id, name: current.name ?? `Speelronde ${current.id}`, points: gameweekPoints, live: pointsAreLive, finished: Boolean(current.finished) } : null,
        next: next ? { id: next.id, name: next.name ?? `Speelronde ${next.id}`, deadline: next.deadline_time } : null,
      },
      mainLeague: mainLeague
        ? { id: mainLeague.id, name: mainLeague.name, rank: mainLeague.entry_rank ?? null, lastRank: mainLeague.entry_last_rank ?? null, rankChange: rankChange(mainLeague.entry_rank, mainLeague.entry_last_rank) }
        : null,
      injuredStarters,
      warnings,
      stale,
      updatedAt: new Date(oldest).toISOString(),
    };
    if (!details) return summary;

    const fromEvent = next?.id ?? null;
    // The next TRANSFER_HORIZON gameweeks, per club: used for the lineup columns and the transfers.
    const horizon = next ? bootstrap.events.map((event) => event.id).filter((id) => id >= next.id).slice(0, TRANSFER_HORIZON) : [];
    const horizonFixtures = new Map();
    const fixturesFor = (teamId) => {
      if (!horizonFixtures.has(teamId)) {
        horizonFixtures.set(teamId, sortFixtures(fixtures.filter((fixture) => horizon.includes(fixture.event) && (fixture.team_h === teamId || fixture.team_a === teamId)))
          .map((fixture) => asTeamFixture(fixture, teamId, teams)));
      }
      return horizonFixtures.get(teamId);
    };
    const lineup = current && lineupPlayers.length
      ? {
          gameweek: current.id,
          label: `opstelling GW ${current.id}`,
          activeChip: picks?.active_chip ?? null,
          players: lineupPlayers.map(({ pick, element }) => ({
            id: element.id,
            name: element.web_name,
            position: POSITIONS[element.element_type] ?? "?",
            team: teams.get(element.team)?.short_name ?? "?",
            bench: pick.position > 11,
            isCaptain: Boolean(pick.is_captain),
            isViceCaptain: Boolean(pick.is_vice_captain),
            price: playerPrice(element),
            form: formOf(element),
            totalPoints: Number.isFinite(element.total_points) ? element.total_points : null,
            gameweekPoints: liveElements.has(element.id) && Number.isFinite(liveElements.get(element.id)?.stats?.total_points) ? liveElements.get(element.id).stats.total_points : null,
            ...playerStatus(element),
            nextFixtures: fixturesFor(element.team),
          })),
        }
      : null;

    const captains = next
      ? captainTop3(lineupPlayers.map(({ element }) => ({
          element,
          fixtures: teamFixtures(fixtures, element.team, next.id).map((fixture) => asTeamFixture(fixture, element.team, teams)),
        })))
      : [];

    const injuries = lineupPlayers
      .filter(({ element }) => isConcern(element))
      .map(({ pick, element }) => ({ id: element.id, name: element.web_name, team: teams.get(element.team)?.short_name ?? "?", bench: pick.position > 11, ...playerStatus(element) }));

    // Only the main mini-league is shown in the tab (the owner's choice); its standings are cached 10 minutes.
    const standingsResult = mainLeague
      ? await optional(cached(`standings:${mainLeague.id}`, FPL_TTL.standings, `${FPL_API}/leagues-classic/${mainLeague.id}/standings/`, { refresh }))
      : null;
    const standingsRows = Array.isArray(track(standingsResult)?.standings?.results) ? standingsResult.value.standings.results : [];
    const league = mainLeague
      ? {
          id: mainLeague.id,
          name: mainLeague.name,
          rank: mainLeague.entry_rank ?? null,
          available: Boolean(standingsResult),
          standings: standingsRows.slice(0, 50).map((row) => ({
            rank: row.rank,
            lastRank: row.last_rank ?? null,
            entryName: row.entry_name,
            playerName: row.player_name,
            total: row.total,
            eventTotal: row.event_total,
            isMe: row.entry === teamId,
          })),
        }
      : null;

    // Transfer suggestions for the next gameweek, based on the latest public lineup.
    const bankValue = Number.isFinite(picks?.entry_history?.bank) ? picks.entry_history.bank / 10 : null;
    const transfers = next && lineupPlayers.length && fixtures.length
      ? {
          gameweek: next.id,
          gameweeks: horizon,
          bank: bankValue,
          items: transferSuggestions({ squad: lineupPlayers.map(({ element }) => element), elements: bootstrap.elements, teams, fixturesFor, bank: bankValue }),
        }
      : null;

    return {
      ...summary,
      stale: sources.some((source) => source.stale),
      lineup,
      captains,
      captainGameweek: next?.id ?? null,
      injuries,
      league,
      transfers,
      fixtures: fixtureGrid(fixtures, teams, fromEvent, bootstrap.events),
    };
  }

  return {
    summary: (config, options) => load(config, { ...options, details: false }),
    details: (config, options) => load(config, { ...options, details: true }),
  };
}
