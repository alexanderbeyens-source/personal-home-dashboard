import { describe, expect, it } from "vitest";
import { addDays, compareGroups, heartRateZones, links, normalRange, recovery, weekOverview } from "./health-insights.js";

const today = "2026-11-24";
const day = (date, values = {}) => ({ date, sleepSeconds: null, sleepScore: null, restingHr: null, hrv: null, steps: null, ...values });
// `count` days ending yesterday, oldest first.
const history = (count, values) => Array.from({ length: count }, (_, index) => day(addDays(today, index - count), values(index)));
const activity = (date, values = {}) => ({ id: date, type: "Run", start: `${date}T18:00:00`, movingSeconds: 3600, hrZoneSeconds: null, ...values });

describe("normal range", () => {
  it("needs at least 7 values and leaves out the day itself", () => {
    expect(normalRange(history(6, () => ({ hrv: 60 })), "hrv", today)).toBeNull();
    const range = normalRange([...history(10, (index) => ({ hrv: index % 2 ? 62 : 58 })), day(today, { hrv: 200 })], "hrv", today);
    expect(range.average).toBe(60);
    expect(range).toMatchObject({ low: 58, high: 62 });
  });

  it("ignores values older than 28 days", () => {
    const days = [day(addDays(today, -40), { hrv: 500 }), ...history(28, () => ({ hrv: 60 }))];
    expect(normalRange(days, "hrv", today)).toMatchObject({ average: 60, days: 28 });
  });
});

describe("recovery", () => {
  const usual = history(20, (index) => ({ hrv: index % 2 ? 62 : 58, restingHr: index % 2 ? 51 : 53, sleepSeconds: index % 2 ? 26000 : 28000 }));

  it("counts only the unfavourable side as a signal", () => {
    const worse = recovery([...usual, day(today, { hrv: 45, restingHr: 60, sleepSeconds: 27000 })], today);
    expect(worse).toMatchObject({ date: today, compared: 3, signals: 2 });
    expect(worse.items.map((item) => item.position)).toEqual(["lower", "higher", "normal"]);
    const better = recovery([...usual, day(today, { hrv: 75, restingHr: 45, sleepSeconds: 33000 })], today);
    expect(better.signals).toBe(0);
  });

  it("treats a value on the shown edge of the range as normal", () => {
    // Range 58 to 62 (62.05 before rounding down).
    expect(recovery([...usual, day(today, { hrv: 57.6 })], today).signals).toBe(0);
    expect(recovery([...usual, day(today, { hrv: 57.4 })], today).signals).toBe(1);
  });

  it("falls back to yesterday, but not to older values", () => {
    expect(recovery(usual, today).date).toBe("2026-11-23");
    expect(recovery(usual.slice(0, -1), today)).toBeNull();
  });

  it("makes no comparison without enough history", () => {
    expect(recovery([day(today, { hrv: 45 })], today)).toMatchObject({ compared: 0, signals: 0 });
  });
});

describe("week overview and zones", () => {
  it("compares the last 7 days with the 7 before and leaves out today's steps", () => {
    const days = [...history(13, (index) => ({ steps: index < 7 ? 5000 : 9000, sleepSeconds: 27000 })), day(today, { steps: 10 })];
    const week = weekOverview(days, [activity(today), activity("2026-11-18"), activity("2026-11-17", { movingSeconds: null })], today);
    expect(week.current).toMatchObject({ from: "2026-11-18", activities: 2, activeSeconds: 7200, steps: 9000 });
    expect(week.previous).toMatchObject({ from: "2026-11-11", to: "2026-11-17", activities: 1, activeSeconds: 0, steps: 5000 });
  });

  it("keeps unknown as null", () => {
    expect(weekOverview([], null, today).current).toMatchObject({ activities: null, activeSeconds: null, sleepSeconds: null, steps: null });
    expect(heartRateZones(null, today)).toBeNull();
    expect(heartRateZones([activity(today)], today)).toBeNull();
  });

  it("adds up the zones of the last 28 days", () => {
    const zones = heartRateZones([
      activity(today, { hrZoneSeconds: [600, 1200, 0] }),
      activity("2026-11-10", { hrZoneSeconds: [0, 300, 60] }),
      activity("2026-10-01", { hrZoneSeconds: [9999, 0, 0] }),
    ], today);
    expect(zones).toEqual({ days: 28, activities: 2, seconds: [600, 1500, 60] });
  });
});

describe("links", () => {
  it("only reports a difference with enough days and a clear gap", () => {
    const around = (value, count) => Array.from({ length: count }, (_, index) => value + (index % 3) - 1);
    expect(compareGroups(around(60, 9), around(50, 40))).toMatchObject({ status: "collecting", difference: null, first: 9 });
    expect(compareGroups(around(60, 12), around(60, 12)).status).toBe("none");
    expect(compareGroups(around(60, 12), around(50, 12))).toMatchObject({ status: "clear", difference: 10 });
  });

  it("links a night to the training of the day before, without walks", () => {
    const days = history(40, (index) => ({ sleepSeconds: (index % 2 ? 28000 : 25000) + (index % 3) * 60 }));
    // Trained on even days, so the odd days follow a training.
    const trained = days.filter((_, index) => index % 2 === 0).map((item) => activity(item.date));
    const walks = days.filter((_, index) => index % 2).map((item) => activity(item.date, { type: "Walk" }));
    const link = links(days, [...trained, ...walks], today).items.find((item) => item.id === "training-sleep");
    expect(link).toMatchObject({ status: "clear", first: 20, second: 20 });
    expect(link.difference).toBeGreaterThan(2900);
  });
});
