import { describe, expect, it } from "vitest";
import type { Book } from "../types";
import {
  SCORE_ERROR,
  applyLocally,
  bookStats,
  filterBooks,
  communityScore,
  filterOptions,
  goodreadsUrl,
  scoreDifference,
  findDuplicate,
  groupBooks,
  parseScoreInput,
  readingProfile,
  sortRead,
} from "./books";

let counter = 0;
function book(overrides: Partial<Book> = {}): Book {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    title: `Boek ${counter}`,
    author: "Auteur",
    status: "gelezen",
    score: null,
    startDate: null,
    endDate: null,
    tags: [],
    language: null,
    notes: null,
    recommendedBy: null,
    year: null,
    genre: null,
    rating: null,
    workKey: null,
    enrichedAt: null,
    coverUrl: null,
    isbn: null,
    addedAt: null,
    ...overrides,
  };
}

describe("Scenario: Ongeldige score", () => {
  it("weigert 11 en 7,25 met dezelfde boodschap als de server", () => {
    expect(parseScoreInput("11")).toEqual({ ok: false, error: SCORE_ERROR });
    expect(parseScoreInput("7,25")).toEqual({ ok: false, error: SCORE_ERROR });
    expect(parseScoreInput("-1")).toEqual({ ok: false, error: SCORE_ERROR });
    expect(parseScoreInput("acht")).toEqual({ ok: false, error: SCORE_ERROR });
    expect(parseScoreInput("8,5")).toEqual({ ok: true, score: 8.5 });
    expect(parseScoreInput("10")).toEqual({ ok: true, score: 10 });
    expect(parseScoreInput(" ")).toEqual({ ok: true, score: null });
  });
});

describe("overzicht", () => {
  const read = [
    book({ title: "Recursion", author: "Blake Crouch", score: 7.6, endDate: "2025-03-01", genre: "Sciencefiction", language: "EN", rating: { average: 4.1, count: 300 } }),
    book({ title: "1984", score: 8.5, endDate: "2026-01-10", genre: "Sciencefiction", tags: ["klassieker"], language: "EN", rating: { average: 4.2, count: 9000 } }),
    book({ title: "Het smelt", score: 7.7, endDate: "2026-06-01", genre: "Literaire fictie", language: "NL" }),
    book({ title: "The Circle", score: null }),
  ];

  it("sorteert Gelezen op score, einddatum of titel", () => {
    expect(sortRead(read, "score").map((entry) => entry.title)).toEqual(["1984", "Het smelt", "Recursion", "The Circle"]);
    expect(sortRead(read, "endDate").map((entry) => entry.title)).toEqual(["Het smelt", "1984", "Recursion", "The Circle"]);
    expect(sortRead(read, "title").map((entry) => entry.title)).toEqual(["1984", "Het smelt", "Recursion", "The Circle"]);
  });

  it("verdeelt in Bezig, Wil lezen, Gelezen en Gestopt", () => {
    const groups = groupBooks([...read, book({ status: "bezig" }), book({ status: "wil-lezen" }), book({ status: "gestopt", score: 3 })], "score");
    expect([groups.reading.length, groups.wanted.length, groups.read.length, groups.stopped.length]).toEqual([1, 1, 4, 1]);
  });

  it("zoekt op titel of auteur en filtert op genre, taal en jaar", () => {
    const none = { query: "", genre: "", language: "", year: "" };
    expect(filterBooks(read, { ...none, genre: "Sciencefiction" }).map((entry) => entry.title)).toEqual(["Recursion", "1984"]);
    expect(filterBooks(read, { ...none, language: "EN", year: "2026" }).map((entry) => entry.title)).toEqual(["1984"]);
    expect(filterBooks(read, { ...none, query: "crouch" }).map((entry) => entry.title)).toEqual(["Recursion"]);
    expect(filterBooks(read, { ...none, query: "hét SMELT" }).map((entry) => entry.title)).toEqual(["Het smelt"]);
    expect(filterOptions(read)).toEqual({ genres: ["Literaire fictie", "Sciencefiction"], languages: ["EN", "NL"], years: [2026, 2025] });
  });

  it("vergelijkt je score met de Open Library-score op 10 en sorteert op het verschil", () => {
    expect(communityScore(read[0])).toBe(8.2);
    expect(scoreDifference(read[0])).toBe(-0.6);
    expect(scoreDifference(read[1])).toBe(0.1);
    expect(scoreDifference(read[2])).toBeNull();
    expect(sortRead(read, "difference").map((entry) => entry.title)).toEqual(["1984", "Recursion", "Het smelt", "The Circle"]);
  });

  it("linkt naar Goodreads, op ISBN als dat bekend is", () => {
    expect(goodreadsUrl({ isbn: null, title: "Recursion", author: "Blake Crouch" })).toBe("https://www.goodreads.com/search?q=Recursion+Blake+Crouch");
    expect(goodreadsUrl({ isbn: "9781524759780", title: "Recursion", author: "Blake Crouch" })).toBe("https://www.goodreads.com/search?q=9781524759780");
    expect(goodreadsUrl({ isbn: null, title: "De goede zoon", author: "onbekend" })).toBe("https://www.goodreads.com/search?q=De+goede+zoon");
  });

  it("berekent statistieken: per jaar, gemiddelde, favoriete genres en top 5", () => {
    const stats = bookStats([...read, book({ status: "bezig", genre: "Thriller" }), book({ score: 9, endDate: "2026-02-02", genre: "Sciencefiction" })]);
    expect(stats.readCount).toBe(5);
    expect(stats.perYear).toEqual([{ year: "2026", count: 3 }, { year: "2025", count: 1 }, { year: "Zonder datum", count: 1 }]);
    expect(stats.averageScore).toBe(8.2); // (7,6 + 8,5 + 7,7 + 9) / 4 = 8,2
    expect(stats.favoriteGenres[0]).toEqual({ genre: "Sciencefiction", count: 3 });
    expect(stats.averageDifference).toBe(-0.2); // (-0,6 + 0,1) / 2 = -0,25, afgerond
    expect(stats.compared).toBe(2);
    expect(stats.top5.map((entry) => entry.score)).toEqual([9, 8.5, 7.7, 7.6]);
  });

  it("BR-BOEK-04: herkent een duplicaat ongeacht hoofdletters en spaties", () => {
    const list = [book({ title: "Project Hail Mary", author: "Andy Weir" })];
    expect(findDuplicate(list, "project hailmary", " ANDY  WEIR")).toBe(list[0]);
    expect(findDuplicate(list, "Project Hail Mary", "Iemand anders")).toBeNull();
  });

  it("maakt een leesprofiel met scores en een vraag om aanbevelingen", () => {
    const text = readingProfile([...read, book({ title: "Dune", author: "Frank Herbert", status: "wil-lezen" }), book({ title: "Kijk wat ik heb gedaan", author: "onbekend", score: 6.8 })]);
    expect(text).toContain("- 1984 – Auteur: 8,5/10 [Sciencefiction, klassieker]");
    expect(text).toContain("- Kijk wat ik heb gedaan: 6,8/10");
    expect(text).toContain("- The Circle – Auteur (nog geen score)");
    expect(text).toContain("- Dune – Frank Herbert");
    expect(text).toMatch(/aanraden/);
  });
});

describe("applyLocally (BR-BOEK-06)", () => {
  it("toont een niet opgeslagen wijziging zoals de server ze zal bewaren", () => {
    const reading = book({ status: "bezig", startDate: "2026-11-01" });
    expect(applyLocally([reading], { type: "finish", id: reading.id, score: 8.5 }, "2026-12-04")[0]).toMatchObject({ status: "gelezen", score: 8.5, endDate: "2026-12-04" });
    const added = applyLocally([], { type: "add", book: { id: reading.id, title: "Nexus", author: "Harari" } }, "2026-12-04");
    expect(added[0]).toMatchObject({ status: "wil-lezen", addedAt: "2026-12-04" });
    expect(applyLocally(added, { type: "delete", id: reading.id }, "2026-12-04")).toEqual([]);
  });
});
