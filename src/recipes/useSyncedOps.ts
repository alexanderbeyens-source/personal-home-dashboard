import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveResource } from "../hooks/useLiveResource";
import { newId } from "./recipes";

// Shared offline queue for the week planning, the shopping list and the settings (BR-REC-66,
// BR-REC-73): the server answer is kept on the device and shown at once (also while Render wakes
// up), changes are shown immediately and kept in localStorage until the server has them. They go
// out together after a short pause, and again on reconnect, every 30 s and when you return.

const RETRY_MS = 30 * 1000;
export const MAX_BATCH = 50;

export interface Pending<O> {
  key: string;
  operation: O;
}

export interface SyncedData {
  today: string;
  stale: boolean;
  updatedAt: string;
}

/** offline: no network; waiting: the server has not taken them yet; saving: on their way; saved: nothing waits. */
export type Connection = "offline" | "waiting" | "saving" | "saved";

/** Asks the app to check the session again (it does so by itself too, with a growing pause). */
export function requestSessionRetry() {
  window.dispatchEvent(new Event("northstar:session-retry"));
}

function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function readStored<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: everything still works in this session.
  }
}

export function loadPending<O>(key: string): Pending<O>[] {
  const value = readStored<unknown>(key, []);
  return Array.isArray(value)
    ? value.filter((entry): entry is Pending<O> => typeof entry?.key === "string" && typeof entry?.operation?.type === "string")
    : [];
}

export interface SyncedConfig<D extends SyncedData, L, O> {
  url: string;
  cacheKey: string;
  pendingKey: string;
  /** The list in the server answer. */
  list: (data: D) => L[] | undefined;
  /** Shows unsaved operations the way the server applies them. */
  apply: (list: L[], operations: O[]) => L[];
  /** Pause before sending, so several taps become one commit. */
  delay: number;
  /** null while the session is not confirmed yet: changes wait on the device. */
  csrfToken: string | null;
}

export function useSyncedOps<D extends SyncedData, L, O extends { type: string }>(config: SyncedConfig<D, L, O>) {
  const { url, cacheKey, pendingKey, list, apply, delay, csrfToken } = config;
  const resource = useLiveResource<D>(url, 5 * 60 * 1000, `${url}?refresh=1`);
  // Started from the device before the session was confirmed: load again once it is.
  const confirmed = Boolean(csrfToken);
  const startedWithout = useRef(!confirmed);
  const { refresh } = resource;
  useEffect(() => {
    if (confirmed && startedWithout.current) {
      startedWithout.current = false;
      void refresh();
    }
  }, [confirmed, refresh]);
  const [saved, setSaved] = useState<D | null>(null);
  const [cached] = useState<D | null>(() => {
    const value = readStored<D | null>(cacheKey, null);
    return value && Array.isArray(list(value)) ? value : null;
  });
  const [pending, setPending] = useState<Pending<O>[]>(() => loadPending<O>(pendingKey));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What the server refused; stays visible until the next change, also when the rest is saved. */
  const [refused, setRefused] = useState<string | null>(null);
  const online = useOnline();
  const pendingRef = useRef(pending);
  const sendingRef = useRef(false);
  /** The server refused one of the first `suspects` waiting changes: they go out in ever smaller groups until that one is found. */
  const suspects = useRef(0);
  const timer = useRef<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    pendingRef.current = pending;
    writeStored(pendingKey, pending.length ? pending : null);
  }, [pending, pendingKey]);
  useEffect(() => {
    setSaved(null);
  }, [resource.data]);

  const fresh = saved ?? resource.data;
  const base = fresh ?? cached;
  useEffect(() => {
    if (fresh) writeStored(cacheKey, fresh);
  }, [fresh, cacheKey]);

  const items = useMemo(() => {
    const current = base ? list(base) : undefined;
    return current ? apply(current, pending.map((entry) => entry.operation)) : null;
  }, [base, pending, list, apply]);

  const flush = useCallback(async () => {
    if (!csrfToken || sendingRef.current || !pendingRef.current.length) return;
    const batch = pendingRef.current.slice(0, suspects.current ? Math.ceil(suspects.current / 2) : MAX_BATCH);
    const settle = () => {
      const keys = new Set(batch.map((entry) => entry.key));
      pendingRef.current = pendingRef.current.filter((entry) => !keys.has(entry.key));
      setPending(pendingRef.current);
      // The page is gone (you went elsewhere while this was on its way): nothing renders any more, so take
      // only these changes off the device; the page may be open again with newer ones.
      if (!mounted.current) {
        const left = loadPending<O>(pendingKey).filter((entry) => !keys.has(entry.key));
        writeStored(pendingKey, left.length ? left : null);
      }
    };
    let wait = RETRY_MS;
    sendingRef.current = true;
    setSending(true);
    try {
      const response = await fetch(`${url}/ops`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operations: batch.map((entry) => entry.operation), csrfToken }),
      });
      const payload = (await response.json().catch(() => null)) as (D & { error?: string }) | null;
      if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
      if (response.ok && payload && Array.isArray(list(payload))) {
        setSaved(payload);
        settle();
        setError(null);
        suspects.current = Math.max(0, suspects.current - batch.length);
        wait = suspects.current ? 0 : delay;
      } else if (response.status === 400 || response.status === 413) {
        // The server refuses a whole batch for one wrong change (or because it is too large). Retrying that change never helps,
        // but the others must not be lost with it: only a change that is refused alone is dropped.
        if (batch.length === 1) {
          settle();
          setRefused(`Een wijziging werd niet bewaard: ${payload?.error ?? "ongeldig"}`);
        }
        suspects.current = batch.length === 1 ? 0 : batch.length;
        setError(null);
        wait = 0;
      } else if (response.status === 401) {
        setError("Nog niet bewaard: meld je opnieuw aan. Je wijzigingen blijven op dit toestel.");
      } else {
        setError(payload?.error ?? "Nog niet bewaard: de server is niet bereikbaar.");
      }
    } catch {
      setError("Nog niet bewaard: geen verbinding. Het wordt opnieuw geprobeerd.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
    // More than one batch waiting, or a change made while sending.
    if (pendingRef.current.length && mounted.current) schedule(wait);
  }, [csrfToken, url, list, delay, pendingKey]);

  const schedule = useCallback((wait: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void flush();
    }, wait);
  }, [flush]);

  useEffect(() => {
    const retry = () => {
      if (!pendingRef.current.length) return;
      // Without a confirmed session (started offline or while the server woke up), ask the app
      // to check it again: once it is confirmed, the changes go out by themselves (BR-REC-73).
      if (!csrfToken) requestSessionRetry();
      else void flush();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retry();
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(retry, RETRY_MS);
    if (pendingRef.current.length) retry();
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [flush, csrfToken]);

  // Going to another page: what still waited for the short pause goes out now instead of the next time this page opens.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void flushRef.current();
    };
  }, []);

  /** Applies operations at once and sends them after a short pause, together. */
  const change = useCallback((operations: O[]) => {
    if (!operations.length) return;
    setRefused(null);
    const entries = operations.map((operation) => ({ key: newId(), operation }));
    pendingRef.current = [...pendingRef.current, ...entries];
    // On the device at once, also when the page goes away in the same moment.
    writeStored(pendingKey, pendingRef.current);
    setPending(pendingRef.current);
    schedule(delay);
  }, [schedule, delay, pendingKey]);

  return {
    resource,
    items,
    /** Only from the server: the copy on this device may be from yesterday, so callers then compute it. */
    today: fresh?.today ?? null,
    /** Shown from the device while the server has not answered yet. */
    fromDevice: !fresh && cached !== null,
    updatedAt: base?.updatedAt ?? null,
    pendingCount: pending.length,
    sending,
    // Without a confirmed session nothing can be sent yet: say so instead of "Bewaren…".
    error: error ?? refused ?? (!csrfToken && pending.length ? "Ze wachten op dit toestel tot de server bereikbaar is." : null),
    change,
    retry: () => {
      if (!csrfToken) requestSessionRetry();
      else void flush();
    },
    connection: (!pending.length ? "saved" : !online ? "offline" : sending ? "saving" : !csrfToken || error ? "waiting" : "saving") as Connection,
    /** A newer server answer that came from elsewhere (the AI route that stores a proposal). */
    accept: setSaved as (data: D) => void,
  };
}

export type SyncedState<L, O> = {
  items: L[] | null;
  today: string | null;
  fromDevice: boolean;
  updatedAt: string | null;
  pendingCount: number;
  sending: boolean;
  error: string | null;
  connection: Connection;
  change: (operations: O[]) => void;
  retry: () => void;
};
