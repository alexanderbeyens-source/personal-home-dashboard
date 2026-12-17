import { describe, expect, it, vi } from "vitest";
import { OFF_REGION, OFF_SHOPS, createNutritionService, decodeNevo, matchScore, offFood, offTerm, parseNevoCsv, proposal, searchFoods, shopOf } from "./nutrition.js";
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

describe("NEVO first for fresh produce", () => {
  // Test foods with the group names of NEVO 2025 (names as NEVO writes them, values left out).
  const food = (naam, groep, synoniemen = []) => ({ bron: "nevo", code: naam, naam, naamEn: null, groep, synoniemen, per100g: { kcal: 1, eiwit: 0, koolhydraten: 0, vet: 0 } });
  const foods = [
    food("Stroop appel- peren", "Suiker, snoep, zoet beleg en zoete sauzen", ["Appel- en perenstroop"]),
    food("Appel z schil gem", "Fruit"),
    food("Paprika rauw gem", "Groente"),
    food("Paprika rode rauw", "Groente"),
    food("Paprika rode gekookt", "Groente"),
    food("Aardappelen rauw", "Aardappelen en knolgewassen"),
    food("Aardappel zoete rauw", "Aardappelen en knolgewassen"),
    food("Knoflook rauw", "Groente"),
    food("Peterselie vers", "Kruiden en specerijen"),
    food("Erwten kikker- blik/glas", "Peulvruchten", ["Kikkererwten blik/glas"]),
    food("Kikkererwten geroosterd leblebi Turks", "Hartige snacks en zoutjes"),
    food("Ui rauw", "Groente", ["Uien rauw"]),
    food("Ui rode rauw", "Groente"),
    food("Frites bereid gem", "Aardappelen en knolgewassen", ["Patat bereid"]),
  ];
  const top = (query) => searchFoods(foods, query, 1)[0]?.food.naam;
  const sure = (query) => {
    const result = proposal(foods, query);
    return result.zeker ? result.kandidaten[0].naam : null;
  };

  it("kiest de groente of het fruit zelf, niet een saus of snoep met die naam", () => {
    expect(top("appel")).toBe("Appel z schil gem");
    expect(top("kikkererwten")).toBe("Erwten kikker- blik/glas");
  });

  it("koppelt gewone groenten automatisch aan de rauwe versie", () => {
    expect(sure("paprika")).toBe("Paprika rauw gem");
    expect(sure("rode paprika")).toBe("Paprika rode rauw");
    expect(sure("aardappel")).toBe("Aardappelen rauw");
    expect(sure("verse peterselie")).toBe("Peterselie vers");
    expect(sure("look")).toBe("Knoflook rauw");
    expect(matchScore("zoete aardappel", foods[6])).toBe(99);
  });

  it("kent Vlaamse woorden: ajuin is ui, patatten zijn aardappelen", () => {
    expect(sure("ajuinen")).toBe("Ui rauw");
    expect(sure("ajuin")).toBe("Ui rauw");
    expect(top("rode ajuin")).toBe("Ui rode rauw");
    expect(top("patatten")).toBe("Aardappelen rauw");
    expect(top("ui")).toBe("Ui rauw");
  });
});

describe("Open Food Facts", () => {
  it("neemt naam, merk en macro's per 100 g over, en laat onbekende waarden leeg", () => {
    expect(offFood({ code: "5410000000000", product_name: "Griekse yoghurt", brands: ["xx:Merk"], nutriments: { "energy-kcal_100g": 97, proteins_100g: 9, fat_100g: 5 } })).toEqual({
      bron: "off", code: "5410000000000", naam: "Griekse yoghurt", merk: "Merk", winkel: null, groep: null, synoniemen: [], naamEn: null, per100g: { kcal: 97, eiwit: 9, koolhydraten: null, vet: 5 },
    });
    expect(offFood({ code: "123456", product_name: "Zonder waarden", nutriments: {} })).toBeNull();
  });

  it("herkent de huismerken en winkels van Delhaize en Albert Heijn", () => {
    expect(shopOf(["xx:delhaize"])).toBe("Delhaize");
    expect(shopOf(["Delhaize 365"])).toBe("Delhaize");
    expect(shopOf(["xx:ah"])).toBe("AH");
    expect(shopOf(["xx:albert-heijn"])).toBe("AH");
    expect(shopOf(["Albert Heijn"])).toBe("AH");
    expect(shopOf(["xx:danone", "Carrefour"])).toBeNull();
    expect(shopOf(["ahold"])).toBeNull();
    expect(offFood({ code: "8710400000000", product_name: "Magere kwark", brands: ["xx:albert-heijn"], nutriments: { proteins_100g: 9 } }).winkel).toBe("AH");
  });

  it("haalt zoektekens uit de zoekterm, zodat die de filter niet kan veranderen", () => {
    expect(offTerm('kwark) OR brands:"x" (')).toBe("kwark brands x");
    expect(offTerm("griekse yoghurt")).toBe("griekse yoghurt");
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

  it("zoekt in Open Food Facts eerst bij Delhaize en AH, dan in België en Nederland, dan de rest", async () => {
    const hit = (code, naam, brand) => ({ code, product_name: naam, brands: [brand], nutriments: { "energy-kcal_100g": 50 } });
    const off = vi.fn(async (query) => {
      if (query.endsWith(OFF_SHOPS)) return [hit("1000001", "Kwark Delhaize", "xx:delhaize")];
      if (query.endsWith(OFF_REGION)) return [hit("1000002", "Kwark NL", "xx:merk"), hit("1000003", "Magere kwark", "xx:albert-heijn")];
      return [hit("1000004", "Quark", "xx:andere"), hit("1000001", "Kwark Delhaize", "xx:delhaize")];
    });
    const { nutrition } = service([], { off });
    const result = await nutrition.search("kwark");
    expect(off.mock.calls.map(([query]) => query)).toEqual([`kwark AND ${OFF_SHOPS}`, `kwark AND ${OFF_REGION}`, "kwark"]);
    expect(result.offResultaten.map((food) => [food.naam, food.winkel])).toEqual([["Kwark Delhaize", "Delhaize"], ["Magere kwark", "AH"], ["Kwark NL", null], ["Quark", null]]);
  });

  it("vraagt Open Food Facts niets bij groente met een goede NEVO-match, tenzij je dat vraagt", async () => {
    const produce = ["NEVO-versie/NEVO-version|Voedingsmiddelgroep/Food group|NEVO-code/NEVO-code|Voedingsmiddelnaam/Dutch food name|Engelse naam/Food name|Synoniem/Synonym|Hoeveelheid/Quantity|ENERCJ (kJ)|ENERCC (kcal)|PROT (g)|CHO (g)|FAT (g)", "NEVO-Online 2099|Groente|1|Courgette rauw|Courgette raw||per 100g|60|15|1|2|0,2"].join("\n");
    const off = vi.fn(async () => []);
    const nutrition = createNutritionService({ listDir: async () => [{ name: "NEVO2099.csv", sha: "a", type: "file" }], readBlob: async () => Buffer.from(produce), searchOff: off });
    const result = await nutrition.search("courgette");
    expect(result).toMatchObject({ offOvergeslagen: true, offResultaten: [], nevoResultaten: [{ naam: "Courgette rauw" }] });
    expect(off).not.toHaveBeenCalled();
    expect((await nutrition.search("courgette", { alsOff: true })).offOvergeslagen).toBe(false);
    expect(off).toHaveBeenCalled();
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
    // BR-REC-19a: "ai" is kept only with a weight; anything else counts as your own weight.
    expect(validateLibraryEntry(entry()).stukgewichtBron).toBeUndefined();
    expect(validateLibraryEntry(entry({ stukgewichtBron: "ai" })).stukgewichtBron).toBe("ai");
    expect(validateLibraryEntry(entry({ stukgewicht: null, stukgewichtBron: "ai" })).stukgewichtBron).toBeUndefined();
    expect(validateLibraryEntry(entry({ stukgewichtBron: "gok" })).stukgewichtBron).toBeUndefined();
    expect(validateLibraryEntry(entry({ groep: "Groenten" })).groep).toBe("Groenten");
    expect(validateLibraryEntry(entry()).groep).toBeNull();
    expect(() => validateLibraryEntry(entry({ key: "Ui!" }))).toThrow();
    expect(() => validateLibraryEntry(entry({ per100g: {} }))).toThrow();
    expect(() => validateLibraryEntry(entry({ per100g: { kcal: 5000 } }))).toThrow();
  });

  it("BR-REC-56..58: eigen waarden per portie worden per 100 g, en wat je typte blijft bewaard", () => {
    const own = (invoer, overrides = {}) => entry({ key: "wrap", naam: "wrap", bron: { type: "handmatig", code: null, naam: null }, per100g: { kcal: 1 }, stukgewicht: 60, invoer, ...overrides });
    const wrap = validateLibraryEntry(own({ basis: "portie", portieGram: 60, portieNaam: "1 wrap", waarden: { kcal: 180, eiwit: 5, koolhydraten: null, vet: "" } }));
    expect(wrap.per100g).toEqual({ kcal: 300, eiwit: 8.333, koolhydraten: null, vet: null });
    expect(wrap.invoer).toEqual({ basis: "portie", portieGram: 60, portieNaam: "1 wrap", waarden: { kcal: 180, eiwit: 5, koolhydraten: null, vet: null } });
    const pesto = validateLibraryEntry(own({ basis: "100g", portieGram: 30, portieNaam: "x", waarden: { kcal: 450 } }));
    expect(pesto.per100g).toEqual({ kcal: 450, eiwit: null, koolhydraten: null, vet: null });
    expect(pesto.invoer).toMatchObject({ portieGram: null, portieNaam: null });
    // An older own entry without what was typed keeps its values; NEVO entries never carry invoer.
    expect(validateLibraryEntry(own(undefined, { per100g: { kcal: 99 } })).per100g.kcal).toBe(99);
    expect(validateLibraryEntry(entry({ invoer: { basis: "100g", waarden: { kcal: 1 } } })).invoer).toBeUndefined();
  });

  it("BR-REC-57: weigert eigen waarden zonder kcal, met onmogelijke getallen of zonder portiegewicht", () => {
    const own = (invoer) => entry({ key: "wrap", naam: "wrap", bron: { type: "handmatig", code: null, naam: null }, invoer });
    expect(() => validateLibraryEntry(own({ basis: "100g", waarden: { eiwit: 5 } }))).toThrow("kcal is verplicht.");
    expect(() => validateLibraryEntry(own({ basis: "100g", waarden: { kcal: 1200 } }))).toThrow(/950 kcal/);
    expect(() => validateLibraryEntry(own({ basis: "portie", portieGram: 0, waarden: { kcal: 100 } }))).toThrow(/portie/);
    expect(() => validateLibraryEntry(own({ basis: "portie", waarden: { kcal: 100 } }))).toThrow(/portie/);
    expect(() => validateLibraryEntry(own({ basis: "portie", portieGram: 20, waarden: { kcal: 100, eiwit: 25 } }))).toThrow(/Eiwit/);
    expect(() => validateLibraryEntry(own({ basis: "100g", waarden: { kcal: 400, eiwit: 40, koolhydraten: 40, vet: 30 } }))).toThrow(/samen/);
    expect(() => validateLibraryEntry(own({ basis: "stuk", waarden: { kcal: 100 } }))).toThrow(/per 100 g of per portie/);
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
