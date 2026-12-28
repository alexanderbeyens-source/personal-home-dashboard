import { describe, expect, it, vi } from "vitest";
import { formatFetchError } from "./fetch-errors.js";
import { GARMIN_API, createGarminClient, createGarminRequest, garminConfigFromEnv, retryAfterSeconds, tokenExpiry } from "./garmin.js";

// All values here are made up; no real Garmin output.
const HOUR = 60 * 60 * 1000;
const KEY = "nep-sleutel-voor-test";
const jwt = (expiresAt, id = "a") => `kop.${Buffer.from(JSON.stringify({ exp: expiresAt / 1000, id })).toString("base64url")}.handtekening`;
const reply = (status, body = "", retryAfter = null) => ({ status, body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)), retryAfter });

function setup(answer = () => reply(200, [])) {
  let time = 0;
  let tokens = 0;
  const request = vi.fn(async (options) =>
    options.method === "POST" ? reply(200, jwt(time + 24 * HOUR, String((tokens += 1)))) : answer(options));
  const client = createGarminClient({ apiKey: KEY, request, now: () => time });
  const count = (method) => request.mock.calls.filter(([options]) => options.method === method).length;
  return { client, request, count, advance: (ms) => { time += ms; } };
}

describe("garmin config", () => {
  it("reads the key and rejects one that cannot be a header, without repeating it", () => {
    expect(garminConfigFromEnv({})).toBeNull();
    expect(garminConfigFromEnv({ GARMIN_API_KEY: ` ${KEY}\n` })).toEqual({ apiKey: KEY, tokenSecret: null });
    try {
      garminConfigFromEnv({ GARMIN_API_KEY: "geheim\nstuk" });
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: "invalid_config" });
      expect(error.message).not.toContain("geheim");
    }
  });
});

describe("garmin token", () => {
  it("sends the key only to the token endpoint and reuses one token", async () => {
    const { client, request, count } = setup();
    await Promise.all([client.activities(), client.sleep("2026-01-02")]);
    await client.activities();
    expect(count("POST")).toBe(1);
    for (const [options] of request.mock.calls) {
      expect(options.headers.authorization.startsWith(options.method === "POST" ? "ApiKey " : "Bearer ")).toBe(true);
    }
  });

  it("replaces the token when less than an hour is left", async () => {
    const { client, count, advance } = setup();
    await client.activities();
    advance(22 * HOUR);
    await client.activities();
    expect(count("POST")).toBe(1);
    advance(1.5 * HOUR);
    await client.activities();
    expect(count("POST")).toBe(2);
  });

  it("does not retry a rejected token, but asks for a new one on the next call", async () => {
    let status = 401;
    const { client, count } = setup(() => reply(status, []));
    await expect(client.activities()).rejects.toMatchObject({ code: "token_rejected" });
    expect([count("POST"), count("GET")]).toEqual([1, 1]);
    status = 200;
    await client.activities();
    expect(count("POST")).toBe(2);
  });

  it("does not repeat an unexpected token in the error", () => {
    expect(() => tokenExpiry("geheim-token")).toThrow(/^Garmin gaf een onverwacht toegangstoken\.$/);
  });
});

describe("garmin errors", () => {
  it.each([401, 403])("reports a rejected key (%i) once, without the key or the response body", async (status) => {
    const request = vi.fn(async () => reply(status, `sleutel ${KEY} onbekend`));
    const error = await createGarminClient({ apiKey: KEY, request }).activities().catch((caught) => caught);
    expect(error.code).toBe("key_rejected");
    expect(request).toHaveBeenCalledTimes(1);
    expect(`${error.stack} ${JSON.stringify(error)} ${formatFetchError(error)}`).not.toContain(KEY);
  });

  it("reports a limit with its waiting time and does not retry", async () => {
    const { client, count } = setup(() => reply(429, "", "120"));
    await expect(client.activities()).rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 120 });
    expect(count("GET")).toBe(1);
  });

  it("separates forbidden parts and outages", async () => {
    await expect(setup(() => reply(403)).client.activities()).rejects.toMatchObject({ code: "forbidden" });
    await expect(setup(() => reply(503)).client.activities()).rejects.toMatchObject({ code: "unavailable", upstreamStatus: 503 });
  });

  it("returns null for an empty answer and rejects invalid JSON", async () => {
    await expect(setup(() => reply(200)).client.sleep("2026-01-02")).resolves.toBeNull();
    await expect(setup(() => reply(200, "<html>")).client.activities()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("reads Retry-After as seconds or as a date", () => {
    expect(retryAfterSeconds("90", 0)).toBe(90);
    expect(retryAfterSeconds("Thu, 01 Jan 1970 00:01:00 GMT", 0)).toBe(60);
    expect(retryAfterSeconds("later", 0)).toBeNull();
    expect(retryAfterSeconds(null, 0)).toBeNull();
  });
});

describe("garmin requests", () => {
  it("uses the documented paths and refuses anything but a number as activity id", async () => {
    const { client, request } = setup();
    await client.sleep("2026-01-02");
    await client.dailySummaries("2026-01-02", "2026-01-02");
    await client.activityFile(12);
    expect(request.mock.calls.slice(1).map(([options]) => options.path)).toEqual([
      "/sleep-service/sleep/dailySleep?date=2026-01-02",
      "/usersummary-service/v2/dailysummaries?startDate=2026-01-02&endDate=2026-01-02",
      "/download-service/files/activity/12",
    ]);
    await expect(client.activityFile("../1")).rejects.toThrow("Ongeldig activiteitsnummer.");
  });

  it("only goes to Garmin's host, follows no redirects and stops above the size limit", async () => {
    const fetch = vi.fn(async () => new Response("0123456789"));
    const request = createGarminRequest({ fetch });
    await expect(request({ method: "GET", path: "/x", headers: {}, maxBytes: 5 })).rejects.toMatchObject({ kind: "size" });
    expect((await request({ method: "GET", path: "/x", headers: {}, maxBytes: 50 })).body.toString()).toBe("0123456789");
    expect(fetch).toHaveBeenCalledWith(`${GARMIN_API}/x`, expect.objectContaining({ redirect: "error" }));
  });
});
