import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveResource } from "../hooks/useLiveResource";
import type { RecipesData } from "../types";
import {
  OPERATION_PATHS,
  RECIPES_URL,
  applyLocally,
  loadPending,
  newId,
  operationBody,
  operationId,
  savePending,
  type PendingRecipeChange,
  type RecipeOperation,
} from "./recipes";

class SaveError extends Error {
  constructor(message: string, readonly code: string | null, readonly status: number) {
    super(message);
  }
}

async function post(url: string, body: object, csrfToken: string): Promise<RecipesData> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, csrfToken }),
  });
  const payload = (await response.json().catch(() => null)) as (RecipesData & { error?: string; code?: string }) | null;
  if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
  if (!response.ok || !Array.isArray(payload?.recipes)) throw new SaveError(payload?.error ?? "Opslaan mislukt.", payload?.code ?? null, response.status);
  return payload as RecipesData;
}

export type PhotoStatus = { state: "bezig" } | { state: "fout"; error: string };

interface QueuedPhoto {
  data: string | null;
  /** Preview while the photo is not on the server yet (a data: URL; null removes the photo). */
  preview: string | null;
  herkomst: "bron" | "eigen";
}

/**
 * The recipes with optimistic, persistent changes. A change is shown at once; when saving
 * fails it stays visible as "niet opgeslagen" with a retry button, also after a reload, so no
 * input is lost (BR-REC-06). A photo is sent after its recipe is saved; it is kept in memory
 * only (a reload asks to choose it again).
 */
export function useRecipes(csrfToken: string) {
  const resource = useLiveResource<RecipesData>(RECIPES_URL, 10 * 60 * 1000, `${RECIPES_URL}?refresh=1`);
  const [saved, setSaved] = useState<RecipesData | null>(null);
  const [pending, setPending] = useState<PendingRecipeChange[]>(loadPending);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [photos, setPhotos] = useState<Map<string, QueuedPhoto>>(new Map());
  const [photoStatus, setPhotoStatus] = useState<Map<string, PhotoStatus>>(new Map());
  const pendingRef = useRef(pending);
  const photosRef = useRef(photos);
  const serverIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    pendingRef.current = pending;
    savePending(pending);
  }, [pending]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => {
    setSaved(null);
  }, [resource.data]);

  const base = saved ?? resource.data;
  useEffect(() => {
    serverIds.current = new Set(base?.recipes.map((recipe) => recipe.id) ?? []);
  }, [base]);

  const recipes = useMemo(() => (base ? pending.reduce((list, change) => applyLocally(list, change.operation), base.recipes) : null), [base, pending]);

  const setStatus = (id: string, status: PhotoStatus | null) => setPhotoStatus((current) => {
    const next = new Map(current);
    if (status) next.set(id, status);
    else next.delete(id);
    return next;
  });

  const uploadPhoto = useCallback(async (id: string) => {
    const photo = photosRef.current.get(id);
    if (!photo) return;
    setStatus(id, { state: "bezig" });
    try {
      const data = await post(`${RECIPES_URL}/foto`, { id, data: photo.data, herkomst: photo.herkomst }, csrfToken);
      setSaved(data);
      setPhotos((current) => {
        const next = new Map(current);
        if (next.get(id) === photo) next.delete(id);
        return next;
      });
      setStatus(id, null);
    } catch (caught) {
      setStatus(id, { state: "fout", error: caught instanceof Error ? caught.message : "De foto kon niet bewaard worden." });
    }
  }, [csrfToken]);

  async function send(change: PendingRecipeChange) {
    setBusy((current) => new Set(current).add(change.key));
    setPending((current) => current.map((entry) => (entry.key === change.key ? { ...entry, error: null } : entry)));
    const done = () => setBusy((current) => {
      const next = new Set(current);
      next.delete(change.key);
      return next;
    });
    try {
      const data = await post(OPERATION_PATHS[change.operation.type], operationBody(change.operation), csrfToken);
      setSaved(data);
      setPending((current) => current.filter((entry) => entry.key !== change.key));
      done();
      // A photo chosen together with a new recipe goes out once the recipe exists.
      const id = operationId(change.operation);
      if (change.operation.type !== "delete" && photosRef.current.has(id)) void uploadPhoto(id);
      if (change.operation.type === "delete") {
        setPhotos((current) => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
      }
    } catch (caught) {
      done();
      const error = caught instanceof SaveError ? caught : new SaveError("Opslaan mislukt.", null, 0);
      // BR-REC-04: the server knows a recipe with the same title or link.
      if (error.code === "duplicate" && change.operation.type === "add") {
        if (window.confirm(error.message)) {
          const retry: PendingRecipeChange = { ...change, operation: { ...change.operation, confirmDuplicate: true } };
          setPending((current) => current.map((entry) => (entry.key === change.key ? retry : entry)));
          return send(retry);
        }
        setPending((current) => current.filter((entry) => entry.key !== change.key));
      } else if (error.status === 404) {
        // The recipe was deleted elsewhere; the change has nothing left to apply to.
        setPending((current) => current.filter((entry) => entry.key !== change.key));
      } else {
        setPending((current) => current.map((entry) => (entry.key === change.key ? { ...entry, error: error.message } : entry)));
      }
    }
  }

  function mutate(operation: RecipeOperation, label: string) {
    const change: PendingRecipeChange = { key: newId(), operation, label, error: null };
    setPending((current) => [...current, change]);
    void send(change);
  }

  /** Queues a new photo (or null to remove it); it is sent as soon as the recipe is saved. */
  function setPhoto(id: string, data: string | null, preview: string | null, herkomst: "bron" | "eigen" = "eigen") {
    const photo: QueuedPhoto = { data, preview, herkomst };
    photosRef.current = new Map(photosRef.current).set(id, photo);
    setPhotos(photosRef.current);
    const waitingForAdd = pendingRef.current.some((change) => change.operation.type === "add" && change.operation.recipe.id === id);
    if (!waitingForAdd && serverIds.current.has(id)) void uploadPhoto(id);
  }

  function retryAll() {
    for (const change of pendingRef.current) if (!busy.has(change.key)) void send(change);
    for (const [id, status] of photoStatus) if (status.state === "fout") void uploadPhoto(id);
  }

  function discard(key: string) {
    setPending((current) => current.filter((entry) => entry.key !== key));
  }

  const unsavedIds = useMemo(() => new Set(pending.filter((change) => change.error !== null || !busy.has(change.key)).map((change) => operationId(change.operation))), [pending, busy]);

  return {
    resource,
    recipes,
    pending,
    busy,
    unsavedIds,
    photos,
    photoStatus,
    mutate,
    setPhoto,
    retryPhoto: uploadPhoto,
    retryAll,
    discard,
    stale: base?.stale ?? false,
  };
}

export type RecipesState = ReturnType<typeof useRecipes>;
