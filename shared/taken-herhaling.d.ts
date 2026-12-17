export type Frequency = "dag" | "werkdag" | "week" | "maand" | "jaar";

export interface RepeatRule {
  freq: Frequency;
  interval: number;
  /** For "week": 1 = Monday … 7 = Sunday. */
  dagen?: number[];
  /** For "maand": the day of the month (clamped to the last day). */
  maanddag?: number;
  basis: "datum" | "voltooiing";
}

export const FREQUENCIES: Frequency[];
export const BASES: RepeatRule["basis"][];
export function addDays(day: string, days: number): string;
export function isoWeekday(day: string): number;
export function mondayOf(day: string): string;
export function daysBetween(from: string, to: string): number;
export function daysInMonth(year: number, month: number): number;
export function isDate(value: unknown): value is string;
export function brusselsDate(moment: number | string): string;
export function brusselsMinutes(moment: number | string): number;
export function cleanRule(rule: unknown): RepeatRule | null;
export function nextFitting(rule: RepeatRule, anchor: string, after: string): string | null;
export function firstOccurrence(rule: RepeatRule, today: string): string | null;
export function nextOccurrence(rule: RepeatRule, dates: { datum: string | null; voltooid: string | null; today: string }): string | null;
