// Daily newsletter ("Dagelijkse nieuwsbrief"), written each morning by the owner's scheduled
// Claude task as JSON into the private data repository (northstar-data), next to books.json:
//   nieuwsbrief/latest.json        the newest edition
//   nieuwsbrief/JJJJ-MM-DD.json    the archive, one file per day
// The server only reads these files through the GitHub Contents API with GITHUB_DATA_TOKEN.
// It does not generate or rewrite anything: it validates the file and passes the edition on.
// The format is documented in docs/nieuwsbrief-formaat.md.

export const NEWSLETTER_TIMEZONE = "Europe/Brussels";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EDITIONS = new Set(["weekdag", "maandag", "vrijdag", "weekend", "update"]);
const LIMITS = { sections: 12, items: 12, bullets: 20, paragraphs: 12, sources: 12, summary: 5, watch: 15, rows: 40, columns: 16 };

function configError() {
  const error = new Error("De nieuwsbriefkoppeling is ongeldig ingesteld.");
  error.status = 500;
  error.kind = "config";
  error.code = "invalid_config";
  error.reason = "invalid-repo";
  return error;
}

function notFound(message) {
  const error = new Error(message);
  error.status = 404;
  return error;
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function upstream(status) {
  const error = new Error("GitHub returned an error status.");
  error.status = 502;
  error.upstreamStatus = status;
  return error;
}

function invalidFile() {
  const error = new Error("De nieuwsbrief in de data-repository heeft geen geldig formaat.");
  error.status = 502;
  error.kind = "invalid-response";
  return error;
}

/** Same token and repository as the reading list; only the folder is configurable. */
export function newsletterConfigFromEnv(env) {
  const token = env.GITHUB_DATA_TOKEN?.trim();
  const repo = env.GITHUB_DATA_REPO?.trim();
  if (!token || !repo) return null;
  const dir = (env.GITHUB_DATA_NEWSLETTER_DIR?.trim() || "nieuwsbrief").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_/-]{1,80}$/.test(dir) || dir.startsWith("/") || dir.split("/").includes("..")) {
    throw configError();
  }
  return { token, repo, dir };
}

export function localDate(timestamp, timeZone = NEWSLETTER_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(timestamp));
}

function isRealDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// ---------- Validation ----------
// The file is written by an automated run, so every field is checked and limited. Unknown fields
// are dropped, invalid optional fields become null, links must be https.

function text(value, max) {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function texts(value, max, limit) {
  return Array.isArray(value) ? value.map((entry) => text(entry, max)).filter(Boolean).slice(0, limit) : [];
}

export function safeUrl(value) {
  if (typeof value !== "string" || value.length > 600) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function sources(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => ({ name: text(entry?.name, 120), url: safeUrl(entry?.url) }))
    .filter((entry) => entry.name && entry.url)
    .slice(0, LIMITS.sources);
}

function table(value) {
  if (!value || typeof value !== "object") return null;
  const columns = texts(value.columns, 40, LIMITS.columns);
  if (!columns.length || !Array.isArray(value.rows)) return null;
  const rows = value.rows
    .filter(Array.isArray)
    .slice(0, LIMITS.rows)
    .map((row) => columns.map((_, index) => text(typeof row[index] === "number" ? String(row[index]) : row[index], 120) ?? ""));
  return rows.length ? { columns, rows } : null;
}

function item(value) {
  const title = text(value?.title, 200);
  if (!title) return null;
  return {
    title,
    verification: text(value.verification, 120),
    body: text(value.body, 3000),
    bullets: texts(value.bullets, 600, LIMITS.bullets),
    why: text(value.why, 1200),
    table: table(value.table),
    sources: sources(value.sources),
  };
}

function section(value) {
  const title = text(value?.title, 120);
  if (!title) return null;
  const items = Array.isArray(value.items) ? value.items.map(item).filter(Boolean).slice(0, LIMITS.items) : [];
  const result = {
    title,
    paragraphs: texts(value.paragraphs, 2000, LIMITS.paragraphs),
    items,
    table: table(value.table),
    tableTitle: text(value.tableTitle, 120),
    bullets: texts(value.bullets, 600, LIMITS.bullets),
    sources: sources(value.sources),
  };
  const empty = !result.paragraphs.length && !result.items.length && !result.table && !result.bullets.length;
  return empty ? null : result;
}

/** Validates and normalises one edition. Throws a 502 error when the file is unusable. */
export function validateNewsletter(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalidFile();
  if (input.version !== 1 || !isRealDate(input.date)) throw invalidFile();
  const title = text(input.title, 200);
  const summary = texts(input.summary, 500, LIMITS.summary);
  const sections = Array.isArray(input.sections) ? input.sections.map(section).filter(Boolean).slice(0, LIMITS.sections) : [];
  if (!title || (!summary.length && !sections.length)) throw invalidFile();
  const publishedAt = typeof input.publishedAt === "string" && !Number.isNaN(Date.parse(input.publishedAt)) ? new Date(input.publishedAt).toISOString() : null;
  const watchlist = Array.isArray(input.watchlist)
    ? input.watchlist
      .map((entry) => ({ when: text(entry?.when, 80), what: text(entry?.what, 400) }))
      .filter((entry) => entry.what)
      .slice(0, LIMITS.watch)
    : [];
  return {
    version: 1,
    date: input.date,
    title,
    edition: EDITIONS.has(input.edition) ? input.edition : null,
    publishedAt,
    docUrl: safeUrl(input.docUrl),
    summary,
    sections,
    watchlist,
    notIncluded: text(input.notIncluded, 1500),
    editorialNotes: text(input.editorialNotes, 2000),
  };
}

function parseFile(content) {
  let json;
  try {
    json = JSON.parse(content);
  } catch {
    throw invalidFile();
  }
  return validateNewsletter(json);
}

// ---------- Service ----------

/**
 * github(path) must return { status, json } for a GET of the file at that path in the data
 * repository. Results are cached per path; when GitHub fails, the last good copy is returned
 * with stale: true instead of an error.
 */
export function createNewsletterService({ github, dir = "nieuwsbrief", now = () => Date.now(), ttlMs = 5 * 60 * 1000 }) {
  const cache = new Map();
  const inFlight = new Map();

  async function load(path) {
    const { status, json } = await github(path);
    if (status === 404) return null;
    if (status !== 200 || typeof json?.content !== "string") throw upstream(status);
    return parseFile(Buffer.from(json.content, "base64").toString("utf8"));
  }

  function respond(newsletter, { stale, updatedAt }) {
    const today = localDate(now());
    return { newsletter, today, isToday: newsletter.date === today, stale, updatedAt };
  }

  async function get({ date = null, refresh = false } = {}) {
    if (date !== null && !isRealDate(date)) throw badRequest("Ongeldige datum; gebruik JJJJ-MM-DD.");
    const path = `${dir}/${date ?? "latest"}.json`;
    const hit = cache.get(path);
    if (!refresh && hit && hit.expiresAt > now()) return respond(hit.newsletter, { stale: false, updatedAt: hit.updatedAt });
    if (inFlight.has(path)) return inFlight.get(path);

    const request = (async () => {
      try {
        const newsletter = await load(path);
        if (!newsletter) {
          cache.delete(path);
          throw notFound(date ? `Er is geen nieuwsbrief van ${date}.` : "Er is nog geen nieuwsbrief gepubliceerd.");
        }
        if (date && newsletter.date !== date) throw invalidFile();
        const updatedAt = new Date(now()).toISOString();
        cache.set(path, { newsletter, updatedAt, expiresAt: now() + ttlMs });
        return respond(newsletter, { stale: false, updatedAt });
      } catch (error) {
        if (error.status !== 404 && hit) return respond(hit.newsletter, { stale: true, updatedAt: hit.updatedAt });
        throw error;
      } finally {
        inFlight.delete(path);
      }
    })();
    inFlight.set(path, request);
    return request;
  }

  return { get };
}
