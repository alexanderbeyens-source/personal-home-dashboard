// Dates and repeat rules for the tab Taken (docs/taken.md). Plain JavaScript without
// dependencies, so the server (server/taken.js) and the browser (src/tasks/) use exactly the
// same rules: the browser for the first date of a new repeating task, the server for the next
// occurrence when one is ticked off (BR-TAAK-05..07). Dates are "JJJJ-MM-DD" in Belgian time.

const DAY_MS = 86400000;
const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

export const FREQUENCIES = ["dag", "werkdag", "week", "maand", "jaar"];
export const BASES = ["datum", "voltooiing"];

export const addDays = (day, days) => fromMs(toMs(day) + days * DAY_MS);

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(day) {
  return ((new Date(toMs(day)).getUTCDay() + 6) % 7) + 1;
}

export function mondayOf(day) {
  return addDays(day, 1 - isoWeekday(day));
}

export function daysBetween(from, to) {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** A real calendar date "JJJJ-MM-DD". */
export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  return !Number.isNaN(ms) && fromMs(ms) === value;
}

/** The date in Belgian time of a moment (ms or ISO). */
export function brusselsDate(moment) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(moment));
}

/** The minutes since midnight in Belgian time of a moment. */
export function brusselsMinutes(moment) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(moment));
  const value = (type) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

/** A month step that keeps the day, clamped to the month's last day (31 jan + 1 = 28/29 feb). */
function monthDate(anchor, months, day) {
  const [year, month] = anchor.split("-").map(Number);
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  const clamped = Math.min(day, daysInMonth(nextYear, nextMonth));
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

const monthsBetween = (from, to) => {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/** A rule is { freq, interval, dagen?, maanddag?, basis }; returns a clean copy or null. */
export function cleanRule(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) return null;
  if (!FREQUENCIES.includes(rule.freq)) return null;
  const interval = rule.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) return null;
  const basis = rule.basis ?? "datum";
  if (!BASES.includes(basis)) return null;
  const clean = { freq: rule.freq, interval: rule.freq === "werkdag" ? 1 : interval, basis };
  if (rule.freq === "week" && rule.dagen !== undefined && rule.dagen !== null) {
    if (!Array.isArray(rule.dagen) || rule.dagen.length === 0 || rule.dagen.length > 7) return null;
    if (!rule.dagen.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)) return null;
    clean.dagen = [...new Set(rule.dagen)].sort((a, b) => a - b);
  }
  if (rule.freq === "maand" && rule.maanddag !== undefined && rule.maanddag !== null) {
    if (!Number.isInteger(rule.maanddag) || rule.maanddag < 1 || rule.maanddag > 31) return null;
    clean.maanddag = rule.maanddag;
  }
  return clean;
}

/** Does `day` fit the rule, counted from `anchor` (the date the series started from)? */
function fits(rule, anchor, day) {
  switch (rule.freq) {
    case "dag":
      return daysBetween(anchor, day) % rule.interval === 0;
    case "werkdag":
      return isoWeekday(day) <= 5;
    case "week": {
      const days = rule.dagen ?? [isoWeekday(anchor)];
      if (!days.includes(isoWeekday(day))) return false;
      return (daysBetween(mondayOf(anchor), mondayOf(day)) / 7) % rule.interval === 0;
    }
    case "maand": {
      const months = monthsBetween(anchor, day);
      if (months % rule.interval !== 0) return false;
      const wanted = rule.maanddag ?? Number(anchor.slice(8, 10));
      return day === monthDate(anchor, months, wanted);
    }
    case "jaar": {
      const months = monthsBetween(anchor, day);
      if (months % (12 * rule.interval) !== 0) return false;
      return day === monthDate(anchor, months, Number(anchor.slice(8, 10)));
    }
    default:
      return false;
  }
}

/** The first date after `after` that fits the rule counted from `anchor`. */
export function nextFitting(rule, anchor, after) {
  const clean = cleanRule(rule);
  if (!clean || !isDate(anchor) || !isDate(after)) return null;
  // Month and year rules jump per month; the others go day by day (at most a few years).
  if (clean.freq === "maand" || clean.freq === "jaar") {
    const step = clean.freq === "jaar" ? 12 * clean.interval : clean.interval;
    const wanted = clean.freq === "maand" ? clean.maanddag ?? Number(anchor.slice(8, 10)) : Number(anchor.slice(8, 10));
    let months = Math.max(0, Math.floor(monthsBetween(anchor, after) / step) * step);
    for (let guard = 0; guard < 2000; guard += 1, months += step) {
      const candidate = monthDate(anchor, months, wanted);
      if (candidate > after) return candidate;
    }
    return null;
  }
  let day = addDays(after, 1);
  for (let guard = 0; guard < 366 * 8 * clean.interval; guard += 1, day = addDays(day, 1)) {
    if (day >= anchor && fits(clean, anchor, day)) return day;
  }
  return null;
}

/** The first date of a new repeating task without a date: today when it fits, else the next one (BR-TAAK-07). */
export function firstOccurrence(rule, today) {
  return nextFitting(rule, today, addDays(today, -1));
}

/**
 * The date of the next occurrence when a repeating task is ticked off (BR-TAAK-06):
 * - basis "datum": the first date after today that fits the rule, counted from the old date;
 * - basis "voltooiing": the completion date plus the interval.
 */
export function nextOccurrence(rule, { datum, voltooid, today }) {
  const clean = cleanRule(rule);
  if (!clean) return null;
  if (clean.basis === "voltooiing") {
    const done = isDate(voltooid) ? voltooid : today;
    if (clean.freq === "dag") return addDays(done, clean.interval);
    if (clean.freq === "werkdag") return nextFitting(clean, done, done);
    if (clean.freq === "week") return addDays(done, 7 * clean.interval);
    if (clean.freq === "maand") return monthDate(done, clean.interval, Number(done.slice(8, 10)));
    return monthDate(done, 12 * clean.interval, Number(done.slice(8, 10)));
  }
  const anchor = isDate(datum) ? datum : today;
  return nextFitting(clean, anchor, anchor > today ? anchor : today);
}
