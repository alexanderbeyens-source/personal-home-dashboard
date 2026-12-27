// Garmin Connect Personal API (official, read-only, the owner's own account). Endpoints and field
// names follow Garmin's OpenAPI spec and its reference client:
//   https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
//   https://github.com/garmin/connect-personal-api-python
//
// The API key is only sent to the token endpoint and the 24-hour token only to the same fixed
// host. The token is only kept outside memory encrypted (garmin-token-store.js); neither they nor response bodies ever end up in an error.
import { upstreamError } from "./fetch-errors.js";

export const GARMIN_API = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
// Same window as Garmin's own client: a token with less than an hour left is replaced.
const TOKEN_REFRESH_WINDOW_MS = 60 * 60 * 1000;
// A rejected key stays rejected: it only changes with a restart of the server.
const KEY_REJECTED_WAIT_MS = 6 * 60 * 60 * 1000;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const MESSAGES = {
  key_rejected: "Garmin weigert de sleutel. Ze is waarschijnlijk verlopen, verwijderd of fout gekopieerd.",
  token_rejected: "Garmin weigert het toegangstoken. Probeer het later opnieuw of controleer de sleutel.",
  forbidden: "Garmin geeft geen toegang tot dit onderdeel.",
  rate_limited: "Garmin laat even geen aanvragen meer toe (limiet bereikt).",
  unavailable: "Garmin is tijdelijk niet beschikbaar.",
};

function garminError(code, status, extra = {}) {
  return Object.assign(upstreamError(MESSAGES[code], { status }), { code, ...extra });
}

function configError(reason) {
  return Object.assign(new Error("De Garmin-sleutel is ongeldig ingesteld."), {
    status: 500, kind: "config", code: "invalid_config", reason,
  });
}

export function garminConfigFromEnv(env) {
  const apiKey = env.GARMIN_API_KEY?.trim();
  if (!apiKey) return null;
  // Checked here because fetch repeats an invalid header value in its error message.
  if (!/^[\x21-\x7e]+$/.test(apiKey)) throw configError("invalid-garmin-key");
  return { apiKey };
}

// Expiry of a JWT in milliseconds. The signature is not checked: the token is only sent back.
export function tokenExpiry(token) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (Number.isFinite(exp)) return exp * 1000;
  } catch {
    // Falls through: the parse error could repeat part of the token.
  }
  throw upstreamError("Garmin gaf een onverwacht toegangstoken.", { kind: "invalid-response" });
}

export function retryAfterSeconds(value, now) {
  if (!value) return null;
  if (/^\d{1,8}$/.test(value.trim())) return Number(value);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - now) / 1000));
}

// The token endpoint also gives the waiting time in its body; -1 means blocked without an end.
function limitSeconds({ retryAfter, body }, now) {
  const seconds = retryAfterSeconds(retryAfter, now);
  if (seconds !== null) return seconds;
  try {
    const { retryInSeconds } = JSON.parse(body.toString("utf8"));
    if (Number.isFinite(retryInSeconds)) return retryInSeconds < 0 ? 24 * 60 * 60 : Math.ceil(retryInSeconds);
  } catch {
    // No usable body: the caller has a default waiting time.
  }
  return null;
}

// One request to Garmin's fixed host: no redirects, a time limit and a size limit.
export function createGarminRequest({ fetch = globalThis.fetch } = {}) {
  return async ({ method, path, headers, maxBytes }) => {
    const response = await fetch(`${GARMIN_API}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { "user-agent": "NorthstarHomeDashboard/0.1", ...headers },
    });
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) throw upstreamError("Garmin response exceeded the size limit.", { kind: "size" });
      chunks.push(chunk);
    }
    return { status: response.status, body: Buffer.concat(chunks), retryAfter: response.headers.get("retry-after") };
  };
}

// Never retries by itself: every failure goes straight to the caller. With `tokenStore` the token
// survives a restart, and `tokenBudget` decides whether a new one may be requested. An error from
// getting a token has `tokenFailure: true`, and `retryAt` when the budget gives a next moment.
export function createGarminClient({
  apiKey, request = createGarminRequest(), now = () => Date.now(), tokenStore = null, tokenBudget = null, onStoreError = () => {},
}) {
  let token = null;
  let refused = null;
  let keyRejectedAt = null;
  let tokenInFlight = null;

  function check(result, rejectedCode) {
    const { status } = result;
    if (status >= 200 && status < 300) return result;
    if (status === 401) throw garminError(rejectedCode, status);
    if (status === 403) throw garminError(rejectedCode === "key_rejected" ? rejectedCode : "forbidden", status);
    if (status === 429) {
      throw garminError("rate_limited", status, { retryAfterSeconds: limitSeconds(result, now()) });
    }
    throw garminError("unavailable", status);
  }

  async function requestToken() {
    const result = check(await request({
      method: "POST",
      path: TOKEN_PATH,
      headers: { accept: "*/*", authorization: `ApiKey ${apiKey}` },
      maxBytes: 64 * 1024,
    }), "key_rejected");
    const value = result.body.toString("utf8").trim();
    return { value, expiresAt: tokenExpiry(value) };
  }

  const usable = (candidate) => candidate.expiresAt - now() > TOKEN_REFRESH_WINDOW_MS;

  async function storedToken() {
    try {
      const value = await tokenStore?.load();
      if (!value || value === refused) return null;
      const stored = { value, expiresAt: tokenExpiry(value) };
      return usable(stored) ? stored : null;
    } catch (error) {
      onStoreError(error);
      return null;
    }
  }

  async function newToken() {
    const stored = await storedToken();
    if (stored) return stored;
    if (keyRejectedAt !== null && now() - keyRejectedAt < KEY_REJECTED_WAIT_MS) {
      throw garminError("key_rejected", 401, { tokenFailure: true, notRequested: true });
    }
    let retryAt;
    try {
      retryAt = (await tokenBudget?.reserve())?.retryAt;
    } catch (error) {
      throw Object.assign(error, { tokenFailure: true, notRequested: true });
    }
    const release = async () => {
      try {
        await tokenBudget?.release();
      } catch (error) {
        onStoreError(error);
      }
    };
    let fresh;
    try {
      fresh = await requestToken();
    } catch (error) {
      if (error?.code === "key_rejected") {
        // A replaced key may be tried at once after the restart.
        keyRejectedAt = now();
        await release();
        retryAt = undefined;
      }
      throw Object.assign(error, { tokenFailure: true, ...(retryAt ? { retryAt } : {}) });
    }
    await release();
    try {
      await tokenStore?.save(fresh.value);
    } catch (error) {
      onStoreError(error);
    }
    return fresh;
  }

  async function getToken() {
    if (token && usable(token)) return token;
    tokenInFlight ??= newToken().finally(() => { tokenInFlight = null; });
    token = await tokenInFlight;
    return token;
  }

  async function get(path, accept, maxBytes) {
    const current = await getToken();
    const result = await request({
      method: "GET", path, headers: { accept, authorization: `Bearer ${current.value}` }, maxBytes,
    });
    // A revoked token is dropped, so the next call (not this one) asks for a new one.
    if (result.status === 401 && token === current) {
      token = null;
      refused = current.value;
    }
    return check(result, "token_rejected").body;
  }

  async function getJson(path, params) {
    const query = params ? `?${new URLSearchParams(params)}` : "";
    const body = await get(`${path}${query}`, "application/json", MAX_JSON_BYTES);
    if (!body.length) return null;
    try {
      return JSON.parse(body.toString("utf8"));
    } catch {
      throw upstreamError("Garmin returned invalid JSON.", { kind: "invalid-response" });
    }
  }

  const activityId = (id) => {
    if (!/^[1-9]\d{0,18}$/.test(String(id))) throw new Error("Ongeldig activiteitsnummer.");
    return String(id);
  };

  return {
    tokenExpiresAt: async () => (await getToken()).expiresAt,
    sleep: (date) => getJson("/sleep-service/sleep/dailySleep", { date }),
    // Steps and Body Battery together, one entry per day in `data`.
    dailySummaries: (startDate, endDate) => getJson("/usersummary-service/v2/dailysummaries", { startDate, endDate }),
    // HRV, VO2max, fitness age and weight: rationed in garmin-service.js.
    hrvSummaries: (startDate, endDate) => getJson(`/hrv-service/hrv/daily/${startDate}/${endDate}`),
    vo2Max: (startDate, endDate) => getJson(`/metrics-service/metrics/maxmet/daily/${startDate}/${endDate}`),
    fitnessAge: (date) => getJson(`/fitnessage-service/fitnessage/v2/${date}`),
    weight: (startDate, endDate) => getJson(`/weight-service/weight/range/${startDate}/${endDate}`),
    activities: ({ start = 0, limit = 5 } = {}) =>
      getJson("/activitylist-service/activities/search/activities", { start, limit }),
    activity: async (id) => getJson(`/activity-service/activity/${activityId(id)}`),
    activityWorkouts: async (id) => getJson(`/activity-service/activity/${activityId(id)}/workouts`),
    // The original file as uploaded by the watch, in a ZIP.
    activityFile: async (id) =>
      get(`/download-service/files/activity/${activityId(id)}`, "application/zip, application/x-zip-compressed, application/octet-stream", MAX_FILE_BYTES),
  };
}
