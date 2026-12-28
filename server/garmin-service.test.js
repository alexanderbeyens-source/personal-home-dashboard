import { describe, expect, it, vi } from "vitest";
import { createGarminLedger } from "./garmin-ledger.js";
import {
  createGarminService, mapDailySummaries, mapFitnessAge, mapGarminActivities, mapHrv, mapSleep, mapTonight, mapVo2Max, mapWeight, mondayOf,
} from "./garmin-service.js";

// All values here are made up; no real Garmin output.
const MINUTE = 60 * 1000;
const failure = (code, extra) => Object.assign(new Error("geheim detail"), { code, ...extra });

function setup(overrides = {}, { ledger, start = "2026-01-02T10:00:00Z" } = {}) {
  let time = Date.parse(start);
  const client = {
    tokenExpiresAt: vi.fn(async () => 0),
    sleep: vi.fn(async (date) => ({ calendarDate: date, sleepTimeSeconds: 25200 })),
    dailySummaries: vi.fn(async () => ({ data: [{ calendarDate: "2026-01-02", bodyBattery: { latestValue: 61 }, movement: { steps: { value: 0, goal: 8000 } } }] })),
    activities: vi.fn(async () => []),
    hrvSummaries: vi.fn(async () => ({ hrvSummaries: [{ calendarDate: "2026-01-02", lastNightAvg: 55 }] })),
    vo2Max: vi.fn(async () => []),
    fitnessAge: vi.fn(async () => [{ fitnessAge: 30 }]),
    weight: vi.fn(async () => null),
    ...overrides,
  };
  const onError = vi.fn();
  return { client, onError, service: createGarminService({ client, ledger, now: () => time, onError }), advance: (ms) => { time += ms; } };
}

describe("garmin mapping", () => {
  it("keeps missing values null and a real zero as zero", () => {
    expect(mapSleep(null)).toBeNull();
    expect(mapSleep({ calendarDate: "2026-01-02", sleepTimeSeconds: 0 })).toBeNull();
    expect(mapSleep({ calendarDate: "2026-01-02", sleepTimeSeconds: 100 })).toMatchObject({ seconds: 100, deepSeconds: null });
    expect(mapDailySummaries(null, "2026-01-02")).toEqual({ bodyBattery: null, steps: null, restingHr: null, stress: null, intensity: null });
    expect(mapDailySummaries({ data: [
      { calendarDate: "2026-01-01", bodyBattery: { latestValue: 30 }, movement: { steps: { value: 9000 } } },
      { calendarDate: "2026-01-02", bodyBattery: {}, movement: { steps: { value: 0 } } },
    ] }, "2026-01-02")).toMatchObject({
      bodyBattery: { date: "2026-01-01", value: 30, highest: null, lowest: null },
      steps: { date: "2026-01-02", value: 0, goal: null },
    });
  });

  it("shows at most five activities with a start time Safari can read", () => {
    const records = Array.from({ length: 7 }, (_, index) => ({ activityId: index + 1, startTimeLocal: "2026-01-02 07:10:00", activityType: { typeKey: "running" }, duration: 60 }));
    const mapped = mapGarminActivities([{ activityId: 9 }, ...records]);
    expect(mapped).toHaveLength(5);
    expect(mapped[0]).toMatchObject({ id: "1", name: null, type: "running", start: "2026-01-02T07:10:00", movingSeconds: 60, distanceMeters: null });
  });
});

describe("garmin extra mapping", () => {
  it("adds this week's intensity minutes from Monday and counts vigorous ones twice", () => {
    expect(mondayOf("2026-01-04")).toBe("2025-12-29");
    expect(mondayOf("2026-01-05")).toBe("2026-01-05");
    const day = (calendarDate, moderate, vigorous) => ({ calendarDate, intensityMinutes: { goal: 150, moderate, vigorous } });
    expect(mapDailySummaries({ data: [day("2025-12-28", 90, 0), day("2025-12-29", 10, 5), day("2026-01-02", 0, 10)] }, "2026-01-02").intensity)
      .toEqual({ minutes: 40, goal: 150 });
    expect(mapDailySummaries({ data: [{ calendarDate: "2026-01-02", stress: { avgLevel: 31, qualifier: "balanced_awake" }, heartRate: { restingValue: 0 } }] }, "2026-01-02"))
      .toMatchObject({ stress: { value: 31, level: "balanced" }, restingHr: null, intensity: null });
  });

  it("gives the bedtime window and refuses a sleep need that cannot be minutes", () => {
    expect(mapTonight({ nextSleepNeed: { actual: 480, recommendedBedtimeStartMins: 1350, recommendedBedtimeEndMins: 1440 } }))
      .toEqual({ needMinutes: 480, bedtimeFrom: "22:30", bedtimeTo: "00:00" });
    expect(mapTonight({ nextSleepNeed: { actual: 28800 } })).toBeNull();
    expect(mapTonight({})).toBeNull();
  });

  it("gives strength totals per exercise in kilograms", () => {
    const [activity] = mapGarminActivities([{ activityId: 1, startTimeLocal: "2026-01-02 07:10:00", summarizedExerciseSets: [
      { category: "BENCH_PRESS", subCategory: "BARBELL_BENCH_PRESS", sets: 3, reps: 24, maxWeight: 62500, volume: 1400000 },
      { category: "UNKNOWN", sets: 1, reps: 0, maxWeight: 0, volume: 0 },
      { category: "PLANK" },
    ] }]);
    expect(activity.exercises).toEqual([
      { name: "Barbell bench press", sets: 3, reps: 24, maxKg: 62.5, volumeKg: 1400 },
      { name: "Onbekende oefening", sets: 1, reps: null, maxKg: null, volumeKg: null },
    ]);
  });

  it("maps HRV, VO2max, fitness age and weight, and keeps nothing as null", () => {
    expect([mapHrv(null), mapVo2Max(null), mapFitnessAge([]), mapWeight(null)]).toEqual([null, null, null, null]);
    expect(mapHrv({ hrvSummaries: [
      { calendarDate: "2026-01-01", lastNightAvg: 50 },
      { calendarDate: "2026-01-02", lastNightAvg: 55, weeklyAvg: 52, status: "BALANCED", baseline: { balancedLow: 45, balancedUpper: 60 } },
    ] })).toEqual({ date: "2026-01-02", lastNight: 55, weekly: 52, normalLow: 45, normalHigh: 60, status: "BALANCED" });
    expect(mapVo2Max([{ generic: { calendarDate: "2026-01-01", vo2MaxValue: 48 }, cycling: null }])).toEqual({ general: { date: "2026-01-01", value: 48 }, cycling: null });
    expect(mapFitnessAge([{ fitnessAge: 30.4, chronologicalAge: 35 }])).toEqual({ value: 30.4, actualAge: 35, achievable: null });
    const weight = mapWeight({
      dailyWeightSummaries: [{ latestWeight: { calendarDate: "2026-01-02", weight: 80, bodyFat: 18, muscleMass: 35000 } }],
      previousDateWeight: { calendarDate: "2025-12-01", weight: 81 },
    });
    expect(weight).toMatchObject({ kg: 80, change: { kg: -1, since: "2025-12-01" }, fatPercent: 18, muscleKg: 35, boneKg: null });
  });
});

// A made-up data repository with one file, as the GitHub Contents API answers it.
function repository() {
  const file = { text: null, version: 0 };
  const github = vi.fn(async (method, body) => {
    if (method === "GET") {
      return file.text === null ? { status: 404, json: null }
        : { status: 200, json: { sha: `s${file.version}`, content: Buffer.from(file.text).toString("base64") } };
    }
    if ((body.sha ?? null) !== (file.text === null ? null : `s${file.version}`)) return { status: 409, json: null };
    file.text = Buffer.from(body.content, "base64").toString("utf8");
    file.version += 1;
    return { status: 200, json: { content: { sha: `s${file.version}` } } };
  });
  return { file, github };
}

describe("rationed garmin data", () => {
  it("asks at most four times a day, an hour apart, and again after midnight", async () => {
    const { client, service, advance } = setup();
    expect(await service.getExtra()).toMatchObject({ usedToday: 1, maxPerDay: 4, nextFrom: "12:00", items: { hrv: { value: { lastNight: 55 } }, vo2Max: { value: null } } });
    await Promise.all([service.getExtra(), service.getExtra()]);
    advance(59 * MINUTE);
    await service.getExtra();
    expect(client.hrvSummaries).toHaveBeenCalledTimes(1);
    for (let round = 0; round < 5; round += 1) {
      advance(61 * MINUTE);
      await service.getExtra();
    }
    for (const call of ["hrvSummaries", "vo2Max", "fitnessAge", "weight"]) expect(client[call]).toHaveBeenCalledTimes(4);
    expect(await service.getExtra()).toMatchObject({ usedToday: 4, nextFrom: "morgen 00:00" });
    advance(8 * 60 * MINUTE);
    expect(await service.getExtra()).toMatchObject({ usedToday: 1 });
    expect(client.weight).toHaveBeenCalledTimes(5);
  });

  it("keeps the hour between rounds across midnight", async () => {
    const { client, service, advance } = setup({}, { start: "2026-01-02T22:50:00Z" });
    await service.getExtra();
    advance(20 * MINUTE);
    expect(await service.getExtra()).toMatchObject({ usedToday: 0, nextFrom: "00:50" });
    expect(client.weight).toHaveBeenCalledTimes(1);
  });

  it("still counts after a restart, and stores no health data", async () => {
    const { file, github } = repository();
    await setup({}, { ledger: createGarminLedger({ github }) }).service.getExtra();
    expect(JSON.parse(file.text)).toEqual({ versie: 1, rondes: ["2026-01-02T10:00:00.000Z"], gegevensWachtTot: null, tokenaanvragen: [], tokenWachtTot: null });
    const restarted = setup({}, { ledger: createGarminLedger({ github }), start: "2026-01-02T10:30:00Z" });
    expect(await restarted.service.getExtra()).toMatchObject({ usedToday: 1, items: { hrv: null } });
    expect(restarted.client.hrvSummaries).not.toHaveBeenCalled();
  });

  it("lets only one of two servers use the same round", async () => {
    const { github } = repository();
    const first = setup({}, { ledger: createGarminLedger({ github }) });
    const second = setup({}, { ledger: createGarminLedger({ github }) });
    await Promise.all([first.service.getExtra(), second.service.getExtra()]);
    expect(first.client.weight.mock.calls.length + second.client.weight.mock.calls.length).toBe(1);
  });

  it("asks nothing when the count cannot be read", async () => {
    const { client, service, onError } = setup({}, { ledger: createGarminLedger({ github: async () => ({ status: 500, json: null }) }) });
    expect(await service.getExtra()).toMatchObject({ usedToday: null, nextFrom: null, warnings: [{ source: "Teller" }] });
    expect(client.hrvSummaries).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("ledger", expect.any(Error));
  });

  it("stops the round at a limit, which also holds for the other data and after a restart", async () => {
    const { github } = repository();
    const { client, service } = setup({ vo2Max: vi.fn(async () => { throw failure("rate_limited", { retryAfterSeconds: 7200 }); }) }, { ledger: createGarminLedger({ github }) });
    expect(await service.getExtra()).toMatchObject({ nextFrom: "13:00", items: { hrv: { value: { lastNight: 55 } }, weight: null }, warnings: [{ message: "De limiet van Garmin is bereikt." }] });
    expect(client.fitnessAge).not.toHaveBeenCalled();
    await expect(service.get()).rejects.toThrow("tot 13:00");
    const restarted = setup({}, { ledger: createGarminLedger({ github }), start: "2026-01-02T11:30:00Z" });
    await expect(restarted.service.get()).rejects.toThrow("tot 13:00");
    await restarted.service.getExtra();
    expect(restarted.client.tokenExpiresAt).not.toHaveBeenCalled();
    expect(restarted.client.hrvSummaries).not.toHaveBeenCalled();
  });

  it("goes on with the other values when one fails", async () => {
    const { service } = setup({ hrvSummaries: vi.fn(async () => { throw failure("unavailable"); }) });
    const data = await service.getExtra();
    expect(data).toMatchObject({ items: { hrv: null, fitnessAge: { value: { value: 30 } } }, warnings: [{ source: "HRV", message: "Ophalen is niet gelukt." }] });
    expect(JSON.stringify(data)).not.toContain("geheim");
  });
});

describe("garmin service", () => {
  it("shares simultaneous requests, caches 30 minutes and limits the refresh button to 5", async () => {
    const { client, service, advance } = setup();
    await Promise.all([service.get(), service.get()]);
    await service.get({ refresh: true });
    expect(client.sleep).toHaveBeenCalledTimes(1);
    advance(6 * MINUTE);
    await service.get();
    expect(client.sleep).toHaveBeenCalledTimes(1);
    await service.get({ refresh: true });
    expect(client.sleep).toHaveBeenCalledTimes(2);
    advance(30 * MINUTE);
    await service.get();
    expect(client.sleep).toHaveBeenCalledTimes(3);
  });

  it("explains a rejected key after one request and remembers it", async () => {
    const { client, service } = setup({ tokenExpiresAt: vi.fn(async () => { throw failure("key_rejected"); }) });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(service.get({ refresh: true })).rejects.toMatchObject({ status: 502, code: "garmin_unavailable", message: expect.stringContaining("verlopen of ongeldig") });
    }
    expect(client.tokenExpiresAt).toHaveBeenCalledTimes(1);
    expect(client.sleep).not.toHaveBeenCalled();
  });

  it("asks nothing during a limit, not even with the refresh button", async () => {
    const { client, service, advance } = setup({ tokenExpiresAt: vi.fn(async () => { throw failure("rate_limited", { retryAfterSeconds: 3600 }); }) });
    await expect(service.get()).rejects.toThrow("tot 12:00");
    advance(59 * MINUTE);
    await expect(service.get({ refresh: true })).rejects.toThrow("limiet");
    expect(client.tokenExpiresAt).toHaveBeenCalledTimes(1);
    advance(2 * MINUTE);
    await expect(service.get()).rejects.toThrow("limiet");
    expect(client.tokenExpiresAt).toHaveBeenCalledTimes(2);
  });

  it("still shows the other parts when one fails, and names the missing one", async () => {
    const { service, onError } = setup({ sleep: vi.fn(async () => { throw failure("unavailable"); }) });
    const data = await service.get();
    expect(data).toMatchObject({ sleep: null, bodyBattery: { value: 61 }, steps: { value: 0 }, activities: [], stale: false });
    expect(data.warnings).toEqual([{ source: "Slaap", message: expect.stringContaining("tijdelijk niet beschikbaar") }]);
    expect(JSON.stringify(data)).not.toContain("geheim");
    expect(onError).toHaveBeenCalledWith("sleep", expect.any(Error));
  });

  it("keeps the last good data, marked stale with its own time", async () => {
    const { client, service, advance } = setup();
    const first = await service.get();
    client.tokenExpiresAt.mockRejectedValue(failure("unavailable"));
    advance(31 * MINUTE);
    const second = await service.get();
    expect(second).toMatchObject({ stale: true, updatedAt: first.updatedAt, sleep: { seconds: 25200 } });
    expect(second.warnings).toHaveLength(1);
    expect(second.warnings[0].source).toBe("Garmin");
  });
});
