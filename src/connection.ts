import { useSyncExternalStore } from "react";

/**
 * Whether Northstar's own server answers. Every live card reports here (useLiveResource): a request
 * that never reached the server (offline, or a server that is restarting or waking up) marks it
 * unreachable; any answer from the server, also an error about one source, marks it reachable.
 * The page then shows one message with one retry button instead of an error per card.
 */
let unreachable = false;
const listeners = new Set<() => void>();

export const UNREACHABLE_MESSAGE = "Geen verbinding met de server.";
/** Asks every live card to load again (the banner's button, or the device coming back online). */
export const RETRY_ALL_EVENT = "northstar:retry-all";

export function reportServerReachable(reachable: boolean) {
  if (unreachable === !reachable) return;
  unreachable = !reachable;
  for (const listener of listeners) listener();
}

export const isServerUnreachable = () => unreachable;

export function retryAll() {
  window.dispatchEvent(new Event(RETRY_ALL_EVENT));
}

function subscribe(listener: () => void) {
  // Back online: try again at once instead of waiting for the next automatic refresh.
  if (listeners.size === 0) window.addEventListener("online", retryAll);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("online", retryAll);
  };
}

export function useServerUnreachable() {
  return useSyncExternalStore(subscribe, () => unreachable, () => false);
}
