import { AppShell, type PageProps } from "../components/AppShell";
import { DocLink, NewsletterSectionBody, NotTodayNotice, RichText, SummaryList, editionLabel } from "../components/newsletter";
import { Panel, ResourceState } from "../components/Panel";
import { formatPublishedDate } from "../format";
import { useLiveResource } from "../hooks/useLiveResource";
import type { NewsletterResponse } from "../types";
import { NewsletterTasks } from "../tasks/NewsletterTasks";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function requestedDate() {
  const date = new URLSearchParams(window.location.search).get("datum");
  return date && DATE.test(date) ? date : null;
}

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function NewsletterPage(props: PageProps) {
  const date = requestedDate();
  const url = date ? `/api/newsletter?date=${date}` : "/api/newsletter";
  const resource = useLiveResource<NewsletterResponse>(url, 15 * 60 * 1000, `${url}${date ? "&" : "?"}refresh=1`, { keep: true });
  const data = resource.data;
  const newsletter = data?.newsletter;

  return (
    <AppShell
      {...props}
      title="Dagelijkse nieuwsbrief"
      intro={data
        ? (
          <p>
            {editionLabel(data)}
            {newsletter?.publishedAt ? ` · gepubliceerd ${formatPublishedDate(newsletter.publishedAt)}` : ""}
            {data.stale ? " · de laatst opgehaalde versie wordt getoond" : ""}
          </p>
        )
        : <p>Je persoonlijke nieuwsbrief, elke ochtend samengesteld en met de originele bronnen.</p>}
    >
      {!data || !newsletter ? (
        <Panel title="Nieuwsbrief" icon="news" resource={resource} refreshable={false}>
          <ResourceState loading={resource.loading} empty="De nieuwsbrief is momenteel niet beschikbaar." />
        </Panel>
      ) : (
        <div className="page-grid newsletter-page">
          {!date && <NotTodayNotice data={data} />}
          <Panel title="In 30 seconden" eyebrow={newsletter.title} icon="news" className="span-12" resource={resource} stale={data.stale} refreshable={false}>
            {newsletter.summary.length ? <SummaryList summary={newsletter.summary} /> : <p className="empty-state">Deze editie heeft geen samenvatting.</p>}
            <nav className="newsletter-nav" aria-label="Edities">
              <a href={`/nieuwsbrief?datum=${shiftDate(newsletter.date, -1)}`}>← Vorige dag</a>
              {date && <a href="/nieuwsbrief">Nieuwste editie</a>}
              <DocLink url={newsletter.docUrl}>Open in Claude</DocLink>
            </nav>
          </Panel>

          {/* Your tasks for today and the next days, read live (docs/taken.md, BR-TAAK-19). */}
          {!date && <NewsletterTasks csrfToken={props.csrfToken} />}

          {newsletter.sections.map((section, index) => (
            <Panel key={`${section.title}-${index}`} title={section.title} icon="news" className="span-12" resource={resource} refreshable={false}>
              <NewsletterSectionBody section={section} />
            </Panel>
          ))}

          {newsletter.watchlist.length > 0 && (
            <Panel title="Om op te volgen" icon="calendar" className="span-6" resource={resource} refreshable={false}>
              <ul className="newsletter-watchlist">
                {newsletter.watchlist.map((entry, index) => (
                  <li key={index}>
                    {entry.when && <strong>{entry.when}</strong>}
                    <span><RichText text={entry.what} /></span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {(newsletter.notIncluded || newsletter.editorialNotes) && (
            <Panel title="Redactie" icon="grid" className={newsletter.watchlist.length ? "span-6" : "span-12"} resource={resource} refreshable={false}>
              {newsletter.notIncluded && <p className="newsletter-body"><strong>Niet opgenomen:</strong> <RichText text={newsletter.notIncluded} /></p>}
              {newsletter.editorialNotes && <p className="newsletter-meta"><strong>Redactionele beslissingen:</strong> <RichText text={newsletter.editorialNotes} /></p>}
            </Panel>
          )}
        </div>
      )}
    </AppShell>
  );
}
