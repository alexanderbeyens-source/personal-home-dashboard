import { describe, expect, it, vi } from "vitest";
import { createGarminClient, garminConfigFromEnv, hasTokenSecret } from "./garmin.js";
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
  const server = (apiKey = KEY, options = {}) => {
    const now = () => garmin.time;
    const onError = vi.fn();
    const ledger = createGarminLedger({ github: ledgerFile.github });
    const client = createGarminClient({
      apiKey, request, now, tokenBudget: createTokenBudget({ ledger, now }), tokenStore: createGarminTokenStore({ apiKey, github: tokenFile.github }), onStoreError: onError, ...options,
    });
    return { client, onError, service: createGarminService({ client, ledger, now, onError }) };
  };
  const phoneToken = (hours = 24) => `h.${Buffer.from(JSON.stringify({ exp: (garmin.time + hours * HOUR) / 1000 })).toString("base64url")}.geheim`;
  return { garmin, ledgerFile, tokenFile, request, server, phoneToken, phone: () => server(KEY, { externalToken: true }) };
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

describe("garmin token from the iPhone", () => {
  it("never asks Garmin for a token itself, and works right after one arrives", async () => {
    const { garmin, phone, phoneToken } = world();
    const { service, onError } = phone();
    await expect(service.get()).rejects.toThrow("Je iPhone heeft nog geen geldig Garmin-token");
    expect(await service.getExtra()).toMatchObject({ usedToday: 0, nextFrom: null, warnings: [{ source: "Garmin" }] });
    expect(await service.acceptToken(phoneToken())).toEqual({ validUntil: "morgen 11:00" });
    expect(await service.get()).toMatchObject({ warnings: [] });
    expect(await service.getExtra()).toMatchObject({ usedToday: 1, warnings: [] });
    await phone().service.get();
    garmin.time += 25 * HOUR;
    expect((await phone().service.get().catch((error) => error)).message).toContain("Je iPhone");
    expect(garmin.tokenRequests).toBe(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it("refuses anything but a token of at most a day", async () => {
    const { phone, phoneToken, tokenFile } = world();
    const { client } = phone();
    for (const value of ["", "fout", "a.b.c", "h.e30.x\r\ny", phoneToken(-1), phoneToken(0.5), phoneToken(26)]) {
      await expect(client.acceptToken(value)).rejects.toMatchObject({ code: "invalid_token" });
    }
    expect(tokenFile.state.text).toBeNull();
  });

  it("does not replace a newer token with an older one, also after a restart", async () => {
    const { garmin, phone, phoneToken, tokenFile } = world();
    await phone().client.acceptToken(phoneToken(24));
    const stored = tokenFile.state.text;
    expect(await phone().client.acceptToken(phoneToken(12))).toEqual({ expiresAt: garmin.time + 24 * HOUR });
    expect(tokenFile.state.text).toBe(stored);
    garmin.time += HOUR;
    await phone().client.acceptToken(phoneToken(24));
    expect(tokenFile.state.text).not.toBe(stored);
  });

  it("reads data although an earlier token request was limited, in the old file format too", async () => {
    const { garmin, ledgerFile, phone, phoneToken, server } = world();
    ledgerFile.state.text = JSON.stringify({ versie: 1, rondes: [], wachtTot: "2026-01-03T10:00:00Z" });
    await expect(server().service.get()).rejects.toThrow("morgen 11:00");
    expect(garmin.tokenRequests).toBe(0);
    const { service } = phone();
    await service.acceptToken(phoneToken());
    await expect(service.get()).resolves.toMatchObject({ warnings: [] });
  });

  it("keeps a limit on data in place when a new token arrives", async () => {
    const { garmin, phone, phoneToken, request } = world();
    const { service } = phone();
    await service.acceptToken(phoneToken(20));
    garmin.dataStatus = 429;
    await expect(service.get()).rejects.toThrow("limiet");
    const calls = request.mock.calls.length;
    await service.acceptToken(phoneToken(24));
    await expect(service.get({ refresh: true })).rejects.toThrow("limiet");
    await expect(phone().service.get()).rejects.toThrow("limiet");
    expect(request.mock.calls.length).toBe(calls);
  });

  it("says so when the stored token cannot be read", async () => {
    const { tokenFile, phone } = world();
    tokenFile.state.down = true;
    await expect(phone().service.get()).rejects.toThrow("bewaarde Garmin-token nu niet lezen");
  });

  it("wants a long secret and compares the whole header", () => {
    const secret = "g".repeat(32);
    expect(garminConfigFromEnv({ GARMIN_API_KEY: KEY, GARMIN_TOKEN_SECRET: secret })).toEqual({ apiKey: KEY, tokenSecret: secret });
    expect(() => garminConfigFromEnv({ GARMIN_API_KEY: KEY, GARMIN_TOKEN_SECRET: "kort" })).toThrow();
    expect(hasTokenSecret(`Bearer ${secret}`, secret)).toBe(true);
    for (const header of [undefined, "", secret, `Bearer ${secret}x`, "Bearer "]) expect(hasTokenSecret(header, secret)).toBe(false);
    expect(hasTokenSecret("Bearer null", null)).toBe(false);
  });
});
