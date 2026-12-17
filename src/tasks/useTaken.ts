import { useCallback, useEffect, useMemo, useRef } from "react";
import { brusselsDate } from "../../shared/taken-herhaling.js";
import { useSyncedOps } from "../recipes/useSyncedOps";
import { newId } from "../recipes/recipes";
import { TAKEN_CACHE_KEY, TAKEN_PENDING_KEY, TAKEN_STREAM_URL, TAKEN_URL, applyTakenLocally, type Changes, type Task, type TakenData, type TaskOperation } from "./model";

const takenList = (data: TakenData) => data.taken;

/**
 * The tasks with changes that show at once and wait on the device until the server has them
 * (useSyncedOps, BR-TAAK-15), plus a live line to the server: after every write on any device
 * the new list arrives here within seconds (BR-TAAK-13). The line closes while the tab is in the
 * background and reconnects when you come back, starting with the current list (BR-TAAK-14).
 */
export function useTaken(csrfToken: string | null) {
  const synced = useSyncedOps<TakenData, Task, TaskOperation>({
    url: TAKEN_URL,
    cacheKey: TAKEN_CACHE_KEY,
    pendingKey: TAKEN_PENDING_KEY,
    list: takenList,
    apply: applyTakenLocally,
    // Short, so a tap reaches the other devices quickly; taps in quick succession still go together.
    delay: 300,
    csrfToken,
  });
  const { accept, updatedAt } = synced;
  const latest = useRef(updatedAt);
  latest.current = updatedAt;

  const receive = useCallback((data: TakenData) => {
    // An answer older than what this device already has (a slow stream) is ignored.
    if (latest.current && data.updatedAt < latest.current) return;
    accept(data);
  }, [accept]);

  useEffect(() => {
    if (!csrfToken || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    const connect = () => {
      if (source || document.visibilityState !== "visible") return;
      source = new EventSource(TAKEN_STREAM_URL);
      source.addEventListener("taken", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as TakenData;
          if (Array.isArray(data?.taken)) receive(data);
        } catch {
          // A broken message changes nothing; the next one or the regular refresh follows.
        }
      });
    };
    const disconnect = () => {
      source?.close();
      source = null;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? connect() : disconnect());
    connect();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      disconnect();
    };
  }, [csrfToken, receive]);

  const { change } = synced;
  const stamp = () => new Date().toISOString();
  const actions = useMemo(() => ({
    add: (task: Omit<Partial<Task>, "id"> & { titel: string }) => {
      const id = newId();
      change([{ type: "add", taak: { ...task, id, volgorde: task.volgorde ?? Date.now() } }]);
      return id;
    },
    update: (id: string, wijzigingen: Changes) => change([{ type: "update", id, wijzigingen, tijdstip: stamp() }]),
    complete: (task: Task, subtaken = false) =>
      change([{ type: "complete", id: task.id, tijdstip: stamp(), subtaken, ...(task.herhaling ? { opvolgerId: newId() } : {}) }]),
    reopen: (id: string) => change([{ type: "reopen", id, tijdstip: stamp() }]),
    remove: (id: string) => change([{ type: "delete", id }]),
    restore: (id: string) => change([{ type: "restore", id }]),
  }), [change]);

  return {
    ...synced,
    tasks: synced.items,
    // Before the first answer, today is computed on this device (Belgian time).
    today: synced.today ?? brusselsDate(Date.now()),
    ...actions,
  };
}

export type TakenState = ReturnType<typeof useTaken>;
