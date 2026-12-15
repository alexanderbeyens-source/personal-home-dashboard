import { PLAN_CACHE_KEY, PLAN_PENDING_KEY, PLAN_URL, applyPlanLocally, type PlanData, type PlanItem, type PlanOperation } from "./planning";
import { useSyncedOps } from "./useSyncedOps";

const planList = (data: PlanData) => data.items;

/**
 * The week planning with changes that are shown at once and kept on the device until the server
 * has them (BR-REC-66). A short pause bundles several taps into one commit; see useSyncedOps.
 */
export function usePlanning(csrfToken: string | null) {
  return useSyncedOps<PlanData, PlanItem, PlanOperation>({
    url: PLAN_URL,
    cacheKey: PLAN_CACHE_KEY,
    pendingKey: PLAN_PENDING_KEY,
    list: planList,
    apply: applyPlanLocally,
    delay: 600,
    csrfToken,
  });
}

export type PlanningState = ReturnType<typeof usePlanning>;
