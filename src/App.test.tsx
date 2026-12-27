// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Book } from "./types";

const notConfigured = { error: "Deze koppeling is niet geconfigureerd op de server.", code: "not_configured" };

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function mockApi(overrides: Record<string, () => Response> = {}) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (overrides[path]) return overrides[path]();
    if (path === "/api/auth/session") return jsonResponse({ user: { id: "1" } });
    if (path === "/api/auth/csrf") return jsonResponse({ csrfToken: "csrf" });
    if (path === "/api/calendar" || path === "/api/home-assistant") return jsonResponse(notConfigured, 503);
    if (path === "/api/projects") return jsonResponse([]);
    return jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 503);
  }));
}

describe("Dashboard optional integrations", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("hides unconfigured Home Assistant and Projects panels and labels the agenda as not configured", async () => {
    mockApi();
    render(<App />);

    const agenda = await screen.findByRole("heading", { name: "Agenda" });
    const agendaPanel = agenda.closest("section");
    await waitFor(() => expect(agendaPanel?.querySelector('[role="status"]')?.textContent).toBe("Niet geconfigureerd op de server"));
    expect(agendaPanel?.querySelector(".panel-alert")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Thuis, verbonden" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Door jou gemaakt" })).toBeNull();
    expect(screen.queryByText("Mobility & Home")).toBeNull();
  });

  it("shows the Home Assistant and Projects panels once they return data", async () => {
    mockApi({
      "/api/home-assistant": () => jsonResponse({ devices: [{ name: "Lamp", state: "on" }], temperature: null, vacuum: null }),
      "/api/projects": () => jsonResponse([{ name: "Portfolio", url: "https://example.com" }]),
    });
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Thuis, verbonden" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Door jou gemaakt" })).toBeTruthy();
    expect(screen.getByText("Portfolio")).toBeTruthy();
  });
});

function newsletterResponse(overrides: { isToday?: boolean; date?: string } = {}) {
  const date = overrides.date ?? "2026-12-04";
  return {
    newsletter: {
      version: 1,
      date,
      title: "Dagelijkse nieuwsbrief",
      edition: "vrijdag",
      publishedAt: "2026-12-04T08:30:00.000Z",
      docUrl: "https://claude.ai/artifact/abc",
      summary: ["Punt **een**", "Punt twee", "Punt drie", "Punt vier"],
      sections: [
        {
          title: "België en Vlaanderen",
          paragraphs: [],
          items: [{ title: "Kop 1", verification: "Bevestigd", body: "Tekst", bullets: [], why: "Daarom", table: null, sources: [{ name: "Bron", url: "https://example.com/1" }] }],
          table: null,
          tableTitle: null,
          bullets: [],
          sources: [],
        },
      ],
      watchlist: [],
      notIncluded: null,
      editorialNotes: null,
    },
    today: "2026-12-04",
    isToday: overrides.isToday ?? true,
    stale: false,
    updatedAt: "2026-12-04T09:00:00.000Z",
  };
}

function overview(id: string, label: string, teamName: string) {
  return {
    league: { id, label, standingsLink: "https://example.com/standings" },
    live: [],
    past: [{
      id: `${id}-1`, name: "", date: "2026-11-23T19:00:00.000Z", state: "post", status: "Final", shortStatus: "FT",
      competitors: [
        { name: teamName, abbreviation: "AAA", score: "2", homeAway: "home", logo: null, winner: true },
        { name: "Tegenstander", abbreviation: "BBB", score: "1", homeAway: "away", logo: null, winner: false },
      ],
    }],
    upcoming: [],
    standings: { name: label, entries: [] },
    players: [],
    stale: false,
    warnings: [],
  };
}

describe("Dashboard widgets", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the newsletter's three summary points and links to the full newsletter", async () => {
    mockApi({ "/api/newsletter": () => jsonResponse(newsletterResponse()) });
    render(<App />);

    const heading = await screen.findByRole("heading", { name: "Dagelijkse nieuwsbrief" });
    const panel = heading.closest("section") as HTMLElement;
    await within(panel).findByText("een");
    expect(within(panel).getByText("een").tagName).toBe("STRONG");
    expect(within(panel).getByText("Punt drie")).toBeTruthy();
    expect(within(panel).queryByText("Punt vier")).toBeNull();
    expect(within(panel).getByText("Kop 1")).toBeTruthy();
    expect(within(panel).queryByText(/nog niet verschenen/)).toBeNull();
    expect(within(panel).getByRole("link", { name: /Volledige nieuwsbrief/ }).getAttribute("href")).toBe("/nieuwsbrief");
    expect(within(panel).getByRole("link", { name: /Open in Claude/ }).getAttribute("href")).toBe("https://claude.ai/artifact/abc");
  });

  it("says when today's newsletter has not appeared yet", async () => {
    mockApi({ "/api/newsletter": () => jsonResponse(newsletterResponse({ isToday: false, date: "2026-12-03" })) });
    render(<App />);

    const heading = await screen.findByRole("heading", { name: "Dagelijkse nieuwsbrief" });
    const panel = heading.closest("section") as HTMLElement;
    expect(await within(panel).findByText(/De nieuwsbrief van vandaag is nog niet verschenen/)).toBeTruthy();
    expect(within(panel).getByText(/Editie van donderdag 3 december/)).toBeTruthy();
  });

  it("renders the full newsletter page with sources", async () => {
    window.history.replaceState(null, "", "/nieuwsbrief");
    mockApi({ "/api/newsletter": () => jsonResponse(newsletterResponse()) });
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Kop 1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Bron" }).getAttribute("href")).toBe("https://example.com/1");
    expect(screen.getByText("Punt vier")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Vorige dag/ }).getAttribute("href")).toBe("/nieuwsbrief?datum=2026-12-03");
  });

  it("switches sports competitions with tabs and remembers the choice", async () => {
    mockApi({
      "/api/sport/nba/overview": () => jsonResponse(overview("nba", "NBA", "Lakers")),
      "/api/sport/premier-league/overview": () => jsonResponse(overview("premier-league", "Premier League", "Arsenal")),
    });
    render(<App />);

    expect(await screen.findByText("Lakers")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Premier League/ }));
    expect(await screen.findByText("Arsenal")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Premier League/ }).getAttribute("aria-selected")).toBe("true");
    expect(window.localStorage.getItem("northstar.sport-tab")).toBe("premier-league");
    expect(screen.getByRole("link", { name: /Alles over Premier League/ }).getAttribute("href")).toBe("/sport/premier-league");
  });

  it("labels the IMIE quote as delayed and shows the change with an arrow", async () => {
    mockApi({
      "/api/economy": () => jsonResponse({
        generatedAt: "2026-11-24T09:20:00.000Z",
        policyRates: null,
        worldGrowth: null,
        belgiumInflation: null,
        euroAreaInflation: null,
        mortgageRates: null,
        electricityPrices: null,
        gasPrices: null,
        imiePrice: null,
        imieQuote: {
          value: 11.276, unit: "EUR", period: "2026-11-24T09:01:34.000Z", frequency: "Intraday", source: "Deutsche Börse · Xetra",
          sourceUrl: "https://example.com", priceType: "vertraagd", observationStale: false, stale: false, fetchedAt: null,
          venue: "Xetra", ticker: "SPYI", isin: "IE00B3YLTY66", previousClose: 11.334, changePercent: -0.51,
          dayLow: 11.27, dayHigh: 11.346, tradingOpen: true,
        },
        warnings: [],
      }),
    });
    render(<App />);

    expect(await screen.findByText(/€\s?11,28/)).toBeTruthy();
    expect(screen.getByText("▼ 0,51 %")).toBeTruthy();
    expect(screen.getByText(/tot 15 min vertraagd/)).toBeTruthy();
    expect(screen.queryByText(/^live$/i)).toBeNull();
  });
});

describe("Agenda widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows events from several calendars and names a calendar that failed", async () => {
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    mockApi({
      "/api/calendar": () => jsonResponse({
        events: [
          { id: "1", title: "Tandarts", start: soon, end: soon, allDay: false, startDate: null, location: "Diest", calendar: "Gezin", color: "#4f8cff" },
        ],
        calendars: [
          { name: "Gezin", color: "#4f8cff", status: "ok" },
          { name: "Werk", color: "#ff6a1a", status: "unavailable" },
        ],
        warnings: [{ source: "Werk", message: "Agenda tijdelijk niet beschikbaar.", stale: false }],
      }),
    });
    render(<App />);

    const panel = (await screen.findByRole("heading", { name: "Agenda" })).closest("section") as HTMLElement;
    expect(await within(panel).findByText("Tandarts")).toBeTruthy();
    expect(within(panel).getByText(/Gezin · .*Diest/)).toBeTruthy();
    expect(within(panel).getByText("Niet geladen: Werk")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /Volledige agenda/ }).getAttribute("href")).toBe("/agenda");
  });
});

describe("Widget error state", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows one error with a retry button instead of an empty agenda, and retries on click", async () => {
    let calls = 0;
    mockApi({
      "/api/calendar": () => {
        calls += 1;
        return jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 503);
      },
    });
    render(<App />);

    const panel = (await screen.findByRole("heading", { name: "Agenda" })).closest("section") as HTMLElement;
    expect(await within(panel).findByText("Laden mislukt")).toBeTruthy();
    expect(within(panel).getByText("Live gegevens zijn tijdelijk niet beschikbaar.")).toBeTruthy();
    expect(within(panel).queryByText(/Geen afspraken/)).toBeNull();
    expect(panel.querySelector(".status-chip")).toBeNull();
    const before = calls;
    fireEvent.click(within(panel).getByRole("button", { name: /Opnieuw proberen/ }));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });
});

describe("Refresh buttons only on live cards", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows ↻ on Weer but not on Taken or the newsletter", async () => {
    mockApi();
    render(<App />);

    expect(await screen.findByRole("button", { name: "Weer vernieuwen" })).toBeTruthy();
    await screen.findByRole("heading", { name: "Taken" });
    expect(screen.queryByRole("button", { name: "Taken vernieuwen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Dagelijkse nieuwsbrief vernieuwen" })).toBeNull();
  });
});

describe("Mascots", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("sit only in the menu, not in the top bar", async () => {
    mockApi();
    render(<App />);

    await screen.findByRole("heading", { name: "Weer" });
    expect(document.querySelectorAll(".topbar .snuggle-buddy").length).toBe(0);
    expect(document.querySelectorAll(".sidebar .snuggle-buddy").length).toBe(3);
  });
});

describe("Overview reading order", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("puts today's cards first in the code on narrow screens, so VoiceOver follows what you see", async () => {
    mockApi();
    render(<App />);

    await screen.findByRole("heading", { name: "Weer" });
    const order = [...document.querySelectorAll("main section.panel h2")].map((heading) => heading.textContent);
    expect(order.slice(0, 4)).toEqual(["Weer", "Agenda", "Taken", "Dagelijkse nieuwsbrief"]);
  });

  it("uses two columns from 1024 px (iPad landscape), with the newsletter first in the left column", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(min-width: 1024px)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mockApi();
    render(<App />);

    await screen.findByRole("heading", { name: "Weer" });
    const columns = document.querySelectorAll(".dashboard-columns > .dash-column");
    expect(columns.length).toBe(2);
    expect(columns[0].querySelector("h2")?.textContent).toBe("Dagelijkse nieuwsbrief");
    expect(columns[1].querySelector("h2")?.textContent).toBe("Weer");
  });

  it("uses three columns and a wider page from 1600 px (27 inch), with today's cards on the right", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(min-width: 1024px)" || query === "(min-width: 1600px)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    mockApi();
    render(<App />);

    await screen.findByRole("heading", { name: "Weer" });
    expect(document.querySelector("main.page")?.classList.contains("is-wide")).toBe(true);
    const columns = document.querySelectorAll(".dashboard-columns.is-three > .dash-column");
    expect(columns.length).toBe(3);
    expect(columns[0].querySelector("h2")?.textContent).toBe("Dagelijkse nieuwsbrief");
    expect([...columns[2].querySelectorAll("section.panel h2")].map((heading) => heading.textContent).slice(0, 3)).toEqual(["Weer", "Agenda", "Taken"]);
  });
});

describe("Loading placeholders", () => {
  beforeEach(() => window.history.replaceState(null, "", "/economie"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows placeholders, not 'niet beschikbaar', while the economy data is still loading", async () => {
    const pending = () => new Promise<Response>(() => {}) as unknown as Response;
    mockApi({ "/api/economy": pending, "/api/finance": pending });
    render(<App />);

    const panel = (await screen.findByRole("heading", { name: "Wereld, inflatie & wonen" })).closest("section") as HTMLElement;
    expect(within(panel).getAllByLabelText("Gegevens laden").length).toBe(4);
    expect(within(panel).queryByText("Momenteel niet beschikbaar")).toBeNull();
  });
});

describe("Weather widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows dayparts, the next days and a link to the weather page", async () => {
    const day = (date: string, max: number) => ({
      date, weatherCode: 3, temperatureMax: max, temperatureMin: -1, precipitationSum: 0, precipitationProbabilityMax: 20,
      sunrise: `${date}T08:10`, sunset: `${date}T16:42`, uvIndexMax: 1, windSpeedMax: 12,
    });
    mockApi({
      "/api/weather": () => jsonResponse({
        location: "Diest", temperature: 1, apparentTemperature: -3, humidity: 74, windSpeed: 6, weatherCode: 2, isDay: true,
        observedAt: "2026-11-24T11:15",
        today: day("2026-11-24", 4),
        dayparts: [
          { id: "morning", label: "Ochtend", from: 6, to: 12, averageTemperature: 0.4, weatherCode: 45, precipitationProbabilityMax: 0, status: "current" },
          { id: "afternoon", label: "Middag", from: 12, to: 18, averageTemperature: 3.2, weatherCode: 3, precipitationProbabilityMax: 10, status: "upcoming" },
          { id: "evening", label: "Avond", from: 18, to: 24, averageTemperature: null, weatherCode: null, precipitationProbabilityMax: null, status: "upcoming" },
        ],
        nextDays: [day("2026-11-25", 2), day("2026-11-26", 5), day("2026-11-27", 6)],
        days: [], hours: [],
      }),
    });
    render(<App />);

    const panel = (await screen.findByRole("heading", { name: "Weer" })).closest("section") as HTMLElement;
    await within(panel).findByText("Ochtend");
    expect(within(panel).getByText("3°")).toBeTruthy();
    expect(within(panel).getAllByText("—").length).toBeGreaterThan(0);
    expect(within(panel).getByText("Morgen")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /Volledige voorspelling/ }).getAttribute("href")).toBe("/weer");
  });
});

describe("IMIE chart", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/economie");
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads the chosen range and shows the change with an honest source label", async () => {
    const requested: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/auth/session") return jsonResponse({ user: { id: "1" } });
      if (url.pathname === "/api/auth/csrf") return jsonResponse({ csrfToken: "csrf" });
      if (url.pathname === "/api/economy/imie-history") {
        const range = url.searchParams.get("range") ?? "";
        requested.push(range);
        return jsonResponse({
          range,
          basis: "nav-eur",
          currency: "EUR",
          points: [{ t: "2025-11-21", v: 9.631 }, { t: "2026-05-21", v: 10.5 }, { t: "2026-11-23", v: 11.212 }],
          changePercent: range === "1y" ? 16.41 : -3.51,
          from: "2025-11-21",
          to: "2026-11-23",
          source: "State Street SPDR (NAV) · ECB (EUR/USD)",
          sourceUrl: "https://www.ssga.com/",
          note: "Officiële dagelijkse NAV in USD, omgerekend naar EUR met de ECB-referentiekoers.",
          stale: false,
          splits: [],
        });
      }
      return jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 503);
    }));
    render(<App />);

    const summary = () => document.querySelector(".imie-chart-summary")?.textContent?.replace(/\s+/g, " ") ?? "";
    await waitFor(() => expect(summary()).toMatch(/▼ ?3,51 %/));
    fireEvent.click(screen.getByRole("button", { name: "1J" }));
    await waitFor(() => expect(summary()).toMatch(/▲ ?16,41 %/));
    expect(screen.getByRole("button", { name: "1J" }).getAttribute("aria-pressed")).toBe("true");
    expect(requested).toContain("1y");
    expect(screen.getByRole("img", { name: /IMIE 1 jaar/ })).toBeTruthy();
    expect(screen.getByText(/omgerekend naar EUR/)).toBeTruthy();
    expect(window.localStorage.getItem("northstar.imie-range")).toBe("1y");
  });
});

describe("Tasks widget", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    // jsdom has no modal dialogs: open and close are enough here.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const task = (n: number, extra: Record<string, unknown> = {}) => ({
    id: id(n), ouderId: null, titel: `Taak ${n}`, beschrijving: "", status: "te-doen", datum: null, tijd: null, herhaling: null,
    labels: [], volgorde: n, voltooid: null, verwijderd: null, opvolgerId: null, subtakenMee: [], aangemaakt: null, gewijzigd: null, tijdstippen: {},
    ...extra,
  });
  const data = (taken: unknown[]) => ({ taken, today: "2026-11-24", stale: false, updatedAt: "2026-11-24T10:00:00.000Z" });
  const base = () => data([
    task(1, { titel: "Lezen", datum: "2026-11-24", tijd: "21:00" }),
    task(2, { titel: "Banden wisselen", datum: "2026-11-20", labels: ["auto"] }),
    task(3, { titel: "Later", datum: "2026-11-30" }),
  ]);

  function stub(opsResponse: () => Response, initial = base()) {
    const posts: { operations: Record<string, unknown>[]; csrfToken: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path === "/api/auth/session") return jsonResponse({ user: { id: "1" } });
      if (path === "/api/auth/csrf") return jsonResponse({ csrfToken: "csrf-token-from-auth" });
      if (path === "/api/taken") return jsonResponse(initial);
      if (path === "/api/taken/ops") {
        posts.push(JSON.parse(String(init?.body)));
        return opsResponse();
      }
      return jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 503);
    }));
    return posts;
  }

  it("shows overdue first, then today, and ticks a task off with the CSRF token", async () => {
    const done = base();
    done.taken[0] = { ...(done.taken[0] as object), status: "klaar", voltooid: "2026-11-24T10:00:01.000Z" };
    const posts = stub(() => jsonResponse({ ...done, updatedAt: "2026-11-24T10:00:01.000Z" }));
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Taken" })).closest("section") as HTMLElement;
    const checkbox = await within(panel).findByRole("checkbox", { name: "Lezen afvinken" }) as HTMLInputElement;
    const titles = within(panel).getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"));
    expect(titles).toEqual(["Banden wisselen afvinken", "Lezen afvinken"]);
    expect(within(panel).getByText("4 dagen te laat")).toBeTruthy();
    expect(within(panel).queryByText("Later")).toBeNull();
    expect(within(panel).getByText(/Vandaag · 2 open · 1 achterstallig/)).toBeTruthy();
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(await screen.findByText("Taak afgewerkt")).toBeTruthy();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].csrfToken).toBe("csrf-token-from-auth");
    expect(posts[0].operations).toEqual([{ type: "complete", id: id(1), subtaken: false, tijdstip: expect.any(String) }]);
  });

  it("adds a task from the dashboard in plain Dutch", async () => {
    const posts = stub(() => jsonResponse(base()));
    render(<App />);
    fireEvent.click(await screen.findByText("Taak toevoegen"));
    fireEvent.change(screen.getByLabelText("Nieuwe taak"), { target: { value: "Tandarts bellen morgen 9u @telefoon" } });
    expect(screen.getByRole("button", { name: /Datum morgen/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tijd 9u/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Toevoegen" }));
    expect((screen.getByLabelText("Nieuwe taak") as HTMLInputElement).value).toBe("");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].operations[0]).toMatchObject({ type: "add", taak: { titel: "Tandarts bellen", datum: "2026-11-25", tijd: "09:00", labels: ["telefoon"] } });
  });

  it("asks before ticking off a task with open subtasks; cancel changes nothing", async () => {
    const withChild = data([task(1, { titel: "Verhuis", datum: "2026-11-24" }), task(2, { titel: "Dozen", ouderId: id(1) })]);
    const posts = stub(() => jsonResponse(withChild), withChild);
    render(<App />);
    const checkbox = await screen.findByRole("checkbox", { name: "Verhuis afvinken" }) as HTMLInputElement;
    expect(screen.getByText("0/1")).toBeTruthy();
    fireEvent.click(checkbox);
    const dialog = await screen.findByRole("dialog", { name: "Ook de 1 open subtaak afvinken?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuleren" }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(posts).toHaveLength(0);
    expect(checkbox.checked).toBe(false);
  });

  it("keeps a change on the device and says so when saving fails (BR-TAAK-15)", async () => {
    stub(() => jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 502));
    render(<App />);
    const checkbox = await screen.findByRole("checkbox", { name: "Lezen afvinken" }) as HTMLInputElement;
    fireEvent.click(checkbox);
    expect((await screen.findByRole("alert")).textContent).toContain("Live gegevens zijn tijdelijk niet beschikbaar.");
    // Done tasks leave the list, also while the change still waits on this device.
    expect(screen.queryByRole("checkbox", { name: /Lezen/ })).toBeNull();
    expect(window.localStorage.getItem("northstar:taken-wachtend")).toContain(id(1));
  });

  it("shows the views of the tasks page, each with its own address", async () => {
    window.history.replaceState(null, "", "/taken");
    stub(() => jsonResponse(base()), data([...base().taken, task(4, { titel: "Ooit", labels: ["thuis"] }), task(5, { titel: "Oud werk", status: "klaar", voltooid: "2026-11-01T10:00:00.000Z" })]));
    render(<App />);
    expect(await screen.findByRole("heading", { name: /Achterstallig/ })).toBeTruthy();
    expect(screen.queryByText("Ooit")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Binnenkort" }));
    expect(window.location.pathname).toBe("/taken/binnenkort");
    expect(await screen.findByRole("heading", { name: /Zonder datum/ })).toBeTruthy();
    expect(screen.getByText("Ooit")).toBeTruthy();
    expect(screen.getByText("Later")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Labels" }));
    fireEvent.click(await screen.findByRole("button", { name: /@thuis/ }));
    expect(window.location.pathname).toBe("/taken/labels/thuis");
    expect(screen.getByText("Ooit")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Afgewerkt" }));
    expect(await screen.findByText("Oud werk")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Zoeken in afgewerkte taken"), { target: { value: "niets" } });
    expect(screen.getByText("Geen afgewerkte taken gevonden.")).toBeTruthy();
  });
});

describe("Health widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the latest values, never shows missing values as zero, and lists the last activity", async () => {
    const day = (date: string, values: Partial<Record<string, number | null>>) => ({
      date, sleepSeconds: null, sleepScore: null, restingHr: null, hrv: null, steps: null,
      avgSleepingHr: null, readiness: null, spO2: null, respiration: null, weight: null, ...values,
    });
    mockApi({
      "/api/health": () => jsonResponse({
        today: "2026-11-24",
        days: [day("2026-11-23", { sleepSeconds: 24000, restingHr: 54 }), day("2026-11-24", { sleepSeconds: 26100, restingHr: 52 })],
        summary: {
          sleepSeconds: { value: 26100, date: "2026-11-24", average7d: null },
          sleepScore: { value: null, date: null, average7d: null },
          restingHr: { value: 52, date: "2026-11-24", average7d: 53 },
          hrv: { value: null, date: null, average7d: null },
          steps: { value: null, date: null, average7d: null },
        },
        activities: [{ id: "i1", name: "Ochtendloop", type: "Run", start: "2026-11-23T07:10:00", movingSeconds: 1800, distanceMeters: 5200, averageHr: 148, calories: null, trainingLoad: 42 }],
        stale: false,
        warnings: [],
        source: "Garmin via intervals.icu",
        sourceUrl: "https://intervals.icu/",
      }),
    });
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Gezondheid" })).closest("section") as HTMLElement;
    expect(await within(panel).findByText("7 u 15")).toBeTruthy();
    expect(within(panel).getByText(/gem\. 7 d 53/)).toBeTruthy();
    expect(within(panel).getAllByText("Niet beschikbaar")).toHaveLength(2);
    expect(within(panel).getByText("Ochtendloop")).toBeTruthy();
    expect(within(panel).getByText(/Lopen · 30 min · 5,2 km · gem\. 148 bpm/)).toBeTruthy();
  });
});

describe("Garmin widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const garmin = (overrides: Record<string, unknown> = {}) => ({
    today: "2026-01-02",
    sleep: { date: "2026-01-02", seconds: 25260, deepSeconds: 3600, lightSeconds: null, remSeconds: 5400, awakeSeconds: null },
    bodyBattery: { date: "2026-01-02", value: 61, highest: 88, lowest: null },
    steps: { date: "2026-01-01", value: 0, goal: 8000 },
    activities: [{ id: "1", name: "Avondsessie", type: "strength_training", start: "2026-01-01T19:10:00", movingSeconds: 3599, distanceMeters: null, averageHr: 110, calories: null, trainingLoad: null, exercises: [{ name: "Barbell bench press", sets: 3, reps: 24, maxKg: 62.5, volumeKg: 1400 }] }],
    tonight: { needMinutes: 480, bedtimeFrom: "22:30", bedtimeTo: "23:15" },
    restingHr: { date: "2026-01-02", value: 51 },
    stress: { date: "2026-01-02", value: 31, level: "balanced" },
    intensity: { minutes: 90, goal: 150 },
    warnings: [],
    stale: false,
    updatedAt: "2026-01-02T10:00:00Z",
    ...overrides,
  });
  const openPanel = async () => (await screen.findByRole("heading", { name: "Garmin" })).closest("section") as HTMLElement;

  it("shows sleep, Body Battery, steps and activities", async () => {
    mockApi({ "/api/garmin": () => jsonResponse(garmin()) });
    render(<App />);
    const panel = await openPanel();
    expect(await within(panel).findByText("7 u 01")).toBeTruthy();
    expect(within(panel).getByText("vandaag · diep 1 u 00 · REM 1 u 30")).toBeTruthy();
    expect(within(panel).getByText("vandaag · hoogste 88")).toBeTruthy();
    expect(within(panel).getByText("gisteren · doel 8.000")).toBeTruthy();
    expect(within(panel).getByText("Krachttraining · 1 u 00 · gem. 110 bpm")).toBeTruthy();
  });

  it("says what is missing and why, without zeros", async () => {
    mockApi({ "/api/garmin": () => jsonResponse(garmin({ sleep: null, tonight: null, bodyBattery: null, steps: null, stress: null, restingHr: null, intensity: null, activities: null, warnings: [{ source: "Slaap", message: "Garmin is tijdelijk niet beschikbaar." }] })) });
    render(<App />);
    const panel = await openPanel();
    expect(await within(panel).findAllByText("Niet beschikbaar")).toHaveLength(7);
    expect(within(panel).getByText(/Garmin is tijdelijk niet beschikbaar/)).toBeTruthy();
    expect(within(panel).queryByText("0")).toBeNull();
  });

  it("shows bedtime, stress, resting heart rate, intensity and strength totals", async () => {
    mockApi({ "/api/garmin": () => jsonResponse(garmin()) });
    render(<App />);
    const panel = await openPanel();
    expect(await within(panel).findByText("komende nacht · slaapbehoefte 8 u 00")).toBeTruthy();
    expect(within(panel).getByText("vandaag · gemiddeld · in balans")).toBeTruthy();
    expect(within(panel).getByText("sinds maandag · weekdoel 150")).toBeTruthy();
    expect(within(panel).getByText("51")).toBeTruthy();
    expect(within(panel).getByText("3 sets · 24 reps · max. 62,5 kg · volume 1.400 kg")).toBeTruthy();
  });

  it("keeps the rationed values on this device when the server has forgotten them", async () => {
    window.localStorage.clear();
    const none = { hrv: null, vo2Max: null, fitnessAge: null, weight: null };
    const extra = (items: object, warnings: object[] = []) => () => jsonResponse({ today: "2026-01-02", items: { ...none, ...items }, warnings, usedToday: 1, maxPerDay: 4, nextFrom: "12:00" });
    const hrv = { value: { date: "2026-01-02", lastNight: 55, weekly: 52, normalLow: 45, normalHigh: 60, status: "BALANCED" }, fetchedAt: "2026-01-02T10:00:00.000Z" };
    mockApi({ "/api/garmin": () => jsonResponse(garmin()), "/api/garmin/extra": extra({ hrv, vo2Max: { value: null, fetchedAt: hrv.fetchedAt } }) });
    render(<App />);
    expect(await within(await openPanel()).findByText("vandaag · in balans · gem. 7 d 52 · normaal 45–60")).toBeTruthy();
    cleanup();
    mockApi({ "/api/garmin": () => jsonResponse({ error: "De limiet van Garmin is bereikt.", code: "garmin_unavailable" }, 502), "/api/garmin/extra": extra({}) });
    render(<App />);
    const panel = await openPanel();
    expect(await within(panel).findByText("vandaag · in balans · gem. 7 d 52 · normaal 45–60")).toBeTruthy();
    expect(within(panel).getByText("Geen waarde in Garmin")).toBeTruthy();
    expect(within(panel).getAllByText("Nog niet opgehaald")).toHaveLength(2);
    expect(await within(panel).findByText(/vandaag 1 van 4 keer ververst · opnieuw vanaf 12:00/)).toBeTruthy();
    window.localStorage.clear();
  });

  it("explains one Garmin problem once, not again for the extra values", async () => {
    window.localStorage.clear();
    const message = "Garmin geeft Northstar nu geen toegangstoken.";
    const items = { hrv: null, vo2Max: null, fitnessAge: null, weight: null };
    const extra = () => jsonResponse({ today: "2026-01-02", items, warnings: [{ source: "Garmin", message }], usedToday: 0, maxPerDay: 4, nextFrom: "17:00" });
    mockApi({ "/api/garmin": () => jsonResponse({ error: message, code: "garmin_unavailable" }, 502), "/api/garmin/extra": extra });
    render(<App />);
    const panel = await openPanel();
    expect(await within(panel).findByText("Herstel en lichaam")).toBeTruthy();
    expect(panel.querySelector(".panel-alert")?.textContent).toContain(message);
    expect(panel.querySelector(".notice-list")).toBeNull();
    cleanup();
    mockApi({ "/api/garmin": () => jsonResponse(garmin()), "/api/garmin/extra": extra });
    render(<App />);
    await waitFor(async () => expect((await openPanel()).querySelector(".notice-list")?.textContent).toContain(message));
  });

  it("says when Garmin has no sleep for last night yet", async () => {
    mockApi({ "/api/garmin": () => jsonResponse(garmin({ sleep: null })) });
    render(<App />);
    expect(await within(await openPanel()).findByText("Nog geen slaap van vannacht")).toBeTruthy();
  });

  it("explains an expired key and a missing key", async () => {
    mockApi({ "/api/garmin": () => jsonResponse({ error: "Je Garmin-sleutel is verlopen of ongeldig.", code: "garmin_unavailable" }, 502) });
    render(<App />);
    expect(await within(await openPanel()).findByText("Je Garmin-sleutel is verlopen of ongeldig.")).toBeTruthy();
    cleanup();
    mockApi({ "/api/garmin": () => jsonResponse(notConfigured, 503) });
    render(<App />);
    expect(await within(await openPanel()).findByText(/persoonlijke API-sleutel/)).toBeTruthy();
  });
});

describe("Duolingo widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const duolingo = (overrides: Record<string, unknown> = {}) => ({
    today: "2026-11-25",
    streak: 42,
    streakStart: "2026-10-15",
    lastPracticeDate: "2026-11-24",
    status: "pending",
    totalXp: 12345,
    currentCourse: { id: "DUOLINGO_ES_NL", title: "Spaans", learningLanguage: "es", xp: 9000 },
    courses: [
      { id: "DUOLINGO_ES_NL", title: "Spaans", learningLanguage: "es", xp: 9000 },
      { id: "DUOLINGO_FR_NL", title: "Frans", learningLanguage: "fr", xp: 300 },
    ],
    stale: false,
    updatedAt: "2026-11-25T10:00:00Z",
    profileUrl: "https://www.duolingo.com/profile/learner",
    ...overrides,
  });

  it("shows the streak, whether today is still to do, XP per course and the profile link", async () => {
    mockApi({ "/api/duolingo": () => jsonResponse(duolingo()) });
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Duolingo" })).closest("section") as HTMLElement;
    expect(await within(panel).findByText("Vandaag nog niet geoefend")).toBeTruthy();
    expect(within(panel).getByText("42")).toBeTruthy();
    expect(within(panel).getByText("12.345")).toBeTruthy();
    expect(within(panel).getByText(/Nu: Spaans · 9\.000 XP/)).toBeTruthy();
    expect(within(panel).getByText("Frans")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: /Profiel op Duolingo/ }).getAttribute("href")).toBe("https://www.duolingo.com/profile/learner");
  });

  it("never shows a missing streak or XP as zero", async () => {
    mockApi({ "/api/duolingo": () => jsonResponse(duolingo({ streak: null, streakStart: null, status: null, totalXp: null, currentCourse: null, courses: [] })) });
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Duolingo" })).closest("section") as HTMLElement;
    expect(await within(panel).findAllByText("Niet beschikbaar")).toHaveLength(2);
    expect(within(panel).queryByText("0")).toBeNull();
  });

  it("explains how to connect Duolingo when it is not configured", async () => {
    mockApi({ "/api/duolingo": () => jsonResponse(notConfigured, 503) });
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Duolingo" })).closest("section") as HTMLElement;
    expect(await within(panel).findByText(/Stel je Duolingo-gebruikersnaam in/)).toBeTruthy();
  });
});

describe("Vehicle widget", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const vehicle = (overrides: Record<string, unknown> = {}) => ({
    state: "connected",
    vehicle: { make: "MERCEDES-BENZ", model: "CLA 250+", year: 2026 },
    batteryPercent: 76,
    rangeKm: 313,
    isCharging: false,
    cableConnected: true,
    reportedAt: "2026-11-25T09:59:00Z",
    retrievedAt: "2026-11-25T10:00:00Z",
    stale: false,
    unavailableReason: null,
    updatedAt: "2026-11-25T10:00:00Z",
    ...overrides,
  });
  const panel = async () => (await screen.findByRole("heading", { name: "Auto" })).closest("section") as HTMLElement;

  it("shows battery, range, charging state and when the car reported it", async () => {
    mockApi({ "/api/vehicle": () => jsonResponse(vehicle()) });
    render(<App />);
    const card = await panel();
    expect(await within(card).findByText("76")).toBeTruthy();
    expect(within(card).getByText("313")).toBeTruthy();
    expect(within(card).getByText("Kabel aangesloten, laadt niet")).toBeTruthy();
    expect(within(card).getByText(/Gemeld door de auto:/)).toBeTruthy();
    expect(within(card).getByText("Mercedes-Benz CLA 250+")).toBeTruthy();
  });

  it("never shows missing values as zero", async () => {
    mockApi({ "/api/vehicle": () => jsonResponse(vehicle({ batteryPercent: null, rangeKm: null, isCharging: null, cableConnected: null, reportedAt: null })) });
    render(<App />);
    const card = await panel();
    expect(await within(card).findByText("Batterij niet beschikbaar")).toBeTruthy();
    expect(within(card).getAllByText("Niet beschikbaar")).toHaveLength(2);
    expect(within(card).queryByText("0")).toBeNull();
  });

  it("labels stale data with the reason and the time of the last valid value", async () => {
    mockApi({ "/api/vehicle": () => jsonResponse(vehicle({ stale: true, unavailableReason: "vehicle-offline" })) });
    render(<App />);
    const card = await panel();
    expect(await within(card).findByText(/Data tijdelijk niet beschikbaar \(de auto slaapt of heeft geen bereik\) · laatste geldige waarde van/)).toBeTruthy();
  });

  it("offers the connect button when not connected and a reauthorize button when needed", async () => {
    mockApi({ "/api/vehicle": () => jsonResponse({ state: "not_connected", vehicle: null, stale: false, unavailableReason: null, updatedAt: "2026-11-25T10:00:00Z" }) });
    render(<App />);
    let card = await panel();
    expect((await within(card).findByRole("link", { name: "Auto koppelen" })).getAttribute("href")).toBe("/api/smartcar/connect");
    cleanup();

    mockApi({ "/api/vehicle": () => jsonResponse({ state: "reauth_required", vehicle: null, stale: false, unavailableReason: null, updatedAt: "2026-11-25T10:00:00Z" }) });
    render(<App />);
    card = await panel();
    expect((await within(card).findByRole("link", { name: "Opnieuw autoriseren" })).getAttribute("href")).toBe("/api/smartcar/connect");
    expect(within(card).getByText(/Opnieuw autoriseren nodig/)).toBeTruthy();
    cleanup();

    mockApi({ "/api/vehicle": () => jsonResponse({ state: "access_denied", vehicle: null, stale: false, unavailableReason: null, updatedAt: "2026-11-25T10:00:00Z" }) });
    render(<App />);
    card = await panel();
    expect(await within(card).findByText(/Smartcar krijgt geen gegevens van Mercedes. Opnieuw koppelen helpt niet/)).toBeTruthy();
    expect(within(card).queryByRole("link", { name: "Opnieuw autoriseren" })).toBeNull();
    expect(within(card).getByRole("link", { name: "Opnieuw koppelen" }).getAttribute("href")).toBe("/api/smartcar/connect");
  });

  it("shows the result of the Connect flow once and removes it from the address bar", async () => {
    window.history.replaceState(null, "", "/?auto=gekoppeld");
    mockApi({ "/api/vehicle": () => jsonResponse(vehicle()) });
    render(<App />);
    const card = await panel();
    expect(await within(card).findByText(/Je auto is gekoppeld/)).toBeTruthy();
    expect(window.location.search).toBe("");
  });

  it("stays hidden until Smartcar is configured on the server", async () => {
    mockApi({ "/api/vehicle": () => jsonResponse(notConfigured, 503) });
    render(<App />);
    await screen.findByRole("heading", { name: "Agenda" });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Auto" })).toBeNull());
  });
});

describe("Agenda configuration errors", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the safe explanation instead of a generic failure", async () => {
    const message = "De agendaconfiguratie bevat gekrulde aanhalingstekens (“ ”). Gebruik gewone rechte aanhalingstekens (\").";
    mockApi({ "/api/calendar": () => jsonResponse({ error: message, code: "invalid_config" }, 500) });
    render(<App />);
    const panel = (await screen.findByRole("heading", { name: "Agenda" })).closest("section") as HTMLElement;
    expect((await within(panel).findAllByText(`Laden mislukt: ${message}`)).length).toBeGreaterThan(0);
    expect(within(panel).queryByText(/tijdelijk niet beschikbaar/)).toBeNull();
  });
});

describe("Boeken", () => {
  const today = "2026-12-04";
  const readingBook: Book = {
    id: "00000000-0000-4000-8000-000000000001", title: "Recursion", author: "Blake Crouch", status: "bezig", score: null,
    startDate: "2026-11-20", endDate: null, tags: [], language: null, notes: null, recommendedBy: null, coverUrl: null, isbn: null, addedAt: null,
    year: null, genre: null, rating: null, workKey: null, enrichedAt: null,
  };
  type Call = { path: string; method: string; body: Record<string, unknown> | null };

  function stubBooks(handlers: Record<string, (body: Record<string, unknown>) => Response>, initial: Book[] = [readingBook]) {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
      calls.push({ path: url.pathname, method: init?.method ?? "GET", body });
      if (url.pathname === "/api/auth/session") return jsonResponse({ user: { id: "1" } });
      if (url.pathname === "/api/auth/csrf") return jsonResponse({ csrfToken: "csrf" });
      if (handlers[url.pathname]) return handlers[url.pathname](body ?? {});
      if (url.pathname === "/api/books") return jsonResponse({ books: initial, today, stale: false, updatedAt: "2026-12-04T09:00:00.000Z" });
      return jsonResponse({ error: "x" }, 503);
    }));
    return calls;
  }

  // The reading list shows one tab at a time: open the tab and return its panel.
  const section = async (name: string) => {
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(`^${name}`) }));
    return screen.getByRole("tabpanel");
  };

  beforeEach(() => {
    window.history.replaceState(null, "", "/boeken");
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Scenario: Boek uitlezen — status gelezen, einddatum vandaag en score 8,5", async () => {
    const calls = stubBooks({
      "/api/books/finish": (body) => jsonResponse({ books: [{ ...readingBook, status: "gelezen", score: body.score, endDate: today }], today, stale: false, updatedAt: "" }),
    });
    render(<App />);
    const reading = await section("Bezig");
    expect(screen.getByRole("link", { name: "Boeken" }).getAttribute("aria-current")).toBe("page");
    expect(within(reading).getByText("14 dagen bezig")).toBeTruthy();
    fireEvent.click(within(reading).getByRole("button", { name: "Uitgelezen" }));

    const score = within(reading).getByLabelText(/Score voor "Recursion"/);
    fireEvent.change(score, { target: { value: "7,25" } });
    fireEvent.click(within(reading).getByRole("button", { name: "Uitgelezen" }));
    expect(within(reading).getByRole("alert").textContent).toBe("Score tussen 0 en 10, één decimaal");

    fireEvent.change(score, { target: { value: "8,5" } });
    fireEvent.click(within(reading).getByRole("button", { name: "Uitgelezen" }));
    const read = await section("Gelezen");
    await waitFor(() => expect(within(read).getByText("Recursion")).toBeTruthy());
    expect(within(read).getByLabelText("Score 8,5")).toBeTruthy();
    expect(within(read).getByText("4 dec 2026")).toBeTruthy();
    expect(calls.find((call) => call.path === "/api/books/finish")?.body).toEqual({ id: readingBook.id, score: 8.5, csrfToken: "csrf" });
    await waitFor(() => expect(within(read).queryByText("niet opgeslagen")).toBeNull());
  });

  it("BR-BOEK-06: een mislukte wijziging blijft zichtbaar als niet opgeslagen, ook na herladen, tot opnieuw proberen lukt", async () => {
    let fail = true;
    stubBooks({
      "/api/books/start": () => (fail
        ? jsonResponse({ error: "Live gegevens zijn tijdelijk niet beschikbaar." }, 502)
        : jsonResponse({ books: [{ ...readingBook, status: "bezig" }], today, stale: false, updatedAt: "" })),
    }, [{ ...readingBook, status: "wil-lezen", startDate: null }]);
    const { unmount } = render(<App />);
    const wanted = await section("Wil lezen");
    fireEvent.click(within(wanted).getByRole("button", { name: "Begonnen" }));

    const alert = (await screen.findByText(/Niet opgeslagen:/)).closest('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain("Begonnen: Recursion");
    const reading = await section("Bezig");
    expect(within(reading).getByText("Recursion")).toBeTruthy();
    expect(within(reading).getByText("niet opgeslagen")).toBeTruthy();

    unmount();
    render(<App />);
    expect(await screen.findByText(/Niet opgeslagen:/)).toBeTruthy();
    expect(within(await section("Bezig")).getByText("niet opgeslagen")).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Opnieuw proberen" }));
    await waitFor(() => expect(screen.queryByText(/Niet opgeslagen:/)).toBeNull());
    expect(within(await section("Bezig")).queryByText("niet opgeslagen")).toBeNull();
    expect(window.localStorage.getItem("northstar.books-pending")).toBeNull();
  });

  it("BR-BOEK-07: verwijderen vraagt om bevestiging", async () => {
    const calls = stubBooks({ "/api/books/delete": () => jsonResponse({ books: [], today, stale: false, updatedAt: "" }) });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    const reading = await section("Bezig");
    fireEvent.click(within(reading).getByRole("button", { name: "Recursion bewerken" }));
    fireEvent.click(within(reading).getByRole("button", { name: "Verwijderen" }));
    expect(confirm).toHaveBeenCalledWith('"Recursion" verwijderen uit je leeslijst?');
    expect(calls.some((call) => call.path === "/api/books/delete")).toBe(false);
    fireEvent.click(within(reading).getByRole("button", { name: "Verwijderen" }));
    await waitFor(() => expect(calls.some((call) => call.path === "/api/books/delete")).toBe(true));
    await waitFor(() => expect(screen.queryByText("Recursion")).toBeNull());
  });

  it("Scenario: Boek toevoegen via zoeken — komt in Wil lezen met titel, auteur en cover", async () => {
    const result = { title: "Project Hail Mary", author: "Andy Weir", year: 2021, isbn: "9780593135204", coverUrl: "https://covers.openlibrary.org/b/id/10380640-M.jpg" };
    const calls = stubBooks({
      "/api/books/search": () => jsonResponse({ results: [result] }),
      "/api/books/add": (body) => jsonResponse({ books: [readingBook, { ...readingBook, ...(body.book as object), startDate: null, addedAt: today }], today, stale: false, updatedAt: "" }),
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Zoeken op titel of auteur"), { target: { value: "Project Hail Mary" } });
    fireEvent.click(screen.getByRole("button", { name: "Zoeken" }));
    fireEvent.click(await screen.findByRole("button", { name: "Project Hail Mary toevoegen" }));

    const wanted = await section("Wil lezen");
    await waitFor(() => expect(within(wanted).getByText("Project Hail Mary")).toBeTruthy());
    expect(within(wanted).getByText("Andy Weir")).toBeTruthy();
    expect(wanted.querySelector("img")?.getAttribute("src")).toBe(result.coverUrl);
    const add = calls.find((call) => call.path === "/api/books/add");
    expect(add?.body).toMatchObject({ book: { title: "Project Hail Mary", author: "Andy Weir", coverUrl: result.coverUrl, isbn: result.isbn, status: "wil-lezen" }, confirmDuplicate: false });
    expect(String((add?.body?.book as { id: string }).id)).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls.find((call) => call.path === "/api/books/search")).toBeTruthy();
  });

  it("vergelijkt je score met Open Library, linkt naar Goodreads en toont genre en jaar", async () => {
    const read: Book = {
      ...readingBook, id: "00000000-0000-4000-8000-000000000002", title: "Dark Matter", status: "gelezen", score: 8.5, endDate: "2026-10-01",
      genre: "Sciencefiction", year: 2016, isbn: "9781101904220", rating: { average: 3.9, count: 412 }, workKey: "/works/OL17355982W",
      coverUrl: "https://covers.openlibrary.org/b/id/8231994-M.jpg", enrichedAt: today,
    };
    stubBooks({}, [read]);
    render(<App />);
    const list = await section("Gelezen");
    expect(within(list).getByText("Sciencefiction")).toBeTruthy();
    expect(within(list).getByText("2016")).toBeTruthy();
    expect(within(list).getByLabelText("Score 8,5")).toBeTruthy();
    expect(within(list).getByText(/OL 7,8/).textContent).toContain("+0,7");
    expect(list.querySelector("img")?.getAttribute("src")).toBe(read.coverUrl);

    fireEvent.click(within(list).getByRole("button", { name: /Dark Matter/ }));
    const comparison = within(list).getByRole("group", { name: "Jouw score en de algemene score" });
    expect(comparison.textContent).toContain("412 beoordelingen op Open Library (3,9 van 5 sterren). Jij scoort 0,7 hoger.");
    expect(within(list).getByRole("link", { name: /Goodreads/ }).getAttribute("href")).toBe("https://www.goodreads.com/search?q=9781101904220");
    expect(within(list).getByRole("link", { name: /Open Library/ }).getAttribute("href")).toBe("https://openlibrary.org/works/OL17355982W");

    const stats = (await screen.findByRole("heading", { name: "Statistieken" })).closest("section") as HTMLElement;
    expect(within(stats).getByText("Jij tegenover Open Library").parentElement?.textContent).toContain("+0,7");
  });

  it("toont lange lijsten per 10, met zoeken op titel of auteur", async () => {
    const many: Book[] = Array.from({ length: 23 }, (_, index) => ({
      ...readingBook, id: `00000000-0000-4000-8000-${String(100 + index).padStart(12, "0")}`, title: `Boek ${index + 1}`, author: index === 22 ? "Lize Spit" : "Iemand", status: "gelezen", score: 5, startDate: null,
    }));
    stubBooks({}, many);
    render(<App />);
    const list = await section("Gelezen");
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    fireEvent.click(within(list).getByRole("button", { name: "Toon meer (13)" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(20);
    fireEvent.change(screen.getByPlaceholderText("Zoek op titel of auteur"), { target: { value: "spit" } });
    expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Gelezen/ }).textContent).toContain("1/23");
  });

  it("toont de widget Nu aan het lezen op de startpagina en verbergt ze zonder koppeling", async () => {
    window.history.replaceState(null, "", "/");
    stubBooks({});
    const { unmount } = render(<App />);
    const widget = (await screen.findByRole("heading", { name: "Nu aan het lezen" })).closest("section") as HTMLElement;
    expect(await within(widget).findByText("Recursion")).toBeTruthy();
    expect(within(widget).getByText("Al 14 dagen bezig")).toBeTruthy();
    expect(within(widget).getByRole("link", { name: /Volledige leeslijst/ }).getAttribute("href")).toBe("/boeken");
    unmount();

    stubBooks({ "/api/books": () => jsonResponse(notConfigured, 503) });
    render(<App />);
    await screen.findByRole("heading", { name: "Agenda" });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Nu aan het lezen" })).toBeNull());
  });
});

describe("Bakken", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/bakken");
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("toont de tab, plant terug vanaf het doelmoment en bewaart afgevinkte stappen na herladen", async () => {
    mockApi();
    const { unmount } = render(<App />);

    expect(await screen.findByRole("heading", { name: "Bakken", level: 1 })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Bakken" }).getAttribute("aria-current")).toBe("page");
    // Calculator met de standaardwaarden uit het scenario: 1000 g bloem, 75%, 2%, 20% starter.
    const calculator = screen.getByRole("heading", { name: "Calculator" }).closest("section") as HTMLElement;
    expect(within(calculator).getByText("900 g")).toBeTruthy();
    expect(within(calculator).getByText("650 g")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    const steps = await screen.findAllByRole("checkbox", { name: /afvinken/ });
    expect(steps).toHaveLength(8);
    expect(screen.getByText("Bulkrijs")).toBeTruthy();
    expect(screen.getByText("6 u 30")).toBeTruthy();

    fireEvent.click(steps[0]);
    expect((screen.getAllByRole("checkbox", { name: /afvinken/ })[0] as HTMLInputElement).checked).toBe(true);
    expect(window.localStorage.getItem("northstar.bake-plan")).toContain("\"doneAt\":");

    unmount();
    render(<App />);
    const restored = await screen.findAllByRole("checkbox", { name: /afvinken/ });
    expect((restored[0] as HTMLInputElement).checked).toBe(true);
    expect((restored[1] as HTMLInputElement).checked).toBe(false);
  });

  it("weigert een doelmoment dat te vroeg is en stelt het vroegst mogelijke moment voor", async () => {
    mockApi();
    render(<App />);
    const input = await screen.findByLabelText(/Brood klaar op/);
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const pad = (value: number) => String(value).padStart(2, "0");
    fireEvent.change(input, { target: { value: `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:${pad(soon.getMinutes())}` } });
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect((await screen.findByRole("alert")).textContent).toContain("niet haalbaar");
    fireEvent.click(screen.getByRole("button", { name: /^Plan voor / }));
    expect(await screen.findAllByRole("checkbox", { name: /afvinken/ })).toHaveLength(8);
  });
});

describe("FPL", () => {
  const summary = {
    team: { name: "Moatje FC", totalPoints: 812, overallRank: 120000, rankChange: "up" },
    gameweek: {
      current: { id: 13, name: "Gameweek 13", points: 64, live: false, finished: true },
      next: { id: 14, name: "Gameweek 14", deadline: "2026-12-05T11:30:00Z" },
    },
    mainLeague: { id: 901, name: "PL moatjes", rank: 2, lastRank: 4, rankChange: "up" },
    injuredStarters: [{ id: 3, name: "Saka", status: "d", statusLabel: "Twijfelachtig", chance: 75, news: null }],
    warnings: [],
    stale: false,
    updatedAt: "2026-12-04T09:00:00.000Z",
  };
  const fixtureChe = { event: 14, kickoff: null, home: true, opponent: "CHE", difficulty: 4 };
  const details = {
    ...summary,
    lineup: {
      gameweek: 13,
      label: "opstelling GW 13",
      activeChip: null,
      players: [
        { id: 5, name: "Haaland", position: "FWD", team: "MCI", bench: false, isCaptain: true, isViceCaptain: false, status: "a", statusLabel: "Beschikbaar", chance: null, news: null, price: 14.5, form: 7.2, totalPoints: 98, gameweekPoints: 13, nextFixtures: [fixtureChe] },
        { id: 3, name: "Saka", position: "MID", team: "ARS", bench: false, isCaptain: false, isViceCaptain: true, status: "d", statusLabel: "Twijfelachtig", chance: 75, news: "Knie", price: 10, form: 5, totalPoints: 60, gameweekPoints: 2, nextFixtures: [] },
        { id: 9, name: "Bankzitter", position: "DEF", team: "BUR", bench: true, isCaptain: false, isViceCaptain: false, status: "a", statusLabel: "Beschikbaar", chance: null, news: null, price: 4, form: 0, totalPoints: null, gameweekPoints: null, nextFixtures: [] },
      ],
    },
    captains: [{ id: 5, name: "Haaland", score: 9.1, form: 7, chance: 100, reason: "Goede vorm, thuis tegen zwakke tegenstander SHU" }],
    captainGameweek: 14,
    injuries: [{ id: 3, name: "Saka", team: "ARS", bench: false, status: "d", statusLabel: "Twijfelachtig", chance: 75, news: "Knie" }],
    league: { id: 901, name: "PL moatjes", rank: 2, available: true, standings: [
      { rank: 1, lastRank: 1, entryName: "Kopman", playerName: "Jan", total: 830, eventTotal: 50, isMe: false },
      { rank: 2, lastRank: 4, entryName: "Moatje FC", playerName: "Alexander", total: 812, eventTotal: 64, isMe: true },
    ] },
    transfers: {
      gameweek: 14,
      gameweeks: [14],
      bank: 0.5,
      items: [
        {
          kind: "team",
          out: { id: 3, name: "Saka", team: "ARS", position: "MID", price: 10, form: 5, outlook: 2.5, fixtures: [], status: "d", statusLabel: "Twijfelachtig", chance: 25, news: null },
          in: { id: 20, name: "Bowen", team: "WHU", position: "MID", price: 7.5, form: 6.2, outlook: 7.4, fixtures: [fixtureChe], status: "a", statusLabel: "Beschikbaar", chance: null, news: null },
          gain: 4.9,
          reason: "Saka: twijfelachtig (25% kans om te spelen) · je houdt £3,0m over",
        },
        {
          kind: "algemeen",
          out: null,
          in: { id: 21, name: "Isak", team: "NEW", position: "FWD", price: 9, form: 8, outlook: 9.6, fixtures: [], status: "a", statusLabel: "Beschikbaar", chance: null, news: null },
          gain: null,
          reason: "Vooruitzicht 9,60 · 50.000× ingekocht deze speelronde",
        },
      ],
    },
    fixtures: { gameweeks: [14], teams: [{ id: 1, name: "Arsenal", shortName: "ARS", cells: [[fixtureChe]] }] },
  };

  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T09:15:00Z")); // vrijdag 10:15 Belgische tijd
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const widget = async () => (await screen.findByRole("heading", { name: "FPL" })).closest("section") as HTMLElement;

  it("toont op het dashboard de countdown, punten, rang, mini-league en blessures, en linkt naar de FPL-tab", async () => {
    window.history.replaceState(null, "", "/");
    mockApi({ "/api/fpl": () => jsonResponse(summary) });
    render(<App />);
    const panel = await widget();
    expect(await within(panel).findByText("1 dag 2 u 15 min")).toBeTruthy();
    expect(within(panel).getByText(/Deadline GW 14 · za 5 dec/)).toBeTruthy();
    expect(within(panel).getByText("64 pt")).toBeTruthy();
    expect(within(panel).getByText("812 pt")).toBeTruthy();
    expect(within(panel).getByText("PL moatjes")).toBeTruthy();
    expect(within(panel).getByText(/Saka \(twijfelachtig, 75%\)/)).toBeTruthy();
    // The link's name is its visible content (no separate label), so speech matches the screen.
    expect(within(panel).getByRole("link", { name: /Deadline GW 14/ }).getAttribute("href")).toBe("/fpl");
  });

  it("toont 'Deadline voorbij' en 'Geen speelronde gepland'", async () => {
    window.history.replaceState(null, "", "/");
    vi.setSystemTime(new Date("2026-12-05T11:31:00Z"));
    mockApi({ "/api/fpl": () => jsonResponse(summary) });
    const { unmount } = render(<App />);
    expect(await within(await widget()).findByText("Deadline voorbij")).toBeTruthy();
    unmount();

    mockApi({ "/api/fpl": () => jsonResponse({ ...summary, gameweek: { current: summary.gameweek.current, next: null } }) });
    render(<App />);
    expect(await within(await widget()).findByText("Geen speelronde gepland")).toBeTruthy();
  });

  it("Scenario: FPL-API niet bereikbaar — met cache 'bijgewerkt om', zonder cache een melding zonder de rest te blokkeren", async () => {
    window.history.replaceState(null, "", "/");
    mockApi({ "/api/fpl": () => jsonResponse({ ...summary, stale: true, updatedAt: "2026-12-04T08:05:00.000Z" }) });
    const { unmount } = render(<App />);
    expect(await within(await widget()).findByText("Verouderd · bijgewerkt om 09:05")).toBeTruthy();
    unmount();

    mockApi(); // /api/fpl antwoordt met 503
    render(<App />);
    expect(await within(await widget()).findByText("Laden mislukt")).toBeTruthy();
    expect(within(await widget()).getByRole("button", { name: /Opnieuw proberen/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeTruthy();
  });

  it("toont de FPL-tab met teamtabel, kapiteinssuggestie, hoofd-mini-league, transfersuggesties en fixtures", async () => {
    window.history.replaceState(null, "", "/fpl");
    mockApi({ "/api/fpl/details": () => jsonResponse(details) });
    render(<App />);
    const team = (await screen.findByRole("heading", { name: "Mijn team" })).closest("section") as HTMLElement;
    expect(within(team).getByText("opstelling GW 13")).toBeTruthy();
    expect(within(team).getByTitle("Kapitein")).toBeTruthy();
    expect(within(team).getByText("Bank")).toBeTruthy();
    for (const name of ["Speler", "Vorm", "Prijs", "GW 13", "Totaal", "GW 14"]) expect(within(team).getByRole("columnheader", { name })).toBeTruthy();
    const haaland = within(team).getByRole("rowheader", { name: /Haaland/ }).closest("tr") as HTMLElement;
    expect(within(haaland).getAllByText(/£14,5m/).length).toBeGreaterThan(0);
    expect(within(haaland).getByText("7,2")).toBeTruthy();
    expect(within(haaland).getByRole("img", { name: "Thuis tegen CHE, moeilijkheid 4" }).className).toContain("fdr-4");
    const saka = within(team).getByRole("rowheader", { name: /Saka/ });
    expect(within(saka).getByText(/twijfelachtig 75%/)).toBeTruthy();
    expect(within(saka).getByText("Knie")).toBeTruthy();
    expect(within(saka.closest("tr") as HTMLElement).getByRole("img", { name: "Geen wedstrijd" })).toBeTruthy();

    const captains = (await screen.findByRole("heading", { name: "Kapiteinsuggestie" })).closest("section") as HTMLElement;
    expect(within(captains).getByText("Goede vorm, thuis tegen zwakke tegenstander SHU")).toBeTruthy();
    expect(within(captains).getByText("GW 14")).toBeTruthy();

    const league = (await screen.findByRole("heading", { name: "PL moatjes" })).closest("section") as HTMLElement;
    expect(within(league).getByText("Moatje FC").closest("tr")?.className).toBe("is-me");
    expect(screen.queryByRole("heading", { name: "Werk" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Blessures en twijfels" })).toBeNull();

    const transfers = (await screen.findByRole("heading", { name: "Transfersuggesties" })).closest("section") as HTMLElement;
    expect(within(transfers).getByText("Voor GW 14")).toBeTruthy();
    const own = within(transfers).getByRole("region", { name: /Voor jouw team/ });
    expect(within(own).getByText("Bowen")).toBeTruthy();
    expect(within(own).getByText("Saka")).toBeTruthy();
    expect(within(own).getByText(/je houdt £3,0m over/)).toBeTruthy();
    const general = within(transfers).getByRole("region", { name: /Algemeen in vorm/ });
    expect(within(general).getByText("Isak")).toBeTruthy();
    expect(within(transfers).getByText(/£0,5m in de bank/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "FPL" }).getAttribute("aria-current")).toBe("page");

    const grid = (await screen.findByRole("heading", { name: "Fixtures" })).closest("section") as HTMLElement;
    expect(within(grid).getByRole("columnheader", { name: "GW 14" })).toBeTruthy();
  });
});

describe("Appearance", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("switches between light and dark palettes and remembers the choice", async () => {
    mockApi();
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /Weergave/ }));
    const light = await screen.findByRole("radio", { name: /Licht/ });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("gloed"));
    fireEvent.click(light);
    expect(document.documentElement.dataset.theme).toBe("zand");
    expect(document.documentElement.dataset.mode).toBe("light");
    fireEvent.click(screen.getByRole("radio", { name: /Porselein/ }));
    expect(document.documentElement.dataset.theme).toBe("porselein");
    fireEvent.click(screen.getByRole("radio", { name: /Donker/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Orchidee/ }));
    expect(document.documentElement.dataset.theme).toBe("orchidee");
    expect(JSON.parse(window.localStorage.getItem("northstar.theme") ?? "{}")).toEqual({ mode: "dark", dark: "orchidee", light: "porselein" });
  });

  it("keeps the appearance options collapsed until opened and remembers that", async () => {
    mockApi();
    render(<App />);

    const toggle = await screen.findByRole("button", { name: /Weergave/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("radio", { name: /Licht/ })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("radio", { name: /Licht/ })).toBeTruthy();
    expect(window.localStorage.getItem("northstar.weergave-open")).toBe("1");
    cleanup();

    render(<App />);
    expect((await screen.findByRole("button", { name: /Weergave/ })).getAttribute("aria-expanded")).toBe("true");
  });

  it("lists every section in the navigation, grouped", async () => {
    mockApi();
    render(<App />);

    const nav = await screen.findByRole("navigation", { name: "Hoofdnavigatie" });
    for (const label of ["Overzicht", "Nieuwsbrief", "Agenda", "Taken", "Nieuws", "Sport", "FPL", "Economie", "Weer", "Gezondheid", "Boeken", "Bakken"]) {
      expect(within(nav).getByRole("link", { name: label })).toBeTruthy();
    }
    expect(within(nav).getByRole("link", { name: "Overzicht" }).getAttribute("aria-current")).toBe("page");
  });

  it("puts Overzicht, Taken, Recepten, Fitness and Sport in the phone tab bar, with Sport active on a league page", async () => {
    window.history.replaceState(null, "", "/sport/pro-league");
    mockApi();
    render(<App />);

    const tabs = await screen.findByRole("navigation", { name: "Snelkoppelingen" });
    expect(within(tabs).getAllByRole("link").map((link) => link.textContent)).toEqual(["Overzicht", "Taken", "Recepten", "Fitness", "Sport"]);
    expect(within(tabs).getByRole("button", { name: "Meer" })).toBeTruthy();
    expect(within(tabs).getByRole("link", { name: "Sport" }).getAttribute("aria-current")).toBe("page");
  });

  it("gives the second user one Recepten · Week · Boodschappen choice on the phone and a title per sub-screen", async () => {
    window.history.replaceState(null, "", "/recepten/boodschappen");
    mockApi({ "/api/auth/session": () => jsonResponse({ user: { id: "2", rol: "recepten" } }) });
    render(<App />);

    expect(await screen.findByRole("heading", { level: 1, name: "Boodschappen" })).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "Snelkoppelingen" });
    expect(within(tabs).getByRole("link", { name: "Boodschappen" }).getAttribute("aria-current")).toBe("page");
    // The page bar repeats the tab bar, so it is marked to be hidden on phones.
    expect(screen.getByRole("navigation", { name: "Recepten, week en boodschappen" }).classList.contains("is-in-tabbar")).toBe(true);
  });
});
