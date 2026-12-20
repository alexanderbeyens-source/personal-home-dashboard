import { useMemo } from "react";
import { brusselsDate } from "../../shared/taken-herhaling.js";
import { newId } from "../recipes/recipes";
import { useSyncedOps } from "../recipes/useSyncedOps";
import { FITNESS_CACHE_KEY, FITNESS_PENDING_KEY, FITNESS_URL, applyFitnessLocally, type FitnessData, type FitnessDoc, type FitnessOperation, type WorkoutSet } from "./model";

// useSyncedOps works on a list; the fitness file is one document, so the "list" holds just it.
const fitnessList = (data: FitnessData) => (data.fitness ? [data.fitness] : undefined);

/**
 * The fitness data with changes that show at once and wait on the device until the server has
 * them (the same queue as Taken and the shopping list): a running session, its sets and the
 * exercises survive closing the app, a locked phone and a gym without signal.
 */
export function useFitness(csrfToken: string | null) {
  const synced = useSyncedOps<FitnessData, FitnessDoc, FitnessOperation>({
    url: FITNESS_URL,
    cacheKey: FITNESS_CACHE_KEY,
    pendingKey: FITNESS_PENDING_KEY,
    list: fitnessList,
    apply: applyFitnessLocally,
    // A set is on the device at once; a few seconds later it goes to GitHub, several together.
    delay: 1500,
    csrfToken,
  });

  const { change } = synced;
  const actions = useMemo(() => {
    const stamp = () => new Date().toISOString();
    return {
      startSession: () => {
        const id = newId();
        change([{ type: "sessie-start", sessie: { id, start: stamp() } }]);
        return id;
      },
      endSession: (id: string) => change([{ type: "sessie-end", id, einde: stamp() }]),
      reopenSession: (id: string) => change([{ type: "sessie-reopen", id }]),
      deleteSession: (id: string) => change([{ type: "sessie-delete", id }]),
      addSet: (sessieId: string, set: Pick<WorkoutSet, "oefeningId" | "kg" | "reps">) => {
        const id = newId();
        change([{ type: "set-add", sessieId, set: { ...set, id, tijd: stamp() } }]);
        return id;
      },
      updateSet: (sessieId: string, id: string, changes: { kg?: number; reps?: number }) => change([{ type: "set-update", sessieId, id, ...changes, tijdstip: stamp() }]),
      deleteSet: (sessieId: string, id: string) => change([{ type: "set-delete", sessieId, id }]),
      /** "Ongedaan maken" after deleting: the same set (id and time) comes back. */
      restoreSet: (sessieId: string, set: WorkoutSet) => change([{ type: "set-add", sessieId, set: { id: set.id, oefeningId: set.oefeningId, reps: set.reps, kg: set.kg, tijd: set.tijd } }]),
      addExercise: (naam: string, groep: string) => {
        const id = newId();
        change([{ type: "oefening-add", oefening: { id, naam: naam.trim(), groep }, tijdstip: stamp() }]);
        return id;
      },
      updateExercise: (id: string, changes: { naam?: string; groep?: string; verborgen?: boolean }) => change([{ type: "oefening-update", id, ...changes, tijdstip: stamp() }]),
      setRest: (rustSeconden: number) => change([{ type: "instellingen", rustSeconden, tijdstip: stamp() }]),
    };
  }, [change]);

  return {
    ...synced,
    doc: synced.items?.[0] ?? null,
    // Before the first answer, today is computed on this device (Belgian time).
    today: synced.today ?? brusselsDate(Date.now()),
    ...actions,
  };
}

export type FitnessState = ReturnType<typeof useFitness>;
