// Northstar service worker (docs/recepten.md §15, BR-REC-73): the app itself opens without network
// or while the free Render server is still waking up, so the shopping list, Taken and Fitness on the
// device are there at once in the shop or the gym.
//
// - /api/* is never touched: data and the session stay with the server and the page.
// - /assets/* (file names with a content hash, so they never change): from the cache first.
// - Pages: from the network; when it is gone or slower than 3 s, the last page from the cache.
// - Other files (icons, theme-init.js, manifest): from the network, the cache as fallback.

const CACHE = "northstar-app-v1";
const SHELL = "/index.html";
const PAGE_TIMEOUT_MS = 3000;
const MAX_ASSETS = 80;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([SHELL, "/theme-init.js", "/manifest.webmanifest", "/icon-180.png", "/icon-192.png"])).catch(() => undefined));
  self.skipWaiting();
});

const isHtml = (response) => (response.headers.get("content-type") ?? "").includes("text/html");

/** Older versions could store the page under the name of a build file that no longer existed. */
async function removeHtmlAssets() {
  const cache = await caches.open(CACHE);
  for (const request of await cache.keys()) {
    if (!new URL(request.url).pathname.startsWith("/assets/")) continue;
    const response = await cache.match(request);
    if (response && isHtml(response)) await cache.delete(request);
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("northstar-app-") && name !== CACHE).map((name) => caches.delete(name)));
    await removeHtmlAssets();
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = (await cache.keys()).filter((request) => new URL(request.url).pathname.startsWith("/assets/"));
  for (const request of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(request);
}

async function fromCacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && !isHtml(response)) {
    await cache.put(request, response.clone());
    await trim(cache);
  }
  return response;
}

async function page(request, event) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then(async (response) => {
    if (response.ok && isHtml(response)) await cache.put(SHELL, response.clone());
    return response;
  });
  // The network keeps going in the background and refreshes the cached page.
  event.waitUntil(network.catch(() => undefined));
  const cached = await cache.match(SHELL);
  if (!cached) return network;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), PAGE_TIMEOUT_MS));
  return Promise.race([network.catch(() => cached), timeout]);
}

async function fromNetworkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(page(request, event));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(fromCacheFirst(request));
  else event.respondWith(fromNetworkFirst(request));
});
