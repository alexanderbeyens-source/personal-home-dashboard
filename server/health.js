// Health data from Garmin via intervals.icu (free; personal API key). Field names follow the
// intervals.icu OpenAPI spec (Wellness and Activity schemas). Missing values stay null.

import { addDays, buildInsights } from "./health-insights.js";

export const INTERVALS_API = "https://intervals.icu/api/v1";
export const HEALTH_TIMEZONE = "Europe/Brussels";
const WELLNESS_DAYS = 14;
// Everything is requested for 90 days: the history for trends, the normal range and links.
const HISTORY_DAYS = 90;
const ACTIVITY_DAYS = 30;
const ACTIVITY_LIMIT = 5;
// Only what is used: with every field, 90 days of activities is a large answer.
const ACTIVITY_FIELDS = "id,name,type,start_date_local,moving_time,elapsed_time,distance,icu_distance,average_heartrate,max_heartrate,total_elevation_gain,calories,icu_training_load,kg_lifted,icu_hr_zone_times";

const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const positive = (value) => {
  const parsed = number(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};

const notNegative = (value) => {
  const parsed = number(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
};

export function healthConfigFromEnv(env) {
  const athleteId = env.INTERVALS_ATHLETE_ID?.trim();
  const apiKey = env.INTERVALS_API_KEY?.trim();
  if (!athleteId || !apiKey) return null;
  if (!/^i?\d{1,12}$/.test(athleteId)) {
    const error = new Error("De gezondheidskoppeling is ongeldig ingesteld.");
    error.status = 500;
    error.kind = "config";
    error.code = "invalid_config";
    error.reason = "invalid-athlete-id";
    throw error;
  }
  return { athleteId, apiKey };
}

export function localDate(timestamp, timeZone = HEALTH_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(timestamp));
}

export function mapWellness(records) {
  return (Array.isArray(records) ? records : [])
    .filter((record) => typeof record?.id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.id))
    .map((record) => ({
      date: record.id,
      sleepSeconds: positive(record.sleepSecs),
      sleepScore: positive(record.sleepScore),
      restingHr: positive(record.restingHR),
      hrv: positive(record.hrv),
      steps: notNegative(record.steps),
      avgSleepingHr: positive(record.avgSleepingHR),
      readiness: positive(record.readiness),
      spO2: positive(record.spO2),
      respiration: positive(record.respiration),
      weight: positive(record.weight),
      bodyFat: positive(record.bodyFat),
      vo2max: positive(record.vo2max),
      fitness: notNegative(record.ctl),
      fatigue: notNegative(record.atl),
    }))
    .sort((first, second) => first.date.localeCompare(second.date));
}

export function mapActivities(records) {
  return (Array.isArray(records) ? records : [])
    .filter((record) => record && (typeof record.id === "string" || typeof record.id === "number"))
    .map((record) => ({
      id: String(record.id),
      name: typeof record.name === "string" && record.name.trim() ? record.name.trim().slice(0, 80) : null,
      type: typeof record.type === "string" ? record.type : null,
      start: typeof record.start_date_local === "string" ? record.start_date_local : null,
      movingSeconds: positive(record.moving_time) ?? positive(record.elapsed_time),
      distanceMeters: positive(record.distance) ?? positive(record.icu_distance),
      averageHr: positive(record.average_heartrate),
      maxHr: positive(record.max_heartrate),
      elevationMeters: positive(record.total_elevation_gain),
      hrZoneSeconds: Array.isArray(record.icu_hr_zone_times) && record.icu_hr_zone_times.length ? record.icu_hr_zone_times.map((seconds) => positive(seconds) ?? 0) : null,
      calories: positive(record.calories),
      trainingLoad: positive(record.icu_training_load),
      kgLifted: positive(record.kg_lifted),
    }))
    .filter((activity) => activity.start)
    .sort((first, second) => second.start.localeCompare(first.start));
}

const METRICS = ["sleepSeconds", "sleepScore", "restingHr", "hrv", "steps", "respiration", "spO2"];
const BODY_METRICS = ["weight", "bodyFat", "vo2max"];

// Latest known value per metric (with its date) and a 7-day average excluding that day.
export function summarize(days, today) {
  const summary = {};
  const recentStart = addDays(today, -(WELLNESS_DAYS - 1));
  for (const metric of [...METRICS, ...BODY_METRICS]) {
    const known = days.filter((day) => day[metric] !== null && (BODY_METRICS.includes(metric) || day.date >= recentStart));
    const latest = known.at(-1) ?? null;
    const weekStart = addDays(today, -7);
    const previous = known.filter((day) => day.date >= weekStart && day.date !== latest?.date);
    summary[metric] = {
      value: latest ? latest[metric] : null,
      date: latest?.date ?? null,
      average7d: previous.length >= 3 ? previous.reduce((total, day) => total + day[metric], 0) / previous.length : null,
    };
  }
  return summary;
}

// getJson(path) must call the intervals.icu API with the athlete's key.
export function createHealthService({ getJson, now = () => Date.now(), ttlMs = 30 * 60 * 1000 }) {
  const cache = new Map();

  async function cached(key, load) {
    const entry = cache.get(key);
    if (entry && entry.expiresAt > now()) return { value: entry.value, stale: entry.stale };
    try {
      const value = await load();
      cache.set(key, { value, expiresAt: now() + ttlMs, stale: false });
      return { value, stale: false };
    } catch (error) {
      if (entry) {
        cache.set(key, { ...entry, expiresAt: now() + 2 * 60 * 1000, stale: true });
        return { value: entry.value, stale: true };
      }
      throw error;
    }
  }

  async function get({ athleteId, refresh = false }) {
    if (refresh) cache.clear();
    const today = localDate(now());
    const id = encodeURIComponent(athleteId);
    const [wellness, activities] = await Promise.allSettled([
      cached("wellness", async () => mapWellness(await getJson(`/athlete/${id}/wellness?oldest=${addDays(today, -(HISTORY_DAYS - 1))}&newest=${today}`))),
      cached("activities", async () => mapActivities(await getJson(`/athlete/${id}/activities?oldest=${addDays(today, -(HISTORY_DAYS - 1))}&newest=${today}T23:59:59&fields=${ACTIVITY_FIELDS}`))),
    ]);
    if (wellness.status === "rejected" && activities.status === "rejected") throw wellness.reason;
    const warnings = [];
    if (wellness.status === "rejected") warnings.push({ source: "Wellness", message: "Slaap- en hartslagdata tijdelijk niet beschikbaar.", stale: false });
    if (activities.status === "rejected") warnings.push({ source: "Activiteiten", message: "Activiteiten tijdelijk niet beschikbaar.", stale: false });
    const days = wellness.status === "fulfilled" ? wellness.value.value : [];
    const allActivities = activities.status === "fulfilled" ? activities.value.value : null;
    const recentStart = addDays(today, -ACTIVITY_DAYS);
    return {
      today,
      days,
      summary: summarize(days, today),
      activities: (allActivities ?? []).filter((activity) => activity.start >= recentStart).slice(0, ACTIVITY_LIMIT),
      insights: buildInsights(days, allActivities, today),
      stale: (wellness.status === "fulfilled" && wellness.value.stale) || (activities.status === "fulfilled" && activities.value.stale),
      warnings,
      source: "Garmin via intervals.icu",
      sourceUrl: "https://intervals.icu/",
    };
  }

  return { get };
}
