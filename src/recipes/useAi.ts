import { useLiveResource } from "../hooks/useLiveResource";
import type { AiImportResult, AiStatus, Recipe, RecipesData } from "../types";
import type { Variant, VariantsData } from "./healthier";
import { RECIPES_URL } from "./recipes";

export const AI_URL = `${RECIPES_URL}/ai`;

/** An AI error with its code (ai_limit, ai_quota, ai_not_configured, ai_no_recipe, ai_failed). */
export class AiError extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

async function post<T>(url: string, body: object, csrfToken: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, csrfToken }) });
  } catch {
    throw new AiError("Geen verbinding met Northstar. Je kunt handmatig verder.", "ai_failed");
  }
  const payload = (await response.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (response.status === 401) window.dispatchEvent(new Event("northstar:session-expired"));
  if (!response.ok || !payload) throw new AiError(payload?.error ?? "AI is nu niet beschikbaar. Je kunt handmatig verder.", payload?.code ?? null);
  return payload;
}

/** POST /api/recepten/ai/import: one AI call (counted against the monthly limit). */
export const aiImport = (body: { tekst: string; afbeeldingen: { type: string; data: string }[] }, csrfToken: string) => post<AiImportResult>(`${AI_URL}/import`, body, csrfToken);

export interface HealthierResult {
  variant: Variant;
  gebruik: AiImportResult["gebruik"];
  /** false: the stored proposal, no AI call made. */
  nieuw: boolean;
  lijst?: VariantsData | null;
}

/** POST /api/recepten/ai/gezonder: the stored proposal, or (opnieuw / none yet) one counted AI call. */
export const aiHealthier = (receptId: string, opnieuw: boolean, csrfToken: string) => post<HealthierResult>(`${AI_URL}/gezonder`, { receptId, opnieuw }, csrfToken);

/** One piece weight AI proposed (BR-REC-19a): `id` is the ingredient id that was sent. */
export interface PieceEstimate {
  id: string;
  gram: number;
  toelichting: string | null;
  /** Set in the browser: you changed the AI weight, so it counts as your own. */
  eigen?: boolean;
}

/** POST /api/recepten/ai/stukgewichten: one counted call for up to 20 ingredients. */
export const aiPieceWeights = (ingredienten: { id: string; naam: string; regel: string }[], csrfToken: string) =>
  post<{ gewichten: PieceEstimate[]; gebruik: AiImportResult["gebruik"] }>(`${AI_URL}/stukgewichten`, { ingredienten }, csrfToken);

/** POST /api/recepten/ai/macros: one counted call; the server stores the estimate in the recipe (BR-REC-63). */
export const aiMacros = (receptId: string, csrfToken: string) =>
  post<{ macros: Recipe["macros"]; gebruik: AiImportResult["gebruik"]; lijst: RecipesData | null }>(`${AI_URL}/macros`, { receptId }, csrfToken);

/** POST /api/recepten/ai/limiet */
export const setAiLimit = (limiet: number, csrfToken: string) => post<AiStatus>(`${AI_URL}/limiet`, { limiet }, csrfToken);

/** Whether AI can be used now, and how much is left this month. */
export function useAiStatus() {
  return useLiveResource<AiStatus>(AI_URL, 10 * 60 * 1000, `${AI_URL}?refresh=1`);
}

/** Can a call be made, and if not, why (for the button and its hint). */
export function aiAvailability(status: AiStatus | null): { ok: boolean; reden: string | null } {
  if (!status) return { ok: false, reden: null };
  if (!status.beschikbaar) return { ok: false, reden: "AI is niet ingesteld op de server (GEMINI_API_KEY)." };
  if (status.limiet === 0) return { ok: false, reden: "AI staat uit (maandlimiet 0)." };
  if (status.gebruikt >= status.limiet) return { ok: false, reden: `De AI-limiet van deze maand is bereikt (${status.gebruikt} van ${status.limiet}).` };
  return { ok: true, reden: null };
}
