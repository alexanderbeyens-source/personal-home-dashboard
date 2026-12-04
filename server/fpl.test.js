import { describe, expect, it } from "vitest";
import {
  FPL_API,
  captainScore,
  captainTop3,
  createFplService,
  findMainLeague,
  fixtureFactor,
  fplConfigFromEnv,
  gameweeks,
  outlookScore,
  playingChance,
  rankChange,
  transferSuggestions,
} from "./fpl.js";

const fixture = (difficulty, home, opponent = "OPP") => ({ difficulty, home, opponent });
const player = (overrides = {}) => ({ id: 1, web_name: "Speler", form: "6.0", chance_of_playing_next_round: null, status: "a", team: 1, element_type: 3, ...overrides });

describe("fplConfigFromEnv (BR-FPL-01)", () => {
  it("leest FPL_TEAM_ID en FPL_MAIN_LEAGUE_NAME uit de configuratie", () => {
    expect(fplConfigFromEnv({})).toBeNull();
    expect(fplConfigFromEnv({ FPL_TEAM_ID: "6913295", FPL_MAIN_LEAGUE_NAME: "PL moatjes" })).toEqual({ teamId: 6913295, leagueName: "PL moatjes" });
    expect(fplConfigFromEnv({ FPL_TEAM_ID: "6913295" })).toEqual({ teamId: 6913295, leagueName: null });
    expect(() => fplConfigFromEnv({ FPL_TEAM_ID: "../entry" })).toThrow(expect.objectContaining({ code: "invalid_config" }));
  });
});

describe("kapiteinscore (BR-FPL-03)", () => {
  it("fixturefactor: FDR 2 = 1,2; 3 = 1,0; 4 = 0,85; 5 = 0,7; +0,1 thuis", () => {
    expect(fixtureFactor(2, false)).toBe(1.2);
    expect(fixtureFactor(3, false)).toBe(1);
    expect(fixtureFactor(4, false)).toBe(0.85);
    expect(fixtureFactor(5, false)).toBe(0.7);
    expect(fixtureFactor(2, true)).toBeCloseTo(1.3, 10);
    expect(fixtureFactor(4, true)).toBeCloseTo(0.95, 10);
    expect(fixtureFactor(undefined, true)).toBe(0);
  });

  it("is vorm × fixturefactor × speelkans", () => {
    expect(captainScore(player({ form: "6.0" }), [fixture(2, true)])).toBe(7.8); // 6 × 1,3 × 1
    expect(captainScore(player({ form: "8.0", chance_of_playing_next_round: 75 }), [fixture(4, false)])).toBe(5.1); // 8 × 0,85 × 0,75
    expect(captainScore(player({ form: "5.0" }), [fixture(5, true)])).toBe(4); // 5 × 0,8
  });

  it("telt een lege speelkans als 100%", () => {
    expect(playingChance(player({ chance_of_playing_next_round: null }))).toBe(1);
    expect(playingChance(player({ chance_of_playing_next_round: undefined }))).toBe(1);
    expect(playingChance(player({ chance_of_playing_next_round: 0 }))).toBe(0);
    expect(playingChance(player({ chance_of_playing_next_round: 50 }))).toBe(0.5);
  });

  it("telt bij een dubbele speelronde beide fixtures op", () => {
    // 6 × (1,3 + 0,85) = 12,9
    expect(captainScore(player({ form: "6.0" }), [fixture(2, true), fixture(4, false)])).toBe(12.9);
  });

  it("geeft 0 bij een lege speelronde of zonder vorm", () => {
    expect(captainScore(player(), [])).toBe(0);
    expect(captainScore(player({ form: "0.0" }), [fixture(2, true)])).toBe(0);
  });
});

describe("kapiteinstop 3 (BR-FPL-04)", () => {
  const candidates = [
    { element: player({ id: 1, web_name: "Salah", form: "9.0", chance_of_playing_next_round: 25 }), fixtures: [fixture(2, true, "BUR")] },
    { element: player({ id: 2, web_name: "Haaland", form: "7.0" }), fixtures: [fixture(2, true, "SHU")] },
    { element: player({ id: 3, web_name: "Saka", form: "6.5", chance_of_playing_next_round: 50 }), fixtures: [fixture(3, false, "CHE")] },
    { element: player({ id: 4, web_name: "Palmer", form: "5.0" }), fixtures: [fixture(4, true, "ARS"), fixture(2, false, "LUT")] },
    { element: player({ id: 5, web_name: "Gordon", form: "2.5" }), fixtures: [fixture(3, true, "EVE")] },
    { element: player({ id: 6, web_name: "Blank", form: "8.0" }), fixtures: [] },
  ];

  it("laat spelers met een speelkans onder 50% weg, ook met de hoogste score", () => {
    const top = captainTop3(candidates);
    // Salah heeft de beste vorm en fixture, maar maar 25% speelkans (< 50%) en valt weg.
    expect(top.map((entry) => entry.name)).toEqual(["Palmer", "Haaland", "Saka"]);
    expect(top.find((entry) => entry.name === "Salah")).toBeUndefined();
    expect(top[0]).toMatchObject({ score: 10.75 }); // 5 × (0,95 + 1,2): dubbele speelronde
    expect(top[1]).toMatchObject({ score: 9.1 }); // 7 × 1,3
    // Precies 50% mag wel: 6,5 × 1,0 × 0,5 = 3,25 (Gordon: 2,5 × 1,1 = 2,75).
    expect(top[2]).toMatchObject({ name: "Saka", chance: 50, score: 3.25 });
  });

  it("geeft een korte uitleg per suggestie", () => {
    const [palmer, haaland, saka] = captainTop3(candidates);
    expect(haaland.reason).toBe("Goede vorm, thuis tegen zwakke tegenstander SHU");
    expect(palmer.reason).toBe("Redelijke vorm, dubbele speelronde (thuis tegen ARS, uit tegen LUT)");
    expect(saka.reason).toBe("Goede vorm, uit tegen gemiddelde tegenstander CHE, 50% kans om te spelen");
  });
});

describe("hulpfuncties", () => {
  it("BR-FPL-01: zoekt de hoofd-mini-league op naam en valt terug op de eerste klassieke mini-league", () => {
    const entry = { leagues: { classic: [
      { id: 314, name: "Overall", league_type: "s" },
      { id: 11, name: "Werk", league_type: "x", entry_rank: 4 },
      { id: 22, name: "PL moatjes", league_type: "x", entry_rank: 2 },
    ] } };
    expect(findMainLeague(entry, "pl Moatjes ")?.id).toBe(22);
    expect(findMainLeague(entry, "Bestaat niet")?.id).toBe(11);
    expect(findMainLeague(entry, null)?.id).toBe(11);
    expect(findMainLeague({ leagues: { classic: [{ id: 1, name: "Overall", league_type: "s" }] } }, "x")).toBeNull();
  });

  it("bepaalt de huidige en volgende speelronde", () => {
    const events = [
      { id: 1, deadline_time: "2026-08-15T10:00:00Z", is_current: false, is_next: false, finished: true },
      { id: 2, deadline_time: "2026-08-22T10:00:00Z", is_current: true, is_next: false, finished: false },
      { id: 3, deadline_time: "2026-08-29T10:00:00Z", is_current: false, is_next: true, finished: false },
    ];
    expect(gameweeks(events, Date.parse("2026-08-25T00:00:00Z"))).toMatchObject({ current: { id: 2 }, next: { id: 3 } });
    // Zomer: geen volgende speelronde.
    expect(gameweeks(events.map((event) => ({ ...event, is_current: event.id === 3, is_next: false })), Date.parse("2027-06-01T00:00:00Z")).next).toBeNull();
  });

  it("rangverandering: lager getal is beter", () => {
    expect(rankChange(1000, 2000)).toBe("up");
    expect(rankChange(3000, 2000)).toBe("down");
    expect(rankChange(2000, 2000)).toBe("same");
    expect(rankChange(2000, undefined)).toBeNull();
  });
});

// ---------- Service with a fake FPL API ----------

const NOW = Date.parse("2026-12-04T10:00:00Z");
const TEAM_ID = 6913295;

function fplData() {
  const events = [
    { id: 13, name: "Gameweek 13", deadline_time: "2026-11-28T11:00:00Z", is_current: true, is_next: false, finished: true },
    { id: 14, name: "Gameweek 14", deadline_time: "2026-12-05T11:30:00Z", is_current: false, is_next: true, finished: false },
    { id: 15, name: "Gameweek 15", deadline_time: "2026-12-12T11:30:00Z", is_current: false, is_next: false, finished: false },
  ];
  const teams = [
    { id: 1, name: "Arsenal", short_name: "ARS" },
    { id: 2, name: "Burnley", short_name: "BUR" },
    { id: 3, name: "Chelsea", short_name: "CHE" },
    { id: 4, name: "Liverpool", short_name: "LIV" },
  ];
  const elements = Array.from({ length: 15 }, (_, index) => ({
    id: index + 1,
    web_name: `Speler ${index + 1}`,
    team: (index % 4) + 1,
    element_type: index === 0 || index === 11 ? 1 : 3,
    form: String(3 + (index % 5)),
    status: "a",
    chance_of_playing_next_round: null,
    news: "",
  }));
  elements[2] = { ...elements[2], web_name: "Saka", status: "d", chance_of_playing_next_round: 75, news: "Knieblessure - 75% kans om te spelen" };
  elements[13] = { ...elements[13], web_name: "Bankzitter", status: "i", chance_of_playing_next_round: 0, news: "Hamstring" };
  const fixtures = [
    { id: 1, event: 13, team_h: 1, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 4, kickoff_time: "2026-11-29T15:00:00Z", finished: true },
    { id: 2, event: 13, team_h: 3, team_a: 4, team_h_difficulty: 4, team_a_difficulty: 4, kickoff_time: "2026-11-29T15:00:00Z", finished: true },
    { id: 3, event: 14, team_h: 1, team_a: 3, team_h_difficulty: 4, team_a_difficulty: 5, kickoff_time: "2026-12-06T15:00:00Z", finished: false },
    { id: 4, event: 14, team_h: 4, team_a: 2, team_h_difficulty: 2, team_a_difficulty: 5, kickoff_time: "2026-12-06T17:30:00Z", finished: false },
    { id: 5, event: 15, team_h: 2, team_a: 1, team_h_difficulty: 5, team_a_difficulty: 2, kickoff_time: "2026-12-13T15:00:00Z", finished: false },
    { id: 6, event: 15, team_h: 3, team_a: 4, team_h_difficulty: 4, team_a_difficulty: 4, kickoff_time: "2026-12-13T15:00:00Z", finished: false },
  ];
  return {
    [`${FPL_API}/bootstrap-static/`]: { events, teams, elements },
    [`${FPL_API}/fixtures/`]: fixtures,
    [`${FPL_API}/entry/${TEAM_ID}/`]: {
      id: TEAM_ID, name: "Moatje FC", summary_overall_points: 812, summary_overall_rank: 120000, summary_event_points: 64, current_event: 13,
      leagues: { classic: [
        { id: 314, name: "Overall", league_type: "s", entry_rank: 120000, entry_last_rank: 150000 },
        { id: 900, name: "Werk", league_type: "x", entry_rank: 5, entry_last_rank: 3 },
        { id: 901, name: "PL moatjes", league_type: "x", entry_rank: 2, entry_last_rank: 4 },
      ] },
    },
    [`${FPL_API}/entry/${TEAM_ID}/history/`]: { current: [{ event: 12, overall_rank: 150000 }, { event: 13, overall_rank: 120000 }] },
    [`${FPL_API}/entry/${TEAM_ID}/event/13/picks/`]: {
      active_chip: null,
      entry_history: { points: 68, event_transfers_cost: 4 },
      picks: elements.map((element, index) => ({ element: element.id, position: index + 1, multiplier: index === 4 ? 2 : index < 11 ? 1 : 0, is_captain: index === 4, is_vice_captain: index === 5 })),
    },
    [`${FPL_API}/event/13/live/`]: { elements: elements.map((element) => ({ id: element.id, stats: { total_points: 2 } })) },
    [`${FPL_API}/leagues-classic/900/standings/`]: { standings: { results: [{ entry: 1, entry_name: "A", player_name: "Ann", rank: 1, last_rank: 1, total: 900, event_total: 70 }] } },
    [`${FPL_API}/leagues-classic/901/standings/`]: { standings: { results: [
      { entry: 42, entry_name: "Kopman", player_name: "Jan", rank: 1, last_rank: 1, total: 830, event_total: 50 },
      { entry: TEAM_ID, entry_name: "Moatje FC", player_name: "Alexander", rank: 2, last_rank: 4, total: 812, event_total: 64 },
    ] } },
  };
}

function fakeFetch(data) {
  const calls = [];
  const state = { failing: false };
  const fetchJson = async (url) => {
    calls.push(url);
    if (state.failing) throw Object.assign(new Error("down"), { kind: "timeout" });
    if (!(url in data)) throw Object.assign(new Error("404"), { upstreamStatus: 404 });
    return structuredClone(data[url]);
  };
  return { fetchJson, calls, state };
}

describe("createFplService", () => {
  const config = { teamId: TEAM_ID, leagueName: "PL moatjes" };

  it("vat team, speelronde, deadline, hoofd-mini-league en blessures in de basis samen", async () => {
    const { fetchJson } = fakeFetch(fplData());
    const summary = await createFplService({ fetchJson, now: () => NOW }).summary(config);
    expect(summary.team).toEqual({ name: "Moatje FC", totalPoints: 812, overallRank: 120000, rankChange: "up" });
    expect(summary.gameweek.current).toMatchObject({ id: 13, points: 64, live: false });
    expect(summary.gameweek.next).toEqual({ id: 14, name: "Gameweek 14", deadline: "2026-12-05T11:30:00Z" });
    expect(summary.mainLeague).toMatchObject({ id: 901, name: "PL moatjes", rank: 2, lastRank: 4, rankChange: "up" });
    expect(summary.injuredStarters).toEqual([{ id: 3, name: "Saka", status: "d", statusLabel: "Twijfelachtig", chance: 75, news: "Knieblessure - 75% kans om te spelen" }]);
    expect(summary.stale).toBe(false);
  });

  it("rekent live punten uit tijdens een lopende speelronde (min transferkosten)", async () => {
    const data = fplData();
    data[`${FPL_API}/bootstrap-static/`].events[0].finished = false;
    const { fetchJson } = fakeFetch(data);
    const summary = await createFplService({ fetchJson, now: () => NOW }).summary(config);
    // 10 basisspelers × 2 + kapitein 2 × 2 − 4 = 20
    expect(summary.gameweek.current).toMatchObject({ points: 20, live: true });
  });

  it("BR-FPL-05: cachet bootstrap en fixtures 30 minuten, klassementen 10 minuten en live punten 2 minuten tijdens een speelronde", async () => {
    const data = fplData();
    data[`${FPL_API}/bootstrap-static/`].events[0].finished = false;
    const { fetchJson, calls } = fakeFetch(data);
    let time = NOW;
    const service = createFplService({ fetchJson, now: () => time });
    await service.details(config);
    const count = (part) => calls.filter((url) => url.endsWith(part)).length;
    expect([count("/bootstrap-static/"), count("/fixtures/"), count("/live/"), count("/901/standings/")]).toEqual([1, 1, 1, 1]);

    time += 3 * 60 * 1000; // 3 min: alleen live punten (en picks) opnieuw
    await service.details(config);
    expect([count("/bootstrap-static/"), count("/fixtures/"), count("/live/"), count("/901/standings/")]).toEqual([1, 1, 2, 1]);

    time += 8 * 60 * 1000; // 11 min: klassementen ook
    await service.details(config);
    expect([count("/bootstrap-static/"), count("/fixtures/"), count("/901/standings/")]).toEqual([1, 1, 2]);

    time += 20 * 60 * 1000; // 31 min: bootstrap en fixtures ook
    await service.details(config);
    expect([count("/bootstrap-static/"), count("/fixtures/")]).toEqual([2, 2]);
  });

  it("cachet live punten langer als er geen speelronde loopt", async () => {
    const { fetchJson, calls } = fakeFetch(fplData());
    let time = NOW;
    const service = createFplService({ fetchJson, now: () => time });
    await service.summary(config);
    time += 5 * 60 * 1000;
    await service.summary(config);
    expect(calls.filter((url) => url.endsWith("/live/"))).toHaveLength(1);
  });

  it("Scenario: FPL-API niet bereikbaar — toont de laatst gecachete gegevens als verouderd, of een fout zonder cache", async () => {
    const { fetchJson, state } = fakeFetch(fplData());
    let time = NOW;
    const service = createFplService({ fetchJson, now: () => time });
    state.failing = true;
    await expect(service.summary(config)).rejects.toBeTruthy();

    state.failing = false;
    const fresh = await service.summary(config);
    state.failing = true;
    time += 40 * 60 * 1000;
    const stale = await service.summary(config);
    expect(stale.stale).toBe(true);
    expect(stale.team).toEqual(fresh.team);
    expect(stale.updatedAt).toBe(new Date(NOW).toISOString());
  });

  it("BR-FPL-02: toont vóór de deadline de opstelling van de vorige speelronde met label", async () => {
    const { fetchJson, calls } = fakeFetch(fplData());
    const details = await createFplService({ fetchJson, now: () => NOW }).details(config);
    expect(details.lineup).toMatchObject({ gameweek: 13, label: "opstelling GW 13" });
    expect(calls.some((url) => url.includes("/event/14/picks/"))).toBe(false);
    expect(details.lineup.players).toHaveLength(15);
    expect(details.lineup.players[4]).toMatchObject({ isCaptain: true, bench: false });
    expect(details.lineup.players[12]).toMatchObject({ bench: true });
    // Komende 3 tegenstanders met FDR vanuit het eigen team.
    expect(details.lineup.players[0].nextFixtures).toEqual([
      { event: 14, kickoff: "2026-12-06T15:00:00Z", home: true, opponent: "CHE", difficulty: 4 },
      { event: 15, kickoff: "2026-12-13T15:00:00Z", home: false, opponent: "BUR", difficulty: 2 },
    ]);
  });

  it("geeft kapiteinssuggesties, blessures, enkel de hoofd-mini-league, transfersuggesties en het fixturerooster", async () => {
    const { fetchJson } = fakeFetch(fplData());
    const details = await createFplService({ fetchJson, now: () => NOW }).details(config);
    expect(details.captainGameweek).toBe(14);
    expect(details.captains).toHaveLength(3);
    expect(details.captains.every((entry) => entry.chance >= 50 && entry.score > 0)).toBe(true);
    expect(details.injuries.map((entry) => entry.name)).toEqual(["Saka", "Bankzitter"]);
    expect(details.league.name).toBe("PL moatjes");
    expect(details.league.standings.find((row) => row.isMe)).toMatchObject({ rank: 2, entryName: "Moatje FC" });
    expect(details.transfers.gameweek).toBe(14);
    expect(details.transfers.gameweeks).toEqual([14, 15]);
    expect(details.transfers.items.length).toBeLessThanOrEqual(10);
    expect(details.lineup.players[0]).toMatchObject({ form: 3, gameweekPoints: 2 });
    expect(details.fixtures.gameweeks).toEqual([14, 15]);
    expect(details.fixtures.teams.find((team) => team.shortName === "ARS").cells).toEqual([
      [{ event: 14, kickoff: "2026-12-06T15:00:00Z", home: true, opponent: "CHE", difficulty: 4 }],
      [{ event: 15, kickoff: "2026-12-13T15:00:00Z", home: false, opponent: "BUR", difficulty: 2 }],
    ]);
  });

  it("Scenario: Seizoensstart of pauze — geen volgende speelronde", async () => {
    const data = fplData();
    data[`${FPL_API}/bootstrap-static/`].events = data[`${FPL_API}/bootstrap-static/`].events.map((event) => ({ ...event, is_next: false, deadline_time: "2026-05-01T10:00:00Z", is_current: event.id === 15, finished: true }));
    const { fetchJson } = fakeFetch(data);
    const details = await createFplService({ fetchJson, now: () => NOW }).details(config);
    expect(details.gameweek.next).toBeNull();
    expect(details.captains).toEqual([]);
  });

  it("vraagt alleen vaste FPL-endpoints op, en enkel het klassement van de hoofd-mini-league", async () => {
    const { fetchJson, calls } = fakeFetch(fplData());
    await createFplService({ fetchJson, now: () => NOW }).details(config);
    expect(calls.some((url) => url.includes("/leagues-classic/900/"))).toBe(false);
    for (const url of calls) expect(url).toMatch(/^https:\/\/fantasy\.premierleague\.com\/api\/(bootstrap-static|fixtures|entry\/\d+(\/history|\/event\/\d+\/picks)?|event\/\d+\/live|leagues-classic\/\d+\/standings)\/$/);
  });
});

describe("transfersuggesties", () => {
  const away = [fixture(3, false), fixture(3, false), fixture(3, false)];
  const el = (id, name, overrides = {}) => ({ id, web_name: name, team: 1, element_type: 3, form: "5.0", status: "a", chance_of_playing_next_round: null, now_cost: 60, transfers_in_event: 0, selected_by_percent: "1.0", ...overrides });
  const teams = new Map([1, 2, 3, 4, 5].map((id) => [id, { id, short_name: `T${id}` }]));
  const squad = [
    el(1, "Keeper", { element_type: 1, team: 1, now_cost: 45 }),
    el(2, "Verdediger", { element_type: 2, team: 1, now_cost: 50 }),
    el(3, "Sterk", { team: 1, form: "8.0", now_cost: 80 }),
    el(4, "Geblesseerd", { team: 2, form: "6.0", now_cost: 70, status: "i", chance_of_playing_next_round: 0 }),
    el(5, "Zwak", { team: 3, form: "2.0", now_cost: 60 }),
  ];
  const pool = [
    el(10, "Duur", { team: 4, form: "12.0", now_cost: 130 }),
    el(11, "Topvorm", { team: 4, form: "9.0", now_cost: 75 }),
    el(12, "Goedkoop", { team: 4, form: "7.0", now_cost: 60 }),
    el(13, "Clubgenoot", { team: 1, form: "10.0", now_cost: 90 }),
    el(14, "Ziek", { team: 5, form: "11.0", now_cost: 50, status: "i", chance_of_playing_next_round: 0 }),
    el(15, "Spits", { team: 5, element_type: 4, form: "8.0", now_cost: 90, transfers_in_event: 50000, selected_by_percent: "30.1" }),
  ];
  const suggest = (overrides = {}) => transferSuggestions({ squad, elements: [...squad, ...pool], teams, fixturesFor: () => away, bank: 0.5, ...overrides });

  it("vooruitzicht = vorm × gemiddelde fixturefactor over 3 speelrondes × speelkans", () => {
    expect(outlookScore(el(1, "A", { form: "6.0" }), [fixture(2, true), fixture(5, false)])).toBe(4);
    expect(outlookScore(el(1, "A", { form: "6.0", chance_of_playing_next_round: 50 }), away)).toBe(3);
  });

  it("vervangt eerst een onbeschikbare speler, daarna de grootste winst, binnen budget en maximaal 3 per club", () => {
    const items = suggest();
    const team = items.filter((item) => item.kind === "team");
    expect(team.map((item) => [item.out.name, item.in.name])).toEqual([["Geblesseerd", "Topvorm"], ["Zwak", "Goedkoop"]]);
    expect(team[0].reason).toContain("geblesseerd");
    expect(team[0].reason).toContain("je houdt £0,0m over");
    expect(team[1].reason).toContain("je houdt £0,5m over");
    expect(items.some((item) => item.in.name === "Ziek")).toBe(false);
    expect(team.some((item) => item.in.name === "Clubgenoot" || item.in.name === "Duur")).toBe(false);
  });

  it("vult aan met algemene suggesties die je nog niet hebt, sterkste vooruitzicht eerst, zonder een vierde speler van dezelfde club", () => {
    const general = suggest().filter((item) => item.kind === "algemeen");
    expect(general.map((item) => item.in.name)).toEqual(["Duur", "Spits"]);
    expect(general[1].reason).toBe("Vooruitzicht 8,00 · 50.000× ingekocht deze speelronde · 30,1% van de managers");
    expect(general.every((item) => item.out === null)).toBe(true);
  });

  it("geeft hoogstens 10 suggesties, waarvan hoogstens 6 voor je eigen team", () => {
    const many = Array.from({ length: 30 }, (_, index) => el(100 + index, `P${index}`, { team: 2 + (index % 4), element_type: 1 + (index % 4), form: String(9 + index / 10), now_cost: 40 }));
    const weak = Array.from({ length: 8 }, (_, index) => el(200 + index, `W${index}`, { team: 2 + (index % 4), element_type: 1 + (index % 4), form: "1.0", now_cost: 60 }));
    const items = transferSuggestions({ squad: weak, elements: [...weak, ...many], teams, fixturesFor: () => away, bank: 0 });
    expect(items).toHaveLength(10);
    expect(items.filter((item) => item.kind === "team")).toHaveLength(6);
    expect(new Set(items.map((item) => item.in.id)).size).toBe(10);
  });
});
