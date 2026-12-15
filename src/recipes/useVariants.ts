import { useMemo } from "react";
import { VARIANTS_CACHE_KEY, VARIANTS_PENDING_KEY, VARIANTS_URL, applyVariantsLocally, type Variant, type VariantOperation, type VariantsData } from "./healthier";
import { useSyncedOps } from "./useSyncedOps";

const variantList = (data: VariantsData) => data.varianten;

/** Stored healthier proposals (varianten.json); the switches are saved like the week planning. */
export function useVariants(csrfToken: string | null) {
  const state = useSyncedOps<VariantsData, Variant, VariantOperation>({
    url: VARIANTS_URL,
    cacheKey: VARIANTS_CACHE_KEY,
    pendingKey: VARIANTS_PENDING_KEY,
    list: variantList,
    apply: applyVariantsLocally,
    delay: 1500,
    csrfToken,
  });
  const byRecipe = useMemo(() => new Map((state.items ?? []).map((variant) => [variant.receptId, variant])), [state.items]);
  return { ...state, byRecipe };
}

export type VariantsState = ReturnType<typeof useVariants>;
