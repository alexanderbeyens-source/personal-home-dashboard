import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { flushToast } from "./components/Toast";
import { isServerUnreachable, retryAll } from "./connection";

// Switching pages without loading the whole app again. Links stay plain <a href>: one click listener
// (App.tsx) takes over an ordinary click on a page of Northstar, everything else (new tab, /api/…,
// other sites) is left to the browser. The address stays the only source of truth, and every change
// is announced as "popstate", which the sub-pages of Recepten, Taken and Fitness already follow.

/** Cancelled by a form with unsaved input: the click then loads the page normally, so the browser asks first. */
export const BEFORE_NAVIGATE_EVENT = "northstar:before-navigate";
/** After this long the next click loads everything: a new version of the app and a renewed session. */
export const RELOAD_AFTER_MS = 60 * 60 * 1000;
const RESTORE_MS = 1500;

let loadedAt = Date.now();
const address = () => window.location.pathname + window.location.search;
const sectionOf = (path: string) => path.split("/")[1] ?? "";

/** The page on screen, how far each address was scrolled, and whether the next page takes the focus. */
let section = sectionOf(window.location.pathname);
const scrolled = new Map<string, number>();
let focusNext = false;

/** Tests: as if the app was just opened. */
export function resetNavigation(now = Date.now()) {
  loadedAt = now;
  section = sectionOf(window.location.pathname);
  scrolled.clear();
  focusNext = false;
}

/** True once after a page switch: the new page moves the focus to its title, for VoiceOver and the keyboard. */
export function takeFocus() {
  const take = focusNext;
  focusNext = false;
  return take;
}

/** Another page takes over: what the message at the bottom still had to do happens now, while its page is there to save it. */
function leavePage() {
  section = sectionOf(window.location.pathname);
  focusNext = true;
}
const finishToast = () => flushSync(flushToast);

/** Goes to a page of Northstar. False: let the browser load it. */
export function navigate(href: string): boolean {
  const url = new URL(href, window.location.href);
  if (Date.now() - loadedAt > RELOAD_AFTER_MS && navigator.onLine !== false && !isServerUnreachable()) return false;
  if (!window.dispatchEvent(new Event(BEFORE_NAVIGATE_EVENT, { cancelable: true }))) return false;
  finishToast();
  const target = url.pathname + url.search;
  if (target === address()) {
    // The page you are on: to the top, with fresh data.
    retryAll();
  } else {
    scrolled.set(address(), window.scrollY);
    window.history.pushState(null, "", target);
    if (sectionOf(url.pathname) !== section) leavePage();
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo?.({ top: 0 });
  return true;
}

/** Scrolls back to where you were and holds that place while cards still change height; stops when you touch or scroll. */
function restoreScroll(top: number) {
  const place = address();
  const until = Date.now() + RESTORE_MS;
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  const events = ["wheel", "touchstart", "keydown", "pointerdown"];
  for (const name of events) window.addEventListener(name, stop, { passive: true, once: true });
  const step = () => {
    if (!stopped && address() === place && Date.now() < until) {
      const reachable = Math.min(top, document.documentElement.scrollHeight - window.innerHeight);
      if (Math.abs(window.scrollY - reachable) > 1) window.scrollTo?.({ top: reachable });
      window.requestAnimationFrame(step);
      return;
    }
    for (const name of events) window.removeEventListener(name, stop);
  };
  window.requestAnimationFrame(step);
}

// The browser's back and forward buttons. Within one page the browser keeps the place itself.
function onHistory(event: PopStateEvent) {
  if (!event.isTrusted || sectionOf(window.location.pathname) === section) return;
  finishToast();
  leavePage();
  restoreScroll(scrolled.get(address()) ?? 0);
}

function onClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  if (link.origin !== window.location.origin || link.pathname.startsWith("/api/") || link.getAttribute("href")?.startsWith("#")) return;
  if (navigate(link.href)) event.preventDefault();
}

/** Starts taking over clicks on links; returns how to stop. */
export function startNavigation() {
  const onScroll = () => scrolled.set(address(), window.scrollY);
  document.addEventListener("click", onClick);
  // Before the pages' own listeners: they are still there to finish their work.
  window.addEventListener("popstate", onHistory, { capture: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    document.removeEventListener("click", onClick);
    window.removeEventListener("popstate", onHistory, { capture: true });
    window.removeEventListener("scroll", onScroll);
  };
}

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener);
  return () => window.removeEventListener("popstate", listener);
}

/** Renders again whenever the address changes. */
export const useAddress = () => useSyncExternalStore(subscribe, address, address);
