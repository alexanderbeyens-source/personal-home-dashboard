import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { Icon } from "../components/Icon";
import { Panel, ResourceState } from "../components/Panel";
import { LOCALE } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import {
  GENRES,
  NO_FILTERS,
  OPERATION_PATHS,
  STATUS_LABELS,
  applyLocally,
  bookStats,
  communityScore,
  daysBetween,
  filterBooks,
  filterOptions,
  findDuplicate,
  formatScore,
  goodreadsUrl,
  groupBooks,
  hasFilters,
  loadPending,
  operationBody,
  parseScoreInput,
  pendingBookIds,
  readingProfile,
  savePending,
  scoreDifference,
  type BookFilters,
  type BookOperation,
  type PendingChange,
  type ReadSort,
} from "../books/books";
import type { Book, BookLanguage, BookSearchResult, BooksData, BookStatus } from "../types";

export const BOOKS_URL = "/api/books";

const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const formatDate = (value: string) => dateFormat.format(new Date(`${value}T12:00:00`));

function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback for older browsers: RFC 4122 version 4 from getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

class SaveError extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message);
  }
}

async function sendOperation(operation: BookOperation, csrfToken: string): Promise<BooksData> {
  const response = await fetch(OPERATION_PATHS[operation.type], {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...operationBody(operation), csrfToken }),
  });
  const payload = (await response.json().catch(() => null)) as (BooksData & { error?: string; code?: string }) | null;
  if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
  if (!response.ok || !Array.isArray(payload?.books)) throw new SaveError(payload?.error ?? "Opslaan mislukt.", payload?.code ?? null);
  return payload as BooksData;
}

/**
 * Wraps the reading list with optimistic, persistent changes. A change is shown at once; when
 * saving fails it stays visible as "niet opgeslagen" with a retry button, also after a reload,
 * so no input is lost (BR-BOEK-06).
 */
function useBooks(csrfToken: string) {
  const resource = useLiveResource<BooksData>(BOOKS_URL, 10 * 60 * 1000, `${BOOKS_URL}?refresh=1`);
  const [saved, setSaved] = useState<BooksData | null>(null);
  const [pending, setPending] = useState<PendingChange[]>(loadPending);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const pendingRef = useRef(pending);

  useEffect(() => {
    pendingRef.current = pending;
    savePending(pending);
  }, [pending]);

  useEffect(() => {
    setSaved(null);
  }, [resource.data]);

  const base = saved ?? resource.data;
  const today = base?.today ?? new Date().toISOString().slice(0, 10);
  const books = useMemo(() => (base ? pending.reduce((list, change) => applyLocally(list, change.operation, today), base.books) : null), [base, pending, today]);

  async function send(change: PendingChange) {
    setBusy((current) => new Set(current).add(change.key));
    setPending((current) => current.map((entry) => (entry.key === change.key ? { ...entry, error: null } : entry)));
    try {
      const data = await sendOperation(change.operation, csrfToken);
      setSaved(data);
      setPending((current) => current.filter((entry) => entry.key !== change.key));
    } catch (caught) {
      const error = caught instanceof SaveError ? caught : new SaveError("Opslaan mislukt.", null);
      // BR-BOEK-04: the server found a duplicate the local list did not know about yet.
      if (error.code === "duplicate" && change.operation.type === "add") {
        if (window.confirm(error.message)) {
          const retry = { ...change, operation: { ...change.operation, confirmDuplicate: true } };
          setPending((current) => current.map((entry) => (entry.key === change.key ? retry : entry)));
          setBusy((current) => {
            const next = new Set(current);
            next.delete(change.key);
            return next;
          });
          return send(retry);
        }
        setPending((current) => current.filter((entry) => entry.key !== change.key));
      } else if (error.code === null && /niet \(meer\)/.test(error.message)) {
        setPending((current) => current.filter((entry) => entry.key !== change.key));
      } else {
        setPending((current) => current.map((entry) => (entry.key === change.key ? { ...entry, error: error.message } : entry)));
      }
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(change.key);
        return next;
      });
    }
  }

  function mutate(operation: BookOperation, label: string) {
    const change: PendingChange = { key: newId(), operation, label, error: null };
    setPending((current) => [...current, change]);
    void send(change);
  }

  function retryAll() {
    for (const change of pendingRef.current) if (!busy.has(change.key)) void send(change);
  }

  function discard(key: string) {
    setPending((current) => current.filter((entry) => entry.key !== key));
  }

  // While the server looks up covers and genres in the background, check again shortly.
  const enriching = base?.enriching === true;
  const { refresh } = resource;
  useEffect(() => {
    if (!enriching) return undefined;
    const timer = window.setTimeout(() => void refresh(), 8000);
    return () => window.clearTimeout(timer);
  }, [enriching, refresh]);

  return { resource, books, today, pending, busy, mutate, retryAll, discard, stale: base?.stale ?? false, enriching };
}

// ---------- Toevoegen ----------

function AddBook({ books, onAdd }: { books: Book[]; onAdd: (book: Omit<BookSearchResult, "year">, confirmDuplicate: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BookSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState({ title: "", author: "" });
  const [added, setAdded] = useState<string | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setAdded(null);
    setSearching(true);
    try {
      const response = await fetch(`${BOOKS_URL}/search?${new URLSearchParams({ q: query })}`);
      const payload = (await response.json().catch(() => null)) as { results?: BookSearchResult[]; error?: string } | null;
      if (!response.ok || !Array.isArray(payload?.results)) throw new Error(payload?.error ?? "Zoeken mislukt.");
      setResults(payload.results);
    } catch (caught) {
      setResults(null);
      setError(caught instanceof Error ? caught.message : "Zoeken mislukt.");
    } finally {
      setSearching(false);
    }
  }

  function add(book: Omit<BookSearchResult, "year">) {
    const duplicate = findDuplicate(books, book.title, book.author);
    // BR-BOEK-04
    if (duplicate && !window.confirm(`"${duplicate.title}" van ${duplicate.author} staat al in je leeslijst. Wil je echt een tweede exemplaar toevoegen?`)) return;
    onAdd(book, duplicate !== null);
    setAdded(book.title);
  }

  return (
    <div className="book-add">
      <form className="book-form is-inline" onSubmit={search} role="search">
        <label className="book-grow">
          Zoeken op titel of auteur
          <input type="search" value={query} minLength={2} maxLength={100} required onChange={(event) => setQuery(event.target.value)} placeholder="bv. Project Hail Mary" />
        </label>
        <button className="button-primary" type="submit" disabled={searching}>{searching ? "Zoeken…" : "Zoeken"}</button>
      </form>
      {error && <p className="book-error" role="alert">{error}</p>}
      {added && <p className="book-ok" role="status">"{added}" staat nu in Wil lezen.</p>}
      {results && (results.length ? (
        <ul className="book-results" aria-label="Zoekresultaten">
          {results.map((result, index) => (
            <li key={`${result.title}-${index}`}>
              <Cover book={result} />
              <div className="book-main">
                <strong>{result.title}</strong>
                <span>{result.author || "Auteur onbekend"}{result.year ? ` · ${result.year}` : ""}</span>
              </div>
              <button className="button-ghost" type="button" disabled={!result.author} onClick={() => add(result)} aria-label={`${result.title} toevoegen`}>
                Toevoegen
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="empty-state">Geen boeken gevonden. Voeg het manueel toe.</p>)}

      <details className="book-manual">
        <summary>Manueel toevoegen</summary>
        <form
          className="book-form is-inline"
          onSubmit={(event) => {
            event.preventDefault();
            add({ title: manual.title.trim(), author: manual.author.trim(), isbn: null, coverUrl: null });
            setManual({ title: "", author: "" });
          }}
        >
          <label className="book-grow">Titel<input value={manual.title} required maxLength={200} onChange={(event) => setManual({ ...manual, title: event.target.value })} /></label>
          <label className="book-grow">Auteur<input value={manual.author} required maxLength={200} onChange={(event) => setManual({ ...manual, author: event.target.value })} /></label>
          <button className="button-primary" type="submit">Toevoegen</button>
        </form>
      </details>
    </div>
  );
}

// ---------- Boek ----------

const PAGE_SIZE = 10;
const scoreFormat = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const formatDifference = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : "±"}${scoreFormat.format(Math.abs(value))}`;

/** The cover, or a calm book icon when there is none (or it does not load). Also used on the Overview. */
export function Cover({ book, size = "small" }: { book: { coverUrl: string | null; title: string }; size?: "small" | "large" }) {
  const [failed, setFailed] = useState(false);
  if (!book.coverUrl || failed) {
    return <span className={`book-cover is-${size} is-empty`} aria-hidden="true"><Icon name="book" size={size === "large" ? 24 : 18} /></span>;
  }
  return <img className={`book-cover is-${size}`} src={book.coverUrl} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

/** Your score next to the Open Library score (1–5 stars, shown on 10), with the difference. */
function ScoreBadge({ book }: { book: Book }) {
  const community = communityScore(book);
  const difference = scoreDifference(book);
  if (book.score === null && community === null) return null;
  return (
    <div className="book-scores">
      {book.score !== null
        ? <span className="book-score" aria-label={`Score ${formatScore(book.score)}`}>{formatScore(book.score)}</span>
        : <span className="book-score is-empty" aria-label="Nog geen score">–</span>}
      {community !== null && (
        <small className="book-community" title={`Open Library: ${scoreFormat.format(community)} op 10 (${book.rating?.count} beoordelingen)`}>
          OL {scoreFormat.format(community)}
          {difference !== null && <span className={`book-diff${difference > 0 ? " is-up" : difference < 0 ? " is-down" : ""}`}> {formatDifference(difference)}</span>}
        </small>
      )}
    </div>
  );
}

function ScoreComparison({ book }: { book: Book }) {
  const community = communityScore(book);
  const difference = scoreDifference(book);
  return (
    <div className="book-compare" role="group" aria-label="Jouw score en de algemene score">
      <div className="book-compare-row">
        <span>Jij</span>
        <span className="book-bar" aria-hidden="true"><i style={{ width: `${(book.score ?? 0) * 10}%` }} /></span>
        <b>{book.score !== null ? scoreFormat.format(book.score) : "–"}</b>
      </div>
      <div className="book-compare-row is-community">
        <span>Open Library</span>
        <span className="book-bar" aria-hidden="true"><i style={{ width: `${(community ?? 0) * 10}%` }} /></span>
        <b>{community !== null ? scoreFormat.format(community) : "–"}</b>
      </div>
      <p className="book-compare-note">
        {community === null
          ? "Open Library heeft nog geen beoordelingen voor dit boek."
          : `${book.rating?.count.toLocaleString(LOCALE)} ${book.rating?.count === 1 ? "beoordeling" : "beoordelingen"} op Open Library (${scoreFormat.format(book.rating?.average ?? 0)} van 5 sterren).`}
        {difference !== null && ` Jij scoort ${difference > 0 ? `${scoreFormat.format(difference)} hoger` : difference < 0 ? `${scoreFormat.format(-difference)} lager` : "gelijk"}.`}
      </p>
    </div>
  );
}

function FinishForm({ book, onFinish, onCancel }: { book: Book; onFinish: (score: number | null) => void; onCancel: () => void }) {
  const [value, setValue] = useState(book.score !== null ? formatScore(book.score) : "");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="book-form is-inline book-finish"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parseScoreInput(value);
        if (!parsed.ok) return setError(parsed.error);
        onFinish(parsed.score);
      }}
    >
      <label>
        Score voor "{book.title}" (0–10)
        <input inputMode="decimal" value={value} autoFocus onChange={(event) => { setValue(event.target.value); setError(null); }} placeholder="bv. 8,5" />
      </label>
      <button className="button-primary" type="submit">Uitgelezen</button>
      <button className="button-ghost" type="button" onClick={onCancel}>Annuleren</button>
      {error && <p className="book-error" role="alert">{error}</p>}
    </form>
  );
}

const LANGUAGE_OPTIONS: { value: BookLanguage | ""; label: string }[] = [
  { value: "", label: "Onbekend" },
  { value: "NL", label: "Nederlands" },
  { value: "EN", label: "Engels" },
  { value: "andere", label: "Andere" },
];

function BookEditor({ book, onSave, onDelete, onClose }: {
  book: Book;
  onSave: (changes: Partial<Book>) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    title: book.title,
    author: book.author,
    status: book.status,
    score: book.score !== null ? formatScore(book.score) : "",
    startDate: book.startDate ?? "",
    endDate: book.endDate ?? "",
    genre: book.genre ?? "",
    year: book.year !== null ? String(book.year) : "",
    tags: book.tags.join(", "),
    language: book.language ?? "",
    notes: book.notes ?? "",
    recommendedBy: book.recommendedBy ?? "",
    isbn: book.isbn ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setError(null);
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.title.trim() || !form.author.trim()) return setError("Titel en auteur zijn verplicht.");
    const parsed = parseScoreInput(form.score);
    if (!parsed.ok) return setError(parsed.error);
    const scored = form.status === "gelezen" || form.status === "gestopt";
    // BR-BOEK-01
    if (parsed.score !== null && !scored) return setError("Een score kan alleen bij gelezen of gestopt.");
    // BR-BOEK-03
    if (form.startDate && form.endDate && form.endDate < form.startDate) return setError("De einddatum mag niet voor de startdatum liggen.");
    if (form.year.trim() && !/^-?\d{1,4}$/.test(form.year.trim())) return setError("Publicatiejaar is een jaartal, bv. 2019.");
    onSave({
      title: form.title.trim(),
      author: form.author.trim(),
      status: form.status,
      score: scored ? parsed.score : null,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      genre: form.genre || null,
      year: form.year.trim() ? Number(form.year.trim()) : null,
      tags: form.tags.split(",").map((tag) => tag.trim().toLowerCase()).filter(Boolean),
      language: (form.language || null) as BookLanguage | null,
      notes: form.notes.trim() || null,
      recommendedBy: form.recommendedBy.trim() || null,
      isbn: form.isbn.trim() || null,
    });
  }

  return (
    <form className="book-form book-editor" onSubmit={submit} aria-label={`${book.title} bewerken`}>
      <label>Titel<input value={form.title} maxLength={200} onChange={set("title")} /></label>
      <label>Auteur<input value={form.author} maxLength={200} onChange={set("author")} /></label>
      <label>
        Status
        <select value={form.status} onChange={set("status")}>
          {(Object.keys(STATUS_LABELS) as BookStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
      </label>
      <label>Score (0–10)<input inputMode="decimal" value={form.score} disabled={form.status !== "gelezen" && form.status !== "gestopt"} onChange={set("score")} /></label>
      <label>Startdatum<input type="date" value={form.startDate} onChange={set("startDate")} /></label>
      <label>Einddatum<input type="date" value={form.endDate} onChange={set("endDate")} /></label>
      <label>
        Genre
        <select value={form.genre} onChange={set("genre")}>
          <option value="">Onbekend</option>
          {GENRES.map((genre) => <option key={genre} value={genre}>{genre}</option>)}
        </select>
      </label>
      <label>Publicatiejaar<input inputMode="numeric" value={form.year} maxLength={5} placeholder="bv. 2019" onChange={set("year")} /></label>
      <label>
        Taal
        <select value={form.language} onChange={set("language")}>
          {LANGUAGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label>Tags<input value={form.tags} placeholder="klassieker, tip van Jan" onChange={set("tags")} /></label>
      <label>Aanbevolen door<input value={form.recommendedBy} maxLength={100} onChange={set("recommendedBy")} /></label>
      <label>ISBN<input value={form.isbn} maxLength={17} onChange={set("isbn")} /></label>
      <label className="book-wide">Notities<textarea value={form.notes} maxLength={4000} rows={4} onChange={set("notes")} /></label>
      {error && <p className="book-error book-wide" role="alert">{error}</p>}
      <div className="book-actions book-wide">
        <button className="button-primary" type="submit">Opslaan</button>
        <button className="button-ghost" type="button" onClick={onClose}>Sluiten</button>
        <button
          className="button-ghost is-danger"
          type="button"
          onClick={() => {
            // BR-BOEK-07
            if (window.confirm(`"${book.title}" verwijderen uit je leeslijst?`)) onDelete();
          }}
        >
          Verwijderen
        </button>
      </div>
    </form>
  );
}

interface RowProps {
  book: Book;
  today: string;
  unsaved: boolean;
  onStart: () => void;
  onFinish: (score: number | null) => void;
  onSave: (changes: Partial<Book>) => void;
  onDelete: () => void;
}

function bookMeta(book: Book, today: string) {
  const meta: string[] = [];
  if (book.status === "bezig" && book.startDate) {
    const days = daysBetween(book.startDate, today);
    meta.push(days <= 0 ? "vandaag begonnen" : `${days} ${days === 1 ? "dag" : "dagen"} bezig`);
  }
  if (book.genre) meta.push(book.genre);
  if (book.year !== null) meta.push(String(book.year));
  return meta;
}

function BookRow({ book, today, unsaved, onStart, onFinish, onSave, onDelete }: RowProps) {
  const [mode, setMode] = useState<"view" | "finish" | "edit">("view");
  const [open, setOpen] = useState(false);
  const meta = bookMeta(book, today);
  const isReading = book.status === "bezig";
  const expanded = isReading || open || mode !== "view";
  const detailsId = `book-details-${book.id}`;
  return (
    <li className={`book-row${isReading ? " is-reading" : ""}${unsaved ? " is-unsaved" : ""}${expanded ? " is-open" : ""}`}>
      <div className="book-line">
        <Cover book={book} size={isReading ? "large" : "small"} />
        <div className="book-main">
          {isReading
            ? <strong>{book.title}</strong>
            : (
              <button type="button" className="book-toggle" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setOpen((value) => !value)}>
                <strong>{book.title}</strong>
              </button>
            )}
          <span>{book.author}</span>
          {meta.length > 0 && <small className="book-meta">{meta.map((item) => <span key={item}>{item}</span>)}</small>}
          {(book.status === "gelezen" || book.status === "gestopt") && book.endDate && (
            <small className="book-date">{book.status === "gelezen" ? "Gelezen" : "Gestopt"} op <span>{formatDate(book.endDate)}</span></small>
          )}
          {unsaved && <small className="book-unsaved">niet opgeslagen</small>}
        </div>
        <ScoreBadge book={book} />
        {book.status === "wil-lezen" && mode === "view" && <button className="button-ghost book-quick" type="button" onClick={onStart}>Begonnen</button>}
      </div>
      {expanded && (
        <div className="book-details" id={detailsId}>
          {(book.status === "gelezen" || book.status === "gestopt") && mode === "view" && <ScoreComparison book={book} />}
          {book.notes && mode === "view" && <p className="book-notes">{book.notes}</p>}
          {mode === "view" && (
            <div className="book-actions">
              {book.status === "gestopt" && <button className="button-ghost" type="button" onClick={onStart}>Begonnen</button>}
              {isReading && <button className="button-primary" type="button" onClick={() => setMode("finish")}>Uitgelezen</button>}
              <button className="button-ghost" type="button" onClick={() => setMode("edit")} aria-label={`${book.title} bewerken`}>Bewerken</button>
              <a className="button-ghost book-link" href={goodreadsUrl(book)} target="_blank" rel="noopener noreferrer">Goodreads ↗</a>
              {book.workKey && <a className="button-ghost book-link" href={`https://openlibrary.org${book.workKey}`} target="_blank" rel="noopener noreferrer">Open Library ↗</a>}
            </div>
          )}
          {mode === "finish" && <FinishForm book={book} onCancel={() => setMode("view")} onFinish={(score) => { onFinish(score); setMode("view"); }} />}
          {mode === "edit" && (
            <BookEditor
              book={book}
              onClose={() => setMode("view")}
              onSave={(changes) => { onSave(changes); setMode("view"); }}
              onDelete={() => { onDelete(); setMode("view"); }}
            />
          )}
        </div>
      )}
    </li>
  );
}

// ---------- Pagina ----------

type TabId = "reading" | "wanted" | "read" | "stopped";

const TAB_EMPTY: Record<TabId, string> = {
  reading: "Je leest nu niets. Kies een boek uit Wil lezen.",
  wanted: "Nog geen boeken op je verlanglijst. Zoek er een via Boek toevoegen.",
  read: "Nog geen gelezen boeken.",
  stopped: "Geen gestopte boeken.",
};

export function BooksPage(props: PageProps) {
  const { resource, books, today, pending, busy, mutate, retryAll, discard, stale, enriching } = useBooks(props.csrfToken);
  const [filters, setFilters] = useState<BookFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<ReadSort>("score");
  const [tab, setTab] = useState<TabId | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [copied, setCopied] = useState<string | null>(null);

  const all = useMemo(() => books ?? [], [books]);
  const options = useMemo(() => filterOptions(all), [all]);
  const groups = useMemo(() => groupBooks(filterBooks(all, filters), sort), [all, filters, sort]);
  const totals = useMemo(() => groupBooks(all, sort), [all, sort]);
  const stats = useMemo(() => bookStats(all), [all]);
  const unsavedIds = pendingBookIds(pending.filter((change) => change.error !== null || !busy.has(change.key)));
  const failed = pending.filter((change) => change.error !== null);
  const filtered = hasFilters(filters);

  const tabs: { id: TabId; label: string }[] = [
    { id: "reading", label: "Bezig" },
    { id: "wanted", label: "Wil lezen" },
    { id: "read", label: "Gelezen" },
    ...(totals.stopped.length ? [{ id: "stopped" as const, label: "Gestopt" }] : []),
  ];
  // Opens on what you are reading; with nothing in progress, on your wish list or read books.
  const activeTab: TabId = tab ?? (totals.reading.length ? "reading" : totals.wanted.length ? "wanted" : "read");
  const items = groups[activeTab];
  const sortable = activeTab === "read" || activeTab === "stopped";

  function selectTab(id: TabId) {
    setTab(id);
    setVisible(PAGE_SIZE);
  }

  const rowProps = (book: Book): RowProps => ({
    book,
    today,
    unsaved: unsavedIds.has(book.id),
    onStart: () => mutate({ type: "start", id: book.id }, `Begonnen: ${book.title}`),
    onFinish: (score: number | null) => mutate({ type: "finish", id: book.id, score }, `Uitgelezen: ${book.title}`),
    onSave: (changes: Partial<Book>) => mutate({ type: "update", id: book.id, changes }, `Gewijzigd: ${book.title}`),
    onDelete: () => mutate({ type: "delete", id: book.id }, `Verwijderd: ${book.title}`),
  });

  async function copyProfile() {
    const text = readingProfile(all);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Leesprofiel gekopieerd. Plak het in Claude voor aanbevelingen.");
    } catch {
      setCopied("Kopiëren lukte niet in deze browser.");
    }
  }

  return (
    <AppShell {...props} title="Boeken" intro={<p>Je leeslijst staat in je privé data-repository op GitHub; elke wijziging is een commit.</p>}>
      {failed.length > 0 && (
        <div className="notice-list book-pending" role="alert">
          <p><strong>Niet opgeslagen:</strong> {failed.map((change) => change.label).join(" · ")}</p>
          <p className="book-pending-reason">{failed[failed.length - 1].error}</p>
          <div className="book-actions">
            <button className="button-primary" type="button" onClick={retryAll}>Opnieuw proberen</button>
            {failed.map((change) => (
              <button key={change.key} className="button-ghost" type="button" onClick={() => { if (window.confirm(`Wijziging "${change.label}" verwerpen?`)) discard(change.key); }}>
                Verwerp "{change.label}"
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="page-grid">
        <Panel title="Leeslijst" icon="check" className="span-8" resource={resource} stale={stale} refreshable={false}>
          {books ? (
            <>
              <div className="book-tabs" role="tablist" aria-label="Leeslijst">
                {tabs.map((entry) => (
                  <button
                    key={entry.id}
                    id={`books-tab-${entry.id}`}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === entry.id}
                    aria-controls="books-tabpanel"
                    className={activeTab === entry.id ? "is-active" : undefined}
                    onClick={() => selectTab(entry.id)}
                  >
                    {entry.label} <span>{filtered ? `${groups[entry.id].length}/${totals[entry.id].length}` : totals[entry.id].length}</span>
                  </button>
                ))}
              </div>

              <div className="book-toolbar">
                <label className="book-search">
                  <span className="visually-hidden">Zoek in je leeslijst</span>
                  <input type="search" value={filters.query} placeholder="Zoek op titel of auteur" onChange={(event) => { setFilters({ ...filters, query: event.target.value }); setVisible(PAGE_SIZE); }} />
                </label>
                {sortable && (
                  <label className="book-sort">
                    <span className="visually-hidden">Sorteren</span>
                    <select value={sort} onChange={(event) => setSort(event.target.value as ReadSort)} aria-label="Sorteren">
                      <option value="score">Hoogste score</option>
                      <option value="endDate">Laatst gelezen</option>
                      <option value="title">Titel A–Z</option>
                      <option value="difference">Meer dan Open Library</option>
                    </select>
                  </label>
                )}
                <button className={`button-ghost book-filter-toggle${showFilters || filters.genre || filters.language || filters.year ? " is-active" : ""}`} type="button" aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>
                  Filters
                </button>
              </div>
              {showFilters && (
                <div className="book-filters">
                  <label>Genre<select value={filters.genre} onChange={(event) => setFilters({ ...filters, genre: event.target.value })}><option value="">Alle</option>{options.genres.map((genre) => <option key={genre} value={genre}>{genre}</option>)}</select></label>
                  <label>Taal<select value={filters.language} onChange={(event) => setFilters({ ...filters, language: event.target.value })}><option value="">Alle</option>{options.languages.map((language) => <option key={language} value={language}>{language}</option>)}</select></label>
                  <label>Gelezen in<select value={filters.year} onChange={(event) => setFilters({ ...filters, year: event.target.value })}><option value="">Alle jaren</option>{options.years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
                </div>
              )}
              {filtered && <button className="button-ghost book-clear" type="button" onClick={() => setFilters(NO_FILTERS)}>Filters wissen</button>}
              {enriching && <p className="book-ok" role="status">Covers, genres, jaartallen en scores worden opgezocht bij Open Library…</p>}

              <section id="books-tabpanel" role="tabpanel" aria-labelledby={`books-tab-${activeTab}`} className="book-section">
                <h3 className="visually-hidden">{tabs.find((entry) => entry.id === activeTab)?.label}</h3>
                {items.length ? (
                  <>
                    <ul className="book-list">{items.slice(0, visible).map((book) => <BookRow key={book.id} {...rowProps(book)} />)}</ul>
                    {items.length > visible && (
                      <button className="button-secondary is-block book-more" type="button" onClick={() => setVisible((value) => value + PAGE_SIZE)}>
                        Toon meer ({items.length - visible})
                      </button>
                    )}
                  </>
                ) : (
                  <p className="empty-state">{filtered ? "Geen boeken met deze filters." : TAB_EMPTY[activeTab]}</p>
                )}
              </section>
            </>
          ) : resource.notConfigured ? (
            <p className="empty-state">Er is nog geen data-repository gekoppeld. Maak de private repo northstar-data aan en zet GITHUB_DATA_TOKEN en GITHUB_DATA_REPO op de server.</p>
          ) : (
            <ResourceState loading={resource.loading} empty="De leeslijst kon niet geladen worden." />
          )}
        </Panel>

        {books && (
          <div className="span-4 side-stack">
            <Panel title="Boek toevoegen" icon="news" resource={resource} stale={stale} refreshable={false}>
              <AddBook books={all} onAdd={(book, confirmDuplicate) => mutate({ type: "add", book: { id: newId(), title: book.title, author: book.author, coverUrl: book.coverUrl, isbn: book.isbn, status: "wil-lezen" }, confirmDuplicate }, `Toegevoegd: ${book.title}`)} />
            </Panel>
            <Panel title="Statistieken" icon="chart" resource={resource} stale={stale} refreshable={false}>
              <dl className="book-stats">
                <div><dt>Gelezen</dt><dd>{stats.readCount}</dd></div>
                <div><dt>Gemiddelde score</dt><dd>{stats.averageScore !== null ? formatScore(stats.averageScore) : "–"}</dd></div>
                {stats.averageDifference !== null && (
                  <div className="book-wide">
                    <dt>Jij tegenover Open Library</dt>
                    <dd>{formatDifference(stats.averageDifference)}</dd>
                    <small>gemiddeld over {stats.compared} {stats.compared === 1 ? "boek" : "boeken"}</small>
                  </div>
                )}
              </dl>
              {stats.perYear.length > 0 && (
                <>
                  <h3 className="book-section-title">Per jaar</h3>
                  <ul className="book-mini">{stats.perYear.map((entry) => <li key={entry.year}><span>{entry.year}</span><span>{entry.count}</span></li>)}</ul>
                </>
              )}
              {stats.favoriteGenres.length > 0 && (
                <>
                  <h3 className="book-section-title">Favoriete genres</h3>
                  <ul className="book-mini">{stats.favoriteGenres.map((entry) => <li key={entry.genre}><span>{entry.genre}</span><span>{entry.count}</span></li>)}</ul>
                </>
              )}
              {stats.top5.length > 0 && (
                <>
                  <h3 className="book-section-title">Top 5</h3>
                  <ol className="book-mini is-ranked">{stats.top5.map((book) => <li key={book.id}><span>{book.title}</span><span>{formatScore(book.score ?? 0)}</span></li>)}</ol>
                </>
              )}
              <button className="button-secondary is-block" type="button" onClick={() => void copyProfile()}>Leesprofiel kopiëren</button>
              {copied && <p className="book-ok" role="status">{copied}</p>}
            </Panel>
          </div>
        )}
      </div>
    </AppShell>
  );
}
