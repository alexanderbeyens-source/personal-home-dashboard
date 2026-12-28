// When Northstar asked Garmin for the extra data, and until when Garmin asked it to wait. Render
// Free forgets everything in memory when it sleeps, so these times (never health data) are kept
// in the private data repository. Without that repository they stay in memory.
import { upstreamError } from "./fetch-errors.js";

const MAX_ATTEMPTS = 3;
const HOUR = 60 * 60 * 1000;
// Garmin publishes no number; users report 5 token requests a day, failed ones included. Three
// leaves room for scripts/garmin-test.js.
export const MAX_TOKEN_REQUESTS = 3;
export const TOKEN_FAILURE_WAIT_MS = 6 * HOUR;
export const LEDGER_PATH = "garmin/aanvragen.json";

const time = (value) => {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? null : parsed;
};
const iso = (value) => (value ? new Date(value).toISOString() : null);

function parse(text) {
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    document = null;
  }
  // An unreadable counter must not silently become "nothing asked yet".
  if (!Array.isArray(document?.rondes)) throw upstreamError("The Garmin counter is not readable.", { kind: "parse" });
  const times = (values) => (Array.isArray(values) ? values.map(time).filter((value) => value !== null) : []);
  return {
    rounds: times(document.rondes),
    // A limit on reading data. The older field "wachtTot" also held limits on token requests, and
    // no data had been read by then, so it counts as one of those.
    waitUntil: time(document.gegevensWachtTot) ?? 0,
    tokenRequests: times(document.tokenaanvragen),
    tokenWaitUntil: Math.max(time(document.tokenWachtTot) ?? 0, time(document.wachtTot) ?? 0),
  };
}

const EMPTY = { rounds: [], waitUntil: 0, tokenRequests: [], tokenWaitUntil: 0 };

/** `github(method, body)` reads and writes the file, or is null to keep the counter in memory. */
export function createGarminLedger({ github = null } = {}) {
  let known = github ? null : { state: EMPTY, sha: null };
  let queue = Promise.resolve();

  async function load() {
    const { status, json } = await github("GET");
    if (status === 404) return { state: EMPTY, sha: null };
    if (status !== 200 || typeof json?.sha !== "string") throw upstreamError("GitHub returned an error status.", { status });
    return { state: parse(Buffer.from(json.content ?? "", "base64").toString("utf8")), sha: json.sha };
  }

  async function read() {
    known ??= await load();
    return known.state;
  }

  /** change(state) returns the new state, or null to leave it. Resolves to whether it was stored. */
  function update(change) {
    const run = queue.then(async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const next = change(await read());
        if (!next) return false;
        if (!github) {
          known = { state: next, sha: null };
          return true;
        }
        const text = `${JSON.stringify({
          versie: 1,
          rondes: next.rounds.map(iso),
          gegevensWachtTot: iso(next.waitUntil),
          tokenaanvragen: next.tokenRequests.map(iso),
          tokenWachtTot: iso(next.tokenWaitUntil),
        }, null, 2)}\n`;
        const { status, json } = await github("PUT", {
          message: "Garmin-aanvraag geteld via Northstar",
          content: Buffer.from(text).toString("base64"),
          ...(known.sha ? { sha: known.sha } : {}),
        });
        if (status === 200 || status === 201) {
          known = typeof json?.content?.sha === "string" ? { state: next, sha: json.content.sha } : null;
          return true;
        }
        known = null;
        // Changed elsewhere in between: read again and decide again.
        if (status !== 409 && status !== 422) throw upstreamError("GitHub returned an error status.", { status });
      }
      throw upstreamError("GitHub kept refusing the change.", { status: 409 });
    });
    queue = run.catch(() => {});
    return run;
  }

  return { read, update };
}

// When the next token request is allowed; 0 or a past time means now.
function nextTokenRequest({ waitUntil, tokenRequests, tokenWaitUntil }, time) {
  const recent = tokenRequests.filter((request) => time - request < 24 * HOUR).sort((first, second) => first - second);
  const full = recent.length >= MAX_TOKEN_REQUESTS ? recent.at(-MAX_TOKEN_REQUESTS) + 24 * HOUR : 0;
  return Math.max(waitUntil, tokenWaitUntil, full);
}

/** Limits how often the client may ask Garmin for a token, also across restarts. */
export function createTokenBudget({ ledger, now = () => Date.now() }) {
  // Counted before asking, with the waiting time already set: a crash halfway cannot cost more.
  async function reserve() {
    const time = now();
    let allowedFrom = 0;
    let reserved;
    try {
      reserved = await ledger.update((state) => {
        allowedFrom = nextTokenRequest(state, time);
        if (allowedFrom > time) return null;
        const tokenRequests = [...state.tokenRequests.filter((request) => time - request < 24 * HOUR), time];
        const next = { ...state, tokenRequests, tokenWaitUntil: time + TOKEN_FAILURE_WAIT_MS };
        allowedFrom = nextTokenRequest(next, time);
        return next;
      });
    } catch (error) {
      throw Object.assign(upstreamError("The Garmin counter is not available.", { status: error?.upstreamStatus }), { code: "counter_unavailable" });
    }
    if (!reserved) throw Object.assign(new Error("No Garmin token request allowed yet."), { code: "token_wait", retryAt: allowedFrom });
    return { retryAt: allowedFrom };
  }

  const release = () => ledger.update((state) => (state.tokenWaitUntil ? { ...state, tokenWaitUntil: 0 } : null));

  return { reserve, release };
}
