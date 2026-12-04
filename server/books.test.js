import { describe, expect, it } from "vitest";
import {
  SCORE_ERROR,
  SEED_BOOKS,
  applyOperation,
  booksConfigFromEnv,
  createBookLookup,
  createBookSearch,
  createBooksService,
  findDuplicate,
  genreFromSubjects,
  mapLookup,
  mapSearchResults,
  parseScore,
  serializeBooks,
  validateBook,
} from "./books.js";

const TODAY = "2026-12-04";
const NOW = Date.parse("2026-12-04T10:00:00Z");
let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const book = (overrides = {}) => validateBook({ id: uuid(), title: "Dark Matter", author: "Blake Crouch", ...overrides });

// In-memory stand-in for the GitHub Contents API of one file, with sha checks like GitHub.
function fakeGithub(initialBooks = null) {
  const state = { content: initialBooks ? serializeBooks(initialBooks) : null, version: initialBooks ? 1 : 0, puts: [], beforePut: null };
  const github = async (method, body) => {
    if (method === "GET") {
      if (state.content === null) return { status: 404, json: { message: "Not Found" } };
      return { status: 200, json: { content: Buffer.from(state.content).toString("base64"), sha: `sha-${state.version}` } };
    }
    if (state.beforePut) {
      const hook = state.beforePut;
      state.beforePut = null;
      hook(state);
    }
    state.puts.push(body);
    if (state.content === null && body.sha) return { status: 404, json: {} };
    if (state.content !== null && !body.sha) return { status: 422, json: {} };
    if (state.content !== null && body.sha !== `sha-${state.version}`) return { status: 409, json: {} };
    state.content = Buffer.from(body.content, "base64").toString("utf8");
    state.version += 1;
    return { status: state.version === 1 ? 201 : 200, json: {} };
  };
  const books = () => JSON.parse(state.content).books;
  return { github, state, books };
}

describe("booksConfigFromEnv", () => {
  it("leest token, repo en pad, en weigert ongeldige waarden", () => {
    expect(booksConfigFromEnv({})).toBeNull();
    expect(booksConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/northstar-data" })).toEqual({ token: "t", repo: "me/northstar-data", path: "books.json" });
    expect(() => booksConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "geen-repo" })).toThrow(expect.objectContaining({ code: "invalid_config" }));
    expect(() => booksConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data", GITHUB_DATA_BOOKS_PATH: "../x.json" })).toThrow();
  });
});

describe("Scenario: Ongeldige score", () => {
  it("weigert 11 en 7,25 met \"Score tussen 0 en 10, één decimaal\"", () => {
    expect(SCORE_ERROR).toBe("Score tussen 0 en 10, één decimaal");
    for (const score of [11, 7.25, -1, Number.NaN, "8"]) {
      expect(() => parseScore(score)).toThrow(SCORE_ERROR);
    }
    expect(parseScore(8.5)).toBe(8.5);
    expect(parseScore(0)).toBe(0);
    expect(parseScore(10)).toBe(10);
    expect(parseScore(0.1 + 0.2)).toBe(0.3);
  });
});

describe("validateBook", () => {
  it("vereist titel en auteur en zet de standaardstatus op wil lezen", () => {
    expect(book()).toMatchObject({ status: "wil-lezen", score: null, tags: [] });
    expect(() => book({ title: "  " })).toThrow("Titel is verplicht.");
    expect(() => book({ author: undefined })).toThrow("Auteur is verplicht.");
  });

  it("BR-BOEK-01: een score kan alleen bij gelezen of gestopt", () => {
    expect(() => book({ status: "bezig", score: 8 })).toThrow("Een score kan alleen bij gelezen of gestopt.");
    expect(() => book({ status: "wil-lezen", score: 8 })).toThrow();
    expect(book({ status: "gestopt", score: 4 }).score).toBe(4);
  });

  it("BR-BOEK-03: de einddatum mag niet voor de startdatum liggen", () => {
    expect(() => book({ startDate: "2026-05-10", endDate: "2026-05-09" })).toThrow("De einddatum mag niet voor de startdatum liggen.");
    expect(book({ startDate: "2026-05-10", endDate: "2026-05-10" }).endDate).toBe("2026-05-10");
    expect(() => book({ startDate: "2026-02-30" })).toThrow("Startdatum is geen geldige datum.");
  });

  it("aanvaardt alleen covers van Open Library en normaliseert tags", () => {
    expect(() => book({ coverUrl: "https://evil.example/x.jpg" })).toThrow("De cover moet van Open Library komen.");
    expect(book({ coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg", tags: ["Sci-Fi", "sci-fi", " Thriller "] })).toMatchObject({ tags: ["sci-fi", "thriller"] });
  });
});

describe("bewerkingen", () => {
  it("BR-BOEK-04: duplicaat bij zelfde titel en auteur, hoofdletters en spaties genegeerd", () => {
    const existing = [book({ title: "Project Hail Mary", author: "Andy Weir" })];
    const copy = { id: uuid(), title: "project  hailmary", author: "ANDY WEIR" };
    expect(findDuplicate(existing, validateBook(copy))).toBe(existing[0]);
    expect(() => applyOperation(existing, { type: "add", book: copy }, TODAY)).toThrow(expect.objectContaining({ status: 409, code: "duplicate" }));
    const { books } = applyOperation(existing, { type: "add", book: copy, confirmDuplicate: true }, TODAY);
    expect(books).toHaveLength(2);
  });

  it("voegt een boek met hetzelfde id geen tweede keer toe (veilig opnieuw proberen)", () => {
    const added = { id: uuid(), title: "Nexus", author: "Yuval Noah Harari" };
    const first = applyOperation([], { type: "add", book: added }, TODAY);
    expect(first.books[0]).toMatchObject({ title: "Nexus", status: "wil-lezen", addedAt: TODAY });
    expect(applyOperation(first.books, { type: "add", book: added }, TODAY)).toEqual({ books: first.books, message: null });
  });

  it("Scenario: Boek uitlezen — status gelezen, einddatum vandaag en score 8,5 (BR-BOEK-02)", () => {
    const reading = book({ status: "bezig", startDate: "2026-11-20" });
    const { books, message } = applyOperation([reading], { type: "finish", id: reading.id, score: 8.5 }, TODAY);
    expect(books[0]).toMatchObject({ status: "gelezen", endDate: TODAY, score: 8.5, startDate: "2026-11-20" });
    expect(message).toBe("Uitgelezen via Northstar: Dark Matter");
    // Een al ingevulde einddatum blijft staan.
    const withEnd = book({ status: "bezig", endDate: "2026-12-01" });
    expect(applyOperation([withEnd], { type: "finish", id: withEnd.id, score: 7 }, TODAY).books[0].endDate).toBe("2026-12-01");
    expect(() => applyOperation([reading], { type: "finish", id: reading.id, score: 7.25 }, TODAY)).toThrow(SCORE_ERROR);
  });

  it("Begonnen zet status bezig en startdatum vandaag; een gelezen boek wordt niet opnieuw gestart", () => {
    const wanted = book();
    expect(applyOperation([wanted], { type: "start", id: wanted.id }, TODAY).books[0]).toMatchObject({ status: "bezig", startDate: TODAY });
    const read = book({ status: "gelezen", score: 8 });
    expect(() => applyOperation([read], { type: "start", id: read.id }, TODAY)).toThrow(/al gelezen/);
  });

  it("wijzigt alleen bewerkbare velden en verwijdert idempotent", () => {
    const entry = book();
    const { books } = applyOperation([entry], { type: "update", id: entry.id, changes: { notes: "Aanrader", id: "hack", addedAt: "1999-01-01" } }, TODAY);
    expect(books[0]).toMatchObject({ id: entry.id, notes: "Aanrader", addedAt: null });
    expect(applyOperation(books, { type: "delete", id: entry.id }, TODAY).books).toEqual([]);
    expect(applyOperation([], { type: "delete", id: entry.id }, TODAY).message).toBeNull();
    expect(() => applyOperation([], { type: "update", id: entry.id, changes: {} }, TODAY)).toThrow(expect.objectContaining({ status: 404 }));
  });
});

describe("createBooksService", () => {
  it("laadt de startdata in als books.json nog niet bestaat", async () => {
    const { github, state, books } = fakeGithub();
    const service = createBooksService({ github, now: () => NOW, uuid });
    const data = await service.get();
    expect(data.books).toHaveLength(16);
    expect(books()).toHaveLength(SEED_BOOKS.length);
    expect(data.books.every((entry) => entry.status === "gelezen")).toBe(true);
    expect(data.books.find((entry) => entry.title === "Project Hail Mary")).toMatchObject({ author: "Andy Weir", score: 9 });
    expect(data.books.find((entry) => entry.title === "The Circle")).toMatchObject({ score: null });
    expect(state.puts[0]).toMatchObject({ message: "Leeslijst aangemaakt met startdata via Northstar" });
    expect(state.puts[0].sha).toBeUndefined();
  });

  it("Scenario: Gelijktijdige wijziging — beide wijzigingen staan in books.json (BR-BOEK-05)", async () => {
    const ipadBook = book({ title: "1984", author: "George Orwell", status: "bezig" });
    const desktopBook = book({ title: "Recursion", author: "Blake Crouch", status: "bezig" });
    const { github, state, books } = fakeGithub([ipadBook, desktopBook]);
    const service = createBooksService({ github, now: () => NOW, uuid });
    await service.get();

    // Net voor de desktop schrijft, slaat de iPad een andere wijziging op.
    state.beforePut = (current) => {
      const list = JSON.parse(current.content).books;
      list[0].notes = "Gewijzigd op de iPad";
      current.content = serializeBooks(list);
      current.version += 1;
    };
    const result = await service.apply({ type: "finish", id: desktopBook.id, score: 7.5 });

    expect(state.puts).toHaveLength(2); // eerste poging 409, tweede met de nieuwe sha
    expect(state.puts[0].sha).not.toBe(state.puts[1].sha);
    expect(books().find((entry) => entry.id === ipadBook.id).notes).toBe("Gewijzigd op de iPad");
    expect(books().find((entry) => entry.id === desktopBook.id)).toMatchObject({ status: "gelezen", score: 7.5 });
    expect(result.books).toEqual(books());
  });

  it("geeft na drie conflicten een duidelijke 409 en schrijft niets kapot", async () => {
    const entry = book();
    const { state } = fakeGithub([entry]);
    const github = async (method, body) => (method === "GET"
      ? { status: 200, json: { content: Buffer.from(state.content).toString("base64"), sha: "sha-x" } }
      : (state.puts.push(body), { status: 409, json: {} }));
    const service = createBooksService({ github, now: () => NOW, uuid });
    await expect(service.apply({ type: "update", id: entry.id, changes: { notes: "x" } })).rejects.toMatchObject({ status: 409 });
    expect(state.puts).toHaveLength(3);
  });

  it("weigert een duplicaat zonder te schrijven en schrijft niet als er niets verandert", async () => {
    const entry = book();
    const { github, state } = fakeGithub([entry]);
    const service = createBooksService({ github, now: () => NOW, uuid });
    await expect(service.apply({ type: "add", book: { id: uuid(), title: "dark matter", author: "Blake  Crouch" } })).rejects.toMatchObject({ code: "duplicate" });
    await service.apply({ type: "delete", id: uuid() });
    expect(state.puts).toHaveLength(0);
  });

  it("overschrijft een onleesbaar books.json nooit", async () => {
    const github = async (method) => (method === "GET"
      ? { status: 200, json: { content: Buffer.from("{kapot").toString("base64"), sha: "s" } }
      : { status: 200, json: {} });
    const service = createBooksService({ github, now: () => NOW, uuid });
    await expect(service.get()).rejects.toMatchObject({ status: 502 });
    await expect(service.apply({ type: "add", book: { id: uuid(), title: "A", author: "B" } })).rejects.toMatchObject({ status: 502 });
  });

  it("toont de laatst gekende lijst als GitHub tijdelijk faalt", async () => {
    const { github } = fakeGithub([book()]);
    let fail = false;
    let time = NOW;
    const service = createBooksService({ github: (...args) => (fail ? Promise.resolve({ status: 503, json: null }) : github(...args)), now: () => time, uuid });
    await service.get();
    fail = true;
    time += 5 * 60 * 1000;
    expect(await service.get()).toMatchObject({ stale: true });
  });
});

describe("Open Library", () => {
  it("Scenario: Boek toevoegen via zoeken — titel, auteur, ISBN en cover uit het eerste resultaat", async () => {
    const urls = [];
    const search = createBookSearch({
      fetchJson: async (url) => {
        urls.push(url);
        return { docs: [{ title: "Project Hail Mary", author_name: ["Andy Weir"], isbn: ["0593135202", "9780593135204"], cover_i: 10380640, first_publish_year: 2021 }, { foo: 1 }] };
      },
    });
    const { results } = await search("  Project   Hail Mary ");
    expect(results).toEqual([{ title: "Project Hail Mary", author: "Andy Weir", year: 2021, isbn: "9780593135204", coverUrl: "https://covers.openlibrary.org/b/id/10380640-M.jpg" }]);
    expect(urls[0]).toMatch(/^https:\/\/openlibrary\.org\/search\.json\?q=Project\+Hail\+Mary&limit=8/);
    await search("project hail mary");
    expect(urls).toHaveLength(1); // gecachet
    // Het resultaat is een geldig boek voor "Wil lezen".
    expect(validateBook({ id: uuid(), ...results[0] })).toMatchObject({ status: "wil-lezen", coverUrl: results[0].coverUrl });
  });

  it("weigert te korte zoekopdrachten en negeert rommel", async () => {
    const search = createBookSearch({ fetchJson: async () => ({}) });
    await expect(search("a")).rejects.toMatchObject({ status: 400 });
    expect(mapSearchResults({ docs: [{ title: "X", cover_i: -1, isbn: ["abc"] }] })).toEqual([{ title: "X", author: "", year: null, isbn: null, coverUrl: null }]);
  });
});

describe("aanvullen via Open Library", () => {
  it("vertaalt onderwerpen naar één genre uit de vaste lijst", () => {
    expect(genreFromSubjects(["Fiction", "Science fiction", "Time travel"])).toBe("Sciencefiction");
    expect(genreFromSubjects(["Fiction, thrillers, suspense", "Murder"])).toBe("Thriller");
    expect(genreFromSubjects(["Habit", "Self-help techniques"])).toBe("Zelfhulp");
    expect(genreFromSubjects(["Nonfiction", "Espionage, British", "Cold War", "History"])).toBe("Geschiedenis");
    expect(genreFromSubjects(["Fiction", "Families"])).toBe("Literaire fictie");
    expect(genreFromSubjects(["Statistics", "World health"])).toBe("Gezondheid");
    expect(genreFromSubjects([])).toBeNull();
  });

  const doc = { key: "/works/OL123W", title: "Recursion", first_publish_year: 2019, cover_i: 42, subject: ["Fiction", "Science fiction"], isbn: ["1524759783", "9781524759780"], ratings_average: 3.987, ratings_count: 120 };

  it("kiest het werk met dezelfde titel en neemt cover, jaar, genre, ISBN en score over", () => {
    expect(mapLookup({ docs: [{ ...doc, title: "Recursion: a study guide", key: "/works/OL9W" }, doc] }, "Recursion")).toEqual({
      coverUrl: "https://covers.openlibrary.org/b/id/42-M.jpg",
      year: 2019,
      genre: "Sciencefiction",
      isbn: "9781524759780",
      rating: { average: 3.99, count: 120 },
      workKey: "/works/OL123W",
    });
    expect(mapLookup({ docs: [{ ...doc, ratings_count: 0 }] }, "Recursion").rating).toBeNull();
    expect(mapLookup({ docs: [] }, "Recursion")).toBeNull();
  });

  it("zoekt op titel en auteur, valt terug op de titel alleen en stuurt 'onbekend' niet mee", async () => {
    const urls = [];
    const lookup = createBookLookup({ fetchJson: async (url) => { urls.push(new URL(url)); return { docs: urls.length === 1 ? [] : [doc] }; } });
    expect(await lookup({ title: "Recursion", author: "Blake Crouch" })).toMatchObject({ year: 2019 });
    expect(urls[0].searchParams.get("author")).toBe("Blake Crouch");
    expect(urls[1].searchParams.get("q")).toBe("Recursion");
    urls.length = 1;
    await lookup({ title: "De goede zoon", author: "onbekend" });
    expect(urls[1].searchParams.get("author")).toBeNull();
  });

  it("vult alleen lege velden aan en laat eigen invoer staan", () => {
    const own = book({ title: "Recursion", genre: "Thriller", year: null, coverUrl: null });
    const found = { coverUrl: "https://covers.openlibrary.org/b/id/42-M.jpg", year: 2019, genre: "Sciencefiction", isbn: null, rating: { average: 4, count: 10 }, workKey: "/works/OL123W" };
    const { books, message } = applyOperation([own], { type: "enrich", updates: { [own.id]: found } }, TODAY);
    expect(books[0]).toMatchObject({ genre: "Thriller", year: 2019, coverUrl: found.coverUrl, rating: found.rating, workKey: "/works/OL123W", enrichedAt: TODAY });
    expect(message).toBe("Aangevuld via Open Library: 1 boek");
    expect(applyOperation(books, { type: "enrich", updates: { [own.id]: found } }, TODAY).message).toBeNull();
  });

  it("vult op de achtergrond aan in één commit; een niet gevonden boek wordt niet opnieuw gezocht", async () => {
    const recursion = book({ title: "Recursion" });
    const unknown = book({ title: "Kijk wat ik heb gedaan", author: "onbekend" });
    const { github, state, books } = fakeGithub([recursion, unknown]);
    let time = NOW;
    const lookups = [];
    const service = createBooksService({ github, now: () => time, uuid, lookup: async (entry) => { lookups.push(entry.title); return entry.title === "Recursion" ? mapLookup({ docs: [doc] }, "Recursion") : null; } });
    const first = await service.get();
    expect(first.enriching).toBe(true);
    await service.idle();
    expect(state.puts).toHaveLength(1);
    expect(state.puts[0].message).toBe("Aangevuld via Open Library: 2 boeken");
    expect(books().find((entry) => entry.title === "Recursion")).toMatchObject({ year: 2019, genre: "Sciencefiction", rating: { average: 3.99, count: 120 } });
    expect(books().find((entry) => entry.title === "Kijk wat ik heb gedaan")).toMatchObject({ year: null, enrichedAt: TODAY });

    time += 10 * 60 * 1000;
    const later = await service.get({ refresh: true });
    expect(later.enriching).toBe(false);
    expect(lookups).toEqual(["Recursion", "Kijk wat ik heb gedaan"]);
  });

  it("probeert een mislukte opzoeking later opnieuw en schrijft niets", async () => {
    const { github, state } = fakeGithub([book({ title: "Recursion" })]);
    const errors = [];
    const service = createBooksService({ github, now: () => NOW, uuid, lookup: async () => { throw new Error("down"); }, onError: (error) => errors.push(error) });
    await service.get();
    await service.idle();
    expect(state.puts).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });

  it("accepteert genre en publicatiejaar bij bewerken, en weigert onbekende genres", () => {
    const entry = book();
    expect(applyOperation([entry], { type: "update", id: entry.id, changes: { genre: "Sciencefiction", year: 2016 } }, TODAY).books[0]).toMatchObject({ genre: "Sciencefiction", year: 2016 });
    expect(() => applyOperation([entry], { type: "update", id: entry.id, changes: { genre: "Kookboek" } }, TODAY)).toThrow("Ongeldig genre.");
    expect(() => applyOperation([entry], { type: "update", id: entry.id, changes: { rating: { average: 5, count: 1 } } }, TODAY).books[0].rating).not.toThrow();
    expect(applyOperation([entry], { type: "update", id: entry.id, changes: { rating: { average: 5, count: 1 } } }, TODAY).books[0].rating).toBeNull();
  });
});
