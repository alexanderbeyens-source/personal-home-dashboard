import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { LOCALE } from "../format";
import type { Newsletter, NewsletterItem, NewsletterResponse, NewsletterSection, NewsletterSource } from "../types";

/**
 * The newsletter text may mark words as **bold**. That is the only markup: everything is
 * rendered as React text, never as HTML.
 */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, index) => (part.startsWith("**") && part.endsWith("**") && part.length > 4
        ? <strong key={index}>{part.slice(2, -2)}</strong>
        : <span key={index}>{part}</span>))}
    </>
  );
}

/** "donderdag 3 december" for a JJJJ-MM-DD date, independent of the browser's time zone. */
export function formatNewsletterDate(date: string) {
  return new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "Vandaag" or the date of the edition, so an older edition is never shown as today's. */
export function editionLabel(data: Pick<NewsletterResponse, "isToday" | "newsletter">) {
  const date = formatNewsletterDate(data.newsletter.date);
  return data.isToday ? `Editie van vandaag · ${date}` : `Editie van ${date}`;
}

export function NotTodayNotice({ data }: { data: NewsletterResponse }) {
  if (data.isToday) return null;
  return (
    <p className="newsletter-notice" role="status">
      De nieuwsbrief van vandaag is nog niet verschenen. Je ziet de editie van {formatNewsletterDate(data.newsletter.date)}.
    </p>
  );
}

function SourceLinks({ sources }: { sources: NewsletterSource[] }) {
  if (!sources.length) return null;
  return (
    <p className="newsletter-sources">
      <strong>Bronnen:</strong>{" "}
      {sources.map((source, index) => (
        <span key={`${source.url}-${index}`}>
          {index > 0 && " · "}
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a>
        </span>
      ))}
    </p>
  );
}

function Bullets({ bullets }: { bullets: string[] }) {
  if (!bullets.length) return null;
  return <ul className="newsletter-bullets">{bullets.map((bullet, index) => <li key={index}><RichText text={bullet} /></li>)}</ul>;
}

export function NewsletterItemCard({ item }: { item: NewsletterItem }) {
  return (
    <article className="newsletter-item">
      <h3>{item.title}</h3>
      {item.verification && <p className="newsletter-verification">{item.verification}</p>}
      {item.body && item.body.split(/\n{2,}/).map((paragraph, index) => <p key={index} className="newsletter-body"><RichText text={paragraph} /></p>)}
      {item.table && <Table table={item.table} title={null} />}
      <Bullets bullets={item.bullets} />
      {item.why && <p className="newsletter-why"><strong>Waarom belangrijk:</strong> <RichText text={item.why} /></p>}
      <SourceLinks sources={item.sources} />
    </article>
  );
}

function Table({ table, title }: { table: NonNullable<NewsletterSection["table"]>; title: string | null }) {
  return (
    <div className="newsletter-table-wrap">
      {title && <h3>{title}</h3>}
      <table className="newsletter-table">
        <thead><tr>{table.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>{row.map((cell, cellIndex) => (cellIndex === 0 ? <th key={cellIndex} scope="row"><RichText text={cell} /></th> : <td key={cellIndex}><RichText text={cell} /></td>))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NewsletterSectionBody({ section }: { section: NewsletterSection }) {
  return (
    <>
      {section.paragraphs.map((paragraph, index) => <p key={index} className="newsletter-body"><RichText text={paragraph} /></p>)}
      {section.items.map((item, index) => <NewsletterItemCard key={`${item.title}-${index}`} item={item} />)}
      {section.table && <Table table={section.table} title={section.tableTitle} />}
      <Bullets bullets={section.bullets} />
      <SourceLinks sources={section.sources} />
    </>
  );
}

export function SummaryList({ summary }: { summary: string[] }) {
  return (
    <ol className="newsletter-summary">
      {summary.map((point, index) => (
        <li key={index}>
          <span className="story-rank" aria-hidden="true">{index + 1}</span>
          <p><RichText text={point} /></p>
        </li>
      ))}
    </ol>
  );
}

/** Headlines of the items, used on the dashboard under "In 30 seconden". */
export function headlines(newsletter: Newsletter, limit: number) {
  return newsletter.sections.flatMap((section) => section.items.map((item) => ({ section: section.title, title: item.title }))).slice(0, limit);
}

export function DocLink({ url, children }: { url: string | null; children: ReactNode }) {
  if (!url) return null;
  return (
    <a className="source-link" href={url} target="_blank" rel="noopener noreferrer">
      {children} <Icon name="arrow" size={14} className="inline-icon" />
    </a>
  );
}
