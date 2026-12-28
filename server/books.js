import { readEntries } from "./stored-list.js";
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
const ENRICH_BATCH = 20;
const ENRICH_CONCURRENCY = 4;
const ENRICH_COOLDOWN_MS = 2 * 60 * 1000;
const COVER_URL = /^https:\/\/covers\.openlibrary\.org\/[A-Za-z0-9/_.-]{1,180}$/;
const ISBN = /^[0-9Xx-]{10,17}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORK_KEY = /^\/works\/OL\d{1,12}W$/;

/** Fixed genre list; a book has at most one genre (tags stay free). */
export const GENRES = [
  "Thriller",
  "Misdaad",
  "Sciencefiction",
  "Fantasy",
  "Horror",
  "Historische roman",
  "Romantiek",
  "Literaire fictie",
  "Biografie",
  "Geschiedenis",
  "Politiek en samenleving",
  "Psychologie",
  "Filosofie",
  "Wetenschap",
  "Gezondheid",
  "Zelfhulp",
  "Economie en business",
  "Non-fictie",
];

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

/** Community rating from Open Library: average 1–5 and the number of ratings. Filled by the server only. */
function parseRating(value) {
  if (!value || typeof value !== "object") return null;
  const { average, count } = value;
  if (typeof average !== "number" || !Number.isFinite(average) || average < 0 || average > 5) return null;
  if (!Number.isInteger(count) || count < 1) return null;
  return { average: Math.round(average * 100) / 100, count };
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

  const year = input.year === undefined || input.year === null || input.year === "" ? null : input.year;
  if (year !== null && (!Number.isInteger(year) || year < -3000 || year > new Date().getUTCFullYear() + 2)) throw badRequest("Ongeldig publicatiejaar.");
  const genre = input.genre === undefined || input.genre === null || input.genre === "" ? null : input.genre;
  if (genre !== null && !GENRES.includes(genre)) throw badRequest("Ongeldig genre.");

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
    year,
    genre,
    rating: parseRating(input.rating),
    workKey: typeof input.workKey === "string" && WORK_KEY.test(input.workKey) ? input.workKey : null,
    addedAt: typeof input.addedAt === "string" && isRealDate(input.addedAt) ? input.addedAt : null,
    enrichedAt: typeof input.enrichedAt === "string" && isRealDate(input.enrichedAt) ? input.enrichedAt : null,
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

const EDITABLE = ["title", "author", "status", "score", "startDate", "endDate", "tags", "language", "notes", "recommendedBy", "coverUrl", "isbn", "year", "genre"];
// Fields the Open Library lookup fills only when they are still empty; the owner's own input wins.
const ENRICH_FILL = ["coverUrl", "year", "genre", "isbn"];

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
      const book = validateBook({ ...operation.book, rating: null, workKey: null, enrichedAt: null, addedAt: today });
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
    case "enrich": {
      // Internal only (not reachable through the API): results of the Open Library lookup.
      const updates = operation.updates && typeof operation.updates === "object" ? operation.updates : {};
      let changed = 0;
      const next = books.map((book) => {
        const found = updates[book.id];
        if (!found || book.enrichedAt) return book;
        const patch = { rating: found.rating ?? null, workKey: found.workKey ?? null, enrichedAt: today };
        for (const key of ENRICH_FILL) if ((book[key] === null || book[key] === undefined) && found[key] !== null && found[key] !== undefined) patch[key] = found[key];
        changed += 1;
        try {
          return validateBook({ ...book, ...patch });
        } catch {
          return validateBook({ ...book, enrichedAt: today });
        }
      });
      if (!changed) return { books, message: null };
      return { books: next, message: `Aangevuld via Open Library: ${changed} ${changed === 1 ? "boek" : "boeken"}` };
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
  const { entries, unreadable } = readEntries(list, validateBook);
  return { books: entries, unreadable };
}

export function serializeBooks(books) {
  return `${JSON.stringify({ version: 1, books }, null, 2)}\n`;
}

// github(method, body?) must return { status, json } for the configured file.
export function createBooksService({ github, now = () => Date.now(), uuid = randomUUID, ttlMs = 60 * 1000, lookup = null, onError = () => {} }) {
  let cache = null;
  let inFlight = null;
  let enriching = null;
  let lastEnrichAt = -Infinity;

  /**
   * Books that were never looked up get cover, publication year, genre, ISBN and the Open Library
   * rating in the background, at most 20 per run, saved as one commit. A book that is not found is
   * marked as looked up so it is not searched again; a failed request is retried on a later run.
   */
  function scheduleEnrichment(books) {
    if (!lookup || enriching || now() - lastEnrichAt < ENRICH_COOLDOWN_MS) return;
    const todo = books.filter((book) => !book.enrichedAt).slice(0, ENRICH_BATCH);
    if (!todo.length) return;
    lastEnrichAt = now();
    enriching = (async () => {
      const updates = {};
      for (let index = 0; index < todo.length; index += ENRICH_CONCURRENCY) {
        const results = await Promise.all(todo.slice(index, index + ENRICH_CONCURRENCY).map(async (book) => {
          try {
            return [book.id, (await lookup(book)) ?? {}];
          } catch (error) {
            onError(error);
            return null;
          }
        }));
        for (const result of results) if (result) updates[result[0]] = result[1];
      }
      if (Object.keys(updates).length) await commit({ type: "enrich", updates });
    })()
      .catch(onError)
      .finally(() => {
        enriching = null;
      });
  }

  function withStatus(value) {
    scheduleEnrichment(value.books);
    return { ...value, enriching: enriching !== null };
  }

  function upstream(status) {
    const error = new Error("GitHub returned an error status.");
    error.status = 502;
    error.upstreamStatus = status;
    return error;
  }

  async function readFile() {
    const { status, json } = await github("GET");
    if (status === 404) return { books: null, unreadable: [], sha: null };
    if (status !== 200 || typeof json?.content !== "string" || typeof json?.sha !== "string") throw upstream(status);
    return { ...parseFile(Buffer.from(json.content, "base64").toString("utf8")), sha: json.sha };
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
      const status = await put([...books, ...file.unreadable], file.sha, commitMessage);
      if (status === 200 || status === 201) return publish(books);
      if (status !== 409 && status !== 422) throw upstream(status);
    }
    const error = new Error("De leeslijst werd tegelijk gewijzigd; probeer opnieuw.");
    error.status = 409;
    throw error;
  }

  async function get(options = {}) {
    return withStatus(await read(options));
  }

  async function read({ refresh = false } = {}) {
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

  return {
    get,
    apply: async (operation) => withStatus(await commit(operation)),
    /** Resolves when a running background lookup has finished (for tests). */
    idle: () => enriching ?? Promise.resolve(),
  };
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

const LOOKUP_FIELDS = "key,title,author_name,first_publish_year,cover_i,subject,isbn,ratings_average,ratings_count";
const FICTION = /(?<!non-?)fiction|novel|\broman(s)?\b|\bverhalen\b/;
const GENRE_RULES = {
  fiction: [
    ["Sciencefiction", /science fiction|sci-fi|dystopi|time travel|space opera/],
    ["Fantasy", /fantasy|magic|dragons/],
    ["Horror", /horror|ghost stories/],
    ["Thriller", /thriller|suspense/],
    ["Misdaad", /detective|crime|mystery|murder/],
    ["Historische roman", /historical fiction|historische roman/],
    ["Romantiek", /romance|love stories/],
  ],
  nonfiction: [
    ["Biografie", /biograph|memoir|autobiograph/],
    ["Zelfhulp", /self-help|self-actualization|success|habit|personal development|conduct of life/],
    ["Psychologie", /psycholog|addiction|neuroscience|behavior/],
    ["Filosofie", /philosoph|ethics/],
    ["Gezondheid", /health|medicine|nutrition/],
    ["Economie en business", /economics|business|management|finance/],
    ["Politiek en samenleving", /politic|social|sociology|civilization|world politics|totalitarian/],
    ["Wetenschap", /science|physics|biology|statistics|technology|artificial intelligence/],
    ["Geschiedenis", /history|world war|espionage|cold war/],
  ],
};

/** Maps Open Library subjects to one genre from GENRES, or null when nothing fits. */
export function genreFromSubjects(subjects) {
  const list = Array.isArray(subjects) ? subjects.filter((subject) => typeof subject === "string").slice(0, 60).map((subject) => subject.toLowerCase()) : [];
  if (!list.length) return null;
  const text = list.join(" | ");
  const fiction = FICTION.test(text);
  for (const [genre, pattern] of GENRE_RULES[fiction ? "fiction" : "nonfiction"]) if (pattern.test(text)) return genre;
  return fiction ? "Literaire fictie" : "Non-fictie";
}

const normalizeTitle = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

/** Maps the best matching Open Library work to the fields the lookup may fill. */
export function mapLookup(json, title) {
  const docs = Array.isArray(json?.docs) ? json.docs.filter((doc) => typeof doc?.title === "string") : [];
  if (!docs.length) return null;
  const wanted = normalizeTitle(title);
  const doc = docs.find((entry) => normalizeTitle(entry.title) === wanted) ?? docs.find((entry) => normalizeTitle(entry.title).startsWith(wanted)) ?? docs[0];
  const coverId = Number.isInteger(doc.cover_i) && doc.cover_i > 0 ? doc.cover_i : null;
  const isbns = Array.isArray(doc.isbn) ? doc.isbn.filter((value) => typeof value === "string" && ISBN.test(value)) : [];
  const count = Number.isInteger(doc.ratings_count) ? doc.ratings_count : 0;
  return {
    coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null,
    year: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : null,
    genre: genreFromSubjects(doc.subject),
    isbn: isbns.find((value) => value.length === 13) ?? isbns[0] ?? null,
    rating: count > 0 && typeof doc.ratings_average === "number" ? { average: Math.round(doc.ratings_average * 100) / 100, count } : null,
    workKey: typeof doc.key === "string" && WORK_KEY.test(doc.key) ? doc.key : null,
  };
}

/** Looks a book up by title (and author when known); falls back to the title alone. Only title and author go out. */
export function createBookLookup({ fetchJson }) {
  const url = (params) => `${OPEN_LIBRARY_SEARCH}?${new URLSearchParams({ ...params, limit: "5", fields: LOOKUP_FIELDS })}`;
  return async function lookup(book) {
    const author = book.author && book.author.trim().toLowerCase() !== "onbekend" ? book.author : null;
    let found = mapLookup(await fetchJson(url(author ? { title: book.title, author } : { title: book.title })), book.title);
    if (!found && author) found = mapLookup(await fetchJson(url({ q: book.title })), book.title);
    return found;
  };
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
