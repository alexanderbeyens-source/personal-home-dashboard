import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { formatRelative, formatTime } from "../format";
import type { LiveResource } from "../types";

type Tone = "neutral" | "busy" | "warning" | "error" | "muted";

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function resourceStatus(resource: LiveResource<unknown>, stale: boolean, now: number, loadingText = "Live gegevens laden…"): { tone: Tone; chip: string; detail: string } {
  if (resource.loading && resource.data === null) return { tone: "busy", chip: "Laden…", detail: loadingText };
  if (resource.refreshing) return { tone: "busy", chip: "Vernieuwen…", detail: "Vernieuwen…" };
  if (resource.notConfigured) return { tone: "muted", chip: "Niet geconfigureerd", detail: "Niet geconfigureerd op de server" };
  // The server itself is unreachable: the page explains that once (ConnectionBanner), the card only says what it misses.
  if (resource.error && resource.data === null) return { tone: "error", chip: "Fout", detail: resource.unreachable ? "Niet geladen." : `Laden mislukt: ${resource.error}` };
  if (resource.error && resource.unreachable) {
    return { tone: "warning", chip: "Verouderd", detail: resource.updatedAt ? `Verouderd: je ziet de gegevens van ${formatTime(resource.updatedAt)}.` : "Verouderd: je ziet de laatste gegevens die wel lukten." };
  }
  if (resource.error) {
    const since = resource.updatedAt ? ` Je ziet de gegevens van ${formatTime(resource.updatedAt)}.` : " Je ziet de laatste gegevens die wel lukten.";
    return { tone: "warning", chip: "Vernieuwen mislukt", detail: `Vernieuwen mislukt: ${resource.error}${since}` };
  }
  if (stale) return { tone: "warning", chip: "Verouderd", detail: "Sommige gegevens zijn verouderd; de laatste geslaagde versie wordt getoond" };
  return { tone: "neutral", chip: formatRelative(resource.updatedAt, now), detail: formatRelative(resource.updatedAt, now) };
}

export function Panel({
  title,
  eyebrow,
  icon,
  className = "",
  children,
  resource,
  stale = false,
  moreHref,
  moreLabel = "Alles bekijken",
  headerExtra,
  loadingText,
  keepContentOnError = false,
  fromDevice = false,
  refreshable = true,
  bodyId,
  bodyRole,
  as: Tag = "section",
}: {
  title: string;
  eyebrow?: string;
  icon: IconName;
  className?: string;
  children: ReactNode;
  resource: LiveResource<unknown>;
  stale?: boolean;
  moreHref?: string;
  moreLabel?: string;
  headerExtra?: ReactNode;
  loadingText?: string;
  /** For widgets with parts that load on their own (e.g. the IMIE chart): keep them visible
      after a failure and explain it in one line instead of replacing the content. */
  keepContentOnError?: boolean;
  /** The content is the copy on this device. While the server is unreachable the page's banner
      already says so, so the card must not claim that nothing was loaded. */
  fromDevice?: boolean;
  /** false: no ↻ button, for data that doesn't change by itself during the day, or a second card
      on the same data. It still appears when refreshing failed or the data is stale, to retry. */
  refreshable?: boolean;
  /** id/role for the body, e.g. when tabs in headerExtra control it (it must exist in every state). */
  bodyId?: string;
  bodyRole?: string;
  as?: "section" | "article";
}) {
  const now = useNow();
  const status = fromDevice && resource.unreachable
    ? { tone: "neutral" as Tone, chip: "", detail: "Kopie van dit toestel." }
    : resourceStatus(resource, stale, now, loadingText);
  const headingId = `panel-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  // Loading failed and there is nothing to show: one error block with a retry button instead of
  // the widget's own content, so an empty text ("Geen afspraken…") never reads as a real answer.
  const failed = status.tone === "error" && !keepContentOnError;
  // While the server is unreachable, the page's one "Opnieuw proberen" retries every card.
  const showRefresh = !resource.unreachable && (refreshable || status.tone === "warning" || (status.tone === "error" && keepContentOnError));

  return (
    <Tag className={`panel ${className}`} aria-labelledby={headingId}>
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="panel-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
          <div>
            {eyebrow && <p className="panel-eyebrow">{eyebrow}</p>}
            <h2 id={headingId}>{title}</h2>
          </div>
        </div>
        <div className="panel-actions">
          {/* Fresh data needs no badge: the time sits in the refresh button's tooltip. Only
              loading and unconfigured states get a chip; errors and stale data are explained
              once, in the body. */}
          {(status.tone === "busy" || status.tone === "muted") && (
            <span className={`status-chip tone-${status.tone}`} title={status.detail}>
              {status.tone === "busy" ? <span className="loader" aria-hidden="true" /> : <span className="status-dot" aria-hidden="true" />}
              {status.chip}
            </span>
          )}
          {showRefresh && <button
            className="icon-button panel-refresh"
            type="button"
            aria-label={`${title} vernieuwen`}
            title={status.tone === "neutral" ? `Bijgewerkt ${status.chip} · klik om te vernieuwen` : `${title} vernieuwen`}
            disabled={resource.loading || resource.refreshing}
            onClick={() => void resource.refresh()}
          >
            <Icon name="refresh" size={16} />
          </button>}
        </div>
      </header>
      {headerExtra}
      <p className="visually-hidden" role="status" aria-live="polite">{status.detail}</p>
      {status.tone === "warning" || (status.tone === "error" && keepContentOnError)
        ? <p className={`panel-alert tone-${status.tone}`}>{status.detail}</p>
        : null}
      <div className="panel-body" id={bodyId} role={bodyRole}>
        {failed
          ? resource.unreachable
            ? <EmptyState message="Niet geladen." />
            : <ErrorState message={resource.error ?? ""} onRetry={() => void resource.refresh()} busy={resource.loading || resource.refreshing} />
          : children}
      </div>
      {moreHref && (
        <footer className="panel-footer">
          {/* A link to another site keeps the diagonal arrow; a page of Northstar gets a straight one. */}
          <a className="more-link" href={moreHref}>{moreLabel} <Icon name={/^https?:\/\//.test(moreHref) ? "arrow" : "next"} size={15} /></a>
        </footer>
      )}
    </Tag>
  );
}

/** Loading placeholder or empty text. `lines` and `reserve` let a widget hold roughly the space
    its real content will take, so nothing jumps when the data arrives. `reserve` names a height
    in styles.css (`.reserve-<name>`), so phones and desktop can each get their own height. */
export function ResourceState({
  loading,
  empty,
  loadingLabel = "Gegevens laden",
  lines = 3,
  reserve,
}: {
  loading: boolean;
  empty: string;
  loadingLabel?: string;
  lines?: number;
  reserve?: string;
}) {
  if (loading) {
    return (
      <div className={`skeleton-stack${reserve ? ` reserve-${reserve}` : ""}`} aria-label={loadingLabel}>
        {Array.from({ length: Math.max(1, lines) }, (_, index) => (
          <span key={index} className={`skeleton${index % 3 === 1 ? " short" : ""}`} />
        ))}
      </div>
    );
  }
  return <EmptyState message={empty} />;
}

/** Nothing to show yet: a plain sentence and, when it helps, one action (a button or link). */
export function EmptyState({ message, action }: { message: ReactNode; action?: ReactNode }) {
  return (
    <div className={`state-block${action ? " has-action" : ""}`}>
      <p className="empty-state">{message}</p>
      {action && <div className="state-action">{action}</div>}
    </div>
  );
}

/** Loading failed: what went wrong in one sentence, and a clear way to try again. */
export function ErrorState({ message, onRetry, busy = false }: { message: string; onRetry: () => void; busy?: boolean }) {
  return (
    <div className="state-block is-error">
      <p className="state-title">Laden mislukt</p>
      {message && <p className="state-text">{message}</p>}
      <div className="state-action">
        <button type="button" className="button-secondary" onClick={onRetry} disabled={busy}>
          <Icon name="refresh" size={16} /> {busy ? "Bezig…" : "Opnieuw proberen"}
        </button>
      </div>
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {aside}
    </div>
  );
}
