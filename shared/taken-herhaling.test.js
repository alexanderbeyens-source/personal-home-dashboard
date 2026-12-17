import { describe, expect, it } from "vitest";
import { cleanRule, firstOccurrence, isoWeekday, nextOccurrence } from "./taken-herhaling.js";

const rule = (freq, extra = {}) => ({ freq, interval: 1, basis: "datum", ...extra });

describe("repeat rules (BR-TAAK-05..07)", () => {
  it("knows the weekdays", () => {
    expect(isoWeekday("2026-12-14")).toBe(1); // Monday
    expect(isoWeekday("2026-12-20")).toBe(7); // Sunday
  });

  it("refuses invalid rules", () => {
    expect(cleanRule({ freq: "uur", interval: 1 })).toBeNull();
    expect(cleanRule({ freq: "dag", interval: 0 })).toBeNull();
    expect(cleanRule({ freq: "week", dagen: [8] })).toBeNull();
    expect(cleanRule({ freq: "week", dagen: [3, 1, 1] })).toEqual({ freq: "week", interval: 1, basis: "datum", dagen: [1, 3] });
  });

  it("moves a fixed repeat to the first date after today, counted from the old date", () => {
    // Every Monday, due Monday 7 December, ticked off on Wednesday 16 December → Monday 21 December.
    expect(nextOccurrence(rule("week", { dagen: [1] }), { datum: "2026-12-07", voltooid: "2026-12-16", today: "2026-12-16" })).toBe("2026-12-21");
    // On time: due today, the next one is next week.
    expect(nextOccurrence(rule("week", { dagen: [1] }), { datum: "2026-12-14", voltooid: "2026-12-14", today: "2026-12-14" })).toBe("2026-12-21");
    // Done early: the next one after the planned date.
    expect(nextOccurrence(rule("dag"), { datum: "2026-12-20", voltooid: "2026-12-17", today: "2026-12-17" })).toBe("2026-12-21");
  });

  it("counts from the completion date for 'na voltooien'", () => {
    const plants = rule("dag", { interval: 3, basis: "voltooiing" });
    expect(nextOccurrence(plants, { datum: "2026-12-10", voltooid: "2026-12-12", today: "2026-12-12" })).toBe("2026-12-15");
    expect(nextOccurrence(rule("week", { interval: 2, basis: "voltooiing" }), { datum: null, voltooid: "2026-12-17", today: "2026-12-17" })).toBe("2026-12-31");
  });

  it("keeps the interval for every 2 weeks", () => {
    const fortnight = rule("week", { interval: 2, dagen: [4] });
    expect(nextOccurrence(fortnight, { datum: "2026-12-03", voltooid: "2026-12-03", today: "2026-12-03" })).toBe("2026-12-17");
  });

  it("skips the weekend for every working day", () => {
    expect(nextOccurrence(rule("werkdag"), { datum: "2026-12-18", voltooid: "2026-12-18", today: "2026-12-18" })).toBe("2026-12-21");
  });

  it("clamps a monthly day to the last day of the month", () => {
    const monthly = rule("maand", { maanddag: 31 });
    expect(nextOccurrence(monthly, { datum: "2027-01-31", voltooid: "2027-01-31", today: "2027-01-31" })).toBe("2027-02-28");
    expect(nextOccurrence(monthly, { datum: "2027-02-28", voltooid: "2027-02-28", today: "2027-02-28" })).toBe("2027-03-31");
    expect(nextOccurrence(rule("jaar"), { datum: "2026-12-24", voltooid: "2026-12-24", today: "2026-12-24" })).toBe("2027-12-24");
  });

  it("starts today when today fits, else on the next fitting day", () => {
    expect(firstOccurrence(rule("week", { dagen: [4] }), "2026-12-17")).toBe("2026-12-17");
    expect(firstOccurrence(rule("week", { dagen: [1] }), "2026-12-17")).toBe("2026-12-21");
    expect(firstOccurrence(rule("maand", { maanddag: 15 }), "2026-12-17")).toBe("2027-01-15");
    expect(firstOccurrence(rule("werkdag"), "2026-12-19")).toBe("2026-12-21");
  });
});
