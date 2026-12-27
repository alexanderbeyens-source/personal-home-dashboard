import { deflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { exerciseName, mapSets, unzip } from "./garmin-fit.js";
import { run } from "./garmin-test.js";

// All values here are made up; no real Garmin output.
const types = { benchPressExerciseName: { 1: "barbellBenchPress" } };

function zip(name, content) {
  const data = deflateRawSync(Buffer.from(content));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, Buffer.from(name), data, central, Buffer.from(name), end]);
}

const client = (overrides = {}) => ({
  tokenExpiresAt: vi.fn(async () => 0),
  sleep: vi.fn(async () => ({ sleepTimeSeconds: 25260 })),
  dailySummaries: vi.fn(async () => ({ data: [] })),
  activities: vi.fn(async () => [
    { activityId: 7, activityName: "Neptraining", summarizedExerciseSets: [{ category: "BENCH_PRESS", sets: 3, reps: 30, maxWeight: 41000 }] },
  ]),
  activityWorkouts: vi.fn(async () => []),
  activityFile: vi.fn(),
  ...overrides,
});

async function output(options) {
  const lines = [];
  const overview = await run({ fitSdk: null, now: 0, log: (line) => lines.push(line), ...options });
  return { text: lines.join("\n"), overview: Object.fromEntries(overview) };
}

describe("garmin activity file", () => {
  it("unzips in memory and rejects something else", () => {
    expect(unzip(zip("7.fit", "inhoud")).map((file) => [file.name, file.data.toString()])).toEqual([["7.fit", "inhoud"]]);
    expect(() => unzip(Buffer.from("geen zip"))).toThrow("Geen geldig ZIP-bestand.");
  });

  it("maps sets, names the exercise and keeps missing values as null", () => {
    expect(exerciseName(["benchPress"], [1], types)).toBe("barbellBenchPress");
    expect(exerciseName(["benchPress"], undefined, types)).toBe("benchPress");
    expect(mapSets({ setMesgs: [{ setType: "active", repetitions: 0, category: ["benchPress"], categorySubtype: [1] }] }, types))
      .toEqual([{ type: "active", exercise: "barbellBenchPress", reps: 0, kg: null, seconds: null }]);
    expect(mapSets({}, types)).toEqual([]);
  });
});

describe("garmin test script", () => {
  it("shows values and marks missing data instead of zero", async () => {
    const { text, overview } = await output({ client: client() });
    expect(text).toContain("Slaapduur: 7 u 1 min");
    expect(text).toContain("BENCH_PRESS: 3 sets, 30 reps samen, zwaarste 41 kg");
    expect(text).toContain("Stappen: niet beschikbaar");
    expect(overview).toMatchObject({ Slaapduur: "beschikbaar", Stappen: "leeg" });
  });

  it("leaves out every value with --zonder-waarden", async () => {
    const { text } = await output({ client: client(), withValues: false });
    expect(text).not.toMatch(/7 u 1 min|BENCH_PRESS|41|Neptraining|id 7/);
    expect(text).toContain("beschikbaar        Slaapduur");
  });

  it("stops all calls once the limit is reached", async () => {
    const limited = client({
      sleep: vi.fn(async () => { throw Object.assign(new Error("Limiet."), { code: "rate_limited", kind: "http", upstreamStatus: 429, retryAfterSeconds: 60 }); }),
    });
    const { text } = await output({ client: limited });
    expect(text).toContain("Wacht minstens 60 seconden.");
    expect(limited.activities).not.toHaveBeenCalled();
    expect(limited.activityWorkouts).not.toHaveBeenCalled();
  });
});
