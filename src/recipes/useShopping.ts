import { useEffect, useRef } from "react";
import { DEFAULT_PANTRY } from "./pantry";
import {
  SETTINGS_CACHE_KEY,
  SETTINGS_PENDING_KEY,
  SETTINGS_URL,
  SHOPPING_CACHE_KEY,
  SHOPPING_PENDING_KEY,
  SHOPPING_URL,
  applySettingsLocally,
  applyShoppingLocally,
  pantryOf,
  type SettingEntry,
  type SettingsData,
  type SettingsOperation,
  type ShoppingData,
  type ShoppingItem,
  type ShoppingOperation,
} from "./shopping";
import { readStored, useSyncedOps } from "./useSyncedOps";

const shoppingList = (data: ShoppingData) => data.items;
const settingsList = (data: SettingsData) => data.instellingen;

/** The pantry of "Wat kan ik maken?" from before it was shared (stored in this browser only). */
const LEGACY_PANTRY_KEY = "northstar.recepten.maken";

/** The shopping list; ticking off waits 2 s so a run of taps becomes one commit (BR-REC-73). */
export function useShopping(csrfToken: string | null) {
  return useSyncedOps<ShoppingData, ShoppingItem, ShoppingOperation>({
    url: SHOPPING_URL,
    cacheKey: SHOPPING_CACHE_KEY,
    pendingKey: SHOPPING_PENDING_KEY,
    list: shoppingList,
    apply: applyShoppingLocally,
    delay: 2000,
    csrfToken,
  });
}

/**
 * Pantry and shop-category corrections, shared through the server (BR-REC-76). The first time
 * (no pantry stored yet) the pantry of this browser is taken over once.
 */
export function useSettings(csrfToken: string | null) {
  const state = useSyncedOps<SettingsData, SettingEntry, SettingsOperation>({
    url: SETTINGS_URL,
    cacheKey: SETTINGS_CACHE_KEY,
    pendingKey: SETTINGS_PENDING_KEY,
    list: settingsList,
    apply: applySettingsLocally,
    delay: 600,
    csrfToken,
  });
  const migrated = useRef(false);
  const { items, fromDevice, resource, change } = state;
  useEffect(() => {
    // Only on a real answer from the server, never on the copy on this device.
    if (migrated.current || !items || fromDevice || !resource.data || pantryOf(items) !== null) return;
    migrated.current = true;
    const legacy = readStored<{ pantry?: unknown } | null>(LEGACY_PANTRY_KEY, null)?.pantry;
    const lijst = Array.isArray(legacy) ? legacy.filter((word): word is string => typeof word === "string") : DEFAULT_PANTRY;
    change([{ type: "setPantry", lijst }]);
  }, [items, fromDevice, resource.data, change]);
  return state;
}

export type ShoppingState = ReturnType<typeof useShopping>;
export type SettingsState = ReturnType<typeof useSettings>;
