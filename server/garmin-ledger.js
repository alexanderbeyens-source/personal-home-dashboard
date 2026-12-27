// When Northstar asked Garmin for the extra data, and until when Garmin asked it to wait. Render
// Free forgets everything in memory when it sleeps, so these times (never health data) are kept
// in the private data repository. Without that repository they stay in memory.
import { upstreamError } from "./fetch-errors.js";

const MAX_ATTEMPTS = 3;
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
  return { rounds: document.rondes.map(time).filter((value) => value !== null), waitUntil: time(document.wachtTot) ?? 0 };
}

/** `github(method, body)` reads and writes the file, or is null to keep the counter in memory. */
export function createGarminLedger({ github = null } = {}) {
  let known = github ? null : { state: { rounds: [], waitUntil: 0 }, sha: null };
  let queue = Promise.resolve();

  async function load() {
    const { status, json } = await github("GET");
    if (status === 404) return { state: { rounds: [], waitUntil: 0 }, sha: null };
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
        const text = `${JSON.stringify({ versie: 1, rondes: next.rounds.map(iso), wachtTot: iso(next.waitUntil) }, null, 2)}\n`;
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
