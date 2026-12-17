import { describe, expect, it } from "vitest";
import {
  convertTemperatures,
  cupsToGrams,
  fahrenheitToCelsius,
  ingredientsToText,
  parseIngredientLine,
  parseIngredients,
  parseNumber,
  parseSteps,
  roundMetric,
  stepsToText,
} from "./units";
import type { RecipeIngredient } from "../types";

let counter = 0;
const id = () => `id${++counter}`;
const ingredient = (line: string, herkomst: "handmatig" | "bron" = "handmatig") => {
  const parsed = parseIngredientLine(line, "x", herkomst);
  if (!parsed || parsed.kind !== "ingredient") throw new Error(`Geen ingrediënt: ${line}`);
  return parsed.ingredient;
};

describe("parseNumber", () => {
  it("leest '1 ½ el' met spatie als anderhalve eetlepel", () => {
    expect(ingredient("1 ½ el (plantaardige) bakboter + wat extra")).toMatchObject({ hoeveelheid: { waarde: 1.5 }, eenheid: { waarde: "el" } });
    expect(ingredient("1 ½ el (plantaardige) bakboter + wat extra").naam.waarde).not.toMatch(/^½|^el\b/);
    expect(ingredient("16 scampi's").hoeveelheid?.waarde).toBe(16);
  });

  it("leest gehele getallen, kommagetallen, breuken en unicode-breuken", () => {
    expect(parseNumber("2")).toBe(2);
    expect(parseNumber("2,5")).toBe(2.5);
    expect(parseNumber("1.5")).toBe(1.5);
    expect(parseNumber("1/2")).toBe(0.5);
    expect(parseNumber("1 1/2")).toBe(1.5);
    expect(parseNumber("½")).toBe(0.5);
    expect(parseNumber("1¾")).toBe(1.75);
    expect(parseNumber("1 ½")).toBe(1.5);
    expect(parseNumber("1/0")).toBeNull();
  });
});

describe("Scenario: Imperiale eenheden worden metrisch", () => {
  it("1 cup melk → 240 ml melk, gelabeld omgerekend, met het origineel", () => {
    const result = ingredient("1 cup melk");
    expect(result.naam).toEqual({ waarde: "melk", herkomst: "handmatig" });
    expect(result.hoeveelheid).toEqual({ waarde: 240, herkomst: "omgerekend", origineel: "1 cup" });
    expect(result.eenheid).toEqual({ waarde: "ml", herkomst: "omgerekend", origineel: "cup" });
    expect(result.tekstOrigineel).toBe("1 cup melk");
  });

  it("2 tbsp olive oil → 30 ml", () => {
    expect(ingredient("2 tbsp olive oil")).toMatchObject({ hoeveelheid: { waarde: 30, herkomst: "omgerekend" }, eenheid: { waarde: "ml" }, naam: { waarde: "olive oil" } });
  });

  it("rekent tsp, lb, oz, sticks en breuken om", () => {
    expect(ingredient("½ tsp salt").hoeveelheid?.waarde).toBe(2.5);
    expect(ingredient("1 lb ground beef")).toMatchObject({ hoeveelheid: { waarde: 455 }, eenheid: { waarde: "g" } });
    expect(ingredient("8 oz cheddar")).toMatchObject({ hoeveelheid: { waarde: 225 }, eenheid: { waarde: "g" } });
    // A cup of a dry ingredient is weighed, not measured: 1½ cups flour ≈ 190 g (estimated).
    expect(ingredient("1 1/2 cups flour")).toMatchObject({ hoeveelheid: { waarde: 190, herkomst: "geschat", origineel: "1 1/2 cups" }, eenheid: { waarde: "g", herkomst: "omgerekend" } });
    expect(ingredient("2 sticks of butter")).toMatchObject({ hoeveelheid: { waarde: 225 }, eenheid: { waarde: "g" }, naam: { waarde: "butter" } });
  });

  it("leest oz bij een vloeistof als fl oz", () => {
    expect(ingredient("4 oz milk")).toMatchObject({ hoeveelheid: { waarde: 120 }, eenheid: { waarde: "ml" } });
  });

  it("rekent een bereik om", () => {
    expect(ingredient("2-3 cups water")).toMatchObject({ hoeveelheid: { waarde: 480 }, hoeveelheidTot: 720 });
  });
});

describe("Nederlandse en metrische eenheden blijven zoals ze zijn", () => {
  it("200g bloem, 3 el olie, 2-3 teentjes look", () => {
    expect(ingredient("200g bloem")).toMatchObject({ hoeveelheid: { waarde: 200, herkomst: "handmatig" }, eenheid: { waarde: "g", herkomst: "handmatig" }, naam: { waarde: "bloem" } });
    expect(ingredient("3 eetlepels olijfolie")).toMatchObject({ hoeveelheid: { waarde: 3 }, eenheid: { waarde: "el" }, naam: { waarde: "olijfolie" } });
    expect(ingredient("2-3 teentjes look")).toMatchObject({ hoeveelheid: { waarde: 2 }, hoeveelheidTot: 3, eenheid: { waarde: "teentje" }, naam: { waarde: "look" } });
    expect(ingredient("1,5 l bouillon")).toMatchObject({ hoeveelheid: { waarde: 1.5 }, eenheid: { waarde: "l" } });
  });

  it("stuks blijven stuks, en zonder hoeveelheid blijft alleen de naam", () => {
    expect(ingredient("1 ui")).toMatchObject({ hoeveelheid: { waarde: 1 }, eenheid: null, naam: { waarde: "ui" } });
    expect(ingredient("½ citroen")).toMatchObject({ hoeveelheid: { waarde: 0.5 }, naam: { waarde: "citroen" } });
    expect(ingredient("Zout en peper")).toMatchObject({ hoeveelheid: null, eenheid: null, naam: { waarde: "Zout en peper" } });
  });

  it("verwart woorden niet met eenheden", () => {
    expect(ingredient("2 courgettes")).toMatchObject({ eenheid: null, naam: { waarde: "courgettes" } });
    expect(ingredient("1 limoen")).toMatchObject({ eenheid: null, naam: { waarde: "limoen" } });
    expect(ingredient("4 kipfilets")).toMatchObject({ eenheid: null, naam: { waarde: "kipfilets" } });
  });

  it("verwijdert opsommingstekens en herkent optioneel", () => {
    expect(ingredient("- 100 g feta (optioneel)")).toMatchObject({ optioneel: true, naam: { waarde: "feta" }, tekstOrigineel: "100 g feta (optioneel)" });
    expect(ingredient("• 1 rode paprika")).toMatchObject({ naam: { waarde: "rode paprika" } });
  });

  it("geeft geïmporteerde waarden de herkomst bron", () => {
    expect(ingredient("200 g pasta", "bron")).toMatchObject({ naam: { herkomst: "bron" }, hoeveelheid: { herkomst: "bron" } });
  });
});

describe("parseIngredients", () => {
  it("leest groepen en laat lege regels weg", () => {
    const list = parseIngredients("Voor de saus:\n1 ui\n\n2 el olie\nVoor de pasta:\n300 g spaghetti", id);
    expect(list.map((entry) => [entry.groep, entry.naam.waarde])).toEqual([["Voor de saus", "ui"], ["Voor de saus", "olie"], ["Voor de pasta", "spaghetti"]]);
    expect(new Set(list.map((entry) => entry.id)).size).toBe(3);
  });

  it("houdt onveranderde regels (en hun herkomst) bij bewerken, en is omkeerbaar", () => {
    const imported: RecipeIngredient[] = parseIngredients("Saus:\n1 cup melk\n1 ui", id, "bron");
    const text = ingredientsToText(imported);
    expect(text).toBe("Saus:\n1 cup melk\n1 ui");
    const edited = parseIngredients(`${text}\n2 el olie`, id, "handmatig", imported);
    expect(edited[0]).toBe(imported[0]);
    expect(edited[1]).toBe(imported[1]);
    expect(edited[2]).toMatchObject({ naam: { herkomst: "handmatig" }, groep: "Saus" });
  });

  it("Scenario: alleen de hoeveelheid aanpassen houdt de vertaalde naam en de koppeling", () => {
    const [spinach] = parseIngredients("200 g spinach", id, "bron");
    const translated: RecipeIngredient = { ...spinach, naam: { waarde: "spinazie", herkomst: "vertaald", origineel: "spinach" }, ingredientKey: "spinazie" };
    const [edited] = parseIngredients("300 g spinach", id, "handmatig", [translated]);
    expect(edited.naam).toEqual(translated.naam);
    expect(edited.ingredientKey).toBe("spinazie");
    expect(edited.hoeveelheid).toMatchObject({ waarde: 300, herkomst: "handmatig" });
    // Another ingredient gets its own name.
    const [other] = parseIngredients("300 g kale", id, "handmatig", [translated]);
    expect(other.naam.waarde).toBe("kale");
  });

  it("cups van droge ingrediënten worden gram (geschat); vloeistoffen blijven ml", () => {
    expect(cupsToGrams(1, "grated parmesan")).toBe(100);
    expect(cupsToGrams(1, "milk")).toBeNull();
    expect(parseIngredients("1 cup grated parmesan", id, "bron")[0]).toMatchObject({ hoeveelheid: { waarde: 100, herkomst: "geschat" }, eenheid: { waarde: "g", herkomst: "omgerekend", origineel: "cup" } });
  });
});

describe("temperaturen en stappen", () => {
  it("350 °F → 175 °C, afgerond op 5 graden", () => {
    expect(fahrenheitToCelsius(350)).toBe(175);
    expect(fahrenheitToCelsius(425)).toBe(220);
    expect(convertTemperatures("Bake at 350°F for 25 min")).toEqual({ tekst: "Bake at 175 °C for 25 min", omgerekend: true });
    expect(convertTemperatures("Verwarm de oven op 400 degrees F.").tekst).toBe("Verwarm de oven op 205 °C.");
    expect(convertTemperatures("Oven op 180 °C")).toEqual({ tekst: "Oven op 180 °C", omgerekend: false });
  });

  it("één stap per regel, nummering weg, °F gelabeld als omgerekend", () => {
    const steps = parseSteps("1. Snij de ui.\nStap 2: Bak op 350°F.\n\n3) Serveer.");
    expect(steps.map((step) => step.tekst.waarde)).toEqual(["Snij de ui.", "Bak op 175 °C.", "Serveer."]);
    expect(steps[1].tekst).toEqual({ waarde: "Bak op 175 °C.", herkomst: "omgerekend", origineel: "Bak op 350°F." });
    expect(parseSteps(stepsToText(steps), "handmatig", steps)[1]).toBe(steps[1]);
  });

  it("rondt omgerekende hoeveelheden af op wat je kunt afmeten", () => {
    expect(roundMetric(1.25)).toBe(1.5);
    expect(roundMetric(29.57)).toBe(30);
    expect(roundMetric(453.6)).toBe(455);
    expect(roundMetric(1419)).toBe(1420);
  });
});
