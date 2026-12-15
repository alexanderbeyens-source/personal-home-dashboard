// Synonyms shared by "Wat kan ik maken?", the shopping list and the macros (no imports, so
// nutrition.ts and pantry.ts can both use it without a cycle).

/** The same ingredient under another name. */
export const SYNONYMS: Record<string, string> = {
  kippenborst: "kipfilet", kipborst: "kipfilet", kippenfilet: "kipfilet", "chicken breast": "kipfilet",
  knoflook: "look", knoflookteen: "look", lookteen: "look", "teentje look": "look",
  lenteui: "bosui", "lente ui": "bosui", "lente-ui": "bosui", sjalotje: "sjalot",
  krieltje: "kriel", krieltjes: "kriel", "gehakt half om half": "gehakt", "half om half gehakt": "gehakt",
  "geraspte kaas": "kaas", "gemalen kaas": "kaas", kookroom: "room", slagroom: "room", "verse room": "room",
  koriandergroen: "koriander", "verse koriander": "koriander", "platte peterselie": "peterselie",
  "olijfolie extra vierge": "olijfolie", "extra vierge olijfolie": "olijfolie", zonnebloemolie: "olie", arachideolie: "olie",
  witloof: "witloof", chicon: "witloof", courgettes: "courgette", aubergines: "aubergine",
  "gepelde tomaten": "tomaten uit blik", tomatenblokjes: "tomaten uit blik", "tomaten in blik": "tomaten uit blik",
  "rode peper": "chilipeper", "groene peper": "chilipeper", "rode chilipeper": "chilipeper",
  cherrytomaat: "kerstomaat", cherrytomaatjes: "kerstomaat", kerstomaatjes: "kerstomaat",
  // Flemish names are resolved by preferredKey (BELGIAN_NL in translate.ts): ajuin → ui, patat → aardappel.
};

/** Words before a name that only say "a bit of" ("stukje gember", "teentje look"). */
export const PORTION_WORDS = new Set(["stukje", "stukjes", "teentje", "teentjes", "snufje", "scheutje", "takje", "takjes", "blaadje", "blaadjes", "handje", "handjevol"]);

/** The synonym of a library key, or null ("kippenborst" → "kipfilet"). */
export function synonymOf(key: string): string | null {
  return SYNONYMS[key] ?? null;
}
