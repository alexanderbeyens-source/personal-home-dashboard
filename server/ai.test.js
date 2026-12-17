import { describe, expect, it } from "vitest";
import { buildMacroRequest, buildPieceRequest, buildRequest, createAiService, parseMacroAnswer, parsePieceAnswer, validatePieceInput, monthOf, parseAnswer, recordCall, reserveCall, setLimit, usageSummary, validateAiInput, validateUsageEntry } from "./ai.js";
import { upstreamError } from "./fetch-errors.js";

const NOW = Date.parse("2026-12-15T10:00:00Z");

/** In-memory stand-in for recepten/ai-gebruik.json; commits are counted. */
function memoryUsage(initial = []) {
  const store = { entries: initial, commits: 0 };
  store.read = async () => store.entries;
  store.change = async (change) => {
    const result = change(store.entries);
    store.entries = result.list.map(validateUsageEntry);
    store.commits += 1;
    return store.entries;
  };
  return store;
}

// A test answer in the shape Gemini returns (not real model output).
const answer = (value, usage = { promptTokenCount: 1200, candidatesTokenCount: 300 }) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] }, finishReason: "STOP" }],
  usageMetadata: usage,
});
const RECIPE = {
  isRecept: true, titel: "Testpasta", porties: 4, voorbereidingMinuten: null, totaalMinuten: 30,
  ingredienten: ["200 g pasta", "2 tbsp olive oil", "  ", "Voor de saus:"], stappen: ["1. Kook de pasta.", "Meng alles."],
  geschat: [{ veld: "porties", betrouwbaarheid: "midden" }, { veld: "ingredienten", betrouwbaarheid: "hoog" }],
  keuken: { naam: "Italiaans", betrouwbaarheid: "hoog" },
};

describe("AI-gebruik en limiet", () => {
  it("telt per maand in Belgische tijd", () => {
    expect(monthOf(Date.parse("2026-12-31T23:30:00Z"))).toBe("2027-01");
    expect(monthOf(NOW)).toBe("2026-12");
  });

  it("Scenario: bij limiet 2 wordt een derde aanroep geweigerd, zonder aanroep", async () => {
    const usage = memoryUsage(setLimit([], 2).list);
    let calls = 0;
    const service = createAiService({ apiKey: "test", generate: async () => { calls += 1; return answer(RECIPE); }, usage, now: () => NOW });
    await service.structure({ tekst: "recept" });
    await service.structure({ tekst: "recept" });
    await expect(service.structure({ tekst: "recept" })).rejects.toMatchObject({ status: 429, code: "ai_limit" });
    expect(calls).toBe(2);
    expect(usageSummary(usage.entries, "2026-12")).toMatchObject({ gebruikt: 2, limiet: 2, invoerTokens: 2400, uitvoerTokens: 600 });
  });

  it("reserveert vóór de aanroep: mislukt het bewaren van de teller, dan wordt Gemini niet aangeroepen", async () => {
    let calls = 0;
    const usage = { read: async () => [], change: async () => { throw Object.assign(new Error("conflict"), { status: 409 }); } };
    const service = createAiService({ apiKey: "test", generate: async () => { calls += 1; return answer(RECIPE); }, usage, now: () => NOW });
    await expect(service.structure({ tekst: "recept" })).rejects.toMatchObject({ status: 409 });
    expect(calls).toBe(0);
  });

  it("een mislukte aanroep telt niet mee voor de limiet", async () => {
    const usage = memoryUsage(setLimit([], 1).list);
    const service = createAiService({ apiKey: "test", generate: async () => { throw upstreamError("down", { status: 503 }); }, usage, now: () => NOW });
    await expect(service.structure({ tekst: "recept" })).rejects.toThrow();
    expect(usageSummary(usage.entries, "2026-12")).toMatchObject({ gebruikt: 0, mislukt: 1 });
  });

  it("vertaalt de quota van Google naar een duidelijke melding", async () => {
    const usage = memoryUsage();
    const service = createAiService({ apiKey: "test", generate: async () => { throw upstreamError("quota", { status: 429 }); }, usage, now: () => NOW });
    await expect(service.structure({ tekst: "recept" })).rejects.toMatchObject({ status: 429, code: "ai_quota" });
  });

  it("Scenario: zonder sleutel werkt AI niet, en zegt dat", async () => {
    const usage = memoryUsage();
    const service = createAiService({ apiKey: null, generate: async () => answer(RECIPE), usage, now: () => NOW });
    await expect(service.structure({ tekst: "recept" })).rejects.toMatchObject({ status: 503, code: "ai_not_configured" });
    expect(await service.status()).toMatchObject({ beschikbaar: false, gebruikt: 0, limiet: 50 });
    expect(usage.commits).toBe(0);
  });

  it("limiet 0 zet AI uit; de limiet is begrensd", () => {
    expect(() => reserveCall(setLimit([], 0).list, "2026-12")).toThrow(/AI staat uit/);
    expect(() => setLimit([], 1001)).toThrow();
    expect(() => setLimit([], 2.5)).toThrow();
    const after = recordCall(reserveCall([], "2026-12").list, "2026-12", { ok: false }).list;
    expect(usageSummary(after, "2026-12")).toMatchObject({ gebruikt: 0, mislukt: 1 });
  });
});

describe("AI-verzoek en antwoord", () => {
  it("controleert de invoer", () => {
    expect(() => validateAiInput({})).toThrow(/tekst of kies een screenshot/);
    expect(() => validateAiInput({ afbeeldingen: [{ type: "image/gif", data: "AAAA" }] })).toThrow();
    expect(() => validateAiInput({ afbeeldingen: Array.from({ length: 5 }, () => ({ type: "image/jpeg", data: "AAAA" })) })).toThrow(/Hoogstens 4/);
    expect(validateAiInput({ tekst: " recept ", afbeeldingen: [{ type: "image/jpeg", data: "AAAA" }] })).toEqual({ tekst: "recept", afbeeldingen: [{ type: "image/jpeg", data: "AAAA" }] });
  });

  it("stuurt tekst en screenshots met een JSON-schema", () => {
    const body = buildRequest({ tekst: "200 g pasta", afbeeldingen: [{ type: "image/jpeg", data: "AAAA" }] });
    expect(body.contents[0].parts.at(-1)).toEqual({ inlineData: { mimeType: "image/jpeg", data: "AAAA" } });
    expect(body.generationConfig).toMatchObject({ responseMimeType: "application/json", maxOutputTokens: 4096 });
    expect(body.generationConfig.responseJsonSchema.required).toContain("ingredienten");
  });

  it("leest het antwoord en houdt alleen geldige waarden", () => {
    const draft = parseAnswer(answer(RECIPE));
    expect(draft).toMatchObject({
      titel: "Testpasta", porties: 4, tijden: { voorbereiding: null, totaal: 30 },
      ingredienten: ["200 g pasta", "2 tbsp olive oil", "Voor de saus:"], stappen: ["Kook de pasta.", "Meng alles."],
      geschat: { porties: "midden" }, keuken: { naam: "italiaans", betrouwbaarheid: "hoog" }, afgekapt: false,
    });
  });

  it("Nederlandse namen: alleen voor regels die in het antwoord staan, één per regel", () => {
    const draft = parseAnswer(answer({ ...RECIPE, namenNl: [
      { regel: "2 tbsp olive oil", naam: "olijfolie" },
      { regel: "200 g pasta", naam: "pasta" },
      { regel: "1 cup sugar", naam: "suiker" },
      { regel: "2 tbsp olive oil", naam: "andere olie" },
      { regel: "Voor de saus:", naam: "" },
    ] }));
    expect(draft.namenNl).toEqual({ "2 tbsp olive oil": "olijfolie", "200 g pasta": "pasta" });
    expect(parseAnswer(answer(RECIPE)).namenNl).toEqual({});
  });

  it("Nederlandse stappen: alleen als het er evenveel zijn en ze verschillen", () => {
    const english = { ...RECIPE, stappen: ["Boil the pasta.", "Mix everything at 350°F."] };
    expect(parseAnswer(answer({ ...english, stappenNl: ["1. Kook de pasta.", "Meng alles op 350°F."] })).stappenNl).toEqual(["Kook de pasta.", "Meng alles op 350°F."]);
    expect(parseAnswer(answer({ ...english, stappenNl: ["Kook de pasta."] })).stappenNl).toBeNull();
    expect(parseAnswer(answer({ ...english, stappenNl: ["Kook de pasta.", " "] })).stappenNl).toBeNull();
    expect(parseAnswer(answer({ ...RECIPE, stappenNl: ["Kook de pasta.", "Meng alles."] })).stappenNl).toBeNull();
    expect(parseAnswer(answer(RECIPE)).stappenNl).toBeNull();
  });

  it("geen recept of geen JSON: een duidelijke fout", () => {
    expect(() => parseAnswer(answer({ ...RECIPE, isRecept: false }))).toThrow(/geen recept/);
    expect(() => parseAnswer({ candidates: [{ content: { parts: [{ text: "Sorry" }] } }] })).toThrow();
  });
});

describe("Stukgewichten (BR-REC-19a)", () => {
  const LIST = [{ id: "a", naam: "scampi", regel: "16 gepelde scampi's" }, { id: "b", naam: "sjalot", regel: "2 sjalotten" }];

  it("controleert de invoer", () => {
    expect(() => validatePieceInput({ ingredienten: [] })).toThrow(/Geen ingrediënten/);
    expect(() => validatePieceInput({ ingredienten: Array.from({ length: 21 }, (_, index) => ({ id: `i${index}`, naam: "ui" })) })).toThrow(/Hoogstens 20/);
    expect(() => validatePieceInput({ ingredienten: [{ id: "a", naam: "ui" }, { id: "a", naam: "ui" }] })).toThrow(/ongeldig/);
    expect(validatePieceInput({ ingredienten: [{ id: "a", naam: "ui" }] })).toEqual([{ id: "a", naam: "ui", regel: "ui" }]);
  });

  it("stuurt de volledige regel mee, zodat 'gepeld' meetelt", () => {
    const text = buildPieceRequest(LIST).contents[0].parts.map((part) => part.text).join("\n");
    expect(text).toContain("16 gepelde scampi's");
    expect(text).toContain("Geen totalen, geen voedingswaarden");
  });

  it("houdt alleen bekende id's en gewichten tussen 0,5 en 5000 g, één per id", () => {
    const json = answer({ gewichten: [
      { id: "a", gram: 14.96, toelichting: "gepeld, middelgroot" },
      { id: "a", gram: 99, toelichting: "dubbel" },
      { id: "b", gram: 0.1, toelichting: "te licht" },
      { id: "x", gram: 50, toelichting: "onbekend" },
    ] });
    expect(parsePieceAnswer(json, LIST)).toEqual([{ id: "a", gram: 15, toelichting: "gepeld, middelgroot" }]);
  });

  it("één getelde aanroep voor alle ingrediënten; zonder bruikbaar gewicht een duidelijke fout", async () => {
    const usage = memoryUsage(setLimit([], 5).list);
    let calls = 0;
    const service = createAiService({ apiKey: "test", generate: async () => { calls += 1; return answer({ gewichten: [{ id: "a", gram: 15, toelichting: "" }, { id: "b", gram: 30, toelichting: "" }] }); }, usage, now: () => NOW });
    const result = await service.pieceWeights({ ingredienten: LIST });
    expect(calls).toBe(1);
    expect(result.gewichten).toEqual([{ id: "a", gram: 15, toelichting: null }, { id: "b", gram: 30, toelichting: null }]);
    expect(result.gebruik.gebruikt).toBe(1);
    const none = createAiService({ apiKey: "test", generate: async () => answer({ gewichten: [{ id: "a", gram: null, toelichting: "" }] }), usage, now: () => NOW });
    await expect(none.pieceWeights({ ingredienten: LIST })).rejects.toMatchObject({ status: 422, code: "ai_no_weight" });
  });

  it("zonder sleutel of boven de limiet: geen aanroep", async () => {
    let calls = 0;
    const generate = async () => { calls += 1; return answer({ gewichten: [] }); };
    await expect(createAiService({ apiKey: "", generate, usage: memoryUsage() }).pieceWeights({ ingredienten: LIST })).rejects.toMatchObject({ code: "ai_not_configured" });
    await expect(createAiService({ apiKey: "test", generate, usage: memoryUsage(setLimit([], 0).list), now: () => NOW }).pieceWeights({ ingredienten: LIST })).rejects.toMatchObject({ code: "ai_limit" });
    expect(calls).toBe(0);
  });
});


describe("Voedingswaarden schatten (BR-REC-63)", () => {
  const RECEPT_ID = "00000000-0000-4000-8000-0000000000aa";
  const recipe = (overrides = {}) => ({
    id: RECEPT_ID, titel: { waarde: "Orzotto" }, porties: { waarde: 2, herkomst: "bron" },
    ingredienten: [{ id: "i1", tekstOrigineel: "160 g volkoren orzo", naam: { waarde: "orzo" }, groep: null }, { id: "i2", tekstOrigineel: "100 g feta", naam: { waarde: "feta" }, groep: "Fetasaus" }],
    macros: { perPortie: null, per100g: null, dekking: null },
    ...overrides,
  });
  // A test answer in the shape Gemini returns (not real model output).
  const TOTAL = { totaal: { kcal: 1200, eiwit: 50, koolhydraten: 120, vet: 55 }, porties: null, betrouwbaarheid: "hoog", toelichting: "Vooral de orzo en de feta." };

  it("stuurt titel, porties en de regels mee, met hun groep", () => {
    const text = buildMacroRequest(recipe()).contents[0].parts.map((part) => part.text).join("\n");
    expect(text).toContain("Porties: 2");
    expect(text).toContain("- 160 g volkoren orzo");
    expect(text).toContain("- [Fetasaus] 100 g feta");
    expect(text).toContain("HELE recept");
  });

  it("deelt het totaal door de porties en markeert het als geschat", () => {
    const macros = parseMacroAnswer(answer(TOTAL), recipe(), { basis: "abcdef01", now: NOW });
    expect(macros.perPortie).toEqual({
      kcal: { waarde: 600, herkomst: "geschat", betrouwbaarheid: "hoog" },
      eiwit: { waarde: 25, herkomst: "geschat", betrouwbaarheid: "hoog" },
      koolhydraten: { waarde: 60, herkomst: "geschat", betrouwbaarheid: "hoog" },
      vet: { waarde: 27.5, herkomst: "geschat", betrouwbaarheid: "hoog" },
    });
    expect(macros.schatting).toMatchObject({ basis: "abcdef01", totaal: { kcal: 1200 }, porties: null, toelichting: "Vooral de orzo en de feta." });
  });

  it("waarden buiten de grenzen worden null, nooit 0; een mismatch met de kcal geeft 'laag'", () => {
    const macros = parseMacroAnswer(answer({ ...TOTAL, totaal: { kcal: 1200, eiwit: 9000, koolhydraten: 10, vet: 5 } }), recipe(), { basis: "abcdef01", now: NOW });
    expect(macros.perPortie.eiwit).toBeNull();
    expect(macros.schatting.totaal.eiwit).toBeNull();
    const off = parseMacroAnswer(answer({ ...TOTAL, totaal: { kcal: 1200, eiwit: 10, koolhydraten: 10, vet: 5 } }), recipe(), { basis: "abcdef01", now: NOW });
    expect(off.schatting.betrouwbaarheid).toBe("laag");
    expect(() => parseMacroAnswer(answer({ ...TOTAL, totaal: { kcal: null, eiwit: 1, koolhydraten: 1, vet: 1 } }), recipe(), { basis: "abcdef01", now: NOW })).toThrow(/niet schatten/);
  });

  it("zonder porties in het recept gebruikt het de porties van AI", () => {
    const macros = parseMacroAnswer(answer({ ...TOTAL, porties: 4 }), recipe({ porties: null }), { basis: "abcdef01", now: NOW });
    expect(macros.schatting.porties).toBe(4);
    expect(macros.perPortie.kcal.waarde).toBe(300);
    // With portions in the recipe, an AI number of portions is ignored.
    expect(parseMacroAnswer(answer({ ...TOTAL, porties: 4 }), recipe(), { basis: "abcdef01", now: NOW }).schatting.porties).toBeNull();
  });

  it("één getelde aanroep en bewaren; eigen waarden of de limiet: geen aanroep", async () => {
    let calls = 0;
    const saved = [];
    const store = { recipe: async () => recipe(), saveMacros: async (id, macros) => { saved.push({ id, macros }); return { recipes: [] }; } };
    const generate = async () => { calls += 1; return answer(TOTAL); };
    const service = createAiService({ apiKey: "test", generate, usage: memoryUsage(setLimit([], 5).list), store, now: () => NOW });
    const result = await service.estimateMacros({ receptId: RECEPT_ID });
    expect(calls).toBe(1);
    expect(saved[0]).toMatchObject({ id: RECEPT_ID, macros: { perPortie: { kcal: { waarde: 600 } } } });
    expect(result.gebruik.gebruikt).toBe(1);

    const own = { ...store, recipe: async () => recipe({ macros: { perPortie: { kcal: { waarde: 400, herkomst: "handmatig" } } } }) };
    await expect(createAiService({ apiKey: "test", generate, usage: memoryUsage(), store: own, now: () => NOW }).estimateMacros({ receptId: RECEPT_ID })).rejects.toMatchObject({ code: "ai_own_values" });
    await expect(createAiService({ apiKey: "test", generate, usage: memoryUsage(setLimit([], 0).list), store, now: () => NOW }).estimateMacros({ receptId: RECEPT_ID })).rejects.toMatchObject({ code: "ai_limit" });
    await expect(service.estimateMacros({ receptId: "niet-geldig" })).rejects.toMatchObject({ status: 400 });
    expect(calls).toBe(1);
  });
});
