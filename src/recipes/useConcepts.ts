import { useCallback, useMemo, useState } from "react";
import { useLiveResource } from "../hooks/useLiveResource";
import type { RecipeConceptsData, RecipeImportDraft } from "../types";
import { RECIPES_URL } from "./recipes";

export const CONCEPTS_URL = `${RECIPES_URL}/concepten`;

async function postJson<T>(url: string, body: object, csrfToken: string): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, csrfToken }),
  });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
  if (!response.ok || !payload) throw new Error(payload?.error ?? "Er ging iets mis. Probeer opnieuw.");
  return payload;
}

/** POST /api/recepten/import: reads a pasted link into a draft. */
export const importLink = (url: string, csrfToken: string) => postJson<RecipeImportDraft>(`${RECIPES_URL}/import`, { url }, csrfToken);

/** POST /api/recepten/import/bulk: up to 10 links, read one after the other (phase 6). */
export const importLinks = (links: string[], csrfToken: string) =>
  postJson<{ resultaten: { url: string; draft: RecipeImportDraft | null; fout: string | null }[] }>(`${RECIPES_URL}/import/bulk`, { links }, csrfToken);

/** POST /api/recepten/import/foto: the photo of the source as a Blob, ready to compress. */
export async function fetchSourcePhoto(url: string, csrfToken: string): Promise<Blob> {
  const { data, type } = await postJson<{ data: string; type: string }>(`${RECIPES_URL}/import/foto`, { url }, csrfToken);
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type });
}

/**
 * The review queue "Te beoordelen" (recepten/concepten.json). Changes are sent at once and
 * report their error to the caller; a concept that is approved or rejected is hidden right away.
 */
export function useConcepts(csrfToken: string) {
  const resource = useLiveResource<RecipeConceptsData>(CONCEPTS_URL, 10 * 60 * 1000, `${CONCEPTS_URL}?refresh=1`);
  const [saved, setSaved] = useState<RecipeConceptsData | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const base = saved && (!resource.data || saved.updatedAt >= resource.data.updatedAt) ? saved : resource.data;
  const concepts = useMemo(() => base?.concepten.filter((concept) => !hidden.has(concept.id)) ?? null, [base, hidden]);

  const hide = useCallback((id: string) => setHidden((current) => new Set(current).add(id)), []);

  const saveForLater = useCallback(async (body: object) => {
    setSaved(await postJson<RecipeConceptsData>(`${CONCEPTS_URL}/add`, body, csrfToken));
  }, [csrfToken]);

  /** Bulk import: up to 10 concepts in one commit; sources that already wait are skipped. */
  const saveMany = useCallback(async (concepten: object[]) => {
    const result = await postJson<RecipeConceptsData>(`${CONCEPTS_URL}/bulk`, { concepten }, csrfToken);
    setSaved(result);
    return result;
  }, [csrfToken]);

  const reject = useCallback(async (id: string) => {
    hide(id);
    try {
      setSaved(await postJson<RecipeConceptsData>(`${CONCEPTS_URL}/delete`, { id }, csrfToken));
    } catch (error) {
      setHidden((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      throw error;
    }
  }, [csrfToken, hide]);

  return { resource, concepts, saveForLater, saveMany, reject, hide, refresh: resource.refresh };
}
