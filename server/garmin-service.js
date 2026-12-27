// Garmin widget (GET /api/garmin): sleep, Body Battery, steps and the latest activities from the
// Personal API client in garmin.js. Everything stays in memory; missing values stay null.
import { localDate } from "./health.js";

const MINUTE = 60 * 1000;
const TTL_MS = 30 * MINUTE;
// The refresh button asks Garmin again at most this often.
const MIN_REFRESH_MS = 5 * MINUTE;
const RETRY_MS = 5 * MINUTE;
const LIMIT_WAIT_MS = 15 * MINUTE;
const MAX_LIMIT_WAIT_MS = 24 * 60 * MINUTE;
const ACTIVITY_LIMIT = 5;
export const GARMIN_TIMEZONE = "Europe/Brussels";

const number = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const positive = (value) => number(value) || null;

function previousDay(date) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

export function mapSleep(record) {
  const seconds = positive(record?.sleepTimeSeconds);
  if (seconds === null || typeof record.calendarDate !== "string") return null;
  return {
    date: record.calendarDate,
    seconds,
    deepSeconds: number(record.deepSleepSeconds),
    lightSeconds: number(record.lightSleepSeconds),
    remSeconds: number(record.remSleepSeconds),
    awakeSeconds: number(record.awakeSleepSeconds),
  };
}

// The newest day that has a value, for steps and Body Battery separately.
export function mapDailySummaries(document) {
  const days = (Array.isArray(document?.data) ? document.data : [])
    .filter((day) => typeof day?.calendarDate === "string")
    .sort((first, second) => second.calendarDate.localeCompare(first.calendarDate));
  const battery = days.find((day) => number(day.bodyBattery?.latestValue) !== null);
  const steps = days.find((day) => number(day.movement?.steps?.value) !== null);
  return {
    bodyBattery: battery ? {
      date: battery.calendarDate,
      value: battery.bodyBattery.latestValue,
      highest: number(battery.bodyBattery.maxValue),
      lowest: number(battery.bodyBattery.minValue),
    } : null,
    steps: steps ? {
      date: steps.calendarDate,
      value: steps.movement.steps.value,
      goal: positive(steps.movement.steps.goal),
    } : null,
  };
}

export function mapGarminActivities(records) {
  return (Array.isArray(records) ? records : [])
    .filter((record) => record?.activityId && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(record.startTimeLocal ?? ""))
    .slice(0, ACTIVITY_LIMIT)
    .map((record) => ({
      id: String(record.activityId),
      name: typeof record.activityName === "string" && record.activityName.trim() ? record.activityName.trim().slice(0, 80) : null,
      type: typeof record.activityType?.typeKey === "string" ? record.activityType.typeKey : null,
      // Safari only reads the date with a "T".
      start: record.startTimeLocal.replace(" ", "T"),
      movingSeconds: positive(record.movingDuration) ?? positive(record.duration),
      distanceMeters: positive(record.distance),
      averageHr: positive(record.averageHR),
      calories: positive(record.calories),
      trainingLoad: null,
    }));
}

const clock = (time) => new Intl.DateTimeFormat("nl-BE", { timeZone: GARMIN_TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(time));

// Fixed texts per kind of failure; never upstream text.
function explain(code, retryAt) {
  if (code === "key_rejected") return "Je Garmin-sleutel is verlopen of ongeldig. Maak een nieuwe in Garmin Connect en vervang GARMIN_API_KEY op de server.";
  if (code === "rate_limited") return `De limiet van Garmin is bereikt. Northstar vraagt niets meer op tot ${clock(retryAt)}.`;
  if (code === "forbidden") return "Garmin geeft geen toegang tot deze gegevens.";
  return `Garmin is tijdelijk niet beschikbaar. Opnieuw proberen kan vanaf ${clock(retryAt)}.`;
}

function waitAfter(error) {
  if (error?.code === "rate_limited") {
    return Math.min(MAX_LIMIT_WAIT_MS, Math.max(LIMIT_WAIT_MS, (error.retryAfterSeconds ?? 0) * 1000));
  }
  return RETRY_MS;
}

const PARTS = {
  sleep: { label: "Slaap", load: async (client, today) => mapSleep(await client.sleep(today)) },
  daily: { label: "Body Battery en stappen", load: async (client, today) => mapDailySummaries(await client.dailySummaries(previousDay(today), today)) },
  activities: { label: "Activiteiten", load: async (client) => mapGarminActivities(await client.activities({ limit: ACTIVITY_LIMIT })) },
};

// `client` comes from createGarminClient. Garmin is only called from get(), so only for a
// signed-in request; a failure is remembered and not retried before its waiting time is over.
export function createGarminService({ client, now = () => Date.now(), onError = () => {} }) {
  const parts = Object.fromEntries(Object.keys(PARTS).map((id) => [id, { value: undefined, fetchedAt: null, error: null }]));
  let lastAttempt = null;
  let nextAttempt = 0;
  let blockedUntil = 0;
  let inFlight = null;

  async function load() {
    const started = now();
    const today = localDate(started, GARMIN_TIMEZONE);
    lastAttempt = started;
    const failures = [];
    const fail = (id, error) => {
      parts[id].error = { code: error?.code ?? null };
      failures.push(error);
      onError(id, error);
    };
    try {
      // First the token: a rejected key then costs one request instead of three.
      await client.tokenExpiresAt();
      await Promise.all(Object.entries(PARTS).map(async ([id, part]) => {
        try {
          parts[id] = { value: await part.load(client, today), fetchedAt: now(), error: null };
        } catch (error) {
          fail(id, error);
        }
      }));
    } catch (error) {
      for (const id of Object.keys(PARTS)) parts[id].error = { code: error?.code ?? null };
      failures.push(error);
      onError("token", error);
    }
    const wait = failures.length ? Math.max(...failures.map(waitAfter)) : TTL_MS;
    nextAttempt = now() + wait;
    if (failures.some((error) => error?.code === "rate_limited")) blockedUntil = nextAttempt;
  }

  async function get({ refresh = false } = {}) {
    const time = now();
    const due = time >= nextAttempt || (refresh && time - lastAttempt >= MIN_REFRESH_MS);
    if (!inFlight && due && time >= blockedUntil) inFlight = load().finally(() => { inFlight = null; });
    if (inFlight) await inFlight;

    const entries = Object.entries(parts);
    const failed = entries.filter(([, part]) => part.error);
    if (entries.every(([, part]) => part.fetchedAt === null)) {
      const code = (failed.find(([, part]) => part.error.code === "rate_limited") ?? failed[0])?.[1].error.code;
      throw Object.assign(new Error(explain(code, nextAttempt)), { status: 502, code: "garmin_unavailable" });
    }
    // One line per cause, naming the parts it concerns.
    const causes = new Map();
    for (const [id, part] of failed) {
      const message = explain(part.error.code, nextAttempt);
      causes.set(message, [...(causes.get(message) ?? []), PARTS[id].label]);
    }
    return {
      today: localDate(time, GARMIN_TIMEZONE),
      sleep: parts.sleep.value ?? null,
      bodyBattery: parts.daily.value?.bodyBattery ?? null,
      steps: parts.daily.value?.steps ?? null,
      activities: parts.activities.value ?? null,
      warnings: [...causes].map(([message, labels]) => ({ source: labels.length === entries.length ? "Garmin" : labels.join(", "), message })),
      stale: failed.some(([, part]) => part.fetchedAt !== null),
      updatedAt: new Date(Math.min(...entries.filter(([, part]) => part.fetchedAt !== null).map(([, part]) => part.fetchedAt))).toISOString(),
    };
  }

  return { get };
}
