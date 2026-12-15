// Instellingen for Recepten (UX report §5): what used to be hidden in three places, on one
// screen. The pantry (BR-REC-76), the rules for "Gezonder maken" (BR-REC-80) and the AI use and
// monthly limit (BR-REC-33; only the owner changes the limit).

import { useMemo } from "react";
import type { Recipe } from "../types";
import { RulesBlock } from "./HealthierSheet";
import { AiSettings } from "./RecipeImport";
import { DEFAULT_PANTRY, ingredientSuggestions } from "./pantry";
import { useAiStatus } from "./useAi";
import type { SettingsState } from "./useShopping";
import { SyncStatus } from "./SyncStatus";
import { IngredientPicker } from "./WhatCanIMake";

export function RecipeSettings({ recipes, libraryKeys, pantry, settings, csrfToken, canSetLimit }: {
  recipes: Recipe[];
  libraryKeys: Iterable<string>;
  pantry: string[];
  settings: SettingsState;
  csrfToken: string;
  canSetLimit: boolean;
}) {
  const ai = useAiStatus();
  const suggestions = useMemo(() => ingredientSuggestions(recipes, libraryKeys), [recipes, libraryKeys]);
  const setPantry = (lijst: string[]) => settings.change([{ type: "setPantry", lijst }]);
  const isDefault = pantry.length === DEFAULT_PANTRY.length && DEFAULT_PANTRY.every((key) => pantry.includes(key));

  return (
    <div className="recipe-settings">
      <SyncStatus state={settings} />
      <section className="recipe-settings-block" aria-labelledby="instellingen-voorraad">
        <h3 id="instellingen-voorraad">Basisvoorraad</h3>
        <p className="recipe-help">
          Wat je altijd in huis hebt. Het komt niet vanzelf op de boodschappenlijst, en telt bij "Wat kan ik maken?" niet als "heb je" en niet als "ontbreekt".
        </p>
        <IngredientPicker label="Basisvoorraad" values={pantry} suggestions={suggestions} onChange={setPantry} placeholder="bv. mosterd" />
        {!isDefault && <button type="button" className="button-ghost" onClick={() => setPantry(DEFAULT_PANTRY)}>Standaard terugzetten</button>}
      </section>

      <section className="recipe-settings-block" aria-labelledby="instellingen-gezonder">
        <h3 id="instellingen-gezonder">Gezonder maken</h3>
        <RulesBlock settings={settings} />
      </section>

      <section className="recipe-settings-block" aria-labelledby="instellingen-ai">
        <h3 id="instellingen-ai">AI</h3>
        {ai.data ? (
          <AiSettings status={ai.data} csrfToken={csrfToken} canSetLimit={canSetLimit} onChanged={() => void ai.refresh()} />
        ) : (
          <p className="recipe-help" role="status">{ai.error ? "De AI-status kon niet geladen worden." : "AI-status laden…"}</p>
        )}
      </section>
    </div>
  );
}
