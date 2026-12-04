import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { Panel, ResourceState } from "../components/Panel";
import { LOCALE } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import {
  NO_FILTERS,
  OPERATION_PATHS,
  STATUS_LABELS,
  applyLocally,
  bookStats,
  daysBetween,
  filterBooks,
  filterOptions,
  findDuplicate,
  formatScore,
  groupBooks,
  loadPending,
  operationBody,
  parseScoreInput,
  pendingBookIds,
  readingProfile,
  savePending,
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

  return { resource, books, today, pending, busy, mutate, retryAll, discard, stale: base?.stale ?? false };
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
              <Cover url={result.coverUrl} />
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

function Cover({ url, size = "small" }: { url: string | null; size?: "small" | "large" }) {
  return url
    ? <img className={`book-cover is-${size}`} src={url} alt="" loading="lazy" />
    : <span className={`book-cover is-${size} is-empty`} aria-hidden="true" />;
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
    onSave({
      title: form.title.trim(),
      author: form.author.trim(),
      status: form.status,
      score: scored ? parsed.score : null,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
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
      <label>Genres / tags<input value={form.tags} placeholder="sci-fi, thriller" onChange={set("tags")} /></label>
      <label>
        Taal
        <select value={form.language} onChange={set("language")}>
          {LANGUAGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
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

function BookRow({ book, today, unsaved, onStart, onFinish, onSave, onDelete }: {
  book: Book;
  today: string;
  unsaved: boolean;
  onStart: () => void;
  onFinish: (score: number | null) => void;
  onSave: (changes: Partial<Book>) => void;
  onDelete: () => void;
}) {
  const [mode, setMode] = useState<"view" | "finish" | "edit">("view");
  const meta: string[] = [];
  if (book.status === "bezig" && book.startDate) {
    const days = daysBetween(book.startDate, today);
    meta.push(days <= 0 ? "vandaag begonnen" : `${days} ${days === 1 ? "dag" : "dagen"} bezig`);
  }
  if ((book.status === "gelezen" || book.status === "gestopt") && book.endDate) meta.push(formatDate(book.endDate));
  if (book.tags.length) meta.push(book.tags.join(", "));
  return (
    <li className={`book-row${unsaved ? " is-unsaved" : ""}`}>
      <div className="book-line">
        <Cover url={book.coverUrl} />
        <div className="book-main">
          <strong>{book.title}</strong>
          <span>{book.author}</span>
          {meta.length > 0 && <small>{meta.join(" · ")}</small>}
          {unsaved && <small className="book-unsaved">niet opgeslagen</small>}
        </div>
        {book.score !== null && <span className="book-score" aria-label={`Score ${formatScore(book.score)}`}>{formatScore(book.score)}</span>}
      </div>
      {mode === "view" && (
        <div className="book-actions">
          {(book.status === "wil-lezen" || book.status === "gestopt") && <button className="button-ghost" type="button" onClick={onStart}>Begonnen</button>}
          {book.status === "bezig" && <button className="button-ghost" type="button" onClick={() => setMode("finish")}>Uitgelezen</button>}
          <button className="button-ghost" type="button" onClick={() => setMode("edit")} aria-label={`${book.title} bewerken`}>Bewerken</button>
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
    </li>
  );
}

// ---------- Pagina ----------

export function BooksPage(props: PageProps) {
  const { resource, books, today, pending, busy, mutate, retryAll, discard, stale } = useBooks(props.csrfToken);
  const [filters, setFilters] = useState<BookFilters>(NO_FILTERS);
  const [sort, setSort] = useState<ReadSort>("score");
  const [copied, setCopied] = useState<string | null>(null);

  const all = useMemo(() => books ?? [], [books]);
  const options = useMemo(() => filterOptions(all), [all]);
  const groups = useMemo(() => groupBooks(filterBooks(all, filters), sort), [all, filters, sort]);
  const stats = useMemo(() => bookStats(all), [all]);
  const unsavedIds = pendingBookIds(pending.filter((change) => change.error !== null || !busy.has(change.key)));
  const failed = pending.filter((change) => change.error !== null);
  const filtered = filters.tag || filters.language || filters.year;

  const rowProps = (book: Book) => ({
    book,
    today,
    unsaved: unsavedIds.has(book.id),
    onStart: () => mutate({ type: "start", id: book.id }, `Begonnen: ${book.title}`),
    onFinish: (score: number | null) => mutate({ type: "finish", id: book.id, score }, `Uitgelezen: ${book.title}`),
    onSave: (changes: Partial<Book>) => mutate({ type: "update", id: book.id, changes }, `Gewijzigd: ${book.title}`),
    onDelete: () => mutate({ type: "delete", id: book.id }, `Verwijderd: ${book.title}`),
  });

  const sections: { id: string; title: string; items: Book[]; empty: string }[] = [
    { id: "reading", title: "Bezig", items: groups.reading, empty: "Je leest nu niets." },
    { id: "wanted", title: "Wil lezen", items: groups.wanted, empty: "Nog geen boeken op je verlanglijst." },
    { id: "read", title: "Gelezen", items: groups.read, empty: "Nog geen gelezen boeken." },
    ...(groups.stopped.length ? [{ id: "stopped", title: "Gestopt", items: groups.stopped, empty: "" }] : []),
  ];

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
        {books && (
          <Panel title="Boek toevoegen" icon="news" className="span-12" resource={resource} stale={stale}>
            <AddBook books={all} onAdd={(book, confirmDuplicate) => mutate({ type: "add", book: { id: newId(), title: book.title, author: book.author, coverUrl: book.coverUrl, isbn: book.isbn, status: "wil-lezen" }, confirmDuplicate }, `Toegevoegd: ${book.title}`)} />
          </Panel>
        )}

        <Panel title="Leeslijst" icon="check" className="span-8" resource={resource} stale={stale}>
          {books ? (
            <>
              <div className="book-filters">
                <label>Genre<select value={filters.tag} onChange={(event) => setFilters({ ...filters, tag: event.target.value })}><option value="">Alle</option>{options.tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}</select></label>
                <label>Taal<select value={filters.language} onChange={(event) => setFilters({ ...filters, language: event.target.value })}><option value="">Alle</option>{options.languages.map((language) => <option key={language} value={language}>{language}</option>)}</select></label>
                <label>Jaar<select value={filters.year} onChange={(event) => setFilters({ ...filters, year: event.target.value })}><option value="">Alle</option>{options.years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
                <label>Gelezen sorteren<select value={sort} onChange={(event) => setSort(event.target.value as ReadSort)}><option value="score">Op score</option><option value="endDate">Op einddatum</option><option value="title">Op titel</option></select></label>
              </div>
              {filtered && <button className="button-ghost book-clear" type="button" onClick={() => setFilters(NO_FILTERS)}>Filters wissen</button>}
              {sections.map((section) => (
                <section key={section.id} className="book-section" aria-labelledby={`books-${section.id}`}>
                  <h3 id={`books-${section.id}`} className="book-section-title">{section.title} <span>{section.items.length}</span></h3>
                  {section.items.length ? (
                    <ul className="book-list">{section.items.map((book) => <BookRow key={book.id} {...rowProps(book)} />)}</ul>
                  ) : (
                    <p className="empty-state">{filtered ? "Geen boeken met deze filters." : section.empty}</p>
                  )}
                </section>
              ))}
            </>
          ) : resource.notConfigured ? (
            <p className="empty-state">Er is nog geen data-repository gekoppeld. Maak de private repo northstar-data aan en zet GITHUB_DATA_TOKEN en GITHUB_DATA_REPO op de server.</p>
          ) : (
            <ResourceState loading={resource.loading} empty="De leeslijst kon niet geladen worden." />
          )}
        </Panel>

        {books && (
          <Panel title="Statistieken" icon="chart" className="span-4" resource={resource} stale={stale}>
            <dl className="book-stats">
              <div><dt>Gelezen</dt><dd>{stats.readCount}</dd></div>
              <div><dt>Gemiddelde score</dt><dd>{stats.averageScore !== null ? formatScore(stats.averageScore) : "–"}</dd></div>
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
                <ul className="book-mini">{stats.favoriteGenres.map((entry) => <li key={entry.tag}><span>{entry.tag}</span><span>{entry.count}</span></li>)}</ul>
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
        )}
      </div>
    </AppShell>
  );
}
