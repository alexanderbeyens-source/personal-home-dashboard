// Snel toevoegen in het Nederlands (docs/taken.md, BR-TAAK-09/10): "Bel mama morgen 18u @telefoon"
// becomes the title "Bel mama", tomorrow, 18:00 and the label telefoon. What is not recognised
// stays in the title; nothing is lost. Every recognised part is returned so the form can show it
// and the user can tap it to keep it as plain text (`ignored`).

import { addDays, firstOccurrence, isoWeekday, isDate, mondayOf, type RepeatRule } from "../../shared/taken-herhaling.js";

export type PartKind = "datum" | "tijd" | "herhaling" | "label";

export interface Part {
  kind: PartKind;
  /** The text as typed, e.g. "morgen". */
  text: string;
}

export interface Parsed {
  titel: string;
  datum: string | null;
  tijd: string | null;
  herhaling: { tekst: string; regel: RepeatRule } | null;
  labels: string[];
  parts: Part[];
}

export interface ParseContext {
  today: string;
  /** Minutes since midnight now, Belgian time: a time that has passed goes to tomorrow. */
  nowMinutes: number;
  /** Fragments (lower case) the user chose to keep as text. */
  ignored?: string[];
}

const WEEKDAYS: Record<string, number> = { maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6, zondag: 7 };
const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, februari: 2, feb: 2, maart: 3, mrt: 3, april: 4, apr: 4, mei: 5, juni: 6, jun: 6, juli: 7, jul: 7,
  augustus: 8, aug: 8, september: 9, sept: 9, sep: 9, oktober: 10, okt: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const UNITS: Record<string, RepeatRule["freq"]> = { dag: "dag", dagen: "dag", week: "week", weken: "week", maand: "maand", maanden: "maand", jaar: "jaar", jaren: "jaar" };
const ADVERBS: Record<string, RepeatRule["freq"]> = { dagelijks: "dag", wekelijks: "week", maandelijks: "maand", jaarlijks: "jaar" };

const WEEKDAY = `(?:${Object.keys(WEEKDAYS).join("|")})`;
const MONTH = `(?:${Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|")})`;
const B = "(?<![\\p{L}\\d@])"; // start of a word
const E = "(?![\\p{L}\\d])"; // end of a word
const AFTER_DONE = "(?:\\s+na\\s+(?:voltooien|voltooiing|afvinken|afwerken))?";
const DAY_LIST = `${WEEKDAY}(?:\\s*(?:,|en)\\s*${WEEKDAY})*`;
const ORDINAL = "(\\d{1,2})(?:e|ste|de)?";

const pad = (value: number) => String(value).padStart(2, "0");
const lower = (text: string) => text.trim().toLocaleLowerCase("nl-BE");

function weekdaysIn(text: string) {
  return [...lower(text).matchAll(new RegExp(WEEKDAY, "gu"))].map((match) => WEEKDAYS[match[0]]);
}

interface Rule {
  kind: PartKind;
  pattern: RegExp;
  read: (match: RegExpExecArray, context: ParseContext) => unknown;
}

/** Repeat rules: the longest forms first. */
function repeatRule(match: RegExpExecArray): RepeatRule | null {
  const text = lower(match[0]);
  const basis: RepeatRule["basis"] = /\sna\s/.test(text) ? "voltooiing" : "datum";
  let found: RegExpMatchArray | null;
  if ((found = text.match(/^(?:elke|elk|iedere|ieder|om de)\s+(\d{1,3})\s+(dagen|dag|weken|week|maanden|maand|jaren|jaar)(?:\s+op\s+(.+?))?(?:\s+na\s|$)/))) {
    const freq = UNITS[found[2]];
    const interval = Number(found[1]);
    const days = freq === "week" && found[3] ? weekdaysIn(found[3]) : [];
    return { freq, interval, basis, ...(days.length ? { dagen: days } : {}) };
  }
  if ((found = text.match(/^(?:elke|iedere)\s+maand\s+op\s+de\s+(\d{1,2})/)) || (found = text.match(/^(?:elke|iedere)\s+(\d{1,2})(?:e|ste|de)/))) {
    const day = Number(found[1]);
    return day >= 1 && day <= 31 ? { freq: "maand", interval: 1, basis, maanddag: day } : null;
  }
  if ((found = text.match(/^(?:elke|iedere)\s+(werkdag|weekdag)(?=\s|$)/))) return { freq: "werkdag", interval: 1, basis };
  if ((found = text.match(/^(?:elke|elk|iedere|ieder)\s+(dag|week|maand|jaar)(?=\s|$)/))) return { freq: UNITS[found[1]], interval: 1, basis };
  if ((found = text.match(/^(dagelijks|wekelijks|maandelijks|jaarlijks)(?=\s|$)/))) return { freq: ADVERBS[found[1]], interval: 1, basis };
  if (/^(?:elke|iedere)\s/.test(text)) {
    const days = weekdaysIn(text);
    if (days.length) return { freq: "week", interval: 1, basis, dagen: days };
  }
  return null;
}

/** The first date from today with that weekday; "volgende" is that weekday in next week (BR-TAAK-10). */
function weekdayDate(name: string, next: boolean, today: string) {
  const day = WEEKDAYS[name];
  if (next) return addDays(mondayOf(today), 7 + day - 1);
  return addDays(today, (day - isoWeekday(today) + 7) % 7);
}

/** A date without a year that has passed falls next year. */
function calendarDate(day: number, month: number, year: number | null, today: string) {
  const thisYear = Number(today.slice(0, 4));
  const make = (y: number) => `${y}-${pad(month)}-${pad(day)}`;
  if (year !== null) {
    const full = year < 100 ? 2000 + year : year;
    return isDate(make(full)) ? make(full) : null;
  }
  const candidate = make(thisYear);
  if (!isDate(candidate)) return isDate(make(thisYear + 1)) ? make(thisYear + 1) : null;
  return candidate < today ? make(thisYear + 1) : candidate;
}

const RULES: Rule[] = [
  {
    kind: "herhaling",
    pattern: new RegExp(
      `${B}(?:(?:elke|elk|iedere|ieder|om de)\\s+\\d{1,3}\\s+(?:dagen|dag|weken|week|maanden|maand|jaren|jaar)(?:\\s+op\\s+${DAY_LIST})?` +
        `|(?:elke|iedere)\\s+maand\\s+op\\s+de\\s+${ORDINAL}` +
        `|(?:elke|iedere)\\s+\\d{1,2}(?:e|ste|de)(?:\\s+van\\s+de\\s+maand)?` +
        `|(?:elke|iedere)\\s+(?:werkdag|weekdag)` +
        `|(?:elke|iedere)\\s+${DAY_LIST}` +
        `|(?:elke|elk|iedere|ieder)\\s+(?:dag|week|maand|jaar)` +
        `|dagelijks|wekelijks|maandelijks|jaarlijks)${AFTER_DONE}${E}`,
      "iu",
    ),
    read: (match) => repeatRule(match),
  },
  {
    kind: "label",
    pattern: /(?<![\p{L}\d])@([\p{L}\d][\p{L}\d-]{0,39})(?![\p{L}\d-])/iu,
    read: (match) => {
      const label = match[1].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      return /^[a-z0-9][a-z0-9-]{0,39}$/.test(label) ? label : null;
    },
  },
  {
    kind: "datum",
    pattern: new RegExp(
      `${B}(?:op\\s+|tegen\\s+)?(?:vandaag|overmorgen|morgen|(?:volgende|komende)\\s+week|over\\s+\\d{1,3}\\s+(?:dagen|dag|weken|week)` +
        `|(?:volgende\\s+|komende\\s+)?${WEEKDAY}|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?|\\d{1,2}\\s+${MONTH}\\.?(?:\\s+\\d{4})?)${E}`,
      "iu",
    ),
    read: (match, { today }) => {
      const text = lower(match[0]).replace(/^(op|tegen)\s+/, "");
      if (text === "vandaag") return today;
      if (text === "morgen") return addDays(today, 1);
      if (text === "overmorgen") return addDays(today, 2);
      if (/^(volgende|komende)\s+week$/.test(text)) return addDays(mondayOf(today), 7);
      let found: RegExpMatchArray | null;
      if ((found = text.match(/^over\s+(\d+)\s+(dagen|dag|weken|week)$/))) return addDays(today, Number(found[1]) * (found[2].startsWith("we") ? 7 : 1));
      if ((found = text.match(new RegExp(`^(?:(volgende|komende)\\s+)?(${WEEKDAY})$`, "u")))) return weekdayDate(found[2], found[1] === "volgende", today);
      if ((found = text.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/))) return calendarDate(Number(found[1]), Number(found[2]), found[3] ? Number(found[3]) : null, today);
      if ((found = text.match(new RegExp(`^(\\d{1,2})\\s+(${MONTH})\\.?(?:\\s+(\\d{4}))?$`, "u")))) return calendarDate(Number(found[1]), MONTHS[found[2]], found[3] ? Number(found[3]) : null, today);
      return null;
    },
  },
  {
    kind: "tijd",
    pattern: /(?<![\p{L}\d:/])(?:om\s+)?(?:(\d{1,2})u(\d{2})?|(\d{1,2}):(\d{2})|(\d{1,2})\s+uur)(?![\p{L}\d:])/iu,
    read: (match) => {
      const hour = Number(match[1] ?? match[3] ?? match[5]);
      const minute = Number(match[2] ?? match[4] ?? 0);
      return hour <= 23 && minute <= 59 ? `${pad(hour)}:${pad(minute)}` : null;
    },
  },
];

/** Parses one line of quick add (see the top of this file). */
export function parseQuickAdd(input: string, context: ParseContext): Parsed {
  const ignored = new Set((context.ignored ?? []).map(lower));
  // Recognised parts are blanked out of `rest`, so the next rule never sees them again.
  let rest = input;
  const parts: Part[] = [];
  const result: Omit<Parsed, "titel" | "parts"> = { datum: null, tijd: null, herhaling: null, labels: [] };

  for (const rule of RULES) {
    const global = new RegExp(rule.pattern.source, `${rule.pattern.flags}g`);
    for (const match of [...rest.matchAll(global)]) {
      const text = match[0].trim();
      if (ignored.has(lower(text))) continue;
      const single = rule.kind !== "label";
      if (single && ((rule.kind === "datum" && result.datum) || (rule.kind === "tijd" && result.tijd) || (rule.kind === "herhaling" && result.herhaling))) continue;
      const value = rule.read(match as RegExpExecArray, context);
      if (!value) continue;
      if (rule.kind === "label") {
        if (!result.labels.includes(value as string)) result.labels.push(value as string);
      } else if (rule.kind === "datum") result.datum = value as string;
      else if (rule.kind === "tijd") result.tijd = value as string;
      else result.herhaling = { tekst: text.replace(/\s+/g, " "), regel: value as RepeatRule };
      parts.push({ kind: rule.kind, text });
      const start = match.index ?? 0;
      rest = rest.slice(0, start) + " ".repeat(match[0].length) + rest.slice(start + match[0].length);
    }
  }

  let titel = rest.replace(/\s+/g, " ").trim();
  // Nothing but recognised words ("morgen"): the text itself is the title.
  if (!titel) titel = input.replace(/\s+/g, " ").trim();
  // A time without a date: today, or tomorrow when that time has passed (BR-TAAK-10).
  if (result.tijd && !result.datum && !result.herhaling) {
    const [hour, minute] = result.tijd.split(":").map(Number);
    result.datum = hour * 60 + minute > context.nowMinutes ? context.today : addDays(context.today, 1);
  }
  // A repeat without a date starts today when today fits, else on the next fitting day (BR-TAAK-07).
  if (result.herhaling && !result.datum) result.datum = firstOccurrence(result.herhaling.regel, context.today);
  return { titel, ...result, parts };
}
