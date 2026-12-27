import { describe, expect, it, vi } from "vitest";
import { createGarminService, mapDailySummaries, mapGarminActivities, mapSleep } from "./garmin-service.js";

// All values here are made up; no real Garmin output.
const MINUTE = 60 * 1000;
const failure = (code, extra) => Object.assign(new Error("geheim detail"), { code, ...extra });

function setup(overrides = {}) {
  let time = Date.parse("2026-01-02T10:00:00Z");
  const client = {
    tokenExpiresAt: vi.fn(async () => 0),
    sleep: vi.fn(async (date) => ({ calendarDate: date, sleepTimeSeconds: 25200 })),
    dailySummaries: vi.fn(async () => ({ data: [{ calendarDate: "2026-01-02", bodyBattery: { latestValue: 61 }, movement: { steps: { value: 0, goal: 8000 } } }] })),
    activities: vi.fn(async () => []),
    ...overrides,
  };
  const onError = vi.fn();
  return { client, onError, service: createGarminService({ client, now: () => time, onError }), advance: (ms) => { time += ms; } };
}

describe("garmin mapping", () => {
  it("keeps missing values null and a real zero as zero", () => {
    expect(mapSleep(null)).toBeNull();
    expect(mapSleep({ calendarDate: "2026-01-02", sleepTimeSeconds: 0 })).toBeNull();
    expect(mapSleep({ calendarDate: "2026-01-02", sleepTimeSeconds: 100 })).toMatchObject({ seconds: 100, deepSeconds: null });
    expect(mapDailySummaries(null)).toEqual({ bodyBattery: null, steps: null });
    expect(mapDailySummaries({ data: [
      { calendarDate: "2026-01-01", bodyBattery: { latestValue: 30 }, movement: { steps: { value: 9000 } } },
      { calendarDate: "2026-01-02", bodyBattery: {}, movement: { steps: { value: 0 } } },
    ] })).toEqual({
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
