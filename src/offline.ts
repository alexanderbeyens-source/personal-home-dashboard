// Opening the shopping list (v2, fase 1b; BR-REC-73), Taken and Fitness from this device: only when
// you were signed in on this device before and the data is stored here. Nothing is fetched or shown that was not
// already on the phone; the server keeps protecting every route.

import type { AuthUser } from "./components/AppShell";
import { PLAN_CACHE_KEY, PLAN_PENDING_KEY } from "./recipes/planning";
import { SETTINGS_CACHE_KEY, SETTINGS_PENDING_KEY, SHOPPING_CACHE_KEY, SHOPPING_PENDING_KEY } from "./recipes/shopping";
import { FITNESS_CACHE_KEY, FITNESS_DEVICE_KEYS } from "./fitness/model";
import { TAKEN_CACHE_KEY, TAKEN_PENDING_KEY } from "./tasks/model";

export const OFFLINE_USER_KEY = "northstar.offline-user";

/** What signing out removes from this device. */
export const DEVICE_KEYS = [SHOPPING_CACHE_KEY, SHOPPING_PENDING_KEY, PLAN_CACHE_KEY, PLAN_PENDING_KEY, SETTINGS_CACHE_KEY, SETTINGS_PENDING_KEY, TAKEN_CACHE_KEY, TAKEN_PENDING_KEY, ...FITNESS_DEVICE_KEYS];

export function rememberOfflineUser(user: AuthUser) {
  try {
    window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify({ id: user.id, name: user.name ?? null, rol: user.rol ?? "eigenaar" }));
  } catch {
    // Not remembered: the page then simply waits for the server.
  }
}

/** The pages that work from the device copy; the second user only has the shopping list. */
const OFFLINE_PAGES = [
  { path: "/recepten/boodschappen", subpages: false, cacheKey: SHOPPING_CACHE_KEY, ownerOnly: false },
  { path: "/taken", subpages: true, cacheKey: TAKEN_CACHE_KEY, ownerOnly: true },
  { path: "/fitness", subpages: true, cacheKey: FITNESS_CACHE_KEY, ownerOnly: true },
];

/** The user to show this page from the device for, or null. */
export function offlineStart(path: string): AuthUser | null {
  const clean = path.replace(/\/+$/, "");
  const page = OFFLINE_PAGES.find((entry) => clean === entry.path || (entry.subpages && clean.startsWith(`${entry.path}/`)));
  if (!page) return null;
  try {
    const user = JSON.parse(window.localStorage.getItem(OFFLINE_USER_KEY) ?? "null") as AuthUser | null;
    if (!user || typeof user.id !== "string" || !window.localStorage.getItem(page.cacheKey)) return null;
    if (page.ownerOnly && user.rol !== "eigenaar") return null;
    return user;
  } catch {
    return null;
  }
}
