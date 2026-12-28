import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { encode } from "@auth/core/jwt";
import { afterEach, describe, expect, it } from "vitest";

const authSecret = "a-dummy-test-secret-that-is-long-enough";
const allowedGithubId = "123456";
const sessionCookieName = "northstar.session-token";

async function reservePort() {
  const portServer = createServer();
  await new Promise((resolve) => portServer.listen(0, "127.0.0.1", resolve));
  const address = portServer.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a local test port.");
  const { port } = address;
  await new Promise((resolve, reject) => portServer.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startServer(extraEnv = {}) {
  return startServerOnPort(await reservePort(), extraEnv);
}

async function startServerOnPort(port, extraEnv = {}) {
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "test",
      AUTH_URL: `http://127.0.0.1:${port}`,
      AUTH_SECRET: authSecret,
      AUTH_GITHUB_ID: "test-client-id",
      AUTH_GITHUB_SECRET: "test-client-secret",
      ALLOWED_GITHUB_ID: allowedGithubId,
      ...extraEnv,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.logs = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    child.logs += chunk;
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 50 && !ready; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Backend exited before becoming ready.");
    try {
      const response = await fetch(`${baseUrl}/healthz`);
      ready = response.status === 200;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  expect(ready).toBe(true);
  return { child, baseUrl };
}

describe("protected API routes", () => {
  let child;

  afterEach(async () => {
    if (!child || child.exitCode !== null) return;
    child.kill("SIGTERM");
    await once(child, "exit");
  });

  it("keeps live data routes behind GitHub session authentication", async () => {
    const server = await startServer();
    child = server.child;
    const { baseUrl } = server;

    for (const route of [
      "/api/weather",
      "/api/economy",
      "/api/newsletter",
      "/api/newsletter?date=2026-12-04",
      "/api/sports/nba/players",
      "/api/sports/belgian-football",
      "/api/news?view=briefing",
      "/api/vehicle",
      "/api/books",
      "/api/books/search?q=dune",
      "/api/recepten",
      "/api/recepten/concepten",
      "/api/recepten/ingredienten",
      "/api/recepten/week",
      "/api/recepten/boodschappen",
      "/api/recepten/instellingen",
      "/api/recepten/varianten",
      "/api/voeding/zoek?q=ui",
      "/api/voeding/voorstel?naam=ui",
      "/api/recepten/ai",
      "/api/recepten/foto/00000000-0000-4000-8000-000000000001",
      "/api/fpl",
      "/api/fpl/details",
      "/api/taken",
      "/api/taken/stream",
      "/api/fitness",
      "/api/garmin",
      "/api/garmin/extra",
      "/api/smartcar/connect",
      "/api/smartcar/callback?state=x&user_id=y",
    ]) {
      const response = await fetch(`${baseUrl}${route}`);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Aanmelden vereist." });
    }

    const page = await fetch(baseUrl);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");

    const newsPage = await fetch(`${baseUrl}/news`);
    expect(newsPage.status).toBe(200);
    expect(newsPage.headers.get("content-type")).toContain("text/html");
  });

  it("reports unconfigured integrations explicitly without exposing variable names", async () => {
    const server = await startServer({
      CALENDAR_ICS_URL: "",
      CALENDAR_ICS_URLS: "",
      HOME_ASSISTANT_URL: "",
      INTERVALS_ATHLETE_ID: "",
      INTERVALS_API_KEY: "",
      GARMIN_API_KEY: "",
      DUOLINGO_USERNAME: "",
      SMARTCAR_CLIENT_ID: "",
      SMARTCAR_CLIENT_SECRET: "",
      SMARTCAR_REDIRECT_URI: "",
      SMARTCAR_APPLICATION_ID: "",
      HOME_ASSISTANT_TOKEN: "",
      GITHUB_DATA_TOKEN: "",
      GITHUB_DATA_REPO: "",
      FPL_TEAM_ID: "",
    });
    child = server.child;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const headers = { cookie: `${sessionCookieName}=${sessionToken}` };

    for (const route of ["/api/calendar", "/api/home-assistant", "/api/taken", "/api/taken/stream", "/api/fitness", "/api/health", "/api/garmin", "/api/garmin/extra", "/api/duolingo", "/api/vehicle", "/api/books", "/api/books/search?q=dune", "/api/fpl", "/api/fpl/details"]) {
      const response = await fetch(`${server.baseUrl}${route}`, { headers });
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body).toEqual({
        error: "Deze koppeling is niet geconfigureerd op de server.",
        code: "not_configured",
      });
      expect(JSON.stringify(body)).not.toMatch(/CALENDAR_ICS_URL|HOME_ASSISTANT|GITHUB_DATA|INTERVALS|GARMIN|DUOLINGO|SMARTCAR|FPL_/);
    }

    const unknown = await fetch(`${server.baseUrl}/api/unknown-route`, { headers });
    expect(unknown.status).toBe(404);

    // Without Smartcar settings the Connect button leads back to the dashboard, not to Smartcar.
    const connect = await fetch(`${server.baseUrl}/api/smartcar/connect`, { headers, redirect: "manual" });
    expect(connect.status).toBe(302);
    expect(connect.headers.get("location")).toBe("/?auto=config");
  });

  it("starts Smartcar Connect only for the signed-in owner and checks the callback state", async () => {
    // The redirect URI must point at this server's own callback (same origin as AUTH_URL).
    const port = await reservePort();
    const server = await startServerOnPort(port, {
      SMARTCAR_CLIENT_ID: "8229df9f-91a0-4ff0-a1ae-a1f38ee24d07",
      SMARTCAR_CLIENT_SECRET: "dummy-smartcar-secret-value",
      SMARTCAR_REDIRECT_URI: `http://127.0.0.1:${port}/api/smartcar/callback`,
    });
    child = server.child;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const headers = { cookie: `${sessionCookieName}=${sessionToken}` };

    const connect = await fetch(`${server.baseUrl}/api/smartcar/connect`, { headers, redirect: "manual" });
    expect(connect.status).toBe(302);
    const location = new URL(connect.headers.get("location"));
    expect(location.origin).toBe("https://connect.smartcar.com");
    expect(location.searchParams.get("response_type")).toBe("none");
    expect(location.href).not.toContain("dummy-smartcar-secret-value");
    const state = location.searchParams.get("state");

    const forged = await fetch(`${server.baseUrl}/api/smartcar/callback?state=forged&user_id=u`, { headers, redirect: "manual" });
    expect(forged.headers.get("location")).toBe("/?auto=ongeldig");

    const callback = await fetch(`${server.baseUrl}/api/smartcar/callback?state=${encodeURIComponent(state)}&user_id=u`, { headers, redirect: "manual" });
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/?auto=gekoppeld");

    const replay = await fetch(`${server.baseUrl}/api/smartcar/callback?state=${encodeURIComponent(state)}&user_id=u`, { headers, redirect: "manual" });
    expect(replay.headers.get("location")).toBe("/?auto=ongeldig");

    const post = await fetch(`${server.baseUrl}/api/smartcar/connect`, { method: "POST", headers });
    expect(post.status).toBe(405);
    expect(child.logs).not.toContain("dummy-smartcar-secret-value");
  });

  it("takes a Garmin token only with its own secret, and gives nothing away", async () => {
    const secret = "test-garmin-token-secret-0123456789";
    const server = await startServer({ GARMIN_API_KEY: "dummy-garmin-key", GARMIN_TOKEN_SECRET: secret, GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const url = `${server.baseUrl}/api/garmin/token`;
    const send = async (token, authorization = `Bearer ${secret}`) => {
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) }, body: JSON.stringify({ token }) });
      return { status: response.status, text: await response.text() };
    };
    const token = `h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString("base64url")}.dummysignature`;

    expect((await fetch(url)).status).toBe(405);
    expect((await send(token, null)).status).toBe(401);
    expect((await send(token, "Bearer dummy-garmin-key")).status).toBe(401);
    expect((await send("geen token")).status).toBe(400);
    expect(await send({ count: 6, limit: 5, retryInSeconds: 100 })).toMatchObject({ status: 400, text: expect.stringContaining("limiet") });
    expect((await send("x".repeat(20 * 1024))).status).toBe(413);
    const accepted = await send(token);
    expect(accepted).toMatchObject({ status: 200, text: expect.stringContaining("Token ontvangen, geldig tot") });
    // The secret opens nothing else.
    expect((await fetch(`${server.baseUrl}/api/garmin`, { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);
    for (const value of ["dummysignature", secret, "dummy-garmin-key"]) {
      expect(accepted.text).not.toContain(value);
      expect(child.logs).not.toContain(value);
    }
    // At most ten a minute, wrong guesses included.
    const statuses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) statuses.push((await send(token, "Bearer fout")).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it("has no Garmin token route without a secret, and refuses a short one", async () => {
    let server = await startServer({ GARMIN_API_KEY: "dummy-garmin-key", GARMIN_TOKEN_SECRET: "" });
    child = server.child;
    const post = (baseUrl) => fetch(`${baseUrl}/api/garmin/token`, { method: "POST", headers: { authorization: "Bearer null" }, body: "{}" });
    expect((await post(server.baseUrl)).status).toBe(404);
    child.kill();
    server = await startServer({ GARMIN_API_KEY: "dummy-garmin-key", GARMIN_TOKEN_SECRET: "kort" });
    child = server.child;
    expect((await post(server.baseUrl)).status).toBe(503);
  });

  it("protects the task write route with origin, session, CSRF token and size checks", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const valid = { operations: [{ type: "delete", id: "00000000-0000-4000-8000-000000000001" }], csrfToken };
    const post = (body, headers = {}) => fetch(`${baseUrl}/api/taken/ops`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

    expect((await fetch(`${baseUrl}/api/taken/ops`)).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/taken`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/taken/stream`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/taken`)).status).toBe(401);
    // The old Markdown routes are gone.
    expect((await fetch(`${baseUrl}/api/tasks`)).status).toBe(401);
    expect((await post(valid, { cookie: csrfCookie })).status).toBe(401);
    expect((await post(valid, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(valid, { origin: "" })).status).toBe(403);
    expect((await post({ ...valid, csrfToken: "d".repeat(64) })).status).toBe(403);
    expect((await post(valid, { cookie: session })).status).toBe(403);
    expect((await post("null")).status).toBe(403);
    expect((await post(valid, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post({ ...valid, padding: "x".repeat(300 * 1024) })).status).toBe(413);
    expect((await post({ csrfToken })).status).toBe(400);

    const accepted = await post(valid);
    expect(accepted.status).toBe(503);
    expect(await accepted.json()).toEqual({ error: "Deze koppeling is niet geconfigureerd op de server.", code: "not_configured" });
    const gone = await fetch(`${baseUrl}/api/tasks`, { headers: { cookie: session } });
    expect(gone.status).toBe(404);
  });

  it("protects the reading list write routes with origin, session, CSRF token and size checks", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const id = "00000000-0000-4000-8000-000000000001";
    const post = (route, body, headers = {}) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const newBook = { book: { id, title: "Dune", author: "Frank Herbert" }, csrfToken };

    expect((await fetch(`${baseUrl}/api/books/add`)).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/books`, { method: "POST" })).status).toBe(405);
    // The full set of checks on one route (the write rate limit is 30 per minute)...
    expect((await post("/api/books/add", newBook, { cookie: csrfCookie })).status).toBe(401);
    expect((await post("/api/books/add", newBook, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/api/books/add", { ...newBook, csrfToken: "d".repeat(64) })).status).toBe(403);
    expect((await post("/api/books/add", newBook, { cookie: session })).status).toBe(403);
    expect((await post("/api/books/add", newBook, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("/api/books/add", { ...newBook, padding: "x".repeat(30 * 1024) })).status).toBe(413);
    // ...and on every route: a session is required, and a valid request reaches the service.
    for (const route of ["/api/books/add", "/api/books/update", "/api/books/start", "/api/books/finish", "/api/books/delete"]) {
      const body = route.endsWith("/add") ? newBook : { id, csrfToken };
      expect((await post(route, body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(route, { ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      const accepted = await post(route, body);
      expect(accepted.status).toBe(503);
      expect(await accepted.json()).toEqual({ error: "Deze koppeling is niet geconfigureerd op de server.", code: "not_configured" });
    }
    expect((await post("/api/books/finish", { id: "../../etc", csrfToken })).status).toBe(400);
    // Notes of a few thousand characters fit within the larger body limit for books.
    expect((await post("/api/books/add", { ...newBook, book: { ...newBook.book, notes: "x".repeat(4000) } })).status).toBe(503);
  });

  it("protects the recipe write and photo routes with origin, session, CSRF token and size checks", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const id = "00000000-0000-4000-8000-000000000001";
    const post = (route, body, headers = {}) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const newRecipe = { recipe: { id, titel: { waarde: "Pasta" } }, csrfToken };

    expect((await fetch(`${baseUrl}/api/recepten/add`)).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/recepten`, { method: "POST" })).status).toBe(405);
    expect((await fetch(`${baseUrl}/api/recepten/foto/${id}`, { method: "POST" })).status).toBe(405);
    expect((await post("/api/recepten/add", newRecipe, { cookie: csrfCookie })).status).toBe(401);
    expect((await post("/api/recepten/add", newRecipe, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/api/recepten/add", { ...newRecipe, csrfToken: "d".repeat(64) })).status).toBe(403);
    expect((await post("/api/recepten/add", newRecipe, { cookie: session })).status).toBe(403);
    expect((await post("/api/recepten/add", newRecipe, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("/api/recepten/add", { ...newRecipe, padding: "x".repeat(300 * 1024) })).status).toBe(413);
    expect((await post("/api/recepten/foto", { id, data: "x".repeat(700 * 1024), csrfToken })).status).toBe(413);
    for (const route of ["/api/recepten/add", "/api/recepten/update", "/api/recepten/delete", "/api/recepten/gemaakt", "/api/recepten/foto", "/api/recepten/concepten/add", "/api/recepten/concepten/delete"]) {
      const body = route === "/api/recepten/add" ? newRecipe : route.endsWith("concepten/add") ? { concept: { recept: newRecipe.recipe }, csrfToken } : route.endsWith("/foto") ? { id, data: null, csrfToken } : { id, csrfToken };
      expect((await post(route, body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(route, { ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      const accepted = await post(route, body);
      expect(accepted.status).toBe(503);
      expect(await accepted.json()).toEqual({ error: "Deze koppeling is niet geconfigureerd op de server.", code: "not_configured" });
    }
    expect((await post("/api/recepten/delete", { id: "../../etc", csrfToken })).status).toBe(400);
    expect((await post("/api/recepten/concepten/delete", { id: "../../etc", csrfToken })).status).toBe(400);
    // The photo itself: a session is required, and an invalid id never reaches GitHub.
    expect((await fetch(`${baseUrl}/api/recepten/foto/${id}`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/recepten/foto/../books`, { headers: { cookie: session } })).status).not.toBe(200);
    expect((await fetch(`${baseUrl}/api/recepten/foto/geen-id`, { headers: { cookie: session } })).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/recepten/foto/${id}`, { headers: { cookie: session } })).status).toBe(503);
  });

  it("protects the week planning, shopping list, settings and variant write routes with origin, session and CSRF token", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({ token: { githubUserId: allowedGithubId }, secret: authSecret, salt: sessionCookieName });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const routes = [
      ["/api/recepten/week/ops", { type: "delete", id: "00000000-0000-4000-8000-000000000001" }],
      ["/api/recepten/boodschappen/ops", { type: "delete", id: "00000000-0000-4000-8000-000000000001" }],
      ["/api/recepten/instellingen/ops", { type: "setPantry", lijst: ["zout"] }],
      ["/api/recepten/varianten/ops", { type: "delete", receptId: "00000000-0000-4000-8000-000000000001" }],
    ];
    for (const [path, operation] of routes) {
      const route = `${baseUrl}${path}`;
      const post = (body, headers = {}) => fetch(route, {
        method: "POST",
        headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
        body: JSON.stringify(body),
      });
      const body = { operations: [operation], csrfToken };

      expect((await fetch(route)).status).toBe(405);
      expect((await post(body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(body, { origin: "https://evil.example" })).status).toBe(403);
      expect((await post({ ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      expect((await post({ csrfToken })).status).toBe(400);
      const accepted = await post(body);
      expect(accepted.status).toBe(503);
      expect(await accepted.json()).toEqual({ error: "Deze koppeling is niet geconfigureerd op de server.", code: "not_configured" });
    }
  });

  it("protects the ingredient library routes with origin, session and CSRF token", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({ token: { githubUserId: allowedGithubId }, secret: authSecret, salt: sessionCookieName });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const post = (route, body, headers = {}) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: JSON.stringify(body),
    });
    for (const [route, body] of [["/api/recepten/ingredienten/set", { entries: [], csrfToken }], ["/api/recepten/ingredienten/delete", { key: "ui", csrfToken }]]) {
      expect((await fetch(`${baseUrl}${route}`)).status).toBe(405);
      expect((await post(route, body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(route, body, { origin: "https://evil.example" })).status).toBe(403);
      expect((await post(route, { ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      const accepted = await post(route, body);
      expect(accepted.status).toBe(503);
      expect(await accepted.json()).toMatchObject({ code: "not_configured" });
    }
    // Lookups need a session too, and do not reach NEVO or Open Food Facts without configuration.
    expect((await fetch(`${baseUrl}/api/voeding/zoek?q=ui`, { headers: { cookie: session } })).status).toBe(503);
  });

  it("protects the AI import routes with origin, session and CSRF token", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "", GEMINI_API_KEY: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({ token: { githubUserId: allowedGithubId }, secret: authSecret, salt: sessionCookieName });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const post = (route, body, headers = {}) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: JSON.stringify(body),
    });
    for (const [route, body] of [["/api/recepten/ai/import", { tekst: "200 g pasta", csrfToken }], ["/api/recepten/ai/limiet", { limiet: 10, csrfToken }], ["/api/recepten/ai/gezonder", { receptId: "00000000-0000-4000-8000-000000000001", csrfToken }]]) {
      expect((await fetch(`${baseUrl}${route}`)).status).toBe(405);
      expect((await post(route, body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(route, body, { origin: "https://evil.example" })).status).toBe(403);
      expect((await post(route, { ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      const accepted = await post(route, body);
      expect(accepted.status).toBe(503);
      expect(await accepted.json()).toMatchObject({ code: "not_configured" });
    }
    // Too large a request is refused before it is read.
    expect((await post("/api/recepten/ai/import", { tekst: "x".repeat(8 * 1024 * 1024), csrfToken })).status).toBe(413);
  });

  it("protects the recipe import routes and never fetches the server's own network", async () => {
    const server = await startServer({ GITHUB_DATA_TOKEN: "", GITHUB_DATA_REPO: "" });
    child = server.child;
    const { baseUrl } = server;
    const sessionToken = await encode({ token: { githubUserId: allowedGithubId }, secret: authSecret, salt: sessionCookieName });
    const csrfToken = "c".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const session = `${sessionCookieName}=${sessionToken}`;
    const post = (route, body, headers = {}) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${session}; ${csrfCookie}`, ...headers },
      body: JSON.stringify(body),
    });

    // Import: the server fetches a pasted link, so the same write protections apply, and links
    // to the server's own network are refused before any connection is made.
    for (const route of ["/api/recepten/import", "/api/recepten/import/foto"]) {
      const body = { url: "https://www.example.org/recept", csrfToken };
      expect((await fetch(`${baseUrl}${route}`)).status).toBe(405);
      expect((await post(route, body, { cookie: csrfCookie })).status).toBe(401);
      expect((await post(route, body, { origin: "https://evil.example" })).status).toBe(403);
      expect((await post(route, { ...body, csrfToken: "d".repeat(64) })).status).toBe(403);
      for (const url of [`${baseUrl}/healthz`, "http://169.254.169.254/latest/meta-data/", "http://[::ffff:7f00:1]/", "file:///etc/passwd", 42]) {
        const refused = await post(route, { url, csrfToken });
        expect(refused.status, String(url)).toBe(400);
      }
    }
    expect((await post("/api/recepten/foto", { id: "../../etc", data: null, csrfToken })).status).toBe(400);

    // Bulk import: the same protections, at most 10 links, and every link is checked on its own.
    const bulk = "/api/recepten/import/bulk";
    expect((await fetch(`${baseUrl}${bulk}`)).status).toBe(405);
    expect((await post(bulk, { links: ["https://www.example.org/a"], csrfToken }, { cookie: csrfCookie })).status).toBe(401);
    expect((await post(bulk, { links: ["https://www.example.org/a"], csrfToken }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(bulk, { links: Array(11).fill("https://www.example.org/a"), csrfToken })).status).toBe(400);
    const refused = await post(bulk, { links: [`${baseUrl}/healthz`, "http://169.254.169.254/latest/meta-data/"], csrfToken });
    expect(refused.status).toBe(200);
    expect((await refused.json()).resultaten.map((entry) => [entry.draft, typeof entry.fout])).toEqual([[null, "string"], [null, "string"]]);
    expect((await post("/api/recepten/concepten/bulk", { concepten: [], csrfToken }, { cookie: csrfCookie })).status).toBe(401);
  });

  it("gives a Google user only Recepten and checks every session against the settings", async () => {
    const partner = "partner@gmail.com";
    const server = await startServer({
      GITHUB_DATA_TOKEN: "",
      GITHUB_DATA_REPO: "",
      GEMINI_API_KEY: "",
      AUTH_GOOGLE_ID: "test-google-id",
      AUTH_GOOGLE_SECRET: "test-google-secret",
      ALLOWED_GOOGLE_EMAILS: `Ander@gmail.com, ${partner}`,
    });
    child = server.child;
    const { baseUrl } = server;
    const now = Math.floor(Date.now() / 1000);
    const cookieFor = async (token) => `${sessionCookieName}=${await encode({ token, secret: authSecret, salt: sessionCookieName })}`;
    const partnerSession = await cookieFor({ googleEmail: partner, geldigTot: now + 3600 });
    const csrfToken = "e".repeat(64);
    const csrfCookie = `authjs.csrf-token=${encodeURIComponent(`${csrfToken}|${createHash("sha256").update(`${csrfToken}${authSecret}`).digest("hex")}`)}`;
    const get = (route, cookie = partnerSession) => fetch(`${baseUrl}${route}`, { headers: { cookie }, redirect: "manual" });
    const post = (route, body, cookie = partnerSession) => fetch(`${baseUrl}${route}`, {
      method: "POST",
      headers: { origin: baseUrl, "content-type": "application/json", cookie: `${cookie}; ${csrfCookie}` },
      body: JSON.stringify({ ...body, csrfToken }),
    });

    // The browser learns the role, never the address.
    const session = await (await get("/api/auth/session")).json();
    expect(session.user).toEqual({ id: "recepten", rol: "recepten" });
    expect(JSON.stringify(session)).not.toContain(partner);

    for (const route of ["/api/books", "/api/taken", "/api/taken/stream", "/api/fitness", "/api/news", "/api/calendar", "/api/home-assistant", "/api/economy", "/api/vehicle", "/api/smartcar/connect"]) {
      expect((await get(route)).status, route).toBe(403);
    }
    expect((await post("/api/taken/ops", { operations: [] })).status).toBe(403);
    expect((await post("/api/fitness/ops", { operations: [] })).status).toBe(403);
    expect((await post("/api/books/add", { title: "x" })).status).toBe(403);
    expect((await post("/api/recepten/ai/limiet", { limiet: 10 })).status).toBe(403);
    // Recepten itself is allowed (503 here only because the data repo is not configured).
    for (const route of ["/api/recepten", "/api/recepten/week", "/api/recepten/boodschappen", "/api/recepten/ai"]) {
      expect([401, 403]).not.toContain((await get(route)).status);
    }
    expect([401, 403]).not.toContain((await post("/api/recepten/week/ops", { operations: [] })).status);
    expect([401, 403]).not.toContain((await post("/api/recepten/ai/import", { tekst: "200 g pasta" })).status);

    // An address that is not (or no longer) on the list, or an expired session, is signed out.
    expect((await get("/api/recepten", await cookieFor({ googleEmail: "weg@gmail.com", geldigTot: now + 3600 }))).status).toBe(401);
    expect((await get("/api/recepten", await cookieFor({ googleEmail: partner, geldigTot: now - 10 }))).status).toBe(401);
    expect((await get("/api/recepten", await cookieFor({ githubUserId: allowedGithubId, geldigTot: now - 10 }))).status).toBe(401);
    // The owner keeps everything, also with a session from before this change.
    const owner = await cookieFor({ githubUserId: allowedGithubId });
    expect((await (await get("/api/auth/session", owner)).json()).user).toEqual({ id: "eigenaar", rol: "eigenaar" });
    expect([401, 403]).not.toContain((await get("/api/books", owner)).status);
    expect([401, 403]).not.toContain((await post("/api/recepten/ai/limiet", { limiet: 10 }, owner)).status);

    // Google sign-in is offered, and the CSP allows the redirect to Google.
    const providers = await (await get("/api/auth/providers", "")).json();
    expect(Object.keys(providers).sort()).toEqual(["github", "google"]);
    expect((await get("/", "")).headers.get("content-security-policy")).toContain("form-action 'self' https://github.com https://accounts.google.com");
    expect(server.child.logs).not.toContain(partner);
  });

  it("offers only GitHub when the Google settings are missing or invalid", async () => {
    const server = await startServer({ AUTH_GOOGLE_ID: "test-google-id", AUTH_GOOGLE_SECRET: "", ALLOWED_GOOGLE_EMAILS: "partner@gmail.com" });
    child = server.child;
    const providers = await (await fetch(`${server.baseUrl}/api/auth/providers`)).json();
    expect(Object.keys(providers)).toEqual(["github"]);
    const partnerSession = `${sessionCookieName}=${await encode({ token: { googleEmail: "partner@gmail.com", geldigTot: Math.floor(Date.now() / 1000) + 3600 }, secret: authSecret, salt: sessionCookieName })}`;
    expect((await fetch(`${server.baseUrl}/api/recepten`, { headers: { cookie: partnerSession } })).status).toBe(401);
  });

  it("allows Open Library covers in the content security policy", async () => {
    const server = await startServer();
    child = server.child;
    const csp = (await fetch(server.baseUrl)).headers.get("content-security-policy");
    expect(csp).toContain("img-src 'self' https://a.espncdn.com https://covers.openlibrary.org https://archive.org https://*.archive.org data:");
  });

  it("serves fonts and styles only from Northstar itself", async () => {
    const server = await startServer();
    child = server.child;
    const csp = (await fetch(server.baseUrl)).headers.get("content-security-policy");
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("font-src 'self';");
    expect(csp).not.toContain("fonts.googleapis.com");
    expect(csp).not.toContain("fonts.gstatic.com");
  });

  it("logs why a calendar failed without logging its secret link", async () => {
    const closedPort = await reservePort();
    const secretPath = "published/2/SECRET-CALENDAR-TOKEN-7f3a9c";
    const server = await startServer({
      CALENDAR_ICS_URL: "",
      CALENDAR_ICS_URLS: JSON.stringify([{ name: "Gezin", url: `webcal://127.0.0.1:${closedPort}/${secretPath}` }]),
    });
    child = server.child;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const response = await fetch(`${server.baseUrl}/api/calendar`, { headers: { cookie: `${sessionCookieName}=${sessionToken}` } });
    expect(response.status).toBe(502);
    const body = await response.text();
    for (let attempt = 0; attempt < 20 && !child.logs.includes("API request failed"); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(child.logs).toContain("Calendar failed: cal-1 kind=network code=ECONNREFUSED");
    expect(child.logs).toContain("API request failed: /api/calendar");
    for (const text of [child.logs, body]) {
      expect(text).not.toContain("SECRET-CALENDAR-TOKEN");
      expect(text).not.toContain(String(closedPort));
      expect(text).not.toContain("CALENDAR_ICS");
    }
  });

  it("explains an invalid calendar configuration without exposing the configured links", async () => {
    const server = await startServer({
      CALENDAR_ICS_URL: "",
      CALENDAR_ICS_URLS: "[{\u201Cname\u201D:\u201CGezin\u201D,\u201Curl\u201D:\u201Cwebcal://p01-caldav.icloud.com/published/2/SECRET-CONFIG-TOKEN-91b\u201D}]",
    });
    child = server.child;
    const sessionToken = await encode({
      token: { githubUserId: allowedGithubId },
      secret: authSecret,
      salt: sessionCookieName,
    });
    const response = await fetch(`${server.baseUrl}/api/calendar`, { headers: { cookie: `${sessionCookieName}=${sessionToken}` } });
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.code).toBe("invalid_config");
    expect(body.error).toMatch(/gekrulde aanhalingstekens/);
    for (let attempt = 0; attempt < 20 && !child.logs.includes("API request failed"); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(child.logs).toContain("API request failed: /api/calendar kind=config reason=smart-quotes");
    for (const text of [child.logs, JSON.stringify(body)]) {
      expect(text).not.toContain("SECRET-CONFIG-TOKEN");
      expect(text).not.toContain("icloud");
      expect(text).not.toContain("CALENDAR_ICS");
    }
  });
});
