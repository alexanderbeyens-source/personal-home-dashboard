import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveResource } from "../hooks/useLiveResource";
import type { FoodSearchResult, FoodSuggestions, IngredientLibraryData, LibraryEntry, NevoStatus, RecipeIngredient } from "../types";
import { RECIPES_URL } from "./recipes";
import { aiPieceWeights, type PieceEstimate } from "./useAi";

export const LIBRARY_URL = `${RECIPES_URL}/ingredienten`;

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
  if (!response.ok || !payload) throw new Error(payload?.error ?? "Opzoeken lukt nu niet. Probeer later opnieuw.");
  return payload;
}

export const searchFoods = (query: string, alsOff = false) => getJson<FoodSearchResult>(`/api/voeding/zoek?q=${encodeURIComponent(query)}${alsOff ? "&off=1" : ""}`);

export interface NutritionState {
  library: Map<string, LibraryEntry>;
  /** Sure NEVO matches, linked automatically until you confirm or change them. */
  proposals: Map<string, LibraryEntry>;
  nevo: NevoStatus | null;
  loading: boolean;
  error: string | null;
  /** Saves links in the library (one commit); the ingredient links itself in every recipe. */
  link: (entries: LibraryEntry[]) => Promise<void>;
  /** Asks NEVO for proposals for names that are not linked yet. */
  propose: (names: string[]) => void;
  /** One AI call: a proposed weight of one piece per ingredient (BR-REC-19a). Throws AiError. */
  estimatePieces: (ingredients: RecipeIngredient[]) => Promise<PieceEstimate[]>;
}

/** The ingredient library (recepten/ingredienten.json) and automatic NEVO proposals. */
export function useNutrition(csrfToken: string): NutritionState {
  const resource = useLiveResource<IngredientLibraryData>(LIBRARY_URL, 30 * 60 * 1000, `${LIBRARY_URL}?refresh=1`);
  const [saved, setSaved] = useState<IngredientLibraryData | null>(null);
  const [proposals, setProposals] = useState<Map<string, LibraryEntry>>(new Map());
  const [nevo, setNevo] = useState<NevoStatus | null>(null);
  const asked = useRef<Set<string>>(new Set());
  const base = saved && (!resource.data || saved.updatedAt >= resource.data.updatedAt) ? saved : resource.data;
  const library = useMemo(() => new Map((base?.ingredienten ?? []).map((entry) => [entry.key, entry])), [base]);

  const link = useCallback(async (entries: LibraryEntry[]) => {
    if (!entries.length) return;
    const response = await fetch(`${LIBRARY_URL}/set`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries, csrfToken }),
    });
    const payload = (await response.json().catch(() => null)) as (IngredientLibraryData & { error?: string }) | null;
    if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
    if (!response.ok || !Array.isArray(payload?.ingredienten)) throw new Error(payload?.error ?? "Koppelen is mislukt.");
    setSaved(payload);
  }, [csrfToken]);

  const [wanted, setWanted] = useState<string[]>([]);
  const propose = useCallback((names: string[]) => {
    const fresh = names.filter((name) => name && !asked.current.has(name));
    if (fresh.length) setWanted((current) => [...new Set([...current, ...fresh])]);
  }, []);

  useEffect(() => {
    if (!wanted.length) return undefined;
    // Wait until typing stops, then ask once for all new names.
    const timer = window.setTimeout(() => {
      const names = wanted.filter((name) => !asked.current.has(name)).slice(0, 60);
      setWanted([]);
      if (!names.length) return;
      names.forEach((name) => asked.current.add(name));
      const query = names.map((name) => `naam=${encodeURIComponent(name)}`).join("&");
      getJson<FoodSuggestions>(`/api/voeding/voorstel?${query}`)
        .then((result) => {
          setNevo(result.nevo);
          setProposals((current) => {
            const next = new Map(current);
            for (const [name, suggestion] of Object.entries(result.voorstellen)) {
              const food = suggestion.zeker ? suggestion.kandidaten[0] : null;
              if (!food) continue;
              next.set(name, {
                key: name, naam: name,
                bron: { type: "nevo", code: food.code, naam: food.naam, versie: result.nevo.versie },
                groep: food.groep ?? null,
                per100g: food.per100g, stukgewicht: null, dichtheid: null, gewijzigd: null,
              });
            }
            return next;
          });
        })
        .catch(() => {
          // Proposals are a convenience: without them you link by hand.
          names.forEach((name) => asked.current.delete(name));
        });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [wanted]);

  const estimatePieces = useCallback(async (ingredients: RecipeIngredient[]) => {
    const list = ingredients.slice(0, 20).map((ingredient) => ({ id: ingredient.id, naam: ingredient.naam.waarde, regel: ingredient.tekstOrigineel || ingredient.naam.waarde }));
    return (await aiPieceWeights(list, csrfToken)).gewichten;
  }, [csrfToken]);

  return {
    library,
    proposals,
    nevo,
    loading: resource.loading && !base,
    error: resource.error && !base ? "De ingrediëntenbibliotheek kon niet geladen worden." : null,
    link,
    propose,
    estimatePieces,
  };
}
