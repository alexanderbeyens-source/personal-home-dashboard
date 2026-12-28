// Garmin widget: data from the Personal API client in garmin.js. Everything stays in memory and
// missing values stay null.
//   GET /api/garmin        sleep, Body Battery, steps, stress and activities (three calls, 30 min)
//   GET /api/garmin/extra  HRV, VO2max, fitness age and weight (four calls together, rationed by
//                          the owner's rule: at most 4 rounds a day, at least an hour apart)
import { createGarminLedger } from "./garmin-ledger.js";
import { localDate } from "./health.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const TTL_MS = 30 * MINUTE;
// The refresh button asks Garmin again at most this often.
const MIN_REFRESH_MS = 5 * MINUTE;
const RETRY_MS = 5 * MINUTE;
const LIMIT_WAIT_MS = 15 * MINUTE;
const MAX_LIMIT_WAIT_MS = 24 * HOUR;
const ACTIVITY_LIMIT = 5;
export const MAX_EXTRA_ROUNDS = 4;
export const EXTRA_GAP_MS = HOUR;
export const GARMIN_TIMEZONE = "Europe/Brussels";

const number = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const positive = (value) => number(value) || null;
const list = (value) => (Array.isArray(value) ? value : []);
const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value);

function addDays(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function mondayOf(date) {
  return addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/* ---------- Mapping: the three standard calls ---------- */

export function mapSleep(record) {
  const seconds = positive(record?.sleepTimeSeconds);
  if (seconds === null || !isDate(record.calendarDate)) return null;
  return {
    date: record.calendarDate,
    seconds,
    deepSeconds: number(record.deepSleepSeconds),
    lightSeconds: number(record.lightSleepSeconds),
    remSeconds: number(record.remSleepSeconds),
    awakeSeconds: number(record.awakeSleepSeconds),
  };
}

const clockTime = (minutes) => {
  const value = number(minutes);
  if (value === null) return null;
  return `${String(Math.floor(value / 60) % 24).padStart(2, "0")}:${String(Math.round(value) % 60).padStart(2, "0")}`;
};

// Advice for the upcoming night. Garmin documents the bedtimes as minutes since midnight but gives
// no unit for the need itself: only a value that is a believable night in minutes is used.
export function mapTonight(record) {
  const next = record?.nextSleepNeed;
  const need = number(next?.actual);
  const tonight = {
    needMinutes: need !== null && need >= 180 && need <= 900 ? need : null,
    bedtimeFrom: clockTime(next?.recommendedBedtimeStartMins),
    bedtimeTo: clockTime(next?.recommendedBedtimeEndMins),
  };
  return Object.values(tonight).some((value) => value !== null) ? tonight : null;
}

const STRESS_LEVELS = ["calm", "balanced", "stressful", "very_stressful"];

// The newest day that has a value, for each metric separately. `today` sets the week of the
// intensity minutes (from Monday; Garmin counts a vigorous minute twice).
export function mapDailySummaries(document, today) {
  const days = list(document?.data)
    .filter((day) => isDate(day?.calendarDate))
    .sort((first, second) => second.calendarDate.localeCompare(first.calendarDate));
  const newest = (pick, map) => {
    const day = days.find((entry) => number(pick(entry)) !== null);
    return day ? { date: day.calendarDate, value: pick(day), ...map?.(day) } : null;
  };
  const week = days.filter((day) => day.calendarDate >= mondayOf(today)
    && (number(day.intensityMinutes?.moderate) !== null || number(day.intensityMinutes?.vigorous) !== null));
  return {
    bodyBattery: newest((day) => day.bodyBattery?.latestValue, (day) => ({
      highest: number(day.bodyBattery.maxValue),
      lowest: number(day.bodyBattery.minValue),
    })),
    steps: newest((day) => day.movement?.steps?.value, (day) => ({ goal: positive(day.movement.steps.goal) })),
    restingHr: newest((day) => positive(day.heartRate?.restingValue)),
    stress: newest((day) => day.stress?.avgLevel, (day) => {
      const level = String(day.stress.qualifier ?? "").toLowerCase().replace(/_awake$/, "");
      return { level: STRESS_LEVELS.includes(level) ? level : null };
    }),
    intensity: week.length ? {
      minutes: week.reduce((total, { intensityMinutes }) => total + (number(intensityMinutes.moderate) ?? 0) + 2 * (number(intensityMinutes.vigorous) ?? 0), 0),
      goal: positive(week[0].intensityMinutes.goal),
    } : null,
  };
}

// "BARBELL_BENCH_PRESS" → "Barbell bench press"; Garmin's names are English.
export function exerciseLabel(set) {
  const key = [set.subCategory, set.category].find((value) => typeof value === "string" && value && value.toUpperCase() !== "UNKNOWN");
  if (!key) return "Onbekende oefening";
  const text = key.replaceAll("_", " ").toLowerCase().trim().slice(0, 60);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Totals per exercise; Garmin gives weights in grams.
export function mapExercises(sets) {
  const kilos = (grams) => (positive(grams) === null ? null : grams / 1000);
  return list(sets)
    .filter((set) => positive(set?.sets) !== null || positive(set?.reps) !== null)
    .slice(0, 30)
    .map((set) => ({
      name: exerciseLabel(set),
      sets: positive(set.sets),
      reps: positive(set.reps),
      maxKg: kilos(set.maxWeight),
      volumeKg: kilos(set.volume),
    }));
}

export function mapGarminActivities(records) {
  return list(records)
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
      exercises: mapExercises(record.summarizedExerciseSets),
    }));
}

/* ---------- Mapping: the rationed calls ---------- */

export function mapHrv(document) {
  const latest = list(document?.hrvSummaries)
    .filter((entry) => isDate(entry?.calendarDate) && positive(entry.lastNightAvg) !== null)
    .sort((first, second) => second.calendarDate.localeCompare(first.calendarDate))[0];
  if (!latest) return null;
  return {
    date: latest.calendarDate,
    lastNight: latest.lastNightAvg,
    weekly: positive(latest.weeklyAvg),
    normalLow: positive(latest.baseline?.balancedLow),
    normalHigh: positive(latest.baseline?.balancedUpper),
    status: ["POOR", "LOW", "UNBALANCED", "BALANCED"].includes(latest.status) ? latest.status : null,
  };
}

export function mapVo2Max(records) {
  const latest = (sport) => {
    const values = list(records)
      .map((record) => record?.[sport])
      .filter((entry) => isDate(entry?.calendarDate) && (positive(entry.vo2MaxPreciseValue) ?? positive(entry.vo2MaxValue)) !== null)
      .sort((first, second) => second.calendarDate.localeCompare(first.calendarDate));
    return values[0] ? { date: values[0].calendarDate, value: positive(values[0].vo2MaxPreciseValue) ?? values[0].vo2MaxValue } : null;
  };
  const result = { general: latest("generic"), cycling: latest("cycling") };
  return result.general || result.cycling ? result : null;
}

export function mapFitnessAge(document) {
  // The specification says a list; a single object is accepted too.
  const record = Array.isArray(document) ? document[0] : document;
  const value = positive(record?.fitnessAge);
  if (value === null) return null;
  return { value, actualAge: positive(record.chronologicalAge), achievable: positive(record.achievableFitnessAge) };
}

// The specification gives kilograms for the weight and no unit for muscle and bone mass. Nobody has
// 1000 kg of either, so such a value can only be grams.
const mass = (value) => (positive(value) === null ? null : value >= 1000 ? value / 1000 : value);

export function mapWeight(document) {
  const entries = list(document?.dailyWeightSummaries)
    .map((day) => day?.latestWeight)
    .concat(document?.previousDateWeight ?? [])
    .filter((entry) => isDate(entry?.calendarDate) && mass(entry.weight) !== null)
    .sort((first, second) => second.calendarDate.localeCompare(first.calendarDate));
  const latest = entries[0];
  if (!latest) return null;
  const oldest = entries.at(-1);
  return {
    date: latest.calendarDate,
    kg: mass(latest.weight),
    change: oldest.calendarDate !== latest.calendarDate
      ? { kg: mass(latest.weight) - mass(oldest.weight), since: oldest.calendarDate } : null,
    bmi: positive(latest.bmi),
    fatPercent: positive(latest.bodyFat),
    waterPercent: positive(latest.bodyWater),
    muscleKg: mass(latest.muscleMass),
    boneKg: mass(latest.boneMass),
  };
}

/* ---------- Texts ---------- */

// "14:35", or "morgen 00:00" / "ma 29 dec 08:00" on another day.
export function moment(time, currentTime) {
  const format = (options) => new Intl.DateTimeFormat("nl-BE", { timeZone: GARMIN_TIMEZONE, ...options }).format(new Date(time));
  const clock = format({ hour: "2-digit", minute: "2-digit" });
  const day = localDate(time, GARMIN_TIMEZONE);
  const today = localDate(currentTime, GARMIN_TIMEZONE);
  if (day === today) return clock;
  if (day === addDays(today, 1)) return `morgen ${clock}`;
  return `${format({ weekday: "short", day: "numeric", month: "short" })} ${clock}`;
}

const KEY_MESSAGE = "Je Garmin-sleutel is verlopen of ongeldig. Maak een nieuwe in Garmin Connect en vervang GARMIN_API_KEY op de server.";

const COUNTER_MESSAGE = "Northstar kon niet nagaan hoe vaak er al is opgehaald, en vraagt daarom niets op.";

function codeOf(error) {
  if (error?.tokenFailure && !["key_rejected", "rate_limited", "counter_unavailable", "token_missing", "token_store_unavailable"].includes(error.code)) return "token_unavailable";
  return error?.code ?? null;
}

// Fixed texts per kind of failure; never upstream text.
function explain(code, retryAt, currentTime) {
  if (code === "key_rejected") return KEY_MESSAGE;
  if (code === "rate_limited") return `De limiet van Garmin is bereikt. Northstar vraagt niets meer op tot ${moment(retryAt, currentTime)}.`;
  if (code === "forbidden") return "Garmin geeft geen toegang tot deze gegevens.";
  if (code === "token_unavailable") return `Garmin geeft Northstar nu geen toegangstoken. Dit is een bekend probleem bij servers zoals Render. Volgende poging vanaf ${moment(retryAt, currentTime)}.`;
  if (code === "token_missing") return "Je iPhone heeft nog geen geldig Garmin-token doorgegeven. Start de Opdracht 'Garmin-token'.";
  if (code === "token_store_unavailable") return "Northstar kan het bewaarde Garmin-token nu niet lezen. Probeer het over enkele minuten opnieuw.";
  if (code === "counter_unavailable") return COUNTER_MESSAGE;
  return `Garmin is tijdelijk niet beschikbaar. Opnieuw proberen kan vanaf ${moment(retryAt, currentTime)}.`;
}

function waitAfter(error, time) {
  // The client's token budget can ask for a longer wait.
  const budget = error?.retryAt ? error.retryAt - time : 0;
  if (error?.code === "rate_limited") {
    return Math.max(budget, Math.min(MAX_LIMIT_WAIT_MS, Math.max(LIMIT_WAIT_MS, (error.retryAfterSeconds ?? 0) * 1000)));
  }
  return Math.max(RETRY_MS, budget);
}

/* ---------- Service ---------- */

const PARTS = {
  sleep: {
    label: "Slaap",
    load: async (client, today) => {
      const record = await client.sleep(today);
      return { sleep: mapSleep(record), tonight: mapTonight(record) };
    },
  },
  daily: {
    label: "Dagwaarden",
    // From Monday for the weekly intensity minutes, and always including yesterday.
    load: async (client, today) => {
      const start = [mondayOf(today), addDays(today, -1)].sort()[0];
      return mapDailySummaries(await client.dailySummaries(start, today), today);
    },
  },
  activities: { label: "Activiteiten", load: async (client) => mapGarminActivities(await client.activities({ limit: ACTIVITY_LIMIT })) },
};

const EXTRA_PARTS = {
  hrv: { label: "HRV", load: async (client, today) => mapHrv(await client.hrvSummaries(addDays(today, -6), today)) },
  vo2Max: { label: "VO2max", load: async (client, today) => mapVo2Max(await client.vo2Max(addDays(today, -30), today)) },
  fitnessAge: { label: "Fitnessleeftijd", load: async (client, today) => mapFitnessAge(await client.fitnessAge(today)) },
  weight: { label: "Gewicht", load: async (client, today) => mapWeight(await client.weight(addDays(today, -30), today)) },
};

// `client` comes from createGarminClient. Garmin is only called from get() and getExtra(), so only
// for a signed-in request; a failure is not retried before its waiting time is over.
export function createGarminService({ client, ledger = createGarminLedger(), now = () => Date.now(), onError = () => {} }) {
  const parts = Object.fromEntries(Object.keys(PARTS).map((id) => [id, { value: undefined, fetchedAt: null, error: null }]));
  let lastAttempt = null;
  let nextAttempt = 0;
  let blockedUntil = 0;
  let restored = null;
  let inFlight = null;

  // Once per process: a limit that Garmin set before Render went to sleep still counts.
  function restoreLimit() {
    restored ??= ledger.read().then(
      ({ waitUntil }) => { blockedUntil = Math.max(blockedUntil, waitUntil); },
      (error) => onError("ledger", error),
    );
    return restored;
  }

  // "token" in the logs always means an answer from Garmin itself.
  function logTokenFailure(error) {
    if (error?.code === "counter_unavailable") onError("ledger", error);
    else if (!error?.notRequested) onError("token", error);
  }

  async function limitReached(error) {
    // A limit on token requests does not stop reading data once there is a token.
    if (error.tokenFailure) {
      const until = now() + waitAfter(error, now());
      try {
        await ledger.update((state) => (state.tokenWaitUntil >= until ? null : { ...state, tokenWaitUntil: until }));
      } catch (failure) {
        onError("ledger", failure);
      }
      return;
    }
    blockedUntil = Math.max(blockedUntil, now() + waitAfter(error, now()));
    try {
      await ledger.update((state) => (state.waitUntil >= blockedUntil ? null : { ...state, waitUntil: blockedUntil }));
    } catch (failure) {
      onError("ledger", failure);
    }
  }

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
      for (const id of Object.keys(PARTS)) parts[id].error = { code: codeOf(error) };
      failures.push(error);
      logTokenFailure(error);
    }
    nextAttempt = now() + (failures.length ? Math.max(...failures.map((error) => waitAfter(error, now()))) : TTL_MS);
    const limits = failures.filter((error) => error?.code === "rate_limited");
    if (limits.length) await limitReached(limits.sort((first, second) => waitAfter(second, now()) - waitAfter(first, now()))[0]);
  }

  async function get({ refresh = false } = {}) {
    await restoreLimit();
    const time = now();
    const due = time >= nextAttempt || (refresh && time - lastAttempt >= MIN_REFRESH_MS);
    if (!inFlight && due && time >= blockedUntil) inFlight = load().finally(() => { inFlight = null; });
    if (inFlight) await inFlight;

    const retryAt = Math.max(nextAttempt, blockedUntil);
    const entries = Object.entries(parts);
    const failed = entries.filter(([, part]) => part.error);
    if (entries.every(([, part]) => part.fetchedAt === null)) {
      const code = now() < blockedUntil ? "rate_limited" : failed[0]?.[1].error.code;
      throw Object.assign(new Error(explain(code, retryAt, time)), { status: 502, code: "garmin_unavailable" });
    }
    // One line per cause, naming the parts it concerns.
    const causes = new Map();
    for (const [id, part] of failed) {
      const message = explain(part.error.code, retryAt, time);
      causes.set(message, [...(causes.get(message) ?? []), PARTS[id].label]);
    }
    const daily = parts.daily.value;
    return {
      today: localDate(time, GARMIN_TIMEZONE),
      sleep: parts.sleep.value?.sleep ?? null,
      tonight: parts.sleep.value?.tonight ?? null,
      bodyBattery: daily?.bodyBattery ?? null,
      steps: daily?.steps ?? null,
      restingHr: daily?.restingHr ?? null,
      stress: daily?.stress ?? null,
      intensity: daily?.intensity ?? null,
      activities: parts.activities.value ?? null,
      warnings: [...causes].map(([message, labels]) => ({ source: labels.length === entries.length ? "Garmin" : labels.join(", "), message })),
      stale: failed.some(([, part]) => part.fetchedAt !== null),
      updatedAt: new Date(Math.min(...entries.filter(([, part]) => part.fetchedAt !== null).map(([, part]) => part.fetchedAt))).toISOString(),
    };
  }

  /* The rationed data. */
  const extra = Object.fromEntries(Object.keys(EXTRA_PARTS).map((id) => [id, null]));
  let extraWarnings = [];
  let extraInFlight = null;
  let tokenRetryAt = 0;
  let tokenMissing = false;

  const sameDay = (first, second) => localDate(first, GARMIN_TIMEZONE) === localDate(second, GARMIN_TIMEZONE);

  // The first moment the owner's rule allows a new round.
  function allowedFrom(rounds, time) {
    const last = rounds.length ? Math.max(...rounds) + EXTRA_GAP_MS : 0;
    if (rounds.filter((round) => sameDay(round, time)).length < MAX_EXTRA_ROUNDS) return last;
    // Midnight in Belgium: step per quarter hour, which also holds when the clocks change.
    let midnight = Math.ceil(time / (15 * MINUTE)) * 15 * MINUTE;
    while (sameDay(midnight, time)) midnight += 15 * MINUTE;
    return Math.max(last, midnight);
  }

  async function loadExtra() {
    const time = now();
    if (time < blockedUntil) return;
    let reserved;
    try {
      // Without a token no round starts, so none is counted either.
      if (time < allowedFrom((await ledger.read()).rounds, time)) return;
      try {
        await client.tokenExpiresAt();
        tokenRetryAt = 0;
        tokenMissing = false;
      } catch (error) {
        logTokenFailure(error);
        if (error?.code === "rate_limited") await limitReached(error);
        tokenRetryAt = time + waitAfter(error, time);
        tokenMissing = error?.code === "token_missing";
        // "Garmin": the same cause as for the standard data, so the page can show it once.
        extraWarnings = [{ source: "Garmin", message: explain(codeOf(error), Math.max(tokenRetryAt, blockedUntil), time) }];
        return;
      }
      // Counted before asking, so a failed round or a restart can never lead to more requests.
      reserved = await ledger.update((state) => {
        const { rounds, waitUntil } = state;
        if (time < waitUntil || time < allowedFrom(rounds, time)) return null;
        const kept = rounds.filter((round) => sameDay(round, time) || time - round < EXTRA_GAP_MS);
        return { ...state, rounds: [...kept, time] };
      });
    } catch (error) {
      onError("ledger", error);
      extraWarnings = [{ source: "Teller", message: COUNTER_MESSAGE }];
      return;
    }
    if (!reserved) return;
    extraWarnings = [];
    const today = localDate(time, GARMIN_TIMEZONE);
    // One after the other: a limit or a rejected key stops the rest of the round.
    for (const [id, part] of Object.entries(EXTRA_PARTS)) {
      try {
        extra[id] = { value: await part.load(client, today), fetchedAt: new Date(now()).toISOString() };
      } catch (error) {
        onError(id === "vo2Max" ? "vo2-max" : id === "fitnessAge" ? "fitness-age" : id, error);
        const stop = ["rate_limited", "key_rejected", "token_rejected"].includes(error?.code);
        if (error?.code === "rate_limited") await limitReached(error);
        extraWarnings.push({
          source: stop ? "Garmin" : part.label,
          message: error?.code === "key_rejected" ? KEY_MESSAGE
            : error?.code === "rate_limited" ? "De limiet van Garmin is bereikt."
              : error?.code === "forbidden" ? "Garmin geeft geen toegang tot deze gegevens."
                : "Ophalen is niet gelukt.",
        });
        if (stop) break;
      }
    }
  }

  async function getExtra() {
    await restoreLimit();
    extraInFlight ??= loadExtra().finally(() => { extraInFlight = null; });
    await extraInFlight;
    const time = now();
    const { rounds } = await ledger.read().catch(() => ({ rounds: null }));
    const nextAt = rounds ? Math.max(allowedFrom(rounds, time), blockedUntil, tokenRetryAt) : null;
    return {
      today: localDate(time, GARMIN_TIMEZONE),
      items: { ...extra },
      warnings: extraWarnings,
      usedToday: rounds ? rounds.filter((round) => sameDay(round, time)).length : null,
      maxPerDay: MAX_EXTRA_ROUNDS,
      // Waiting for the iPhone, not for a moment.
      nextFrom: nextAt && !tokenMissing ? moment(Math.max(nextAt, time), time) : null,
    };
  }

  // From the owner's iPhone: a widget that was waiting for a token may try again right away.
  async function acceptToken(value) {
    const { expiresAt } = await client.acceptToken(value);
    if (Object.values(parts).some((part) => part.error)) nextAttempt = 0;
    tokenRetryAt = 0;
    tokenMissing = false;
    return { validUntil: moment(expiresAt, now()) };
  }

  return { get, getExtra, acceptToken };
}
