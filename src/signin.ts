import { OFFLINE_USER_KEY } from "./offline";

/**
 * The sign-in link, carrying the current page along so you come back to it after signing in.
 * Auth.js only sends you to an address on Northstar's own domain (its default `redirect` check);
 * this adds a second guard: only a plain path that starts with exactly one "/".
 */
export function signInHref(path: string, search = "") {
  const target = `${path}${search}`;
  if (path === "/" || !path.startsWith("/") || path.startsWith("//") || path.startsWith("/api/")) return "/api/auth/signin";
  return `/api/auth/signin?callbackUrl=${encodeURIComponent(target)}`;
}

/** This device was signed in before (signing out removes it): no session now means it expired. */
export function wasSignedIn() {
  try {
    return window.localStorage.getItem(OFFLINE_USER_KEY) !== null;
  } catch {
    return false;
  }
}
