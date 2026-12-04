import { randomUUID } from "node:crypto";

// Reading list stored as books.json in a separate private GitHub repository (northstar-data),
// read and written through the GitHub Contents API (docs/northstar-uitbreidingen.md, ch. 4).
// Every change is one commit, so the repository keeps the history. Writes send the sha that
// was read; when the file changed in between (e.g. from the iPad) the same operation is applied
// again to the new version and retried (BR-BOEK-05).

export const BOOKS_TIMEZONE = "Europe/Brussels";
export const STATUSES = ["wil-lezen", "bezig", "gelezen", "gestopt"];
export const LANGUAGES = ["NL", "EN", "andere"];
export const SCORE_ERROR = "Score tussen 0 en 10, één decimaal";
const SCORED_STATUSES = new Set(["gelezen", "gestopt"]);
const MAX_ATTEMPTS = 3;
const COVER_URL = /^https:\/\/covers\.openlibrary\.org\/[A-Za-z0-9/_.-]{1,180}$/;
const ISBN = /^[0-9Xx-]{10,17}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Startdata from the spec. Authors are only filled in where they are certain; the rest is
// "onbekend" so the owner can correct it in the app instead of seeing a guess.
export const SEED_BOOKS = [
  ["Project Hail Mary", "Andy Weir", 9],
  ["De spion en de verrader", "Ben Macintyre", 8.6],
  ["Dark Matter", "Blake Crouch", 8.5],
  ["1984", "George Orwell", 8.5],
  ["Atomic Habits", "James Clear", 8.3],
  ["Nexus", "Yuval Noah Harari", 8.2],
  ["21 lessen voor de 21e eeuw", "Yuval Noah Harari", 8],
  ["12 Rules for Life", "Jordan B. Peterson", 7.8],
  ["Het smelt", "Lize Spit", 7.7],
  ["Recursion", "Blake Crouch", 7.6],
  ["Dopamine Nation", "Anna Lembke", 7.4],
  ["Factfulness", "Hans Rosling", 7.3],
  ["The Stranger", "onbekend", 7],
  ["De goede zoon", "onbekend", 6.8],
  ["Kijk wat ik heb gedaan", "onbekend", 6.8],
  ["The Circle", "Dave Eggers", null],
];

export function localDate(timestamp, timeZone = BOOKS_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(timestamp));
}

function badRequest(message, extra = {}) {
  const error = new Error(message);
  error.status = 400;
  Object.assign(error, extra);
  return error;
}

function configError() {
  const error = new Error("De leeslijstkoppeling is ongeldig ingesteld.");
  error.status = 500;
  error.kind = "config";
  error.code = "invalid_config";
  error.reason = "invalid-repo";
  return error;
}

export function booksConfigFromEnv(env) {
  const token = env.GITHUB_DATA_TOKEN?.trim();
  const repo = env.GITHUB_DATA_REPO?.trim();
  if (!token || !repo) return null;
  const path = env.GITHUB_DATA_BOOKS_PATH?.trim() || "books.json";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_./-]+\.json$/.test(path) || path.split("/").includes("..") || path.startsWith("/")) {
    throw configError();
  }
  return { token, repo, path };
}

// ---------- Validation ----------

function isRealDate(value) {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function text(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  if (typeof value !== "string") throw badRequest(`${label} is ongeldig.`);
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (required) throw badRequest(`${label} is verplicht.`);
    return null;
  }
  if (trimmed.length > max) throw badRequest(`${label} is te lang (maximaal ${max} tekens).`);
  return trimmed;
}

function date(value, label) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !isRealDate(value)) throw badRequest(`${label} is geen geldige datum.`);
  return value;
}

/** Score 0–10 with at most one decimal (scenario "Ongeldige score"). */
export function parseScore(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10) throw badRequest(SCORE_ERROR);
  const tenths = value * 10;
  if (Math.abs(tenths - Math.round(tenths)) > 1e-9) throw badRequest(SCORE_ERROR);
  return Math.round(tenths) / 10;
}

/** Validates and normalises a complete book. Throws a 400 error with a Dutch message. */
export function validateBook(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw badRequest("Ongeldig boek.");
  if (typeof input.id !== "string" || !UUID.test(input.id)) throw badRequest("Ongeldig boek-id.");
  const status = input.status ?? "wil-lezen";
  if (!STATUSES.includes(status)) throw badRequest("Ongeldige status.");

  const score = parseScore(input.score);
  // BR-BOEK-01: a score only goes with "gelezen" or "gestopt".
  if (score !== null && !SCORED_STATUSES.has(status)) throw badRequest("Een score kan alleen bij gelezen of gestopt.");

  const startDate = date(input.startDate, "Startdatum");
  const endDate = date(input.endDate, "Einddatum");
  // BR-BOEK-03
  if (startDate && endDate && endDate < startDate) throw badRequest("De einddatum mag niet voor de startdatum liggen.");

  if (input.tags !== undefined && input.tags !== null && !Array.isArray(input.tags)) throw badRequest("Genres/tags zijn ongeldig.");
  const tags = [...new Set((input.tags ?? []).map((tag) => text(tag, "Tag", 40)).filter(Boolean).map((tag) => tag.toLowerCase()))];
  if (tags.length > 12) throw badRequest("Maximaal 12 tags.");

  const language = input.language ?? null;
  if (language !== null && language !== "" && !LANGUAGES.includes(language)) throw badRequest("Ongeldige taal.");

  const coverUrl = text(input.coverUrl, "Cover", 200);
  if (coverUrl && !COVER_URL.test(coverUrl)) throw badRequest("De cover moet van Open Library komen.");
  const isbn = text(input.isbn, "ISBN", 17);
  if (isbn && !ISBN.test(isbn)) throw badRequest("Ongeldig ISBN.");

  return {
    id: input.id.toLowerCase(),
    title: text(input.title, "Titel", 200, { required: true }),
    author: text(input.author, "Auteur", 200, { required: true }),
    status,
    score,
    startDate,
    endDate,
    tags,
    language: language || null,
    notes: typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 4000) : null,
    recommendedBy: text(input.recommendedBy, "Aanbevolen door", 100),
    coverUrl,
    isbn,
    addedAt: typeof input.addedAt === "string" && isRealDate(input.addedAt) ? input.addedAt : null,
  };
}

const normalizeKey = (value) => value.toLowerCase().replace(/\s+/g, "");

/** BR-BOEK-04: same title and author, ignoring case and spaces. */
export function findDuplicate(books, book) {
  const key = `${normalizeKey(book.title)}\n${normalizeKey(book.author)}`;
  return books.find((entry) => entry.id !== book.id && `${normalizeKey(entry.title)}\n${normalizeKey(entry.author)}` === key) ?? null;
}

// ---------- Operations ----------

function notFound() {
  const error = new Error("Dit boek staat niet (meer) in de leeslijst.");
  error.status = 404;
  return error;
}

const EDITABLE = ["title", "author", "status", "score", "startDate", "endDate", "tags", "language", "notes", "recommendedBy", "coverUrl", "isbn"];

/**
 * Applies one operation to the list and returns { books, message }. message is null when
 * nothing changes (e.g. an add that was already saved by an earlier attempt). Operations
 * carry only what changes, so re-applying them to a newer file keeps other edits (BR-BOEK-05).
 */
export function applyOperation(books, operation, today) {
  const index = typeof operation?.id === "string" ? books.findIndex((book) => book.id === operation.id.toLowerCase()) : -1;
  const current = index >= 0 ? books[index] : null;
  const replace = (book) => books.map((entry, position) => (position === index ? book : entry));

  switch (operation?.type) {
    case "add": {
      const book = validateBook({ ...operation.book, addedAt: today });
      if (books.some((entry) => entry.id === book.id)) return { books, message: null }; // already saved
      const duplicate = findDuplicate(books, book);
      if (duplicate && operation.confirmDuplicate !== true) {
        const error = new Error(`"${duplicate.title}" van ${duplicate.author} staat al in je leeslijst. Wil je echt een tweede exemplaar toevoegen?`);
        error.status = 409;
        error.code = "duplicate";
        throw error;
      }
      return { books: [...books, book], message: `Toegevoegd via Northstar: ${book.title}` };
    }
    case "update": {
      if (!current) throw notFound();
      const changes = operation.changes && typeof operation.changes === "object" ? operation.changes : {};
      const patch = Object.fromEntries(Object.entries(changes).filter(([key]) => EDITABLE.includes(key)));
      const book = validateBook({ ...current, ...patch });
      if (JSON.stringify(book) === JSON.stringify(current)) return { books, message: null };
      return { books: replace(book), message: `Gewijzigd via Northstar: ${book.title}` };
    }
    case "start": {
      if (!current) throw notFound();
      if (current.status === "bezig") return { books, message: null };
      // BR-BOEK-02: re-reading is not tracked separately, so a finished book keeps its score and dates.
      if (current.status === "gelezen") throw badRequest("Dit boek is al gelezen. Opnieuw lezen wordt niet apart bijgehouden; je kunt wel de score aanpassen.");
      const book = validateBook({ ...current, status: "bezig", score: null, startDate: current.startDate ?? today, endDate: null });
      return { books: replace(book), message: `Begonnen via Northstar: ${book.title}` };
    }
    case "finish": {
      if (!current) throw notFound();
      // BR-BOEK-02: end date becomes today when it is empty; one score and one end date per book.
      const book = validateBook({ ...current, status: "gelezen", score: operation.score ?? null, endDate: current.endDate ?? today });
      return { books: replace(book), message: `Uitgelezen via Northstar: ${book.title}` };
    }
    case "delete": {
      if (!current) return { books, message: null }; // already deleted
      return { books: books.filter((_, position) => position !== index), message: `Verwijderd via Northstar: ${current.title}` };
    }
    default:
      throw badRequest("Onbekende bewerking.");
  }
}

export function seedBooks(today, uuid = randomUUID) {
  return SEED_BOOKS.map(([title, author, score]) => validateBook({ id: uuid(), title, author, status: "gelezen", score, addedAt: today }));
}

function parseFile(content) {
  let json;
  try {
    json = JSON.parse(content);
  } catch {
    json = null;
  }
  const list = Array.isArray(json) ? json : json?.books;
  if (!Array.isArray(list)) {
    // Never overwrite a file we cannot read: that would lose data.
    const error = new Error("books.json in de data-repository is geen geldige leeslijst.");
    error.status = 502;
    error.kind = "invalid-response";
    throw error;
  }
  return list.flatMap((entry) => {
    try {
      return [validateBook(entry)];
    } catch {
      return [];
    }
  });
}

export function serializeBooks(books) {
  return `${JSON.stringify({ version: 1, books }, null, 2)}\n`;
}

// github(method, body?) must return { status, json } for the configured file.
export function createBooksService({ github, now = () => Date.now(), uuid = randomUUID, ttlMs = 60 * 1000 }) {
  let cache = null;
  let inFlight = null;

  function upstream(status) {
    const error = new Error("GitHub returned an error status.");
    error.status = 502;
    error.upstreamStatus = status;
    return error;
  }

  async function readFile() {
    const { status, json } = await github("GET");
    if (status === 404) return { books: null, sha: null };
    if (status !== 200 || typeof json?.content !== "string" || typeof json?.sha !== "string") throw upstream(status);
    return { books: parseFile(Buffer.from(json.content, "base64").toString("utf8")), sha: json.sha };
  }

  function publish(books) {
    const value = { books, today: localDate(now()), stale: false, updatedAt: new Date(now()).toISOString() };
    cache = { value, expiresAt: now() + ttlMs };
    return value;
  }

  async function put(books, sha, message) {
    const { status } = await github("PUT", {
      message,
      content: Buffer.from(serializeBooks(books), "utf8").toString("base64"),
      ...(sha ? { sha } : {}),
    });
    return status;
  }

  /**
   * Reads the file, applies the operation and commits against the read sha. On a conflict
   * (409, or 422 when the file was created in between) the file is read again and the same
   * operation is re-applied, at most three times. A missing file is created with the startdata.
   */
  async function commit(operation) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const file = await readFile();
      const today = localDate(now());
      const base = file.books ?? seedBooks(today, uuid);
      const { books, message } = operation ? applyOperation(base, operation, today) : { books: base, message: null };
      const commitMessage = file.books ? message : message ? `Leeslijst aangemaakt en ${message.charAt(0).toLowerCase()}${message.slice(1)}` : "Leeslijst aangemaakt met startdata via Northstar";
      if (!commitMessage) return publish(base);
      const status = await put(books, file.sha, commitMessage);
      if (status === 200 || status === 201) return publish(books);
      if (status !== 409 && status !== 422) throw upstream(status);
    }
    const error = new Error("De leeslijst werd tegelijk gewijzigd; probeer opnieuw.");
    error.status = 409;
    throw error;
  }

  async function get({ refresh = false } = {}) {
    if (!refresh && cache && cache.expiresAt > now()) return cache.value;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const file = await readFile();
        // First use: books.json does not exist yet, so it is created with the startdata.
        if (file.books === null) return await commit(null);
        return publish(file.books);
      } catch (error) {
        if (cache) return { ...cache.value, stale: true };
        throw error;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return { get, apply: commit };
}

// ---------- Open Library search ----------

export const OPEN_LIBRARY_SEARCH = "https://openlibrary.org/search.json";

export function mapSearchResults(json) {
  const docs = Array.isArray(json?.docs) ? json.docs : [];
  return docs
    .filter((doc) => typeof doc?.title === "string" && doc.title.trim())
    .slice(0, 8)
    .map((doc) => {
      const isbns = Array.isArray(doc.isbn) ? doc.isbn.filter((value) => typeof value === "string" && ISBN.test(value)) : [];
      const coverId = Number.isInteger(doc.cover_i) && doc.cover_i > 0 ? doc.cover_i : null;
      return {
        title: doc.title.trim().slice(0, 200),
        author: Array.isArray(doc.author_name) ? doc.author_name.filter((name) => typeof name === "string").slice(0, 3).join(", ").slice(0, 200) : "",
        year: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : null,
        isbn: isbns.find((value) => value.length === 13) ?? isbns[0] ?? null,
        coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null,
      };
    });
}

export function createBookSearch({ fetchJson, now = () => Date.now(), ttlMs = 10 * 60 * 1000 }) {
  const cache = new Map();
  return async function search(query) {
    const q = typeof query === "string" ? query.trim().replace(/\s+/g, " ") : "";
    if (q.length < 2 || q.length > 100) throw badRequest("Zoek op minstens 2 en hoogstens 100 tekens.");
    const key = q.toLowerCase();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now()) return hit.value;
    const url = `${OPEN_LIBRARY_SEARCH}?${new URLSearchParams({ q, limit: "8", fields: "title,author_name,isbn,cover_i,first_publish_year" })}`;
    const value = { results: mapSearchResults(await fetchJson(url)) };
    if (cache.size >= 50) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expiresAt: now() + ttlMs });
    return value;
  };
}
