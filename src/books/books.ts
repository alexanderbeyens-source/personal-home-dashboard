// Pure logic for the reading list (docs/northstar-uitbreidingen.md, hoofdstuk 4). The server
// (server/books.js) validates and stores; these helpers sort, filter, summarise and apply a
// pending change locally so it stays visible until it is saved (BR-BOEK-06).

import type { Book, BookStatus } from "../types";

export const SCORE_ERROR = "Score tussen 0 en 10, één decimaal";

export const STATUS_LABELS: Record<BookStatus, string> = {
  "wil-lezen": "Wil lezen",
  bezig: "Bezig",
  gelezen: "Gelezen",
  gestopt: "Gestopt",
};

export type ReadSort = "score" | "endDate" | "title" | "difference";

/** Same list as the server (server/books.js GENRES). */
export const GENRES = [
  "Thriller", "Misdaad", "Sciencefiction", "Fantasy", "Horror", "Historische roman", "Romantiek", "Literaire fictie",
  "Biografie", "Geschiedenis", "Politiek en samenleving", "Psychologie", "Filosofie", "Wetenschap", "Gezondheid",
  "Zelfhulp", "Economie en business", "Non-fictie",
] as const;

/** Open Library rates 1–5 stars; shown on the same 0–10 scale as your own score. */
export function communityScore(book: Pick<Book, "rating">) {
  return book.rating ? Math.round(book.rating.average * 20) / 10 : null;
}

/** Your score minus the Open Library score, or null when one of them is missing. */
export function scoreDifference(book: Pick<Book, "rating" | "score">) {
  const community = communityScore(book);
  return book.score !== null && community !== null ? Math.round((book.score - community) * 10) / 10 : null;
}

/** Goodreads has no public API: a search link (by ISBN when known) to look the book up there. */
export function goodreadsUrl(book: Pick<Book, "isbn" | "title" | "author">) {
  const author = book.author && book.author !== "onbekend" ? ` ${book.author}` : "";
  return `https://www.goodreads.com/search?${new URLSearchParams({ q: book.isbn ?? `${book.title}${author}` })}`;
}

/** Parses "8,5" or "8.5". Empty means no score. Same rule as the server (scenario "Ongeldige score"). */
export function parseScoreInput(value: string): { ok: true; score: number | null } | { ok: false; error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, score: null };
  if (!/^\d{1,2}([.,]\d+)?$/.test(trimmed)) return { ok: false, error: SCORE_ERROR };
  const score = Number(trimmed.replace(",", "."));
  const tenths = score * 10;
  if (score < 0 || score > 10 || Math.abs(tenths - Math.round(tenths)) > 1e-9) return { ok: false, error: SCORE_ERROR };
  return { ok: true, score: Math.round(tenths) / 10 };
}

const collator = new Intl.Collator("nl-BE", { sensitivity: "base", numeric: true });
const normalizeKey = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/** BR-BOEK-04: same title and author, ignoring case and spaces. */
export function findDuplicate(books: Book[], title: string, author: string, ignoreId?: string) {
  const key = `${normalizeKey(title)}\n${normalizeKey(author)}`;
  return books.find((book) => book.id !== ignoreId && `${normalizeKey(book.title)}\n${normalizeKey(book.author)}` === key) ?? null;
}

export function sortRead(books: Book[], by: ReadSort) {
  const byTitle = (a: Book, b: Book) => collator.compare(a.title, b.title);
  return books.slice().sort((a, b) => {
    if (by === "title") return byTitle(a, b);
    if (by === "difference") {
      const da = scoreDifference(a);
      const db = scoreDifference(b);
      if (da === db) return byTitle(a, b);
      if (da === null) return 1;
      if (db === null) return -1;
      return db - da;
    }
    if (by === "score") {
      if (a.score === b.score) return byTitle(a, b);
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      return b.score - a.score;
    }
    if (a.endDate === b.endDate) return byTitle(a, b);
    if (!a.endDate) return 1;
    if (!b.endDate) return -1;
    return b.endDate.localeCompare(a.endDate);
  });
}

/** The year a book belongs to for filtering and statistics: when it was finished, else started. */
export function bookYear(book: Book) {
  const date = book.endDate ?? book.startDate;
  return date ? Number(date.slice(0, 4)) : null;
}

export interface BookFilters {
  query: string;
  genre: string;
  language: string;
  year: string;
}

export const NO_FILTERS: BookFilters = { query: "", genre: "", language: "", year: "" };

export const hasFilters = (filters: BookFilters) => Boolean(filters.query.trim() || filters.genre || filters.language || filters.year);

const searchKey = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function filterBooks(books: Book[], filters: BookFilters) {
  const query = searchKey(filters.query.trim());
  return books.filter((book) =>
    (!query || searchKey(`${book.title} ${book.author}`).includes(query))
    && (!filters.genre || book.genre === filters.genre || book.tags.includes(filters.genre))
    && (!filters.language || book.language === filters.language)
    && (!filters.year || String(bookYear(book)) === filters.year));
}

export function filterOptions(books: Book[]) {
  const genres = [...new Set(books.map((book) => book.genre).filter((value): value is string => value !== null))].sort(collator.compare);
  const languages = [...new Set(books.map((book) => book.language).filter((value): value is NonNullable<Book["language"]> => value !== null))].sort();
  const years = [...new Set(books.map(bookYear).filter((value): value is number => value !== null))].sort((a, b) => b - a);
  return { genres, languages, years };
}

export function groupBooks(books: Book[], sort: ReadSort) {
  const byTitle = (a: Book, b: Book) => collator.compare(a.title, b.title);
  return {
    reading: books.filter((book) => book.status === "bezig").sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? "") || byTitle(a, b)),
    wanted: books.filter((book) => book.status === "wil-lezen").sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? "") || byTitle(a, b)),
    read: sortRead(books.filter((book) => book.status === "gelezen"), sort),
    stopped: sortRead(books.filter((book) => book.status === "gestopt"), sort),
  };
}

export interface BookStats {
  readCount: number;
  perYear: { year: string; count: number }[];
  averageScore: number | null;
  favoriteGenres: { genre: string; count: number }[];
  top5: Book[];
  /** Average of your score minus the Open Library score, over books that have both. */
  averageDifference: number | null;
  compared: number;
}

export function bookStats(books: Book[]): BookStats {
  const read = books.filter((book) => book.status === "gelezen");
  const yearCounts = new Map<string, number>();
  for (const book of read) {
    const year = book.endDate ? book.endDate.slice(0, 4) : "Zonder datum";
    yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
  }
  const perYear = [...yearCounts.entries()]
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => (a.year === "Zonder datum" ? 1 : b.year === "Zonder datum" ? -1 : b.year.localeCompare(a.year)));
  const scored = read.filter((book) => book.score !== null);
  const averageScore = scored.length ? Math.round((scored.reduce((sum, book) => sum + (book.score ?? 0), 0) / scored.length) * 10) / 10 : null;
  const genreCounts = new Map<string, number>();
  for (const book of read) if (book.genre) genreCounts.set(book.genre, (genreCounts.get(book.genre) ?? 0) + 1);
  const favoriteGenres = [...genreCounts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.genre, b.genre))
    .slice(0, 3);
  const differences = read.map(scoreDifference).filter((value): value is number => value !== null);
  const averageDifference = differences.length ? Math.round((differences.reduce((sum, value) => sum + value, 0) / differences.length) * 10) / 10 : null;
  return { readCount: read.length, perYear, averageScore, favoriteGenres, top5: sortRead(scored, "score").slice(0, 5), averageDifference, compared: differences.length };
}

const formatScore = (score: number) => new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 1 }).format(score);
export { formatScore };

/** Text for the clipboard: read books with scores and a request for recommendations, to paste into Claude. */
export function readingProfile(books: Book[]) {
  const read = sortRead(books.filter((book) => book.status === "gelezen"), "score");
  const lines = read.map((book) => {
    const author = book.author && book.author !== "onbekend" ? ` – ${book.author}` : "";
    const score = book.score !== null ? `: ${formatScore(book.score)}/10` : " (nog geen score)";
    const labels = [book.genre, ...book.tags].filter(Boolean);
    const tags = labels.length ? ` [${labels.join(", ")}]` : "";
    return `- ${book.title}${author}${score}${tags}`;
  });
  const wanted = books.filter((book) => book.status === "wil-lezen").map((book) => `- ${book.title}${book.author && book.author !== "onbekend" ? ` – ${book.author}` : ""}`);
  return [
    "Dit zijn de boeken die ik gelezen heb, met mijn score op 10:",
    ...lines,
    ...(wanted.length ? ["", "Deze staan al op mijn lijst om te lezen:", ...wanted] : []),
    "",
    "Kun je me op basis hiervan 5 boeken aanraden die ik nog niet gelezen heb? Geef bij elk boek in één zin waarom het bij mij past.",
  ].join("\n");
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

// ---------- Pending changes (BR-BOEK-06) ----------

export type BookOperation =
  | { type: "add"; book: Partial<Book> & Pick<Book, "id" | "title" | "author">; confirmDuplicate?: boolean }
  | { type: "update"; id: string; changes: Partial<Book> }
  | { type: "start"; id: string }
  | { type: "finish"; id: string; score: number | null }
  | { type: "delete"; id: string };

export interface PendingChange {
  key: string;
  operation: BookOperation;
  label: string;
  error: string | null;
}

export const OPERATION_PATHS: Record<BookOperation["type"], string> = {
  add: "/api/books/add",
  update: "/api/books/update",
  start: "/api/books/start",
  finish: "/api/books/finish",
  delete: "/api/books/delete",
};

export function operationBody(operation: BookOperation) {
  if (operation.type === "add") return { book: operation.book, confirmDuplicate: operation.confirmDuplicate === true };
  if (operation.type === "update") return { id: operation.id, changes: operation.changes };
  if (operation.type === "finish") return { id: operation.id, score: operation.score };
  return { id: operation.id };
}

/** Shows an unsaved change in the list the way the server will store it. */
export function applyLocally(books: Book[], operation: BookOperation, today: string): Book[] {
  if (operation.type === "add") {
    if (books.some((book) => book.id === operation.book.id)) return books;
    return [...books, {
      status: "wil-lezen", score: null, startDate: null, endDate: null, tags: [], language: null, notes: null,
      recommendedBy: null, coverUrl: null, isbn: null, year: null, genre: null, rating: null, workKey: null, enrichedAt: null,
      addedAt: today, ...operation.book,
    }];
  }
  if (operation.type === "delete") return books.filter((book) => book.id !== operation.id);
  return books.map((book) => {
    if (book.id !== operation.id) return book;
    if (operation.type === "update") return { ...book, ...operation.changes };
    if (operation.type === "start") return { ...book, status: "bezig", score: null, startDate: book.startDate ?? today, endDate: null };
    return { ...book, status: "gelezen", score: operation.score, endDate: book.endDate ?? today };
  });
}

export function pendingBookIds(pending: PendingChange[]) {
  return new Set(pending.map((change) => (change.operation.type === "add" ? change.operation.book.id : change.operation.id)));
}

export const PENDING_KEY = "northstar.books-pending";

export function loadPending(): PendingChange[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry) => entry && typeof entry.key === "string" && typeof entry.label === "string" && entry.operation && OPERATION_PATHS[entry.operation.type as BookOperation["type"]])
      // After a reload nothing is in flight any more: everything left is unsaved.
      .map((entry) => ({ ...entry, error: entry.error ?? "Niet opgeslagen voor het herladen." }));
  } catch {
    return [];
  }
}

export function savePending(pending: PendingChange[]) {
  try {
    if (pending.length) window.localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage full or blocked: the change stays visible in this session.
  }
}
