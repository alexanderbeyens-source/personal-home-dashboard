// Insights computed from the daily values and activities of health.js. Pure functions: nothing is
// stored, intervals.icu keeps the history. Too little data gives null, never a guess or a zero.

const BASELINE_DAYS = 28;
const BASELINE_MIN = 7;
const ZONE_DAYS = 28;
const TRAINING_MIN_SECONDS = 20 * 60;
export const LINK_MIN_PER_GROUP = 10;
// Welch t from which a difference counts as clear; stricter than 2 because several links are tested.
const LINK_CLEAR_T = 2.5;

export function addDays(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const WHOLE = new Set(["hrv", "restingHr", "sleepScore", "spO2"]);
const MAXIMUM = { sleepScore: 100, spO2: 100 };

const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;
const variance = (values) => {
  const average = mean(values);
  return values.reduce((total, value) => total + (value - average) ** 2, 0) / (values.length - 1);
};
const between = (items, from, to) => items.filter((item) => item.date >= from && item.date <= to);
const known = (days, metric) => days.map((day) => day[metric]).filter((value) => value !== null);

// The owner's normal range: average ± 1 standard deviation of the 28 days before `date`.
export function normalRange(days, metric, date) {
  const values = known(between(days, addDays(date, -BASELINE_DAYS), addDays(date, -1)), metric);
  if (values.length < BASELINE_MIN) return null;
  const average = mean(values);
  // At least 2 % wide, so an almost constant value does not turn every small change into a signal.
  const width = Math.max(Math.sqrt(variance(values)), average * 0.02);
  // Whole beats, points and percents, as shown: a value on the shown edge is still normal.
  const round = WHOLE.has(metric) ? Math.round : (value) => value;
  return { average, low: round(average - width), high: Math.min(round(average + width), MAXIMUM[metric] ?? Infinity), days: values.length };
}

const RECOVERY = [
  { metric: "hrv", worse: "lower" },
  { metric: "restingHr", worse: "higher" },
  { metric: "sleepSeconds", worse: "lower" },
];

// Today's values (or yesterday's, while today's have not arrived) against the normal range.
export function recovery(days, today) {
  const date = [today, addDays(today, -1)].find((candidate) =>
    days.some((day) => day.date === candidate && RECOVERY.some(({ metric }) => day[metric] !== null)));
  if (!date) return null;
  const day = days.find((item) => item.date === date);
  const items = RECOVERY.map(({ metric, worse }) => {
    const value = day[metric];
    const shown = (number) => (WHOLE.has(metric) ? Math.round(number) : number);
    const range = normalRange(days, metric, date);
    const position = value === null || !range ? null : shown(value) < range.low ? "lower" : shown(value) > range.high ? "higher" : "normal";
    return { metric, value, average: range?.average ?? null, position, signal: position === worse };
  });
  const compared = items.filter((item) => item.position !== null).length;
  return { date, items, compared, signals: items.filter((item) => item.signal).length };
}

function period(days, activities, from, to, today) {
  const span = between(days, from, to);
  const average = (metric, list = span) => {
    const values = known(list, metric);
    return values.length >= 3 ? mean(values) : null;
  };
  const list = activities && between(activities, from, to);
  return {
    from,
    to,
    activities: list ? list.length : null,
    activeSeconds: list ? list.reduce((total, activity) => total + (activity.movingSeconds ?? 0), 0) : null,
    sleepSeconds: average("sleepSeconds"),
    // Today's steps are still counting, so they would pull the average down.
    steps: average("steps", span.filter((day) => day.date !== today)),
  };
}

const withDate = (activities) => activities && activities.map((activity) => ({ ...activity, date: activity.start.slice(0, 10) }));

export function weekOverview(days, activities, today) {
  const dated = withDate(activities);
  return {
    current: period(days, dated, addDays(today, -6), today, today),
    previous: period(days, dated, addDays(today, -13), addDays(today, -7), today),
  };
}

// Time per heart rate zone over the last 28 days; null when no activity has zones.
export function heartRateZones(activities, today) {
  if (!activities) return null;
  const zones = [];
  let count = 0;
  for (const activity of between(withDate(activities), addDays(today, -(ZONE_DAYS - 1)), today)) {
    if (!activity.hrZoneSeconds) continue;
    count += 1;
    activity.hrZoneSeconds.forEach((seconds, index) => { zones[index] = (zones[index] ?? 0) + seconds; });
  }
  return zones.some((seconds) => seconds > 0) ? { days: ZONE_DAYS, activities: count, seconds: zones } : null;
}

// Two groups of days compared. `status`: "collecting" (too few days), "none" (no clear difference)
// or "clear". A difference is a coincidence in time, not a cause.
export function compareGroups(first, second) {
  const counts = { first: first.length, second: second.length };
  if (Math.min(first.length, second.length) < LINK_MIN_PER_GROUP) return { status: "collecting", ...counts, difference: null };
  const difference = mean(first) - mean(second);
  const error = Math.sqrt(variance(first) / first.length + variance(second) / second.length);
  const clear = error === 0 ? difference !== 0 : Math.abs(difference) / error >= LINK_CLEAR_T;
  return { status: clear ? "clear" : "none", ...counts, difference };
}

const isTraining = (activity) => activity.type !== "Walk" && (activity.movingSeconds ?? 0) >= TRAINING_MIN_SECONDS;

// The base for "Verbanden". Add a link here; the page shows every entry.
export function links(days, activities, today) {
  const trained = activities && new Set(withDate(activities).filter(isTraining).map((activity) => activity.date));
  const nights = known(days, "sleepSeconds").sort((a, b) => a - b);
  const median = nights.length ? nights[Math.floor(nights.length / 2)] : null;
  const groups = (metric, inFirst) => {
    const first = [];
    const second = [];
    for (const day of days) {
      const group = inFirst(day);
      if (group === null || day[metric] === null) continue;
      (group ? first : second).push(day[metric]);
    }
    return { metric, ...compareGroups(first, second) };
  };
  // Sleep and HRV are filed under the morning, so they follow the training of the day before.
  const afterTraining = (day) => (trained ? trained.has(addDays(day.date, -1)) : null);
  const longNight = (day) => (day.sleepSeconds === null ? null : day.sleepSeconds >= median);
  const all = [];
  if (trained) {
    all.push({ id: "training-sleep", ...groups("sleepSeconds", afterTraining) });
    all.push({ id: "training-hrv", ...groups("hrv", afterTraining) });
  }
  all.push({ id: "sleep-hrv", ...groups("hrv", longNight) });
  // Today's steps are not complete yet.
  all.push({ id: "sleep-steps", ...groups("steps", (day) => (day.date === today ? null : longNight(day))) });
  return { minPerGroup: LINK_MIN_PER_GROUP, items: all };
}

export function buildInsights(days, activities, today) {
  const ranges = {};
  for (const metric of ["sleepSeconds", "sleepScore", "restingHr", "hrv", "steps", "respiration", "spO2"]) ranges[metric] = normalRange(days, metric, today);
  return {
    recovery: recovery(days, today),
    week: weekOverview(days, activities, today),
    zones: heartRateZones(activities, today),
    ranges,
    links: links(days, activities, today),
  };
}
