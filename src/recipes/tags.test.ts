import { describe, expect, it } from "vitest";
import type { LibraryEntry, Macros, Recipe } from "../types";
import { parseIngredients } from "./units";
import { autoTags, categoryOf, classifyIngredient, effectiveTags, tagLabel } from "./tags";
import { canonical, familyOf, matchingSuggestions, whatCanIMake } from "./pantry";

let n = 0;
const recipe = (titel: string, ingredients: string, overrides: Partial<Recipe> = {}): Recipe => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  titel: { waarde: titel, herkomst: "handmatig" },
  bron: { type: "eigen", url: null, auteur: null, geimporteerdOp: null },
  foto: null,
  porties: { waarde: 2, herkomst: "handmatig" },
  tijden: { voorbereiding: null, totaal: null },
  ingredienten: parseIngredients(ingredients, () => `i${++n}`, "handmatig"),
  stappen: [],
  macros: { perPortie: null, per100g: null, dekking: null },
  tags: [],
  verwijderdeAutoTags: [],
  notities: null,
  gegeten: true,
  gemaakt: { laatst: null, aantal: 0 },
  score: null,
  favoriet: false,
  aangemaakt: null,
  gewijzigd: null,
  varianten: [],
  ...overrides,
});
const names = (tags: { naam: string }[]) => tags.map((tag) => tag.naam);
const perPortie = (kcal: number, eiwit: number, koolhydraten: number, vet: number): Macros => ({
  kcal: { waarde: kcal, herkomst: "handmatig" }, eiwit: { waarde: eiwit, herkomst: "handmatig" },
  koolhydraten: { waarde: koolhydraten, herkomst: "handmatig" }, vet: { waarde: vet, herkomst: "handmatig" },
});

describe("ingrediënten herkennen", () => {
  const kind = (text: string, library?: Map<string, LibraryEntry>) => classifyIngredient(parseIngredients(text, () => "x", "bron")[0], library);

  it("herkent vlees, vis, zuivel en plantaardige varianten", () => {
    expect(kind("400 g kippenborst")).toEqual({ kind: "vlees", eiwit: "kip" });
    expect(kind("500 g gehakt")).toEqual({ kind: "vlees", eiwit: "vlees" });
    expect(kind("200 g zalmfilet")).toEqual({ kind: "vis", eiwit: "vis" });
    expect(kind("100 g scampi")).toMatchObject({ kind: "zeevruchten" });
    expect(kind("200 ml kokosmelk").kind).toBe("plant");
    expect(kind("2 el pindakaas").kind).toBe("plant");
    expect(kind("100 g geraspte kaas").kind).toBe("zuivel");
    expect(kind("200 g vegetarisch gehakt")).toEqual({ kind: "plant", eiwit: "tofu" });
    expect(kind("2 rode paprika's").kind).toBe("plant");
    expect(kind("1 el worcestershiresaus").kind).toBe("vis");
    expect(kind("500 ml bouillon").kind).toBe("onbekend");
    expect(kind("500 ml groentebouillon").kind).toBe("plant");
  });

  it("valt terug op de NEVO-groep van een gekoppeld ingrediënt", () => {
    const library = new Map<string, LibraryEntry>([["quorn", { key: "quorn", naam: "quorn", groep: "Sojaproducten en vegetarische producten", bron: { type: "nevo", code: "1", naam: "Quorn", versie: null }, per100g: { kcal: 100, eiwit: 14, koolhydraten: 3, vet: 2 }, stukgewicht: null, dichtheid: null, gewijzigd: null }]]);
    expect(kind("200 g quorn", library).kind).toBe("plant");
    expect(kind("200 g quorn").kind).toBe("onbekend");
  });
});

describe("automatische tags", () => {
  it("Scenario: taco's krijgen de tag Mexicaans", () => {
    const tags = autoTags(recipe("Taco's met kip", "8 tortilla's\n400 g kippendij\n1 avocado\n1 limoen\nkoriander"));
    expect(tags).toEqual(expect.arrayContaining([
      { naam: "mexicaans", categorie: "keuken", herkomst: "auto" },
      { naam: "kip", categorie: "eiwitbron", herkomst: "auto" },
      { naam: "hoofdgerecht", categorie: "maaltijd", herkomst: "auto" },
    ]));
    expect(names(tags)).not.toContain("vegetarisch");
  });

  it("Scenario: een verwijderde auto-tag komt niet terug", () => {
    const tacos = recipe("Taco's", "8 tortilla's\n1 avocado\nkoriander", { verwijderdeAutoTags: ["mexicaans"] });
    expect(names(effectiveTags(tacos))).not.toContain("mexicaans");
    // Your own tag with the same name stays your own.
    expect(effectiveTags({ ...tacos, tags: [{ naam: "mexicaans", categorie: "keuken", herkomst: "handmatig" }] })).toContainEqual({ naam: "mexicaans", categorie: "keuken", herkomst: "handmatig" });
  });

  it("Scenario: 25 g eiwit en 400 kcal per portie is eiwitrijk", () => {
    const tags = names(autoTags(recipe("Bowl", "200 g rijst", { macros: { perPortie: perPortie(400, 25, 40, 12), per100g: null, dekking: 0.9 } })));
    expect(tags).toEqual(expect.arrayContaining(["eiwitrijk", "licht"]));
    expect(tags).not.toContain("koolhydraatarm");
  });

  it("BR-REC-61: geen macro-tag op een onvolledige macro", () => {
    const wrap: LibraryEntry = {
      key: "wrap", naam: "wrap", bron: { type: "handmatig", code: null, naam: null, versie: null }, groep: null,
      per100g: { kcal: 300, eiwit: 8, koolhydraten: null, vet: null }, stukgewicht: 60, dichtheid: null, gewijzigd: null,
    };
    const calculated = (macros: Macros): Macros => Object.fromEntries(Object.entries(macros).map(([key, value]) => [key, value && { ...value, herkomst: "geschat", betrouwbaarheid: "laag" }])) as Macros;
    const wraps = recipe("Wraps", "2 wraps", { macros: { perPortie: calculated(perPortie(180, 5, 0, 0)), per100g: null, dekking: 1 } });
    wraps.ingredienten = wraps.ingredienten.map((ingredient) => ({ ...ingredient, ingredientKey: "wrap", gramEquivalent: { waarde: 120, herkomst: "geschat", betrouwbaarheid: "hoog" } }));
    const tags = names(autoTags(wraps, new Map([["wrap", wrap]])));
    expect(tags).not.toContain("koolhydraatarm");
    expect(tags).toContain("licht");
  });

  it("zet geen macro-tags bij een te lage dekking", () => {
    expect(names(autoTags(recipe("Bowl", "200 g rijst", { macros: { perPortie: perPortie(400, 25, 10, 12), per100g: null, dekking: 0.7 } })))).not.toContain("eiwitrijk");
  });

  it("vegetarisch en vegan alleen als elk ingrediënt bekend is", () => {
    expect(names(autoTags(recipe("Linzencurry", "200 g rode linzen\n400 ml kokosmelk\n1 ui\n2 tl kurkuma\nzout")))).toEqual(expect.arrayContaining(["vegetarisch", "vegan", "peulvruchten", "indisch"]));
    expect(names(autoTags(recipe("Omelet", "3 eieren\n50 g kaas\npeper")))).toEqual(expect.arrayContaining(["vegetarisch", "ontbijt"]));
    expect(names(autoTags(recipe("Omelet", "3 eieren\n50 g kaas")))).not.toContain("vegan");
    // An unknown ingredient: no diet tag at all.
    expect(names(autoTags(recipe("Soep", "1 l bouillon\n2 wortels")))).not.toContain("vegetarisch");
  });

  it("een cake met eieren krijgt geen eiwitbron ei", () => {
    const tags = names(autoTags(recipe("Citroencake", "200 g bloem\n200 g suiker\n4 eieren\n200 g boter\n1 citroen")));
    expect(tags).toContain("dessert");
    expect(tags).not.toContain("ei");
  });

  it("herkent samengestelde titels, maar niet 'ijs' in 'rijst'", () => {
    expect(names(autoTags(recipe("Kippensoep", "1 kip")))).toContain("soep");
    expect(names(autoTags(recipe("Kip met rijst", "300 g kipfilet")))).not.toContain("dessert");
  });

  it("geeft geen keuken bij twijfel", () => {
    expect(autoTags(recipe("Kip met rijst", "300 g kipfilet\n200 g rijst")).some((tag) => tag.categorie === "keuken")).toBe(false);
  });

  it("kent de categorie van een tagnaam", () => {
    expect(categoryOf("italiaans")).toBe("keuken");
    expect(categoryOf("snel")).toBe("eigen");
  });
});

describe("wat kan ik maken", () => {
  it("ajuin en ui zijn hetzelfde ingrediënt", () => {
    expect(canonical("ajuinen")).toBe(canonical("ui"));
    expect(canonical("rode ajuin")).toBe(canonical("rode ui"));
  });

  const curry = recipe("Kipcurry", "400 g kippenborst\n2 paprika's\n1 ui\n200 g rijst\nzout\npeper");
  const salad = recipe("Salade", "1 paprika\n1 komkommer\n100 g feta");
  const dij = recipe("Kippendij met rijst", "400 g kippendij\n200 g basmatirijst\n1 courgette");

  it("Scenario: kipfilet, paprika, ui en rijst vindt het recept met kippenborst bovenaan", () => {
    const result = whatCanIMake([salad, curry, dij], ["kipfilet", "paprika", "ui", "rijst"], ["zout", "peper", "olie"], 3);
    expect(result[0].recipe.id).toBe(curry.id);
    expect(result[0]).toMatchObject({ have: 4, close: 0, missing: 0 });
    // Salt and pepper are basic pantry: not counted as missing.
    expect(result[0].ingredients.filter((entry) => entry.state === "voorraad").map((entry) => entry.key)).toEqual(["zout", "peper"]);
    // Only 1 match (paprika): not shown with X = 3.
    expect(result.map((entry) => entry.recipe.id)).not.toContain(salad.id);
  });

  it("telt familie als bijna", () => {
    const result = whatCanIMake([dij], ["kipfilet", "rijst", "courgette"], [], 3);
    expect(result[0]).toMatchObject({ have: 1, close: 2, score: 2 });
  });

  it("normaliseert namen", () => {
    expect(canonical("2 Rode paprika's")).toBe("paprika");
    expect(canonical("knoflook")).toBe("look");
    expect(canonical("rode peper")).toBe("chilipeper");
    expect(familyOf("basmatirijst")).toBe("rijst");
    expect(familyOf("volkorenspaghetti")).toBe("pasta");
  });

  it("sorteert eerst op het minst aantal ontbrekende ingrediënten", () => {
    const big = recipe("Groot", "1 ui\n1 paprika\n200 g rijst\n1 wortel\n1 prei\n1 selder");
    const small = recipe("Klein", "1 ui\n1 paprika\n1 wortel");
    const result = whatCanIMake([big, small], ["ui", "paprika", "rijst"], [], 2);
    expect(result.map((entry) => entry.recipe.titel.waarde)).toEqual(["Klein", "Groot"]);
  });

  it("stelt ook synoniemen voor, maar niet wat al gekozen is", () => {
    expect(matchingSuggestions("kippen", ["kipfilet", "rijst"], [])).toContain("kippenborst");
    expect(matchingSuggestions("rij", ["kipfilet", "rijst"], [])).toEqual(["rijst"]);
    expect(matchingSuggestions("kippen", ["kipfilet"], ["kipfilet"])).toEqual([]);
  });
});

describe("tagLabel", () => {
  it("toont een tag met een hoofdletter, bewaard blijft hij in kleine letters", () => {
    expect(tagLabel("meal prep")).toBe("Meal prep");
    expect(tagLabel("ëten")).toBe("Ëten");
  });
});
