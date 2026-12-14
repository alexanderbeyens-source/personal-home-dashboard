import { describe, expect, it, vi } from "vitest";
import { createNutritionService, decodeNevo, matchScore, offFood, parseNevoCsv, proposal, searchFoods } from "./nutrition.js";
import { applyLibraryOperation, validateLibraryEntry } from "./recipes.js";

// A synthetic table with the layout of the NEVO-online CSV (pipe-delimited, decimal commas,
// nutrient columns by INFOODS code). The values are test values, not NEVO data.
const HEADER = "NEVO-versie/NEVO-version|Voedingsmiddelgroep/Food group|NEVO-code/NEVO-code|Voedingsmiddelnaam/Dutch food name|Engelse naam/Food name|Synoniem/Synonym|Hoeveelheid/Quantity|ENERCJ (kJ)|ENERCC (kcal)|PROT (g)|CHO (g)|FAT (g)";
const rows = [
  "NEVO-Online 2099|Groenten|1|Ui rauw|Onion raw||per 100g|100|24|1,2|4,5|0,1",
  "NEVO-Online 2099|Groenten|2|Uien gebakken|Onions fried||per 100g|300|71|1,5|6|4,6",
  "NEVO-Online 2099|Groenten|3|Tomaat rauw|Tomato raw||per 100g|80|19|0,9|3|0,2",
  "NEVO-Online 2099|Vlees|4|Kipfilet rauw|Chicken breast raw|Kippenborst|per 100g|450|107|23|0|1,6",
  "NEVO-Online 2099|Zuivel|5|Melk halfvol|Milk semi-skimmed||per 100g|190|46|3,5|4,7|1,5",
  '"NEVO-Online 2099"|"Granen"|"6"|"Bloem, tarwe-"|"Flour wheat"|""|"per 100g"|"1450"|"343"|"10"|"71"|"1,2"',
  "NEVO-Online 2099|Eieren|7|Ei kippen- rauw|Egg raw||per 100g|540|130|12,5|0,5|9",
];
const CSV = [HEADER, ...rows].join("\r\n");

describe("NEVO table", () => {
  it("leest het CSV-bestand met kolommen op code, decimale komma's en aanhalingstekens", () => {
    const { versie, foods } = parseNevoCsv(CSV);
    expect(versie).toBe("NEVO-Online 2099");
    expect(foods).toHaveLength(7);
    expect(foods[0]).toEqual({ bron: "nevo", code: "1", naam: "Ui rauw", naamEn: "Onion raw", groep: "Groenten", synoniemen: [], per100g: { kcal: 24, eiwit: 1.2, koolhydraten: 4.5, vet: 0.1 } });
    expect(foods[3].synoniemen).toEqual(["Kippenborst"]);
    expect(foods[5].naam).toBe("Bloem, tarwe-");
  });

  it("herkent ook een puntkomma als scheidingsteken en een Latin-1-bestand", () => {
    const semicolon = CSV.replace(/\|/g, ";");
    expect(parseNevoCsv(semicolon).foods).toHaveLength(7);
    const latin1 = Buffer.from(`${HEADER}\nNEVO|Groenten|9|Paté rauw|Pate||per 100g|1|300|10|1|28`, "latin1");
    expect(parseNevoCsv(decodeNevo(latin1)).foods[0].naam).toBe("Paté rauw");
  });

  it("weigert een bestand zonder de verwachte kolommen", () => {
    expect(() => parseNevoCsv("naam;kcal\nui;24")).toThrow(expect.objectContaining({ code: "invalid_config" }));
  });
});

describe("matching", () => {
  const { foods } = parseNevoCsv(CSV);

  it("geeft de rauwe variant voorrang, ook bij een meervoud", () => {
    expect(searchFoods(foods, "ui")[0].food.naam).toBe("Ui rauw");
    expect(searchFoods(foods, "uien")[0].food.naam).toBe("Ui rauw");
    expect(searchFoods(foods, "tomaten")[0].food.naam).toBe("Tomaat rauw");
    expect(matchScore("ui", foods[0])).toBeGreaterThan(matchScore("ui", foods[1]));
  });

  it("vindt via synoniemen en de Engelse naam", () => {
    expect(searchFoods(foods, "kippenborst")[0].food.naam).toBe("Kipfilet rauw");
    expect(searchFoods(foods, "chicken breast")[0].food.naam).toBe("Kipfilet rauw");
  });

  it("koppelt alleen automatisch als de match zeker is", () => {
    expect(proposal(foods, "ui").zeker).toBe(true);
    expect(proposal(foods, "kipfilet").zeker).toBe(true);
    // "melk" alone fits "Melk halfvol" but not exactly: a proposal, no automatic link.
    expect(proposal(foods, "melk")).toMatchObject({ zeker: false, kandidaten: [{ naam: "Melk halfvol" }] });
    expect(proposal(foods, "saffraan")).toEqual({ zeker: false, kandidaten: [] });
  });
});

describe("Open Food Facts", () => {
  it("neemt naam, merk en macro's per 100 g over, en laat onbekende waarden leeg", () => {
    expect(offFood({ code: "5410000000000", product_name: "Griekse yoghurt", brands: ["xx:Merk"], nutriments: { "energy-kcal_100g": 97, proteins_100g: 9, fat_100g: 5 } })).toEqual({
      bron: "off", code: "5410000000000", naam: "Griekse yoghurt", merk: "Merk", groep: null, synoniemen: [], naamEn: null, per100g: { kcal: 97, eiwit: 9, koolhydraten: null, vet: 5 },
    });
    expect(offFood({ code: "123456", product_name: "Zonder waarden", nutriments: {} })).toBeNull();
  });
});

describe("nutrition service", () => {
  const service = (files, { off = async () => [] } = {}) => {
    const listDir = vi.fn(async () => files);
    const readBlob = vi.fn(async () => Buffer.from(CSV));
    return { listDir, readBlob, nutrition: createNutritionService({ listDir, readBlob, searchOff: off }) };
  };

  it("werkt zonder NEVO-bestand: dan alleen Open Food Facts", async () => {
    const { nutrition } = service([], { off: async () => [{ code: "1234567", product_name: "Pindakaas", nutriments: { "energy-kcal_100g": 600 } }] });
    const result = await nutrition.search("pindakaas");
    expect(result.nevo).toEqual({ beschikbaar: false, versie: null, aantal: 0 });
    expect(result.nevoResultaten).toEqual([]);
    expect(result.offResultaten[0].naam).toBe("Pindakaas");
  });

  it("leest het nieuwste NEVO-bestand uit de importmap en onthoudt het", async () => {
    const { nutrition, readBlob } = service([
      { name: "NEVO2021_7.1.csv", sha: "a", type: "file" },
      { name: "NEVO2023_8.0.csv", sha: "b", type: "file" },
      { name: "instagram.json", sha: "c", type: "file" },
    ]);
    const result = await nutrition.suggest(["uien", "melk"]);
    expect(readBlob).toHaveBeenCalledWith("b");
    expect(result.voorstellen.uien.zeker).toBe(true);
    expect(result.voorstellen.melk.zeker).toBe(false);
    await nutrition.search("tomaat");
    expect(readBlob).toHaveBeenCalledTimes(1);
  });

  it("meldt dat Open Food Facts onbereikbaar is in plaats van 'geen resultaten'", async () => {
    const { nutrition } = service([], { off: async () => { throw new Error("down"); } });
    expect((await nutrition.search("ui")).offResultaten).toBeNull();
    await expect(nutrition.search("u")).rejects.toMatchObject({ status: 400 });
  });
});

describe("ingredient library", () => {
  const entry = (overrides = {}) => ({ key: "ui", naam: "ui", bron: { type: "nevo", code: "1", naam: "Ui rauw" }, per100g: { kcal: 24, eiwit: 1.2, koolhydraten: 4.5, vet: 0.1 }, stukgewicht: 150, ...overrides });

  it("bewaart een koppeling met bron, waarden per 100 g en het gewicht per stuk", () => {
    expect(validateLibraryEntry(entry())).toMatchObject({ key: "ui", bron: { type: "nevo", code: "1" }, stukgewicht: 150, dichtheid: null });
    expect(validateLibraryEntry(entry({ groep: "Groenten" })).groep).toBe("Groenten");
    expect(validateLibraryEntry(entry()).groep).toBeNull();
    expect(() => validateLibraryEntry(entry({ key: "Ui!" }))).toThrow();
    expect(() => validateLibraryEntry(entry({ per100g: {} }))).toThrow();
    expect(() => validateLibraryEntry(entry({ per100g: { kcal: 5000 } }))).toThrow();
  });

  it("Scenario: één keer koppelen geldt voor elk volgend recept; dezelfde sleutel wordt bijgewerkt", () => {
    const now = "2026-12-15T10:00:00.000Z";
    const first = applyLibraryOperation([], { type: "set", entries: [entry(), entry({ key: "kippenborst", naam: "kippenborst", bron: { type: "nevo", code: "4", naam: "Kipfilet rauw" } })] }, now);
    expect(first.entries.map((item) => item.key)).toEqual(["kippenborst", "ui"]);
    expect(applyLibraryOperation(first.entries, { type: "set", entries: [entry()] }, now).message).toBeNull();
    const updated = applyLibraryOperation(first.entries, { type: "set", entries: [entry({ stukgewicht: 120 })] }, now);
    expect(updated.entries.find((item) => item.key === "ui").stukgewicht).toBe(120);
    expect(applyLibraryOperation(updated.entries, { type: "delete", key: "ui" }, now).entries).toHaveLength(1);
  });
});
