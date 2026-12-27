import { describe, expect, it, vi } from "vitest";
import { createGarminClient } from "./garmin.js";
import { createGarminLedger, createTokenBudget } from "./garmin-ledger.js";
import { createGarminService } from "./garmin-service.js";
import { createGarminTokenStore } from "./garmin-token-store.js";

// Made-up key and tokens. The data repository and Garmin live outside a "server", so a new server()
// is a restart of Render.
const HOUR = 60 * 60 * 1000;
const START = Date.parse("2026-01-02T10:00:00Z");
const KEY = "nep-sleutel-abc";

function file() {
  const state = { text: null, version: 0, down: false };
  const github = async (method, body) => {
    if (state.down) return { status: 500, json: null };
    if (method === "GET") return state.text === null ? { status: 404, json: null } : { status: 200, json: { sha: `s${state.version}`, content: Buffer.from(state.text).toString("base64") } };
    if ((body.sha ?? null) !== (state.text === null ? null : `s${state.version}`)) return { status: 409, json: null };
    state.text = Buffer.from(body.content, "base64").toString("utf8");
    state.version += 1;
    return { status: 200, json: { content: { sha: `s${state.version}` } } };
  };
  return { state, github };
}

function world() {
  const ledgerFile = file();
  const tokenFile = file();
  const garmin = { time: START, tokenRequests: 0, tokenAnswer: null, dataStatus: 200 };
  const jwt = () => `h.${Buffer.from(JSON.stringify({ exp: (garmin.time + 24 * HOUR) / 1000, n: garmin.tokenRequests })).toString("base64url")}.geheim`;
  const answer = (status, body = "", retryAfter = null) => ({ status, body: Buffer.from(body), retryAfter });
  const request = vi.fn(async ({ method }) => {
    if (method !== "POST") return answer(garmin.dataStatus, garmin.dataStatus === 200 ? "{}" : "");
    garmin.tokenRequests += 1;
    return garmin.tokenAnswer ? answer(...garmin.tokenAnswer) : answer(200, jwt());
  });
  const server = (apiKey = KEY) => {
    const now = () => garmin.time;
    const onError = vi.fn();
    const ledger = createGarminLedger({ github: ledgerFile.github });
    const client = createGarminClient({
      apiKey, request, now, tokenBudget: createTokenBudget({ ledger, now }), tokenStore: createGarminTokenStore({ apiKey, github: tokenFile.github }), onStoreError: onError,
    });
    return { client, onError, service: createGarminService({ client, ledger, now, onError }) };
  };
  return { garmin, ledgerFile, tokenFile, request, server };
}

describe("garmin token", () => {
  it("survives restarts and is replaced after a day", async () => {
    const { garmin, server } = world();
    for (let restart = 0; restart < 10; restart += 1) {
      await server().service.get();
      garmin.time += 2 * HOUR;
    }
    expect(garmin.tokenRequests).toBe(1);
    garmin.time += 4 * HOUR;
    await server().service.get();
    expect(garmin.tokenRequests).toBe(2);
  });

  it("is unreadable in the file and useless with another key", async () => {
    const { garmin, tokenFile, ledgerFile, server } = world();
    const { client } = server();
    await client.tokenExpiresAt();
    for (const text of [tokenFile.state.text, ledgerFile.state.text]) {
      expect(text).not.toContain("geheim");
      expect(text).not.toContain(KEY);
    }
    await expect(createGarminTokenStore({ apiKey: KEY, github: tokenFile.github }).load()).resolves.toContain(".geheim");
    await expect(createGarminTokenStore({ apiKey: "andere", github: tokenFile.github }).load()).resolves.toBeNull();
    await server("andere").client.tokenExpiresAt();
    expect(garmin.tokenRequests).toBe(2);
  });

  it("asks at most three times in 24 hours when Garmin refuses, whatever restarts and the button do", async () => {
    const { garmin, server } = world();
    garmin.tokenAnswer = [500];
    let running = server();
    await expect(running.service.get()).rejects.toMatchObject({ code: "garmin_unavailable", message: expect.stringMatching(/toegangstoken.*Render.*vanaf 17:00/) });
    for (let quarter = 1; quarter < 4 * 24; quarter += 1) {
      garmin.time += HOUR / 4;
      if (quarter % 3 === 0) running = server();
      await expect(running.service.get({ refresh: true })).rejects.toThrow("toegangstoken");
      await running.service.getExtra();
    }
    expect(garmin.tokenRequests).toBe(3);
  });

  it("starts no round without a token", async () => {
    const { garmin, server } = world();
    garmin.tokenAnswer = [500];
    const { service, onError } = server();
    expect(await service.getExtra()).toMatchObject({ usedToday: 0, nextFrom: "17:00", warnings: [{ source: "Garmin", message: expect.stringContaining("toegangstoken") }] });
    expect(onError).toHaveBeenCalledTimes(1);
    garmin.tokenAnswer = null;
    garmin.time += 6 * HOUR;
    expect(await service.getExtra()).toMatchObject({ usedToday: 1, warnings: [] });
  });

  it("follows the waiting time in the body of a limit, also when blocked without an end", async () => {
    for (const [seconds, until] of [[73000, "morgen 07:16"], [-1, "morgen 11:00"]]) {
      const { garmin, server } = world();
      garmin.tokenAnswer = [429, JSON.stringify({ count: 6, limit: 5, retryInSeconds: seconds })];
      await expect(server().service.get()).rejects.toThrow(`limiet van Garmin is bereikt. Northstar vraagt niets meer op tot ${until}`);
      await expect(server().service.get()).rejects.toThrow(until);
      expect(garmin.tokenRequests).toBe(1);
    }
  });

  it("tries a rejected key once, and a new key right after the restart", async () => {
    const { garmin, server } = world();
    garmin.tokenAnswer = [401];
    const { service } = server();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(service.get({ refresh: true })).rejects.toThrow("verlopen of ongeldig");
      garmin.time += HOUR;
    }
    expect(garmin.tokenRequests).toBe(1);
    garmin.tokenAnswer = null;
    await server("nieuw").service.get();
    expect(garmin.tokenRequests).toBe(2);
  });

  it("asks nothing when the counter cannot be read", async () => {
    const { garmin, ledgerFile, server } = world();
    ledgerFile.state.down = true;
    const { service, onError } = server();
    await expect(service.get()).rejects.toThrow("niet nagaan");
    expect(onError.mock.calls.map(([part]) => part)).not.toContain("token");
    expect(garmin.tokenRequests).toBe(0);
  });

  it("does not reuse a stored token that Garmin refused", async () => {
    const { garmin, server } = world();
    const { client } = server();
    garmin.dataStatus = 401;
    await expect(client.activities()).rejects.toMatchObject({ code: "token_rejected" });
    garmin.dataStatus = 200;
    await client.activities();
    expect(garmin.tokenRequests).toBe(2);
  });

  it("lets two servers together make one request while the first is still waiting", async () => {
    const { garmin, server } = world();
    const results = await Promise.allSettled([server().client.tokenExpiresAt(), server().client.tokenExpiresAt()]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(garmin.tokenRequests).toBe(1);
  });

  it("still works when the token cannot be stored", async () => {
    const { tokenFile, server } = world();
    tokenFile.state.down = true;
    const { client, onError } = server();
    await expect(client.tokenExpiresAt()).resolves.toBeGreaterThan(START);
    expect(onError).toHaveBeenCalled();
  });
});
