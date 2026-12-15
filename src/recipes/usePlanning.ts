import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveResource } from "../hooks/useLiveResource";
import {
  MAX_BATCH,
  PLAN_URL,
  applyPlanLocally,
  loadPlanCache,
  loadPlanPending,
  savePlanCache,
  savePlanPending,
  type PendingPlanOperation,
  type PlanData,
  type PlanOperation,
} from "./planning";
import { newId } from "./recipes";

const RETRY_MS = 30 * 1000;

/**
 * The week planning with changes that are shown at once and kept on the device until the server
 * has them (BR-REC-66). Changes go out together: a short pause bundles several taps into one
 * commit. When the server sleeps or the network is gone, the queue waits and is sent again on
 * reconnect, every 30 seconds and when you return to the app.
 */
export function usePlanning(csrfToken: string) {
  const resource = useLiveResource<PlanData>(PLAN_URL, 5 * 60 * 1000, `${PLAN_URL}?refresh=1`);
  const [saved, setSaved] = useState<PlanData | null>(null);
  const [cached] = useState<PlanData | null>(loadPlanCache);
  const [pending, setPending] = useState<PendingPlanOperation[]>(loadPlanPending);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(pending);
  const sendingRef = useRef(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    pendingRef.current = pending;
    savePlanPending(pending);
  }, [pending]);
  useEffect(() => {
    setSaved(null);
  }, [resource.data]);

  const base = saved ?? resource.data ?? cached;
  useEffect(() => {
    if (saved ?? resource.data) savePlanCache((saved ?? resource.data)!);
  }, [saved, resource.data]);

  const items = useMemo(() => (base ? applyPlanLocally(base.items, pending.map((entry) => entry.operation)) : null), [base, pending]);

  const flush = useCallback(async () => {
    if (sendingRef.current || !pendingRef.current.length) return;
    const batch = pendingRef.current.slice(0, MAX_BATCH);
    sendingRef.current = true;
    setSending(true);
    try {
      const response = await fetch(`${PLAN_URL}/ops`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operations: batch.map((entry) => entry.operation), csrfToken }),
      });
      const payload = (await response.json().catch(() => null)) as (PlanData & { error?: string }) | null;
      if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
      const keys = new Set(batch.map((entry) => entry.key));
      if (response.ok && Array.isArray(payload?.items)) {
        setSaved(payload as PlanData);
        setPending((current) => current.filter((entry) => !keys.has(entry.key)));
        setError(null);
      } else if (response.status === 400) {
        // The server refused the change itself: retrying would never help.
        setPending((current) => current.filter((entry) => !keys.has(entry.key)));
        setError(`Een wijziging werd niet bewaard: ${payload?.error ?? "ongeldig"}`);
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
    if (pendingRef.current.length) schedule(RETRY_MS);
  }, [csrfToken]);

  const schedule = useCallback((delay: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void flush();
    }, delay);
  }, [flush]);

  useEffect(() => {
    const retry = () => {
      if (pendingRef.current.length) void flush();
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
  }, [flush]);

  /** Applies operations at once and sends them after a short pause, together. */
  const change = useCallback((operations: PlanOperation[]) => {
    if (!operations.length) return;
    const entries = operations.map((operation) => ({ key: newId(), operation }));
    pendingRef.current = [...pendingRef.current, ...entries];
    setPending(pendingRef.current);
    schedule(600);
  }, [schedule]);

  return {
    resource,
    items,
    today: base?.today ?? null,
    /** Shown from the device while the server has not answered yet. */
    fromDevice: !saved && !resource.data && cached !== null,
    updatedAt: base?.updatedAt ?? null,
    pendingCount: pending.length,
    sending,
    error,
    change,
    retry: () => void flush(),
  };
}

export type PlanningState = ReturnType<typeof usePlanning>;
