import { describe, expect, it } from "vitest";
import { createAiService, setLimit, usageSummary, validateUsageEntry } from "./ai.js";
import {
  DEFAULT_RULES,
  applyVariantOperations,
  buildHealthierRequest,
  ingredientsHash,
  isForbidden,
  parseHealthierAnswer,
  setVariant,
  validateVariant,
} from "./healthier.js";
import { applySettingsOperations, validateSetting } from "./shopping.js";
import { upstreamError } from "./fetch-errors.js";

const NOW = Date.parse("2026-12-15T10:00:00Z");
const RECIPE_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";

// Test data only (not a real recipe).
function recipe(kcal = 900) {
  return {
    id: RECIPE_ID,
    titel: { waarde: "Testpasta met room", herkomst: "handmatig" },
    porties: { waarde: 2, herkomst: "handmatig" },
    tags: [{ naam: "italiaans", categorie: "keuken", herkomst: "handmatig" }],
    ingredienten: [
      { id: "i1", tekstOrigineel: "200 g spaghetti", optioneel: false, groep: null },
      { id: "i2", tekstOrigineel: "200 ml room", optioneel: false, groep: null },
      { id: "i3", tekstOrigineel: "300 g gehakt", optioneel: false, groep: null },
    ],
    stappen: [{ tekst: { waarde: "Kook de pasta." } }, { tekst: { waarde: "Maak de saus." } }],
    macros: { perPortie: kcal === null ? null : { kcal: { waarde: kcal, herkomst: "geschat" }, eiwit: { waarde: 30, herkomst: "geschat" } } },
  };
}

// A test answer in the shape Gemini returns (not real model output).
const answer = (value) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 200 } });
const PROPOSAL = {
  ruilingen: [
    { origineelId: "i2", nieuw: "150 g magere kwark", uitleg: "Minder vet, meer eiwit; de saus blijft romig.", doelen: ["kcal", "eiwit"] },
    { origineelId: "i1", nieuw: "200 g courgetti", uitleg: "Minder koolhydraten.", doelen: ["kcal"] },
    { origineelId: "i3", nieuw: "300 g mager rundsgehakt", uitleg: "Minder vet.", doelen: ["kcal", "eiwit", "nonsense"] },
    { origineelId: null, nieuw: "1 rode paprika", uitleg: "Extra groente.", doelen: ["groente"] },
    { origineelId: "bestaat-niet", nieuw: "100 g tofu", uitleg: "x", doelen: [] },
  ],
  kleinerePortie: { factor: 0.5, uitleg: "Een iets kleinere portie." },
};

function memoryUsage(initial = []) {
  const store = { entries: initial };
  store.read = async () => store.entries;
  store.change = async (change) => {
    store.entries = change(store.entries).list.map(validateUsageEntry);
    return store.entries;
  };
  return store;
}

function memoryStore(current = recipe()) {
  const store = { variants: [], settingsList: [], saves: 0 };
  store.recipe = async (id) => (id === current.id ? current : null);
  store.settings = async () => store.settingsList;
  store.variant = async (receptId) => store.variants.find((variant) => variant.receptId === receptId) ?? null;
  store.saveVariant = async (variant) => {
    store.variants = setVariant(store.variants, variant).variants;
    store.saves += 1;
  };
  return store;
}

function service({ store = memoryStore(), usage = memoryUsage(), generate } = {}) {
  let calls = 0;
  const ai = createAiService({
    apiKey: "test",
    generate: async (model, body) => {
      calls += 1;
      return generate ? generate(model, body) : answer(PROPOSAL);
    },
    usage,
    store,
    uuid: () => VARIANT_ID,
    now: () => NOW,
  });
  return { ai, store, usage, calls: () => calls };
}

describe("verboden ruilingen", () => {
  it("pasta → courgetti is verboden, pasta → volkorenpasta niet", () => {
    expect(isForbidden("200 g spaghetti", "200 g courgetti", DEFAULT_RULES)).toBe(true);
    expect(isForbidden("200 g volkorenspaghetti", "100 g spaghetti + 150 g courgettespaghetti", DEFAULT_RULES)).toBe(true);
    expect(isForbidden("250 g Penne", "250 g groentepasta", DEFAULT_RULES)).toBe(true);
    expect(isForbidden("200 g spaghetti", "200 g volkorenspaghetti", DEFAULT_RULES)).toBe(false);
    // "pastasaus" is a sauce, not pasta.
    expect(isForbidden("400 g pastasaus", "400 g tomatensaus met courgette", DEFAULT_RULES)).toBe(false);
    expect(isForbidden("200 ml room", "150 g magere kwark", DEFAULT_RULES)).toBe(false);
  });

  it("een toevoeging is alleen verboden samen met een ruiling van de pasta", () => {
    const base = { recipe: recipe(), rules: DEFAULT_RULES, magKleinerePortie: false };
    const alone = parseHealthierAnswer(answer({ ruilingen: [{ origineelId: null, nieuw: "1 courgette", uitleg: "Extra groente.", doelen: ["groente"] }], kleinerePortie: null }), base);
    expect(alone).toMatchObject({ weggelaten: 0, ruilingen: [{ nieuw: "1 courgette" }] });
    const trick = parseHealthierAnswer(answer({ ruilingen: [
      { origineelId: "i1", nieuw: "100 g spaghetti", uitleg: "Halve portie pasta.", doelen: ["kcal"] },
      { origineelId: null, nieuw: "150 g courgetti", uitleg: "Aanvullen met groente.", doelen: ["groente"] },
    ], kleinerePortie: null }), base);
    expect(trick.weggelaten).toBe(1);
    expect(trick.ruilingen.map((entry) => entry.nieuw)).toEqual(["100 g spaghetti"]);
  });
});

describe("Gezonder maken: verzoek en antwoord", () => {
  it("stuurt alleen receptinhoud, met de verboden regels en ids", () => {
    const body = buildHealthierRequest({ recipe: recipe(), rules: DEFAULT_RULES, magKleinerePortie: false });
    const text = body.contents[0].parts[0].text;
    expect(text).toContain("[i2] 200 ml room");
    expect(text).toContain("Vervang nooit pasta, spaghetti");
    expect(text).toContain("ongeveer 900 kcal, 30 g eiwit");
    expect(text).toContain("Keuken: italiaans");
    expect(text).toContain("Stel GEEN kleinere portie voor");
    expect(text).not.toMatch(/@|https?:/);
    expect(body.generationConfig).toMatchObject({ responseMimeType: "application/json", temperature: 0.4 });
    expect(JSON.stringify(body.generationConfig.responseJsonSchema)).not.toMatch(/kcal"\s*:\s*\{\s*"type"\s*:\s*"number/);
  });

  it("Scenario: spaghetti → courgetti wordt weggelaten; onbekende ids en doelen vallen weg", () => {
    const result = parseHealthierAnswer(answer(PROPOSAL), { recipe: recipe(), rules: DEFAULT_RULES, magKleinerePortie: true });
    expect(result.weggelaten).toBe(1);
    expect(result.weggelatenNamen).toHaveLength(1);
    expect(result.weggelatenNamen[0]).toMatch(/→ .*courgetti/i);
    expect(result.ruilingen).toEqual([
      { id: "r1", origineelId: "i2", nieuw: "150 g magere kwark", uitleg: "Minder vet, meer eiwit; de saus blijft romig.", doelen: ["kcal", "eiwit"], aan: true },
      { id: "r2", origineelId: "i3", nieuw: "300 g mager rundsgehakt", uitleg: "Minder vet.", doelen: ["kcal", "eiwit"], aan: true },
      { id: "r3", origineelId: null, nieuw: "1 rode paprika", uitleg: "Extra groente.", doelen: ["groente"], aan: true },
    ]);
    // The factor stays between 0.6 and 0.9, and the smaller portion starts off.
    expect(result.kleinerePortie).toEqual({ factor: 0.6, uitleg: "Een iets kleinere portie.", aan: false });
  });

  it("hoogstens 6 ruilingen, te lange regels vallen weg, uitleg wordt ingekort", () => {
    const many = { ruilingen: Array.from({ length: 9 }, (_, index) => ({ origineelId: null, nieuw: `${index + 1} el kruiden`, uitleg: "x".repeat(300), doelen: [] })), kleinerePortie: null };
    many.ruilingen.unshift({ origineelId: null, nieuw: "y".repeat(121), uitleg: "", doelen: [] });
    const result = parseHealthierAnswer(answer(many), { recipe: recipe(), rules: DEFAULT_RULES, magKleinerePortie: false });
    expect(result.ruilingen).toHaveLength(6);
    expect(result.ruilingen[0].nieuw).toBe("1 el kruiden");
    expect(result.ruilingen[0].uitleg).toHaveLength(140);
  });

  it("geen JSON: een fout die als AI-fout getoond wordt", () => {
    expect(() => parseHealthierAnswer({ candidates: [{ content: { parts: [{ text: "Sorry" }] } }] }, { recipe: recipe(), rules: [], magKleinerePortie: false })).toThrow();
  });
});

describe("Gezonder maken: service", () => {
  it("Scenario: één aanroep, bewaard; opnieuw openen kost niets, opnieuw genereren wel", async () => {
    const { ai, store, usage, calls } = service();
    const first = await ai.healthier({ receptId: RECIPE_ID });
    expect(first.nieuw).toBe(true);
    expect(first.variant).toMatchObject({ id: VARIANT_ID, receptId: RECIPE_ID, basis: ingredientsHash(recipe().ingredienten), weggelaten: 1 });
    expect(first.gebruik).toMatchObject({ gebruikt: 1 });
    expect(store.saves).toBe(1);

    const again = await ai.healthier({ receptId: RECIPE_ID });
    expect(again).toMatchObject({ nieuw: false, gebruik: null });
    expect(calls()).toBe(1);

    await ai.healthier({ receptId: RECIPE_ID, opnieuw: true });
    expect(calls()).toBe(2);
    expect(usageSummary(usage.entries, "2026-12").gebruikt).toBe(2);
    expect(store.variants).toHaveLength(1);
  });

  it("Scenario: 500 kcal per portie krijgt nooit een kleinere portie, 900 kcal wel", async () => {
    const small = service({ store: memoryStore(recipe(500)) });
    expect((await small.ai.healthier({ receptId: RECIPE_ID })).variant.kleinerePortie).toBeNull();
    let prompt = "";
    const big = service({ store: memoryStore(recipe(900)), generate: (model, body) => { prompt = body.contents[0].parts[0].text; return answer(PROPOSAL); } });
    expect((await big.ai.healthier({ receptId: RECIPE_ID })).variant.kleinerePortie).toMatchObject({ factor: 0.6 });
    expect(prompt).toContain("Je MAG een kleinere portie voorstellen");
    // Unknown kcal: never.
    const unknown = service({ store: memoryStore(recipe(null)) });
    expect((await unknown.ai.healthier({ receptId: RECIPE_ID })).variant.kleinerePortie).toBeNull();
  });

  it("de drempel en de regels komen uit de instellingen", async () => {
    const store = memoryStore(recipe(900));
    store.settingsList = applySettingsOperations([], [{ type: "setThreshold", kcal: 1000 }, { type: "setForbidden", regels: [] }]).entries;
    const { ai } = service({ store });
    const { variant } = await ai.healthier({ receptId: RECIPE_ID });
    expect(variant.kleinerePortie).toBeNull();
    // Without rules, the courgetti swap is allowed.
    expect(variant.weggelaten).toBe(0);
    expect(variant.ruilingen.some((entry) => entry.nieuw === "200 g courgetti")).toBe(true);
  });

  it("Scenario: limiet bereikt of AI-fout: niets bewaard, een bewaard voorstel blijft", async () => {
    const limited = service({ usage: memoryUsage(setLimit([], 0).list) });
    await expect(limited.ai.healthier({ receptId: RECIPE_ID })).rejects.toMatchObject({ status: 429, code: "ai_limit" });
    expect(limited.calls()).toBe(0);
    expect(limited.store.saves).toBe(0);

    const failing = service({ generate: () => { throw upstreamError("down", { status: 503 }); } });
    await expect(failing.ai.healthier({ receptId: RECIPE_ID })).rejects.toThrow();
    expect(failing.store.saves).toBe(0);
    expect(usageSummary(failing.usage.entries, "2026-12")).toMatchObject({ gebruikt: 0, mislukt: 1 });

    // A stored proposal stays readable at the limit.
    const kept = service({ usage: memoryUsage(setLimit([], 1).list) });
    await kept.ai.healthier({ receptId: RECIPE_ID });
    expect((await kept.ai.healthier({ receptId: RECIPE_ID })).variant.id).toBe(VARIANT_ID);
    await expect(kept.ai.healthier({ receptId: RECIPE_ID, opnieuw: true })).rejects.toMatchObject({ code: "ai_limit" });
    expect(kept.store.variants).toHaveLength(1);
  });

  it("alleen verboden voorstellen: een duidelijke melding, niets bewaard", async () => {
    const { ai, store } = service({ generate: () => answer({ ruilingen: [PROPOSAL.ruilingen[1]], kleinerePortie: null }) });
    await expect(ai.healthier({ receptId: RECIPE_ID })).rejects.toMatchObject({ status: 422, code: "ai_no_variant", message: expect.stringMatching(/verboden/) });
    expect(store.saves).toBe(0);
  });

  it("zonder sleutel of met een onbekend recept", async () => {
    const store = memoryStore();
    const ai = createAiService({ apiKey: null, generate: async () => answer(PROPOSAL), usage: memoryUsage(), store, now: () => NOW });
    await expect(ai.healthier({ receptId: RECIPE_ID })).rejects.toMatchObject({ status: 503, code: "ai_not_configured" });
    await expect(service().ai.healthier({ receptId: "33333333-3333-4333-8333-333333333333" })).rejects.toMatchObject({ status: 404 });
    await expect(service().ai.healthier({ receptId: "../x" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("varianten.json", () => {
  const variant = () => validateVariant({
    id: VARIANT_ID, receptId: RECIPE_ID, gemaakt: "2026-12-15T10:00:00.000Z", model: "test", basis: "0a1b2c3d",
    ruilingen: [{ id: "r1", origineelId: "i2", nieuw: "150 g magere kwark", uitleg: "", doelen: ["kcal"], aan: true }],
    kleinerePortie: { factor: 0.8, uitleg: "", aan: false }, weggelaten: 0,
  });

  it("schakelaars en verwijderen; een schakelaar voor een ouder voorstel telt niet", () => {
    const list = [variant()];
    const off = applyVariantOperations(list, [{ type: "toggle", variantId: VARIANT_ID, ruilingId: "r1", aan: false }, { type: "toggle", variantId: VARIANT_ID, ruilingId: "portie", aan: true }]);
    expect(off.variants[0].ruilingen[0].aan).toBe(false);
    expect(off.variants[0].kleinerePortie.aan).toBe(true);
    expect(off.message).toMatch(/2 wijzigingen/);
    expect(applyVariantOperations(list, [{ type: "toggle", variantId: "44444444-4444-4444-8444-444444444444", ruilingId: "r1", aan: false }]).message).toBeNull();
    expect(applyVariantOperations(list, [{ type: "delete", receptId: RECIPE_ID }]).variants).toEqual([]);
    expect(() => applyVariantOperations(list, [{ type: "set", variant: variant() }])).toThrow(/Onbekende/);
    expect(() => applyVariantOperations(list, [{ type: "toggle", variantId: VARIANT_ID, ruilingId: "../", aan: true }])).toThrow();
  });

  it("valideert een bewaard voorstel", () => {
    expect(() => validateVariant({ ...variant(), basis: "x" })).toThrow();
    expect(() => validateVariant({ ...variant(), kleinerePortie: { factor: 0.3 } })).toThrow();
    expect(() => validateVariant({ ...variant(), ruilingen: Array.from({ length: 7 }, (_, index) => ({ id: `r${index}`, nieuw: "x" })) })).toThrow();
  });

  it("instellingen: regels en drempel worden gecontroleerd", () => {
    expect(validateSetting({ id: "portieDrempelKcal", waarde: 800 })).toEqual({ id: "portieDrempelKcal", waarde: 800 });
    expect(() => validateSetting({ id: "portieDrempelKcal", waarde: 100 })).toThrow(/tussen 300 en 2000/);
    expect(validateSetting({ id: "verbodenRuilingen", waarde: [{ id: "rijst", van: ["Rijst", "rijst"], naar: ["Bloemkoolrijst"], tekst: "" }] }))
      .toEqual({ id: "verbodenRuilingen", waarde: [{ id: "rijst", van: ["rijst"], naar: ["bloemkoolrijst"], tekst: null }] });
    expect(() => validateSetting({ id: "verbodenRuilingen", waarde: [{ id: "x", van: [], naar: ["y"] }] })).toThrow();
  });
});
