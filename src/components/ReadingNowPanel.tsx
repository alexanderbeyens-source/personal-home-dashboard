import { useLiveResource } from "../hooks/useLiveResource";
import { daysBetween } from "../books/books";
import { BOOKS_URL } from "../pages/BooksPage";
import type { BooksData } from "../types";
import { Panel, ResourceState } from "./Panel";

// Optional "Nu aan het lezen" widget: books with status "bezig", with cover and how long you
// have been reading. Hidden when no data repository is configured.
export function ReadingNowPanel() {
  const resource = useLiveResource<BooksData>(BOOKS_URL, 10 * 60 * 1000, `${BOOKS_URL}?refresh=1`);
  if (resource.notConfigured) return null;
  const data = resource.data;
  const reading = data ? data.books.filter((book) => book.status === "bezig").sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? "")) : [];

  return (
    <Panel title="Nu aan het lezen" icon="book" className="reading-panel" resource={resource} refreshable={false} stale={data?.stale} moreHref="/boeken" moreLabel="Volledige leeslijst">
      {data ? (
        reading.length ? (
          <ul className="reading-now">
            {reading.slice(0, 3).map((book) => {
              const days = book.startDate ? daysBetween(book.startDate, data.today) : null;
              return (
                <li key={book.id}>
                  {book.coverUrl ? <img className="book-cover is-large" src={book.coverUrl} alt="" loading="lazy" /> : <span className="book-cover is-large is-empty" aria-hidden="true">{book.title.slice(0, 1).toUpperCase()}</span>}
                  <div className="book-main">
                    <strong>{book.title}</strong>
                    <span>{book.author}</span>
                    {days !== null && <small>{days <= 0 ? "Vandaag begonnen" : `Al ${days} ${days === 1 ? "dag" : "dagen"} bezig`}</small>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="empty-state">Je leest nu niets. Kies een boek uit je leeslijst.</p>
        )
      ) : (
        <ResourceState loading={resource.loading} empty="De leeslijst is niet beschikbaar." />
      )}
    </Panel>
  );
}
