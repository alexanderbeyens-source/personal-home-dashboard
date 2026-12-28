import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { Auth } from "@auth/core";
import GitHub from "@auth/core/providers/github";
import Google from "@auth/core/providers/google";
import { RECIPES_SESSION_SECONDS, allowSignIn, doorOf, googleConfigFromEnv, mayUse, minimalToken, sessionUser, userFromToken } from "./access.js";
import { loadNbaData, loadNbaPlayers, mapSportsEvents } from "./data.js";
import { createEconomicLoaders, createEconomicsService, isXetraTradingTime } from "./economics.js";
import { createNewsService, isAllowedFeedContentType } from "./news.js";
import { INTERVALS_API, createHealthService, healthConfigFromEnv } from "./health.js";
import { createGarminClient, garminConfigFromEnv, hasTokenSecret } from "./garmin.js";
import { LEDGER_PATH, createGarminLedger, createTokenBudget } from "./garmin-ledger.js";
import { createGarminService } from "./garmin-service.js";
import { TOKEN_STORE_PATH, createGarminTokenStore } from "./garmin-token-store.js";
import { DUOLINGO_API, createDuolingoService, duolingoConfigFromEnv } from "./duolingo.js";
import { createImieHistoryService } from "./imie-history.js";
import { calendarsFromEnv, createCalendarService, isCalendarConfigured } from "./calendar.js";
import { logFetchFailure, upstreamError } from "./fetch-errors.js";
import { createSportsService } from "./sports.js";
import { createFplService, fplConfigFromEnv } from "./fpl.js";
import { buildConnectUrl, createConnectState, createSmartcarService, createStateVerifier, smartcarConfigFromEnv } from "./smartcar.js";
import { isAllowedOrigin, verifyCsrfToken } from "./csrf.js";
import { createTakenService, createTaskStream, takenConfigFromEnv } from "./taken.js";
import { createFitnessService, fitnessConfigFromEnv } from "./fitness.js";
import { booksConfigFromEnv, createBookLookup, createBookSearch, createBooksService } from "./books.js";
import { createNewsletterService, newsletterConfigFromEnv } from "./newsletter.js";
import { MAX_BULK_CONCEPTS, createRecipesService, recipesConfigFromEnv } from "./recipes.js";
import { createRecipeImporter, imageType } from "./recipe-import.js";
import { safeFetch } from "./safe-fetch.js";
import { createNutritionService } from "./nutrition.js";
import { DEFAULT_MODEL, MAX_IMAGES, MAX_IMAGE_BYTES, MAX_TEXT, createAiService } from "./ai.js";
import { WEATHER_CURRENT, WEATHER_DAILY, WEATHER_HOURLY, mapForecast } from "./weather.js";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));

try {
  loadEnvFile(resolve(root, ".env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const port = Number(process.env.PORT || 3001);
// The cookie may live 30 days, as long as both sessions; the sliding expiry itself is enforced
// through geldigTot in the token (server/access.js).
const sessionMaxAge = RECIPES_SESSION_SECONDS;
const googleConfig = googleConfigFromEnv(process.env);
if (googleConfig.invalid) {
  console.error("Google sign-in is off: check AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET and ALLOWED_GOOGLE_EMAILS.");
}
const accessSettings = (nowSeconds = Math.floor(Date.now() / 1000)) => ({
  ownerGithubId: process.env.ALLOWED_GITHUB_ID,
  googleEmails: googleConfig.enabled ? googleConfig.emails : [],
  nowSeconds,
});
const authRequiredEnv = [
  "AUTH_SECRET",
  "AUTH_GITHUB_ID",
  "AUTH_GITHUB_SECRET",
  "ALLOWED_GITHUB_ID",
  "AUTH_URL",
];
const authMissingEnv = authRequiredEnv.filter((key) => !process.env[key]?.trim());
let authConfig = null;
let sessionCookieName = null;
let csrfCookieName = null;

if (authMissingEnv.length > 0) {
  console.error(`Authentication configuration is missing: ${authMissingEnv.join(", ")}`);
}

if (authMissingEnv.length === 0) {
  try {
    const authUrl = new URL(process.env.AUTH_URL);
    if (
      !["http:", "https:"].includes(authUrl.protocol) ||
      authUrl.pathname !== "/" ||
      authUrl.search ||
      authUrl.hash ||
      (process.env.NODE_ENV === "production" && authUrl.protocol !== "https:") ||
      process.env.AUTH_SECRET.length < 32 ||
      !/^\d+$/.test(process.env.ALLOWED_GITHUB_ID)
    ) {
      throw new Error("Invalid authentication settings.");
    }

    const secureCookie = authUrl.protocol === "https:";
    sessionCookieName = `${secureCookie ? "__Host-" : ""}northstar.session-token`;
    csrfCookieName = `${secureCookie ? "__Host-" : ""}authjs.csrf-token`;
    authConfig = {
      secret: process.env.AUTH_SECRET,
      basePath: "/api/auth",
      trustHost: true,
      useSecureCookies: secureCookie,
      providers: [
        GitHub({
          clientId: process.env.AUTH_GITHUB_ID,
          clientSecret: process.env.AUTH_GITHUB_SECRET,
        }),
        ...(googleConfig.enabled
          ? [Google({ clientId: googleConfig.clientId, clientSecret: googleConfig.clientSecret })]
          : []),
      ],
      session: {
        strategy: "jwt",
        maxAge: sessionMaxAge,
      },
      cookies: {
        sessionToken: {
          name: sessionCookieName,
          options: {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure: secureCookie,
          },
        },
      },
      callbacks: {
        async signIn({ account, profile }) {
          const { ownerGithubId, googleEmails } = accessSettings();
          return allowSignIn({ provider: account?.provider, profile, ownerGithubId, googleEmails });
        },
        async jwt({ token, account, profile }) {
          const settings = accessSettings();
          // An expired or no longer allowed session ends here, before geldigTot is renewed.
          if (!account && !userFromToken(token, settings)) return null;
          return minimalToken({ token, account, profile, nowSeconds: settings.nowSeconds });
        },
        async session({ session, token }) {
          session.user = sessionUser(userFromToken(token, accessSettings()));
          return session;
        },
      },
    };
  } catch {
    console.error("Authentication configuration is invalid; check AUTH_URL, AUTH_SECRET, and ALLOWED_GITHUB_ID.");
    authConfig = null;
  }
}

const rateLimitBuckets = new Map();
const maxRateLimitBuckets = 5000;

function sendJson(response, status, data) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function applySecurityHeaders(response) {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "content-security-policy",
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self' https://github.com https://accounts.google.com",
      "script-src 'self'",
      "style-src 'self'",
      "font-src 'self'",
      "img-src 'self' https://a.espncdn.com https://covers.openlibrary.org https://archive.org https://*.archive.org data:",
      "connect-src 'self'",
    ].join("; "),
  );
  if (process.env.NODE_ENV === "production") {
    response.setHeader("strict-transport-security", "max-age=31536000");
  }
}

function clientAddress(request) {
  const forwarded = request.headers["x-forwarded-for"];
  const forwardedValues = Array.isArray(forwarded) ? forwarded : [forwarded];
  const address = forwardedValues
    .filter(Boolean)
    .flatMap((value) => value.split(","))
    .at(-1)
    ?.trim();
  return address || request.socket.remoteAddress || "unknown";
}

function isRateLimited(request, scope, limit, windowMs) {
  const key = `${scope}:${clientAddress(request)}`;
  const now = Date.now();
  let bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
  }
  bucket.count += 1;
  rateLimitBuckets.delete(key);
  rateLimitBuckets.set(key, bucket);
  if (rateLimitBuckets.size > maxRateLimitBuckets) {
    rateLimitBuckets.delete(rateLimitBuckets.keys().next().value);
  }
  return bucket.count > limit;
}

function sendRateLimitResponse(response) {
  response.writeHead(429, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "retry-after": "60",
  });
  response.end(JSON.stringify({ error: "Te veel verzoeken. Probeer het zo meteen opnieuw." }));
}

function toAuthRequest(request, requestUrl) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (["host", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port"].includes(name)) continue;
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(", "));
  }

  const method = request.method ?? "GET";
  const init = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = Readable.toWeb(request);
    init.duplex = "half";
  }
  return new Request(
    new URL(`${requestUrl.pathname}${requestUrl.search}`, process.env.AUTH_URL),
    init,
  );
}

async function handleAuthRequest(request, response, requestUrl) {
  if (!authConfig) {
    return sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
  }
  if (isRateLimited(request, "auth", 20, 60_000)) {
    return sendRateLimitResponse(response);
  }
  try {
    const authResponse = await Auth(toAuthRequest(request, requestUrl), authConfig);
    const headers = Object.fromEntries(authResponse.headers.entries());
    const cookies = authResponse.headers.getSetCookie();
    if (cookies.length) headers["set-cookie"] = cookies;
    response.writeHead(authResponse.status, headers);
    response.end(Buffer.from(await authResponse.arrayBuffer()));
  } catch (error) {
    console.error("Authentication handler failed:", error.name);
    sendJson(response, 500, { error: "Authenticatie is tijdelijk niet beschikbaar." });
  }
}

async function getAuthenticatedUser(request) {
  if (!authConfig) return null;
  const headers = new Headers();
  if (request.headers.cookie) headers.set("cookie", request.headers.cookie);
  const sessionRequest = new Request(
    new URL("/api/auth/session", process.env.AUTH_URL),
    { headers },
  );
  const sessionResponse = await Auth(sessionRequest, authConfig);
  if (!sessionResponse.ok) return null;
  const session = await sessionResponse.json();
  const user = session?.user;
  if (!user || !["eigenaar", "recepten"].includes(user.rol) || user.id !== user.rol) return null;
  return { id: user.id, rol: user.rol };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(12000),
    headers: {
      accept: "application/json",
      "user-agent": "NorthstarHomeDashboard/0.1",
      ...options.headers,
    },
  });
  if (!response.ok) throw upstreamError("Data source returned an error status.", { status: response.status });
  return response.json();
}

async function fetchText(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(12000),
    headers: {
      accept: "application/rss+xml, application/xml, text/xml, */*",
      "user-agent": "NorthstarHomeDashboard/0.1",
      ...options.headers,
    },
  });
  if (!response.ok) throw upstreamError("Data source returned an error status.", { status: response.status });
  return response.text();
}

async function fetchBuffer(url, maxBytes = 2 * 1024 * 1024) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { accept: "*/*", "user-agent": "NorthstarHomeDashboard/0.1" },
  });
  if (!response.ok) throw upstreamError("Data source returned an error status.", { status: response.status });
  return readLimitedBody(response, maxBytes, true);
}

async function readLimitedBody(response, maxBytes, asBuffer = false) {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw upstreamError("Data source response exceeded the size limit.", { kind: "size" });
  }
  if (!response.body) throw upstreamError("Data source returned an empty response.", { kind: "invalid-response" });

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw upstreamError("Data source response exceeded the size limit.", { kind: "size" });
    }
    chunks.push(Buffer.from(value));
  }
  const body = Buffer.concat(chunks, totalBytes);
  return asBuffer ? body : body.toString("utf8");
}

// Calendar feeds can be large; limit size and only follow https redirects. The URL
// itself is a secret and is never included in errors.
async function fetchCalendarText(url) {
  let currentUrl = new URL(url);
  for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { accept: "text/calendar, */*", "user-agent": "NorthstarHomeDashboard/0.1" },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || redirectCount === 3) throw upstreamError("Agenda gaf een ongeldige doorverwijzing.", { kind: "invalid-response" });
      const next = new URL(location, currentUrl);
      if (next.protocol !== "https:" || next.username || next.password) throw upstreamError("Agenda verwees naar een onveilige link.", { kind: "invalid-response" });
      currentUrl = next;
      continue;
    }
    if (!response.ok) throw upstreamError("Agenda gaf een foutstatus.", { status: response.status });
    return readLimitedBody(response, 5 * 1024 * 1024);
  }
  throw upstreamError("Agenda overschreed het aantal doorverwijzingen.", { kind: "invalid-response" });
}

const calendarService = createCalendarService({
  fetchText: fetchCalendarText,
  onCalendarError: (calendarId, error) => logFetchFailure("Calendar", calendarId, error),
  getCalendars: () => calendarsFromEnv(process.env),
});

async function fetchNewsContent(source, expectJson) {
  const initialUrl = new URL(source.url);
  if (initialUrl.protocol !== "https:" || initialUrl.username || initialUrl.password) {
    throw upstreamError("News source URL is not approved.", { kind: "config" });
  }
  let currentUrl = initialUrl;
  for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
      headers: {
        accept: expectJson
          ? "application/json"
          : "application/rss+xml, application/atom+xml, application/xml, text/xml",
        "user-agent": "NorthstarHomeDashboard/0.1",
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirectCount === 3) throw upstreamError("News source returned an invalid redirect.", { kind: "invalid-response" });
      const redirectUrl = new URL(location, currentUrl);
      await response.body?.cancel();
      if (redirectUrl.origin !== initialUrl.origin || redirectUrl.username || redirectUrl.password) {
        throw upstreamError("News source redirected outside its approved host.", { kind: "invalid-response" });
      }
      currentUrl = redirectUrl;
      continue;
    }
    if (!response.ok) throw upstreamError("News source returned an error status.", { status: response.status });

    const contentType = response.headers.get("content-type") ?? "";
    if (!isAllowedFeedContentType(contentType, expectJson)) {
      throw upstreamError("News source returned an unsupported content type.", { kind: "invalid-response" });
    }

    const body = await readLimitedBody(response, 512 * 1024);
    if (!expectJson) return body;
    try {
      return JSON.parse(body);
    } catch {
      throw upstreamError("News source returned invalid JSON.", { kind: "invalid-response" });
    }
  }
  throw upstreamError("News source exceeded the redirect limit.", { kind: "invalid-response" });
}

const newsService = createNewsService({
  fetchXml: (source) => fetchNewsContent(source, false),
  fetchJson: (source) => fetchNewsContent(source, true),
  onSourceError: (source, error) => logFetchFailure("News source", source.id, error),
});

// Tab Taken (docs/taken.md): taken/taken.json in the data repository (northstar-data), with the
// same token rules as books.json: the token only goes to api.github.com and is never logged.
function requireTakenConfig() {
  const config = takenConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  return config;
}

// Open tabs get the new list after every write (server-sent events, /api/taken/stream).
const taskStream = createTaskStream();
const takenService = createTakenService({
  github: (method, body) => {
    const config = requireTakenConfig();
    return githubDataApi(config, method, `contents/${config.path.split("/").map(encodeURIComponent).join("/")}`, body, 4 * 1024 * 1024);
  },
  onChange: (value) => taskStream.broadcast(value),
});

// Tab Fitness (docs/fitness.md): fitness/fitness.json in the same data repository, with the same
// token rules as taken.json: the token only goes to api.github.com and is never logged.
function requireFitnessConfig() {
  const config = fitnessConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  return config;
}

const fitnessService = createFitnessService({
  github: (method, body) => {
    const config = requireFitnessConfig();
    return githubDataApi(config, method, `contents/${config.path.split("/").map(encodeURIComponent).join("/")}`, body, 4 * 1024 * 1024);
  },
  blob: (sha) => {
    const config = requireFitnessConfig();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw upstreamError("GitHub returned an invalid blob id.", { kind: "invalid-response" });
    return githubDataApi(config, "GET", `git/blobs/${sha}`, null, 40 * 1024 * 1024);
  },
});

// GitHub Contents API for books.json in the separate data repository (northstar-data). Same
// rules as the task file: the token only goes to api.github.com and is never logged or returned.
async function githubBooksRequest(method, body) {
  const config = booksConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  const path = config.path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://api.github.com/repos/${config.repo}/contents/${path}`, {
    method,
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${config.token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "NorthstarHomeDashboard/0.1",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await readLimitedBody(response, 2 * 1024 * 1024);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

// Open Library (free, no key): only search text, titles and authors go out.
const bookSearch = createBookSearch({ fetchJson });
const booksService = createBooksService({
  github: githubBooksRequest,
  lookup: createBookLookup({ fetchJson }),
  onError: (error) => logFetchFailure("Books", "open-library-lookup", error),
});

function requireBooksConfig() {
  if (!booksConfigFromEnv(process.env)) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
}

// Recipes (tab Recepten): recepten.json and photos in a folder of the same data repository.
// Same token rules as books.json: the token only goes to api.github.com and is never logged.
async function githubDataApi(config, method, apiPath, body, maxBytes) {
  const response = await fetch(`https://api.github.com/repos/${config.repo}/${apiPath}`, {
    method,
    signal: AbortSignal.timeout(20000),
    redirect: "error",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${config.token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "NorthstarHomeDashboard/0.1",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await readLimitedBody(response, maxBytes);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

function requireRecipesConfig() {
  const config = recipesConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  return config;
}

const recipesService = createRecipesService({
  github: (method, path, body) => {
    const config = requireRecipesConfig();
    const fullPath = (path ? `${config.dir}/${path}` : config.dir).split("/").map(encodeURIComponent).join("/");
    return githubDataApi(config, method, `contents/${fullPath}`, body, 4 * 1024 * 1024);
  },
  blob: (sha) => {
    const config = requireRecipesConfig();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw upstreamError("GitHub returned an invalid blob id.", { kind: "invalid-response" });
    return githubDataApi(config, "GET", `git/blobs/${sha}`, null, 40 * 1024 * 1024);
  },
  onError: (error) => logFetchFailure("Recipes", "cleanup", error),
});

// Nutrition lookups (phase 3): NEVO from the owner's upload in the data repository, Open Food
// Facts as a free supplement (only the search term is sent).
const nutritionService = createNutritionService({
  listDir: () => {
    requireRecipesConfig();
    return recipesService.listImportDir();
  },
  readBlob: (sha) => recipesService.readBlob(sha),
  searchOff: async (query) => {
    const json = await fetchJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=8&fields=code,product_name,product_name_nl,brands,stores,nutriments`);
    return Array.isArray(json?.hits) ? json.hits : [];
  },
  onError: (error) => logFetchFailure("Nutrition", "lookup", error),
});

// AI import (phase 5): optional Gemini call to structure a pasted text or screenshots. The key
// stays server-side (GEMINI_API_KEY) and is only sent in the x-goog-api-key header. The monthly
// counter and limit are in the data repository (recepten/ai-gebruik.json).
const geminiModel = /^[a-z0-9.-]{1,60}$/.test(process.env.GEMINI_MODEL ?? "") ? process.env.GEMINI_MODEL : DEFAULT_MODEL;
const aiService = createAiService({
  apiKey: process.env.GEMINI_API_KEY || null,
  model: geminiModel,
  generate: async (model, body) => {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      signal: AbortSignal.timeout(60000),
      headers: { "content-type": "application/json", accept: "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw upstreamError("Gemini returned an error status.", { status: response.status });
    const text = await readLimitedBody(response, 1024 * 1024);
    try {
      return JSON.parse(text);
    } catch {
      throw upstreamError("Gemini returned invalid JSON.", { kind: "invalid-response" });
    }
  },
  usage: {
    read: () => {
      requireRecipesConfig();
      return recipesService.usage.read();
    },
    change: (change) => {
      requireRecipesConfig();
      return recipesService.usage.change(change);
    },
  },
  // "Gezonder maken" (fase 2) reads the recipe and settings fresh and stores the proposal.
  store: {
    recipe: async (id) => {
      requireRecipesConfig();
      return (await recipesService.get()).recipes.find((recipe) => recipe.id === id) ?? null;
    },
    settings: async () => {
      requireRecipesConfig();
      return (await recipesService.getSettings()).instellingen;
    },
    variant: async (receptId) => {
      requireRecipesConfig();
      return (await recipesService.getVariants()).varianten.find((variant) => variant.receptId === receptId) ?? null;
    },
    saveVariant: (variant) => {
      requireRecipesConfig();
      return recipesService.saveVariant(variant);
    },
    saveMacros: (id, macros) => {
      requireRecipesConfig();
      return recipesService.apply({ type: "macros", id, macros });
    },
  },
  onError: (error) => logFetchFailure("Recipe AI", "usage", error),
});

// Recipe import from a pasted link: only public addresses (server/safe-fetch.js), and the
// link itself is never logged.
const recipeImporter = createRecipeImporter({
  fetchPage: (url, options) => safeFetch(url, options),
  fetchJson: async (url) => {
    const result = await safeFetch(url, { accept: "application/json", maxBytes: 256 * 1024 });
    if (result.status !== 200) throw upstreamError("Data source returned an error status.", { status: result.status });
    return JSON.parse(result.body.toString("utf8"));
  },
});

// Daily newsletter: JSON files that the owner's scheduled task writes into the same data
// repository (docs/nieuwsbrief-formaat.md). Read-only; same token rules as books.json.
async function githubNewsletterRequest(path) {
  const config = newsletterConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  const response = await fetch(`https://api.github.com/repos/${config.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "GET",
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${config.token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "NorthstarHomeDashboard/0.1",
    },
  });
  const text = await readLimitedBody(response, 1024 * 1024);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

let newsletterService = null;
function getNewsletterService() {
  const config = newsletterConfigFromEnv(process.env);
  if (!config) requireConfig(["GITHUB_DATA_TOKEN", "GITHUB_DATA_REPO"]);
  if (!newsletterService || newsletterService.dir !== config.dir) {
    newsletterService = { dir: config.dir, service: createNewsletterService({ github: githubNewsletterRequest, dir: config.dir }) };
  }
  return newsletterService.service;
}

// intervals.icu with the personal API key (basic auth, username "API_KEY"). The key is
// only sent to intervals.icu and never logged or returned.
const healthService = createHealthService({
  getJson: (path) => {
    const config = healthConfigFromEnv(process.env);
    return fetchJson(`${INTERVALS_API}${path}`, {
      redirect: "error",
      headers: { authorization: `Basic ${Buffer.from(`API_KEY:${config.apiKey}`).toString("base64")}` },
    });
  },
});

// Garmin Connect Personal API: the key and the 24-hour token only go to Garmin's own host and
// are never logged or returned. One service per process, so the token and data are reused.
let garminService = null;
function getGarminService() {
  const config = garminConfigFromEnv(process.env);
  if (!config) throw notConfigured();
  if (garminService) return garminService;
  // Same token rules as taken.json. Only times of requests and Garmin's encrypted token are stored,
  // no health data.
  const file = (path) => (takenConfigFromEnv(process.env)
    ? (method, body) => githubDataApi(requireTakenConfig(), method, `contents/${path}`, body, 256 * 1024)
    : null);
  const ledger = createGarminLedger({ github: file(LEDGER_PATH) });
  const tokenFile = file(TOKEN_STORE_PATH);
  garminService = createGarminService({
    client: createGarminClient({
      apiKey: config.apiKey,
      externalToken: Boolean(config.tokenSecret),
      tokenBudget: createTokenBudget({ ledger }),
      tokenStore: tokenFile ? createGarminTokenStore({ apiKey: config.apiKey, github: tokenFile }) : null,
      onStoreError: (error) => logFetchFailure("Garmin", "token-store", error),
    }),
    ledger,
    onError: (part, error) => logFetchFailure("Garmin", part, error),
  });
  return garminService;
}

// Duolingo's unofficial public profile endpoint: only the username goes out, no credentials.
const duolingoService = createDuolingoService({
  getJson: async (username) => {
    const response = await fetch(`${DUOLINGO_API}?username=${encodeURIComponent(username)}`, {
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      headers: { accept: "application/json", "user-agent": "NorthstarHomeDashboard/0.1" },
    });
    if (!response.ok) throw upstreamError("Data source returned an error status.", { status: response.status });
    return JSON.parse(await readLimitedBody(response, 512 * 1024));
  },
});

// Smartcar (Mercedes-Benz partner) vehicle API. The client secret and access tokens are only
// sent to Smartcar's own hosts and never logged or returned; error bodies are parsed for their
// fixed error codes only.
async function smartcarRequest({ method, url, headers, body }) {
  const response = await fetch(url, {
    method,
    body,
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    headers: { accept: "application/json", "user-agent": "NorthstarHomeDashboard/0.1", ...headers },
  });
  const text = await readLimitedBody(response, 256 * 1024);
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, retryAfter: response.headers.get("retry-after") };
}

const smartcarService = createSmartcarService({
  request: smartcarRequest,
  onError: (error) => logFetchFailure("Smartcar", "smartcar", error),
  onDiagnostic: (text) => console.error(`Smartcar diagnostic: ${text}`),
});
const verifySmartcarState = createStateVerifier();

function notConfigured() {
  return Object.assign(new Error("Deze koppeling is niet geconfigureerd op de server."), { status: 503, code: "not_configured" });
}

function requireConfig(keys) {
  const missing = keys.filter((key) => !process.env[key]);
  if (missing.length) {
    throw notConfigured();
  }
}

async function getHomeAssistant() {
  requireConfig(["HOME_ASSISTANT_URL", "HOME_ASSISTANT_TOKEN"]);
  const baseUrl = process.env.HOME_ASSISTANT_URL.replace(/\/+$/, "");
  const url = new URL("/api/states", baseUrl);
  const entities = await fetchJson(url, {
    headers: { authorization: `Bearer ${process.env.HOME_ASSISTANT_TOKEN}` },
  });
  if (!Array.isArray(entities)) throw new Error("Home Assistant returned an unexpected response.");

  const devices = entities
    .filter((entity) => entity.entity_id && !entity.entity_id.startsWith("sensor."))
    .slice(0, 12)
    .map((entity) => ({
      name: entity.attributes?.friendly_name ?? entity.entity_id,
      state: entity.state ?? "unknown",
      domain: entity.entity_id.split(".")[0],
    }));
  const temperature = entities.find((entity) =>
    entity.entity_id?.startsWith("sensor.") &&
    /temperature/i.test(entity.attributes?.device_class ?? ""),
  );
  const vacuum = entities.find((entity) => entity.entity_id?.startsWith("vacuum."));
  return {
    configured: true,
    devices,
    temperature: temperature
      ? {
          name: temperature.attributes?.friendly_name ?? "Temperature",
          value: String(temperature.state),
          unit: temperature.attributes?.unit_of_measurement ?? "°",
        }
      : null,
    vacuum: vacuum
      ? {
          name: vacuum.attributes?.friendly_name ?? "Robot vacuum",
          state: String(vacuum.state),
        }
      : null,
  };
}

const apiRouteCache = new Map();
const apiRouteInFlight = new Map();
const sharedApiRouteTtl = new Map([
  ["/api/weather", 15 * 60 * 1000],
  ["/api/finance", 60 * 60 * 1000],
  ["/api/home-assistant", 5 * 60 * 1000],
  ["/api/projects", 30 * 60 * 1000],
  ["/api/sports/nba", 60 * 1000],
  ["/api/sports/nba/players", 5 * 60 * 1000],
  ["/api/sports/premier-league", 60 * 1000],
  ["/api/sports/belgian-football", 5 * 60 * 1000],
]);
const imieHistoryService = createImieHistoryService({
  fetchJson,
  fetchBuffer,
  isTradingTime: isXetraTradingTime,
});
const sportsService = createSportsService({
  fetchJson,
  onError: (key, error) => logFetchFailure("Sport source", key, error),
  loadExtraNews: (sourceId) => newsService.loadSource(sourceId),
});
// Fantasy Premier League: public, unofficial API without login; only the team id goes out.
const fplService = createFplService({
  fetchJson,
  onError: (key, error) => logFetchFailure("FPL source", key.split(":")[0], error),
});

const economicsService = createEconomicsService({
  loaders: createEconomicLoaders({ fetchJson, fetchText }),
});

async function routeApi(url) {
  if (url.pathname === "/api/newsletter" || url.pathname === "/api/news" || url.pathname.startsWith("/api/sport/")) {
    return routeApiUncached(url);
  }
  const ttlMs = sharedApiRouteTtl.get(url.pathname);
  if (!ttlMs) return routeApiUncached(url);

  const refresh = url.searchParams.get("refresh") === "1";
  const currentTime = Date.now();
  const cached = apiRouteCache.get(url.pathname);
  if (!refresh && cached && cached.expiresAt > currentTime) return cached.value;

  const existing = apiRouteInFlight.get(url.pathname);
  if (existing) return existing;

  let request;
  request = (async () => {
    try {
      const value = await routeApiUncached(url);
      apiRouteCache.set(url.pathname, { value, expiresAt: Date.now() + ttlMs });
      return value;
    } catch (error) {
      if (refresh) apiRouteCache.delete(url.pathname);
      throw error;
    } finally {
      if (apiRouteInFlight.get(url.pathname) === request) {
        apiRouteInFlight.delete(url.pathname);
      }
    }
  })();
  apiRouteInFlight.set(url.pathname, request);
  return request;
}

async function routeApiUncached(url) {
  const sportRoute = url.pathname.match(/^\/api\/sport\/([a-z-]+)(\/overview)?$/);
  if (sportRoute) {
    if (url.searchParams.has("refresh") && url.searchParams.get("refresh") !== "1") {
      const error = new Error("Unknown sport refresh option.");
      error.status = 400;
      throw error;
    }
    const options = { refresh: url.searchParams.get("refresh") === "1" };
    return sportRoute[2]
      ? sportsService.overview(sportRoute[1], options)
      : sportsService.detail(sportRoute[1], options);
  }

  if (url.pathname === "/api/economy/imie-history") {
    return imieHistoryService.get(url.searchParams.get("range") ?? "1m");
  }

  if (url.pathname === "/api/economy") {
    if (url.searchParams.has("refresh") && url.searchParams.get("refresh") !== "1") {
      const error = new Error("Unknown economy refresh option.");
      error.status = 400;
      throw error;
    }
    return economicsService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/newsletter") {
    if (url.searchParams.has("refresh") && url.searchParams.get("refresh") !== "1") {
      const error = new Error("Unknown newsletter refresh option.");
      error.status = 400;
      throw error;
    }
    return getNewsletterService().get({
      date: url.searchParams.get("date"),
      refresh: url.searchParams.get("refresh") === "1",
    });
  }

  if (url.pathname === "/api/weather") {
    const latitude = Number(process.env.WEATHER_LAT || 50.9894);
    const longitude = Number(process.env.WEATHER_LON || 5.0506);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      const error = new Error("De weerlocatie is niet correct geconfigureerd.");
      error.status = 500;
      throw error;
    }
    const location = process.env.WEATHER_LOCATION || "Diest";
    const query = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: WEATHER_CURRENT,
      hourly: WEATHER_HOURLY,
      daily: WEATHER_DAILY,
      forecast_days: "7",
      timezone: "auto",
    });
    return mapForecast(await fetchJson(`https://api.open-meteo.com/v1/forecast?${query}`), location);
  }

  if (url.pathname === "/api/news") {
    const categoryAliases = {
      world: "international",
      technology: "technology-ai",
      business: "economy-business",
    };
    const requestedCategory = url.searchParams.get("category") ?? "world";
    const category = categoryAliases[requestedCategory] ?? requestedCategory;
    const isLegacyRequest =
      !url.searchParams.has("view") &&
      (url.searchParams.size === 0 ||
        (Object.hasOwn(categoryAliases, requestedCategory) && url.searchParams.size === 1));
    const result = await newsService.query({
      view: url.searchParams.get("view") ?? undefined,
      category,
      sourceId: url.searchParams.get("source") ?? undefined,
      since: url.searchParams.get("since") ?? (isLegacyRequest ? "all" : "7d"),
      sort: url.searchParams.get("sort") ?? "relevant",
      limit: url.searchParams.has("limit")
        ? url.searchParams.get("limit")
        : isLegacyRequest
          ? 8
          : undefined,
    });
    return isLegacyRequest ? result.articles.slice(0, 8) : result;
  }

  if (url.pathname === "/api/sports/nba") {
    return loadNbaData(fetchJson, async () => {
      const result = await newsService.loadSource("espn-nba-news");
      return {
        articles: result.articles,
        warnings: result.warnings.map((warning) => warning.message),
      };
    });
  }

  if (url.pathname === "/api/sports/nba/players") return loadNbaPlayers(fetchJson);

  if (url.pathname === "/api/sports/premier-league") {
    const [scoreboardResult, newsResult] = await Promise.allSettled([
      fetchJson("https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?limit=30"),
      newsService.loadSource("bbc-premier-league"),
    ]);
    if (scoreboardResult.status === "rejected") throw scoreboardResult.reason;
    const warnings = newsResult.status === "fulfilled" && newsResult.value.warnings.length
      ? newsResult.value.warnings.map((warning) => warning.message)
      : newsResult.status === "rejected"
        ? ["Premier League headlines are temporarily unavailable."]
        : [];
    return {
      events: mapSportsEvents(scoreboardResult.value),
      news: newsResult.status === "fulfilled" ? newsResult.value.articles.slice(0, 5) : [],
      warnings,
    };
  }

  if (url.pathname === "/api/sports/belgian-football") {
    const result = await newsService.loadSource("sporza-belgian-football");
    return {
      events: [],
      news: result.articles.slice(0, 2),
      warnings: result.warnings.map((warning) => warning.message),
    };
  }

  if (url.pathname === "/api/fpl" || url.pathname === "/api/fpl/details") {
    const config = fplConfigFromEnv(process.env);
    if (!config) requireConfig(["FPL_TEAM_ID"]);
    const options = { refresh: url.searchParams.get("refresh") === "1" };
    return url.pathname === "/api/fpl" ? fplService.summary(config, options) : fplService.details(config, options);
  }

  if (url.pathname === "/api/duolingo") {
    const config = duolingoConfigFromEnv(process.env);
    if (!config) requireConfig(["DUOLINGO_USERNAME"]);
    return duolingoService.get({ username: config.username, refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/vehicle") {
    const config = smartcarConfigFromEnv(process.env);
    if (!config) requireConfig(["SMARTCAR_CLIENT_ID", "SMARTCAR_CLIENT_SECRET", "SMARTCAR_REDIRECT_URI"]);
    return smartcarService.get({ config, refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/health") {
    const config = healthConfigFromEnv(process.env);
    if (!config) requireConfig(["INTERVALS_ATHLETE_ID", "INTERVALS_API_KEY"]);
    return healthService.get({ athleteId: config.athleteId, refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/garmin/extra") {
    return getGarminService().getExtra();
  }

  if (url.pathname === "/api/garmin") {
    return getGarminService().get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/books") {
    requireBooksConfig();
    return booksService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/books/search") {
    requireBooksConfig();
    return bookSearch(url.searchParams.get("q"));
  }

  if (url.pathname === "/api/recepten") {
    requireRecipesConfig();
    return recipesService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/recepten/week") {
    requireRecipesConfig();
    return recipesService.getPlan({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/recepten/boodschappen") {
    requireRecipesConfig();
    return recipesService.getShopping({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/recepten/instellingen") {
    requireRecipesConfig();
    return recipesService.getSettings({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/recepten/varianten") {
    requireRecipesConfig();
    return recipesService.getVariants({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/recepten/ingredienten") {
    requireRecipesConfig();
    return recipesService.getLibrary({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/voeding/zoek") {
    requireRecipesConfig();
    return nutritionService.search(url.searchParams.get("q"), { alsOff: url.searchParams.get("off") === "1" });
  }

  if (url.pathname === "/api/voeding/voorstel") {
    requireRecipesConfig();
    return nutritionService.suggest(url.searchParams.getAll("naam"));
  }

  if (url.pathname === "/api/recepten/ai") {
    requireRecipesConfig();
    return aiService.status();
  }

  if (url.pathname === "/api/recepten/concepten") {
    requireRecipesConfig();
    return recipesService.getConcepts({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/fitness") {
    requireFitnessConfig();
    return fitnessService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/taken") {
    requireTakenConfig();
    return takenService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/calendar") {
    if (!isCalendarConfigured(process.env)) requireConfig(["CALENDAR_ICS_URLS"]);
    return calendarService.get({ refresh: url.searchParams.get("refresh") === "1" });
  }

  if (url.pathname === "/api/finance") {
    const payload = await fetchJson("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD,GBP,CHF");
    return payload;
  }

  if (url.pathname === "/api/home-assistant") return getHomeAssistant();

  if (url.pathname === "/api/projects") {
    if (!process.env.PROJECTS_JSON) return [];
    let projects;
    try {
      projects = JSON.parse(process.env.PROJECTS_JSON);
    } catch {
      const error = new Error("PROJECTS_JSON must contain a valid JSON array.");
      error.status = 500;
      throw error;
    }
    const validProjects = Array.isArray(projects) && projects.every((project) => {
      if (
        typeof project.name !== "string" ||
        typeof project.url !== "string" ||
        (project.description !== undefined && typeof project.description !== "string")
      ) return false;
      try {
        return ["http:", "https:"].includes(new URL(project.url).protocol);
      } catch {
        return false;
      }
    });
    if (!validProjects) {
      const error = new Error("PROJECTS_JSON must be an array of projects with valid http(s) links.");
      error.status = 500;
      throw error;
    }
    return projects;
  }

  return null;
}

async function serveStatic(pathname, response) {
  const dist = resolve(root, "dist");
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400).end("Bad request");
    return;
  }
  const candidate = resolve(dist, `.${decodedPath}`);
  if (candidate !== dist && !candidate.startsWith(`${dist}${sep}`)) {
    response.writeHead(400).end("Bad request");
    return;
  }
  let file = candidate;
  try {
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
  } catch {
    file = resolve(dist, "index.html");
  }
  try {
    const content = await readFile(file);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".webmanifest": "application/manifest+json",
    };
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    response.end(content);
  } catch {
    response.writeHead(404).end("Not found");
  }
}

const MAX_WRITE_BODY_BYTES = 2048;
// A book carries notes (up to 4000 characters), so its write routes accept a larger body.
const MAX_BOOK_WRITE_BODY_BYTES = 24 * 1024;
// A recipe carries up to 100 ingredients and 60 steps; a photo is at most 400 KB (base64 ≈ 535 KB).
const MAX_RECIPE_WRITE_BODY_BYTES = 256 * 1024;
const MAX_PHOTO_WRITE_BODY_BYTES = 600 * 1024;
// Text plus up to four compressed screenshots (base64), for the AI import.
const MAX_AI_WRITE_BODY_BYTES = Math.ceil(((MAX_IMAGES * MAX_IMAGE_BYTES) * 4) / 3) + MAX_TEXT * 4 + 4096;

function readRequestBody(request, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const error = new Error("Verzoek is te groot.");
        error.status = 413;
        request.destroy();
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function sendApiError(response, pathname, error) {
  const status = error.status ?? 502;
  if (error.code === "not_configured") {
    return sendJson(response, status, { error: error.message, code: "not_configured" });
  }
  if (error.code === "vehicle_unavailable") {
    // Fixed explanation per reason (server/smartcar.js), never upstream text.
    logFetchFailure("API request", pathname, error);
    return sendJson(response, status, { error: error.message, code: "vehicle_unavailable" });
  }
  if (error.code === "garmin_unavailable") {
    // Fixed explanation (server/garmin-service.js), already logged there per failed request.
    return sendJson(response, status, { error: error.message, code: "garmin_unavailable" });
  }
  if (error.code === "invalid_config") {
    // Messages of configuration errors are fixed text (plus a calendar number) and never
    // contain configured values, so they can be shown to the signed-in owner.
    logFetchFailure("API request", pathname, error);
    return sendJson(response, status, { error: error.message, code: "invalid_config" });
  }
  if (status >= 500) {
    logFetchFailure("API request", pathname, error);
    return sendJson(response, status, { error: "Live gegevens zijn tijdelijk niet beschikbaar." });
  }
  return sendJson(response, status, { error: error.message || "Invalid request." });
}

// The only state-changing API routes (tasks, reading list and recipe changes). Each requires, in this
// order: POST, a configured server, rate limit, same Origin as AUTH_URL, JSON content
// type, a small body, a valid allow-listed session and Auth.js's double-submit CSRF token.
// Returns the parsed body, or null after it has already sent the rejection.
// The signed-in user of a write request, so a route can fill `door` (who did it) without
// trusting the browser.
const requestUsers = new WeakMap();
const pathnameOf = (request) => new URL(request.url ?? "/", "http://localhost").pathname;

async function readProtectedWrite(request, response, maxBytes = MAX_WRITE_BODY_BYTES) {
  if (request.method !== "POST") {
    response.setHeader("allow", "POST");
    sendJson(response, 405, { error: "Method not allowed." });
    return null;
  }
  if (!authConfig) {
    sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
    return null;
  }
  if (isRateLimited(request, "write", 30, 60_000)) {
    sendRateLimitResponse(response);
    return null;
  }
  if (!isAllowedOrigin(request.headers.origin, process.env.AUTH_URL)) {
    sendJson(response, 403, { error: "Verzoek geweigerd." });
    return null;
  }
  if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    sendJson(response, 415, { error: "Verwacht JSON." });
    return null;
  }
  if (Number(request.headers["content-length"] ?? 0) > maxBytes) {
    sendJson(response, 413, { error: "Verzoek is te groot." });
    return null;
  }

  let user;
  try {
    user = await getAuthenticatedUser(request);
  } catch (error) {
    console.error("Session validation failed:", error.name);
    sendJson(response, 503, { error: "Authenticatie is tijdelijk niet beschikbaar." });
    return null;
  }
  if (!user) {
    sendJson(response, 401, { error: "Aanmelden vereist." });
    return null;
  }
  if (!mayUse(user.rol, request.method, pathnameOf(request))) {
    sendJson(response, 403, { error: "Geen toegang." });
    return null;
  }
  requestUsers.set(request, user);

  let body;
  try {
    body = JSON.parse(await readRequestBody(request, maxBytes));
  } catch (error) {
    sendJson(response, error.status ?? 400, { error: error.status === 413 ? "Verzoek is te groot." : "Ongeldige JSON." });
    return null;
  }
  if (!body || typeof body !== "object" || !verifyCsrfToken({ cookieHeader: request.headers.cookie, cookieName: csrfCookieName, secret: process.env.AUTH_SECRET, bodyToken: body.csrfToken })) {
    sendJson(response, 403, { error: "Verzoek geweigerd." });
    return null;
  }
  return body;
}

// Tasks (taken.json): { operations: [...] }, at most 50, one commit (docs/taken.md).
async function handleTakenWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  if (!Array.isArray(body.operations)) return sendJson(response, 400, { error: "Geen wijzigingen ontvangen." });
  try {
    requireTakenConfig();
    return sendJson(response, 200, await takenService.apply(body.operations));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// Fitness (fitness.json): { operations: [...] }, at most 50, one commit (docs/fitness.md).
async function handleFitnessWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  if (!Array.isArray(body.operations)) return sendJson(response, 400, { error: "Geen wijzigingen ontvangen." });
  try {
    requireFitnessConfig();
    return sendJson(response, 200, await fitnessService.apply(body.operations));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// The live line for the tab Taken: the same checks as every other GET route, then an open
// event stream that starts with the current list (BR-TAAK-13, BR-TAAK-14).
async function handleTakenStream(request, response, url) {
  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    return sendJson(response, 405, { error: "Method not allowed." });
  }
  if (!authConfig) return sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
  if (isRateLimited(request, "api", 120, 60_000)) return sendRateLimitResponse(response);
  let user;
  try {
    user = await getAuthenticatedUser(request);
  } catch (error) {
    console.error("Session validation failed:", error.name);
    return sendJson(response, 503, { error: "Authenticatie is tijdelijk niet beschikbaar." });
  }
  if (!user) return sendJson(response, 401, { error: "Aanmelden vereist." });
  if (!mayUse(user.rol, request.method, url.pathname)) return sendJson(response, 403, { error: "Geen toegang." });
  let initial;
  try {
    requireTakenConfig();
    initial = takenService.current() ?? (await takenService.get());
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
  taskStream.open(response, initial);
}

const BOOK_OPERATIONS = { "/api/books/add": "add", "/api/books/update": "update", "/api/books/start": "start", "/api/books/finish": "finish", "/api/books/delete": "delete" };

// Reading list changes. The body names only what changes; the books service re-applies it to
// the newest books.json when the file changed in between (BR-BOEK-05).
async function handleBookWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_BOOK_WRITE_BODY_BYTES);
  if (!body) return;
  const type = BOOK_OPERATIONS[url.pathname];
  const operation = type === "add"
    ? { type, book: body.book, confirmDuplicate: body.confirmDuplicate === true }
    : { type, id: body.id, changes: body.changes, score: body.score };
  if (type !== "add" && (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id))) {
    return sendJson(response, 400, { error: "Ongeldig boek." });
  }

  try {
    requireBooksConfig();
    return sendJson(response, 200, await booksService.apply(operation));
  } catch (error) {
    if (error.code === "duplicate") return sendJson(response, 409, { error: error.message, code: "duplicate" });
    return sendApiError(response, url.pathname, error);
  }
}

const RECIPE_OPERATIONS = { "/api/recepten/add": "add", "/api/recepten/update": "update", "/api/recepten/delete": "delete", "/api/recepten/gemaakt": "made" };
const RECIPE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Recipe changes. Like books, the body names only what changes; the service re-applies it to
// the newest recepten.json when the file changed in between (BR-REC-05).
async function handleRecipeWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  const type = RECIPE_OPERATIONS[url.pathname];
  const operation = type === "add"
    ? { type, recipe: body.recipe, confirmDuplicate: body.confirmDuplicate === true, conceptId: typeof body.conceptId === "string" && RECIPE_ID.test(body.conceptId) ? body.conceptId : null }
    : type === "made" ? { type, id: body.id, score: body.score ?? null }
    : { type, id: body.id, changes: body.changes };
  if (type !== "add" && (typeof body.id !== "string" || !RECIPE_ID.test(body.id))) {
    return sendJson(response, 400, { error: "Ongeldig recept." });
  }

  try {
    requireRecipesConfig();
    return sendJson(response, 200, await recipesService.apply(operation));
  } catch (error) {
    if (error.code === "duplicate") return sendJson(response, 409, { error: error.message, code: "duplicate" });
    return sendApiError(response, url.pathname, error);
  }
}

const CONCEPT_OPERATIONS = { "/api/recepten/concepten/add": "add", "/api/recepten/concepten/bulk": "bulk", "/api/recepten/concepten/delete": "delete" };

// The review queue (concepten.json): { concept } to review later, { id } when handled.
async function handleConceptWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  const type = CONCEPT_OPERATIONS[url.pathname];
  if (type === "delete" && (typeof body.id !== "string" || !RECIPE_ID.test(body.id))) {
    return sendJson(response, 400, { error: "Ongeldig concept." });
  }
  try {
    requireRecipesConfig();
    const operation = type === "add" ? { type, concept: body.concept } : type === "bulk" ? { type, concepten: body.concepten } : { type, id: body.id };
    return sendJson(response, 200, await recipesService.applyConcept(operation));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// The week planning (weekplanning.json): { operations: [...] }, at most 50, one commit.
async function handlePlanWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  if (!Array.isArray(body.operations)) return sendJson(response, 400, { error: "Geen wijzigingen ontvangen." });
  try {
    requireRecipesConfig();
    return sendJson(response, 200, await recipesService.applyPlan(withDoor(body.operations, request)));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// The shopping list (boodschappen.json) and shared settings (instellingen.json): { operations: [...] }.
const LIST_WRITES = { "/api/recepten/boodschappen/ops": "applyShopping", "/api/recepten/instellingen/ops": "applySettings", "/api/recepten/varianten/ops": "applyVariants" };

// Who added or checked something is set by the server from the session, never by the browser.
function withDoor(operations, request) {
  const door = doorOf(requestUsers.get(request));
  return operations.map((operation) => {
    if (!operation || typeof operation !== "object") return operation;
    if (operation.type === "add" && operation.item && typeof operation.item === "object") return { ...operation, item: { ...operation.item, door } };
    if (operation.type === "check") return { ...operation, door };
    return operation;
  });
}

async function handleListWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  if (!Array.isArray(body.operations)) return sendJson(response, 400, { error: "Geen wijzigingen ontvangen." });
  try {
    requireRecipesConfig();
    const operations = url.pathname === "/api/recepten/boodschappen/ops" ? withDoor(body.operations, request) : body.operations;
    return sendJson(response, 200, await recipesService[LIST_WRITES[url.pathname]](operations));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

const LIBRARY_OPERATIONS = { "/api/recepten/ingredienten/set": "set", "/api/recepten/ingredienten/delete": "delete" };

// The ingredient library (ingredienten.json): { entries: [...] } to link, { key } to unlink.
async function handleLibraryWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  const type = LIBRARY_OPERATIONS[url.pathname];
  try {
    requireRecipesConfig();
    return sendJson(response, 200, await recipesService.applyLibrary(type === "set" ? { type, entries: body.entries } : { type, key: body.key }));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// AI import: { tekst?, afbeeldingen? } → { draft, gebruik }. Every failure says to go on by hand.
// "Gezonder maken": { receptId, opnieuw? } → { variant, gebruik, nieuw }.
// "Voedingswaarden": { receptId } → { macros, gebruik, lijst } (BR-REC-63).
// "Stukgewichten": { ingredienten: [{ id, naam, regel }] } → { gewichten: [{ id, gram, toelichting }], gebruik }.
const AI_ACTIONS = { "/api/recepten/ai/import": "structure", "/api/recepten/ai/gezonder": "healthier", "/api/recepten/ai/stukgewichten": "pieceWeights", "/api/recepten/ai/macros": "macros" };

async function handleRecipeAi(request, response, url) {
  const body = await readProtectedWrite(request, response, url.pathname === "/api/recepten/ai/import" ? MAX_AI_WRITE_BODY_BYTES : MAX_RECIPE_WRITE_BODY_BYTES);
  if (!body) return;
  try {
    requireRecipesConfig();
    const action = AI_ACTIONS[url.pathname];
    if (action === "healthier") return sendJson(response, 200, await aiService.healthier({ receptId: body.receptId, opnieuw: body.opnieuw === true }));
    if (action === "pieceWeights") return sendJson(response, 200, await aiService.pieceWeights(body));
    if (action === "macros") return sendJson(response, 200, await aiService.estimateMacros({ receptId: body.receptId }));
    return sendJson(response, 200, await aiService.structure(body));
  } catch (error) {
    if ((error.status ?? 502) < 500 || error.code === "ai_not_configured") return sendJson(response, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
    if (error.code === "invalid_config" || error.code === "not_configured") return sendApiError(response, url.pathname, error);
    logFetchFailure("Recipe AI", url.pathname, error);
    return sendJson(response, 502, { error: "AI is nu niet bereikbaar of gaf geen bruikbaar antwoord. Je kunt handmatig verder.", code: "ai_failed" });
  }
}

// The monthly AI limit: { limiet: 0…1000 } (0 switches AI off).
async function handleRecipeAiLimit(request, response, url) {
  const body = await readProtectedWrite(request, response);
  if (!body) return;
  try {
    requireRecipesConfig();
    return sendJson(response, 200, await aiService.changeLimit(body.limiet));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// Import failures name what to do next instead of the generic "temporarily unavailable".
function sendImportError(response, pathname, error) {
  if ((error.status ?? 502) < 500) return sendJson(response, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
  logFetchFailure("Recipe import", pathname, error);
  return sendJson(response, 502, { error: "De link kon niet opgehaald worden. Kopieer het recept en plak het hieronder." });
}

// Reads a pasted link: { url } → a draft for the review step (server/recipe-import.js).
// A POST with the write protections: the server fetches a page on the owner's behalf.
async function handleRecipeImport(request, response, url) {
  const body = await readProtectedWrite(request, response);
  if (!body) return;
  if (typeof body.url !== "string" || body.url.length > 2000) return sendJson(response, 400, { error: "Dit is geen geldige link." });
  try {
    return sendJson(response, 200, await recipeImporter.importUrl(body.url));
  } catch (error) {
    return sendImportError(response, url.pathname, error);
  }
}

// Bulk import (phase 6): { links: [...] } → { resultaten: [{ url, draft | null, fout | null }] }.
// One link after the other, so a source is never asked many things at once; a failing link
// only fails itself.
async function handleRecipeImportBulk(request, response) {
  const body = await readProtectedWrite(request, response);
  if (!body) return;
  const links = body.links;
  if (!Array.isArray(links) || links.length === 0 || links.length > MAX_BULK_CONCEPTS || links.some((link) => typeof link !== "string" || link.length > 2000)) {
    return sendJson(response, 400, { error: `Stuur 1 tot ${MAX_BULK_CONCEPTS} links tegelijk.` });
  }
  const resultaten = [];
  for (const link of links) {
    try {
      resultaten.push({ url: link, draft: await recipeImporter.importUrl(link), fout: null });
    } catch (error) {
      if ((error.status ?? 502) >= 500) logFetchFailure("Recipe bulk import", "/api/recepten/import/bulk", error);
      resultaten.push({ url: link, draft: null, fout: (error.status ?? 502) < 500 ? error.message : "Deze link kon nu niet opgehaald worden." });
    }
  }
  return sendJson(response, 200, { resultaten });
}

// Fetches the photo of a source (from an import draft) so the browser can compress it:
// { url } → { data: base64, type }. Only images, at most 4 MB.
async function handleRecipeImportPhoto(request, response, url) {
  const body = await readProtectedWrite(request, response);
  if (!body) return;
  if (typeof body.url !== "string" || body.url.length > 2000) return sendJson(response, 400, { error: "Ongeldige link van de foto." });
  try {
    const result = await safeFetch(body.url, { accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", maxBytes: 4 * 1024 * 1024, timeoutMs: 15000 });
    if (result.status === 404 || result.status === 403 || result.status === 410) return sendJson(response, 404, { error: "De foto van de bron is niet meer beschikbaar." });
    if (result.status !== 200) throw upstreamError("Photo source returned an error status.", { status: result.status });
    const type = imageType(result.body);
    if (!type) return sendJson(response, 400, { error: "Deze link is geen foto." });
    return sendJson(response, 200, { data: result.body.toString("base64"), type });
  } catch (error) {
    if ((error.status ?? 502) >= 500) {
      logFetchFailure("Recipe import", url.pathname, error);
      return sendJson(response, 502, { error: "De foto van de bron kon niet opgehaald worden." });
    }
    return sendJson(response, error.status, { error: error.message });
  }
}

// Sets or removes the photo of a recipe: { id, data: base64 JPEG/WebP | null }.
async function handleRecipePhotoWrite(request, response, url) {
  const body = await readProtectedWrite(request, response, MAX_PHOTO_WRITE_BODY_BYTES);
  if (!body) return;
  if (typeof body.id !== "string" || !RECIPE_ID.test(body.id) || (body.data !== null && typeof body.data !== "string")) {
    return sendJson(response, 400, { error: "Ongeldige foto." });
  }
  try {
    requireRecipesConfig();
    return sendJson(response, 200, await recipesService.setPhoto({ id: body.id, data: body.data, herkomst: body.herkomst }));
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

// Serves the photo of a recipe from the private data repository. Same protection as the other
// API routes; the browser may cache it because the path changes with every new photo (?v=).
async function handleRecipePhoto(request, response, url) {
  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    return sendJson(response, 405, { error: "Method not allowed." });
  }
  if (!authConfig) return sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
  if (isRateLimited(request, "api", 120, 60_000)) return sendRateLimitResponse(response);
  let user;
  try {
    user = await getAuthenticatedUser(request);
  } catch (error) {
    console.error("Session validation failed:", error.name);
    return sendJson(response, 503, { error: "Authenticatie is tijdelijk niet beschikbaar." });
  }
  if (!user) return sendJson(response, 401, { error: "Aanmelden vereist." });
  if (!mayUse(user.rol, request.method, url.pathname)) return sendJson(response, 403, { error: "Geen toegang." });

  const id = url.pathname.slice("/api/recepten/foto/".length);
  if (!RECIPE_ID.test(id)) return sendJson(response, 404, { error: "Foto niet gevonden." });
  try {
    requireRecipesConfig();
    const photo = await recipesService.photo(id);
    if (!photo) return sendJson(response, 404, { error: "Foto niet gevonden." });
    response.writeHead(200, {
      "content-type": photo.type === "webp" ? "image/webp" : "image/jpeg",
      "content-length": photo.buffer.length,
      "cache-control": "private, max-age=604800",
    });
    return response.end(photo.buffer);
  } catch (error) {
    return sendApiError(response, url.pathname, error);
  }
}

function redirect(response, location) {
  response.writeHead(302, { location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
  response.end();
}

// GET routes that answer with a redirect instead of JSON (the Smartcar Connect flow). They get
// the same protection as the other API routes: configured auth, rate limit and the
// allow-listed GitHub session. Returns true when the request may continue.
async function allowSessionRedirect(request, response) {
  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    sendJson(response, 405, { error: "Method not allowed." });
    return false;
  }
  if (!authConfig) {
    sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
    return false;
  }
  if (isRateLimited(request, "smartcar", 20, 60_000)) {
    sendRateLimitResponse(response);
    return false;
  }
  let user;
  try {
    user = await getAuthenticatedUser(request);
  } catch (error) {
    console.error("Session validation failed:", error.name);
    sendJson(response, 503, { error: "Authenticatie is tijdelijk niet beschikbaar." });
    return false;
  }
  if (!user) {
    sendJson(response, 401, { error: "Aanmelden vereist." });
    return false;
  }
  if (!mayUse(user.rol, request.method, pathnameOf(request))) {
    sendJson(response, 403, { error: "Geen toegang." });
    return false;
  }
  return true;
}

// Starts Smartcar Connect (read-only, response_type=none: v3 needs no code exchange).
async function handleSmartcarConnect(request, response) {
  if (!(await allowSessionRedirect(request, response))) return;
  let config = null;
  try {
    config = smartcarConfigFromEnv(process.env);
  } catch (error) {
    logFetchFailure("API request", "/api/smartcar/connect", error);
  }
  if (!config) return redirect(response, "/?auto=config");
  return redirect(response, buildConnectUrl(config, createConnectState(process.env.AUTH_SECRET)));
}

// Smartcar redirects back here after Connect. Nothing has to be stored: the connection is kept
// by Smartcar and looked up again on the next /api/vehicle request. Query values are never logged.
async function handleSmartcarCallback(request, response, url) {
  if (!(await allowSessionRedirect(request, response))) return;
  if (!verifySmartcarState(url.searchParams.get("state"), process.env.AUTH_SECRET)) {
    return redirect(response, "/?auto=ongeldig");
  }
  if (url.searchParams.has("error")) return redirect(response, "/?auto=geannuleerd");
  smartcarService.invalidate();
  return redirect(response, "/?auto=gekoppeld");
}

// The owner's iPhone hands over a Garmin token: { token }. No session and no CSRF token, but a secret
// of its own in the Authorization header; it can only store a token, never read anything.
const MAX_GARMIN_TOKEN_BODY_BYTES = 16 * 1024;
async function handleGarminToken(request, response) {
  if (request.method !== "POST") {
    response.setHeader("allow", "POST");
    return sendJson(response, 405, { error: "Method not allowed." });
  }
  if (isRateLimited(request, "garmin-token", 10, 60_000)) return sendRateLimitResponse(response);
  let config;
  try {
    config = garminConfigFromEnv(process.env);
  } catch (error) {
    logFetchFailure("Garmin", "token-config", error);
    return sendJson(response, 503, { error: "Niet goed ingesteld op de server." });
  }
  if (!config?.tokenSecret) return sendJson(response, 404, { error: "Niet ingeschakeld op de server." });
  if (!hasTokenSecret(request.headers.authorization, config.tokenSecret)) return sendJson(response, 401, { error: "Het geheim klopt niet." });
  if (Number(request.headers["content-length"] ?? 0) > MAX_GARMIN_TOKEN_BODY_BYTES) return sendJson(response, 413, { error: "Verzoek is te groot." });
  let token;
  try {
    token = JSON.parse(await readRequestBody(request, MAX_GARMIN_TOKEN_BODY_BYTES))?.token;
  } catch (error) {
    return sendJson(response, error.status ?? 400, { error: error.status === 413 ? "Verzoek is te groot." : "Ongeldige JSON." });
  }
  // The phone passes on whatever Garmin answered, so also Garmin's own error.
  if ((typeof token === "string" ? token : JSON.stringify(token) ?? "").includes("retryInSeconds")) {
    return sendJson(response, 400, { error: "Garmin gaf geen token: de limiet is bereikt. Probeer het later opnieuw." });
  }
  try {
    const { validUntil } = await getGarminService().acceptToken(typeof token === "string" ? token.trim() : "");
    return sendJson(response, 200, { status: `Token ontvangen, geldig tot ${validUntil}.` });
  } catch (error) {
    if (error.code === "invalid_token") return sendJson(response, 400, { error: "Dit is geen geldig Garmin-token. Waarschijnlijk gaf Garmin een fout of klopt de sleutel in de Opdracht niet." });
    logFetchFailure("Garmin", "token-receive", error);
    return sendJson(response, 502, { error: "Het token kon niet verwerkt worden." });
  }
}

async function handleRequest(request, response) {
  applySecurityHeaders(response);
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
  } catch {
    return sendJson(response, 400, { error: "Invalid request URL." });
  }

  if (url.pathname === "/healthz") {
    if (request.method !== "GET") {
      response.setHeader("allow", "GET");
      return sendJson(response, 405, { error: "Method not allowed." });
    }
    return sendJson(response, authConfig ? 200 : 503, { status: authConfig ? "ok" : "not_ready" });
  }

  if (url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) {
    return handleAuthRequest(request, response, url);
  }

  if (url.pathname === "/api/garmin/token") {
    return handleGarminToken(request, response);
  }

  if (url.pathname === "/api/smartcar/connect") {
    return handleSmartcarConnect(request, response);
  }

  if (url.pathname === "/api/smartcar/callback") {
    return handleSmartcarCallback(request, response, url);
  }

  if (url.pathname === "/api/taken/ops") {
    return handleTakenWrite(request, response, url);
  }

  if (url.pathname === "/api/taken/stream") {
    return handleTakenStream(request, response, url);
  }

  if (url.pathname === "/api/fitness/ops") {
    return handleFitnessWrite(request, response, url);
  }

  if (Object.hasOwn(BOOK_OPERATIONS, url.pathname)) {
    return handleBookWrite(request, response, url);
  }

  if (Object.hasOwn(RECIPE_OPERATIONS, url.pathname)) {
    return handleRecipeWrite(request, response, url);
  }

  if (url.pathname === "/api/recepten/foto") {
    return handleRecipePhotoWrite(request, response, url);
  }

  if (Object.hasOwn(LIBRARY_OPERATIONS, url.pathname)) {
    return handleLibraryWrite(request, response, url);
  }

  if (Object.hasOwn(CONCEPT_OPERATIONS, url.pathname)) {
    return handleConceptWrite(request, response, url);
  }

  if (url.pathname === "/api/recepten/week/ops") {
    return handlePlanWrite(request, response, url);
  }

  if (Object.hasOwn(LIST_WRITES, url.pathname)) {
    return handleListWrite(request, response, url);
  }

  if (url.pathname === "/api/recepten/import") {
    return handleRecipeImport(request, response, url);
  }

  if (Object.hasOwn(AI_ACTIONS, url.pathname)) {
    return handleRecipeAi(request, response, url);
  }

  if (url.pathname === "/api/recepten/ai/limiet") {
    return handleRecipeAiLimit(request, response, url);
  }

  if (url.pathname === "/api/recepten/import/bulk") {
    return handleRecipeImportBulk(request, response);
  }

  if (url.pathname === "/api/recepten/import/foto") {
    return handleRecipeImportPhoto(request, response, url);
  }

  if (url.pathname.startsWith("/api/recepten/foto/")) {
    return handleRecipePhoto(request, response, url);
  }

  if (url.pathname.startsWith("/api/")) {
    if (request.method !== "GET") {
      response.setHeader("allow", "GET");
      return sendJson(response, 405, { error: "Method not allowed." });
    }
    if (!authConfig) {
      return sendJson(response, 503, { error: "Aanmelden is niet geconfigureerd op deze server." });
    }
    if (isRateLimited(request, "api", 120, 60_000)) {
      return sendRateLimitResponse(response);
    }

    let user;
    try {
      user = await getAuthenticatedUser(request);
    } catch (error) {
      console.error("Session validation failed:", error.name);
      return sendJson(response, 503, { error: "Authenticatie is tijdelijk niet beschikbaar." });
    }
    if (!user) return sendJson(response, 401, { error: "Aanmelden vereist." });
    if (!mayUse(user.rol, request.method, url.pathname)) return sendJson(response, 403, { error: "Geen toegang." });

    try {
      const result = await routeApi(url);
      if (result === null) return sendJson(response, 404, { error: "API route not found." });
      return sendJson(response, 200, result);
    } catch (error) {
      return sendApiError(response, url.pathname, error);
    }
  }

  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    return sendJson(response, 405, { error: "Method not allowed." });
  }
  await serveStatic(url.pathname, response);
}

const server = createServer((request, response) => {
  void handleRequest(request, response).catch((error) => {
    console.error("Request handler failed:", error.name);
    if (!response.headersSent) {
      sendJson(response, 500, { error: "Internal server error." });
    } else {
      response.destroy();
    }
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Dashboard API server listening on http://localhost:${port}`);
});
