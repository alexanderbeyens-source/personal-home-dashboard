// Opening the shopping list from this device (v2, fase 1b; BR-REC-73): only when you were signed in
// on this device before and the list is stored here. Nothing is fetched or shown that was not
// already on the phone; the server keeps protecting every route.

import type { AuthUser } from "./components/AppShell";
import { PLAN_CACHE_KEY, PLAN_PENDING_KEY } from "./recipes/planning";
import { SETTINGS_CACHE_KEY, SETTINGS_PENDING_KEY, SHOPPING_CACHE_KEY, SHOPPING_PENDING_KEY } from "./recipes/shopping";
import { GARMIN_EXTRA_KEY } from "./garmin-extra";
import { FITNESS_DEVICE_KEYS } from "./fitness/model";
import { TAKEN_CACHE_KEY, TAKEN_PENDING_KEY } from "./tasks/model";

export const OFFLINE_USER_KEY = "northstar.offline-user";

/** What signing out removes from this device. */
export const DEVICE_KEYS = [SHOPPING_CACHE_KEY, SHOPPING_PENDING_KEY, PLAN_CACHE_KEY, PLAN_PENDING_KEY, SETTINGS_CACHE_KEY, SETTINGS_PENDING_KEY, TAKEN_CACHE_KEY, TAKEN_PENDING_KEY, GARMIN_EXTRA_KEY, ...FITNESS_DEVICE_KEYS];

export function rememberOfflineUser(user: AuthUser) {
  try {
    window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify({ id: user.id, name: user.name ?? null, rol: user.rol ?? "eigenaar" }));
  } catch {
    // Not remembered: the list then simply waits for the server.
  }
}

/** The user to show the shopping list from this device for, or null. */
export function offlineStart(path: string): AuthUser | null {
  if (path.replace(/\/+$/, "") !== "/recepten/boodschappen") return null;
  try {
    const user = JSON.parse(window.localStorage.getItem(OFFLINE_USER_KEY) ?? "null") as AuthUser | null;
    if (!user || typeof user.id !== "string" || !window.localStorage.getItem(SHOPPING_CACHE_KEY)) return null;
    return user;
  } catch {
    return null;
  }
}
