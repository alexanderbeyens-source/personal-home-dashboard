import { describe, expect, it } from "vitest";
import type { LibraryEntry } from "../types";
import { computeMacros, kcalBreakdown, suspiciousLink, entryFromFood, entryFromManual, incompleteNotes, ingredientKey, manualSummary, missingMacros, keyCandidates, libraryResolver, preferredKey, recipeMacros, weightOf, withLinks } from "./nutrition";
import { parseIngredients } from "./units";

// Test values per 100 g (not NEVO data).
const entry = (key: string, kcal: number, eiwit: number, koolhydraten: number, vet: number, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  key, naam: key, bron: { type: "nevo", code: "1", naam: `${key} rauw`, versie: "2099" }, per100g: { kcal, eiwit, koolhydraten, vet }, stukgewicht: null, dichtheid: null, gewijzigd: null, ...extra,
});
const LIBRARY = new Map([
  ["pasta", entry("pasta", 350, 12, 70, 2)],
  ["ui", entry("ui", 24, 1, 5, 0)],
  ["olijfolie", entry("olijfolie", 900, 0, 0, 100)],
  ["melk", entry("melk", 46, 3.5, 4.7, 1.5)],
  ["kipfilet", entry("kipfilet", 107, 23, 0, 1.6)],
]);
let n = 0;
const ingredients = (text: string) => parseIngredients(text, () => `i${++n}`, "bron");

describe("ingredient keys", () => {
  it("haalt bereidingswoorden en hoeveelheden weg en probeert enkelvoud en Engels", () => {
    expect(ingredientKey("Fijngehakte rode uien (groot)")).toBe("rode uien");
    expect(keyCandidates("uien")).toContain("ui");
    expect(keyCandidates("tomaten")).toContain("tomaat");
    // Synonyms count for the macros too: kippenborst uses kipfilet.
    expect(keyCandidates("kippenborst")).toContain("kipfilet");
    expect(keyCandidates("eieren")).toContain("ei");
    expect(keyCandidates("olive oil")).toContain("olijfolie");
  });

  it("Vlaamse woorden krijgen de Nederlandse sleutel, de eigen naam blijft een kandidaat", () => {
    expect(preferredKey("ajuinen")).toBe("ui");
    expect(preferredKey("rode ajuin")).toBe("rode ui");
    expect(preferredKey("patatten")).toBe("aardappel");
    expect(preferredKey("hesp")).toBe("ham");
    // An existing link under "ajuinen" keeps working.
    expect(keyCandidates("ajuinen")).toEqual(expect.arrayContaining(["ajuinen", "ui"]));
    expect(preferredKey("patatjes")).not.toBe("aardappel");
  });

  it("een ajuin weegt als een ui", () => {
    const [ingredient] = parseIngredients("2 ajuinen", () => "x", "bron");
    expect(weightOf(ingredient, preferredKey(ingredient.naam.waarde), null)?.grams).toBe(300);
  });
});

describe("weights", () => {
  const [grams, oil, onion, clove, salt, chicken] = ingredients("200 g pasta\n2 tbsp olive oil\n1 ui\n2 teentjes look\nzout\n1 kipfilet");

  it("neemt gewichten over, rekent volumes om met de dichtheid en schat stuks", () => {
    expect(weightOf(grams, "pasta", null)).toMatchObject({ grams: 200, herkomst: "bron" });
    expect(weightOf(oil, "olijfolie", null)).toMatchObject({ grams: 27.6, herkomst: "omgerekend" });
    expect(weightOf(onion, "ui", null)).toMatchObject({ grams: 150, herkomst: "geschat", betrouwbaarheid: "midden" });
    expect(weightOf(clove, "look", null)).toMatchObject({ grams: 10, herkomst: "geschat" });
    expect(weightOf(salt, "zout", null)).toBeNull();
    // Your own weight per piece wins and is more reliable.
    expect(weightOf(chicken, "kipfilet", entry("kipfilet", 1, 1, 1, 1, { stukgewicht: 180 }))).toMatchObject({ grams: 180, betrouwbaarheid: "hoog" });
  });
});

describe("computeMacros", () => {
  it("Scenario: gekoppelde ingrediënten geven macro's per portie en per 100 g", () => {
    const list = ingredients("200 g pasta\n100 ml melk");
    const result = computeMacros(list, libraryResolver(LIBRARY));
    expect(result.dekking).toBe(1);
    expect(result.totaal!.kcal).toBeCloseTo(700 + 47.38, 1);
    // Every weight is exact: the totals are converted, not estimated.
    expect(result.herkomst).toBe("omgerekend");
    const macros = recipeMacros(result, 2);
    expect(macros.perPortie!.kcal).toEqual({ waarde: 374, herkomst: "omgerekend" });
    expect(macros.per100g!.eiwit!.waarde).toBeCloseTo(((24 + 3.605) / 303) * 100, 0);
  });

  it("Scenario: '1 ui' krijgt een geschat gewicht en dan is het totaal ook geschat", () => {
    const result = computeMacros(ingredients("200 g pasta\n1 ui"), libraryResolver(LIBRARY));
    expect(result.herkomst).toBe("geschat");
    expect(result.betrouwbaarheid).toBe("midden");
    expect(recipeMacros(result, 1).perPortie!.kcal).toMatchObject({ herkomst: "geschat", betrouwbaarheid: "midden" });
  });

  it("Scenario: niet-gekoppelde ingrediënten verlagen de dekking in plaats van stil te ontbreken", () => {
    const result = computeMacros(ingredients("200 g pasta\n100 g saffraanrijst\nzout\npeper"), libraryResolver(LIBRARY));
    expect(result.dekking).toBe(0.67);
    expect(result.betrouwbaarheid).toBe("laag");
    const states = [...result.status.values()].map((status) => status.state);
    expect(states).toEqual(["gekoppeld", "niet-gekoppeld", "zonder-hoeveelheid", "zonder-hoeveelheid"]);
    // An unlinked English ingredient still gets its weight through the Dutch name.
    const oil = computeMacros(ingredients("2 tbsp olive oil"), libraryResolver(new Map()));
    expect([...oil.status.values()][0]).toMatchObject({ state: "niet-gekoppeld", key: "olijfolie", weight: { grams: 27.6 } });
  });

  it("toont niets als niets gekoppeld is, en geen nul", () => {
    const result = computeMacros(ingredients("100 g saffraan"), libraryResolver(LIBRARY));
    expect(result.totaal).toBeNull();
    expect(recipeMacros(result, 4)).toEqual({ perPortie: null, per100g: null, dekking: 0 });
  });

  it("Scenario: een eenmaal gekoppeld ingrediënt koppelt zich in een volgend recept vanzelf", () => {
    const library = new Map(LIBRARY).set("kippenborst", entry("kippenborst", 107, 23, 0, 1.6, { stukgewicht: 150 }));
    const result = computeMacros(ingredients("2 kippenborsten"), libraryResolver(library));
    expect([...result.status.values()][0]).toMatchObject({ state: "gekoppeld", key: "kippenborst", automatisch: false, weight: { grams: 300 } });
  });

  it("gebruikt zekere NEVO-voorstellen automatisch, gelabeld als automatisch", () => {
    const proposals = new Map([["tomaat", entry("tomaat", 19, 1, 3, 0)]]);
    const result = computeMacros(ingredients("2 tomaten"), libraryResolver(LIBRARY, proposals));
    expect([...result.status.values()][0]).toMatchObject({ state: "gekoppeld", key: "tomaat", automatisch: true });
  });

  it("bewaart de koppeling en het gewicht bij elk ingrediënt", () => {
    const list = ingredients("1 ui\nzout");
    const linked = withLinks(list, computeMacros(list, libraryResolver(LIBRARY)));
    expect(linked[0]).toMatchObject({ ingredientKey: "ui", gramEquivalent: { waarde: 150, herkomst: "geschat", betrouwbaarheid: "midden" } });
    expect(linked[1].gramEquivalent).toBeNull();
  });

  it("schat het stukgewicht via het hoofdwoord: 'rode paprika' weegt als een paprika", () => {
    const [ingredient] = ingredients("2 rode paprika's");
    expect(weightOf(ingredient, "rode paprika", null)).toMatchObject({ grams: 320, herkomst: "geschat", betrouwbaarheid: "midden" });
  });

  it("koppelt een Engelse naam onder de Nederlandse sleutel", () => {
    expect(preferredKey("2 chicken breasts")).toBe("kipfilet");
    expect(preferredKey("uien")).toBe("ui");
    expect(ingredientKey("rode paprika's")).toBe("rode paprika");
  });

  it("maakt een bibliotheekregel van een gekozen voedingsmiddel", () => {
    const food = { bron: "off" as const, code: "123456", naam: "Pesto", merk: "Merk", groep: null, synoniemen: [], per100g: { kcal: 450, eiwit: 5, koolhydraten: 6, vet: 45 } };
    expect(entryFromFood("pesto", food, "2099")).toMatchObject({ key: "pesto", bron: { type: "off", naam: "Pesto (Merk)", versie: null } });
  });
});

describe("eigen waarden (BR-REC-56..62)", () => {
  const wrap = entryFromManual("wrap", { basis: "portie", portieGram: 60, portieNaam: "1 wrap", waarden: { kcal: 180, eiwit: 5, koolhydraten: null, vet: null } }, 60);

  it("rekent een portie om naar per 100 g en beschrijft wat je typte", () => {
    expect(wrap.per100g).toEqual({ kcal: 300, eiwit: 8.333, koolhydraten: null, vet: null });
    expect(wrap.bron.type).toBe("handmatig");
    expect(manualSummary(wrap)).toBe("180 kcal per 1 wrap (60 g)");
    const pesto = entryFromManual("pesto", { basis: "100g", portieGram: null, portieNaam: null, waarden: { kcal: 450, eiwit: null, koolhydraten: null, vet: null } }, null);
    expect(manualSummary(pesto)).toBe("450 kcal/100 g");
  });

  it("Scenario: 2 wraps tellen 120 g en 360 kcal; koolhydraten en vet zijn onvolledig", () => {
    const library = new Map([["wrap", wrap]]);
    const list = ingredients("2 wraps");
    const result = computeMacros(list, libraryResolver(library));
    expect(result.gram).toBe(120);
    expect(result.totaal?.kcal).toBe(360);
    expect(result.ontbrekend).toEqual({ kcal: [], eiwit: [], koolhydraten: ["wrap"], vet: ["wrap"] });
    expect(result.betrouwbaarheid).toBe("laag");
    // No ingredient has carbs or fat: unknown, not 0.
    expect(result.zonderWaarde).toEqual(["koolhydraten", "vet"]);
    const macros = recipeMacros(result, 2);
    expect(macros.perPortie?.koolhydraten).toBeNull();
    expect(macros.perPortie?.kcal?.waarde).toBe(180);
    const stored = withLinks(list, result);
    expect(missingMacros(stored, library).vet).toEqual(["wrap"]);
    expect(missingMacros(stored, library).kcal).toEqual([]);
    expect(incompleteNotes(result.ontbrekend)).toEqual(["Koolhydraten onvolledig · zonder wrap.", "Vet onvolledig · zonder wrap."]);
  });

  it("Scenario: 50 g pesto telt 225 kcal", () => {
    const pesto = entryFromManual("pesto", { basis: "100g", portieGram: null, portieNaam: null, waarden: { kcal: 450, eiwit: 5, koolhydraten: 6, vet: 45 } }, null);
    const result = computeMacros(ingredients("50 g pesto"), libraryResolver(new Map([["pesto", pesto]])));
    expect(result.totaal?.kcal).toBe(225);
    expect(result.ontbrekend.eiwit).toEqual([]);
  });

  it("Scenario: eigen waarden vervangen de NEVO-koppeling onder dezelfde sleutel", () => {
    const own = entryFromManual("ui", { basis: "100g", portieGram: null, portieNaam: null, waarden: { kcal: 40, eiwit: 1, koolhydraten: 8, vet: 0 } }, null);
    const library = new Map(LIBRARY).set("ui", own);
    expect(computeMacros(ingredients("100 g ui"), libraryResolver(library)).totaal?.kcal).toBe(40);
  });
});

describe("stukgewicht van AI en minder dubbele sleutels (BR-REC-19a)", () => {
  it("laat opvulwoorden weg uit nieuwe sleutels, maar vindt een oude sleutel nog", () => {
    expect(ingredientKey("scampi ontdarmd en")).toBe("scampi");
    expect(ingredientKey("een klont boter")).toBe("boter");
    expect(ingredientKey("sneetjes comté")).toBe("comte");
    expect(ingredientKey("extra")).toBe("extra");
    expect(keyCandidates("sneetjes comté")).toContain("sneetjes comte");
    const old = new Map([["sneetjes comte", entry("sneetjes comte", 400, 27, 0, 33)]]);
    expect(libraryResolver(old)(ingredients("2 sneetjes comté")[0])).toMatchObject({ key: "sneetjes comte", automatisch: false });
  });

  it("Scenario: 16 gepelde scampi's wegen 240 g met een AI-stukgewicht, geschat · midden", () => {
    const library = new Map([["scampi", entry("scampi", 90, 19, 0, 1, { stukgewicht: 15, stukgewichtBron: "ai" })]]);
    const [scampi] = ingredients("16 gepelde scampi's");
    const result = computeMacros([scampi], libraryResolver(library));
    expect(result.status.get(scampi.id)).toMatchObject({ state: "gekoppeld", weight: { grams: 240, herkomst: "geschat", betrouwbaarheid: "midden", uitleg: "± 15 g per stuk (AI-schatting)" } });
  });

  it("een eigen stukgewicht blijft geschat · hoog", () => {
    const [ui] = ingredients("2 uien");
    expect(weightOf(ui, "ui", entry("ui", 24, 1, 5, 0, { stukgewicht: 140 }))).toMatchObject({ grams: 280, betrouwbaarheid: "hoog" });
  });

  it("'scampi ontdarmd en' gebruikt de koppeling van scampi met haar gewicht", () => {
    const library = new Map([["scampi", entry("scampi", 90, 19, 0, 1, { stukgewicht: 15 })]]);
    const [line] = ingredients("10 scampi ontdarmd en");
    expect(computeMacros([line], libraryResolver(library)).status.get(line.id)).toMatchObject({ state: "gekoppeld", key: "scampi", weight: { grams: 150 } });
  });

  it("valt terug op het hoofdwoord in de bibliotheek, gelabeld als automatisch", () => {
    const [line] = ingredients("1 witte ui");
    expect(libraryResolver(LIBRARY)(line)).toMatchObject({ key: "ui", automatisch: true });
  });
});

describe("opbouw per ingrediënt en controle (BR-REC-61a)", () => {
  // Test values per 100 g (not NEVO or Open Food Facts data).
  const library = new Map([
    ["orzo", entry("orzo", 344, 13, 65, 2)],
    ["feta", entry("feta", 274, 17, 1, 23)],
    ["dille", entry("dille", 320, 3.5, 7, 1)],
    ["broccoli", entry("broccoli", 27, 3, 1, 1, { stukgewicht: 500 })],
  ]);

  it("Scenario: een recept voor 2 porties toont per portie de helft van de som van de ingrediënten", () => {
    const list = ingredients("160 g orzo\n100 g feta\n1 broccoli");
    const result = computeMacros(list, libraryResolver(library));
    const parts = kcalBreakdown(list, result);
    expect(parts.map((part) => part.ingredient.naam.waarde)).toEqual(["orzo", "feta", "broccoli"]);
    const sum = parts.reduce((total, part) => total + part.kcal, 0);
    expect(sum).toBeCloseTo(result.totaal!.kcal, 5);
    expect(sum).toBeCloseTo(550.4 + 274 + 135, 5);
    expect(recipeMacros(result, 2).perPortie!.kcal!.waarde).toBe(Math.round(sum / 2));
  });

  it("waarschuwt bij vers kruid gekoppeld aan iets met meer dan 100 kcal per 100 g", () => {
    const [fresh] = ingredients("1 handvol verse dille");
    expect(computeMacros([fresh], libraryResolver(library)).status.get(fresh.id)).toMatchObject({ state: "gekoppeld", controleer: expect.stringContaining("lijkt gedroogd") });
    expect(suspiciousLink("½ tl gedroogde dille", "dille", library.get("dille")!)).toBeNull();
    expect(suspiciousLink("dille", "dille", entry("dille", 43, 3.5, 7, 1))).toBeNull();
    expect(suspiciousLink("feta", "feta", library.get("feta")!)).toBeNull();
  });

  it("weegt '1 ½ el bakboter' met de dichtheid van boter", () => {
    const [line] = ingredients("1 ½ el (plantaardige) bakboter + wat extra");
    expect(weightOf(line, "bakboter", null)).toMatchObject({ grams: 20.5, herkomst: "omgerekend" });
  });
});
