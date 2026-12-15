import { describe, expect, it } from "vitest";
import type { AiDraft, RecipeImportDraft } from "../types";
import { cleanCaptionLine, conceptBody, reviewFromAi, reviewFromImport, sameSource, splitRecipeText } from "./importText";

const ID = "00000000-0000-4000-8000-000000000001";

const CAPTION_WITH_HEADINGS = `Creamy pasta pesto 🍝 klaar in 15 minuten!

Ingrediënten (voor 2 personen):
• 200 g pasta
• 2 tbsp olive oil
• 1 teentje look
Voor de topping:
- 30 g parmezaan

Bereiding:
1️⃣ Kook de pasta al dente.
2️⃣ Bak de look in de olie
en voeg de pesto toe.
3️⃣ Meng alles en werk af met parmezaan.

#pasta #snelrecept #food`;

describe("splitRecipeText", () => {
  it("haalt emoji, opsommingstekens en hashtags weg", () => {
    expect(cleanCaptionLine("• 200 g pasta 🍝")).toBe("200 g pasta");
    expect(cleanCaptionLine("1️⃣ Kook de pasta")).toBe("1. Kook de pasta");
    expect(cleanCaptionLine("Lekker #pasta #food")).toBe("Lekker");
  });

  it("splitst een caption met kopjes in titel, ingrediënten, stappen en porties", () => {
    expect(splitRecipeText(CAPTION_WITH_HEADINGS)).toEqual({
      titel: "Creamy pasta pesto klaar in 15 minuten",
      ingredienten: ["200 g pasta", "2 tbsp olive oil", "1 teentje look", "Voor de topping:", "30 g parmezaan"],
      stappen: ["1. Kook de pasta al dente.", "2. Bak de look in de olie en voeg de pesto toe.", "3. Meng alles en werk af met parmezaan."],
      porties: 2,
    });
  });

  it("herkent ingrediënten en stappen ook zonder kopjes en laat praatjes weg", () => {
    const text = `Overnight oats met banaan
Mijn favoriete ontbijt van deze week, echt een aanrader!
50 g havermout
150 ml melk
een snufje kaneel
1. Meng de havermout met de melk en de kaneel in een potje.
2. Zet een nacht in de koelkast en werk af met banaan.
Volg mij voor meer recepten`;
    expect(splitRecipeText(text)).toEqual({
      titel: "Overnight oats met banaan",
      ingredienten: ["50 g havermout", "150 ml melk", "een snufje kaneel"],
      stappen: ["1. Meng de havermout met de melk en de kaneel in een potje.", "2. Zet een nacht in de koelkast en werk af met banaan."],
      porties: null,
    });
  });

  it("stopt de ingrediëntenlijst waar de zinnen beginnen als er geen kopje voor de bereiding is", () => {
    const text = "Ingredients\n1 cup flour\n2 eggs\nWhisk the flour and the eggs together until smooth and let it rest.\nBake in a hot pan for two minutes per side.";
    const split = splitRecipeText(text);
    expect(split.ingredienten).toEqual(["1 cup flour", "2 eggs"]);
    expect(split.stappen).toHaveLength(2);
  });

  it("verzint niets als er geen recept in de tekst staat", () => {
    expect(splitRecipeText("Wat een dag! Morgen meer 😍 #vlog")).toEqual({ titel: "Wat een dag! Morgen meer", ingredienten: [], stappen: [], porties: null });
  });
});

describe("reviewFromImport", () => {
  const draft = (overrides: Partial<RecipeImportDraft> = {}): RecipeImportDraft => ({
    bron: { type: "dagelijksekost", url: "https://dagelijksekost.vrt.be/gerechten/test", auteur: "Test Kok" },
    titel: "Testgerecht",
    ingredienten: ["400 g pasta", "1 cup melk"],
    stappen: ["Kook de pasta.", "Bak op 350°F."],
    porties: 4,
    tijden: { voorbereiding: 20, totaal: 70 },
    fotoUrl: "https://cdn.example.org/foto.jpg",
    tekst: null,
    gestructureerd: true,
    melding: null,
    ...overrides,
  });

  it("Scenario: Dagelijkse Kost-link: alles uit de bron krijgt het label bron, omrekeningen omgerekend", () => {
    const { recipe, fotoUrl } = reviewFromImport(draft(), "", "", ID);
    expect(recipe.titel).toEqual({ waarde: "Testgerecht", herkomst: "bron" });
    expect(recipe.porties).toEqual({ waarde: 4, herkomst: "bron" });
    expect(recipe.tijden.totaal).toEqual({ waarde: 70, herkomst: "bron" });
    expect(recipe.bron).toEqual({ type: "dagelijksekost", url: "https://dagelijksekost.vrt.be/gerechten/test", auteur: "Test Kok", geimporteerdOp: null });
    expect(recipe.ingredienten[0].hoeveelheid).toEqual({ waarde: 400, herkomst: "bron" });
    expect(recipe.ingredienten[1].hoeveelheid).toEqual({ waarde: 240, herkomst: "omgerekend", origineel: "1 cup" });
    expect(recipe.stappen[1].tekst).toEqual({ waarde: "Bak op 175 °C.", herkomst: "omgerekend", origineel: "Bak op 350°F." });
    expect(fotoUrl).toBe("https://cdn.example.org/foto.jpg");
  });

  it("Scenario: caption met 2 tbsp olive oil wordt 30 ml olijfolie… met het label omgerekend", () => {
    const instagram = draft({ bron: { type: "instagram", url: "https://www.instagram.com/p/abc/", auteur: null }, titel: null, ingredienten: [], stappen: [], porties: null, tijden: { voorbereiding: null, totaal: null }, fotoUrl: null, gestructureerd: false });
    const { recipe, tekst } = reviewFromImport(instagram, CAPTION_WITH_HEADINGS, "", ID);
    const oil = recipe.ingredienten.find((ingredient) => ingredient.naam.waarde === "olijfolie");
    expect(oil?.hoeveelheid).toEqual({ waarde: 30, herkomst: "omgerekend", origineel: "2 tbsp" });
    expect(oil?.naam).toEqual({ waarde: "olijfolie", herkomst: "vertaald", origineel: "olive oil" });
    expect(recipe.ingredienten.find((ingredient) => ingredient.naam.waarde === "parmezaan")?.groep).toBe("Voor de topping");
    expect(recipe.stappen).toHaveLength(3);
    expect(recipe.porties).toEqual({ waarde: 2, herkomst: "bron" });
    expect(recipe.bron.url).toBe("https://www.instagram.com/p/abc/");
    expect(tekst).toBe(CAPTION_WITH_HEADINGS);
  });

  it("gebruikt de getypte link als bron als die niet opgehaald werd, en zonder titel blijft de titel leeg", () => {
    const { recipe } = reviewFromImport(null, "200 g rijst", "https://www.tiktok.com/@kok/video/1", ID);
    expect(recipe.bron.type).toBe("tiktok");
    expect(recipe.titel).toEqual({ waarde: "", herkomst: "handmatig" });
    const pasted = reviewFromImport(null, "Rijst\n200 g rijst", "", ID).recipe;
    expect(pasted.bron).toMatchObject({ type: "tekst", url: null });
  });

  it("bewaart voor later beoordelen het recept zonder foto, met de bronteksten", () => {
    const review = reviewFromImport(draft(), "", "", ID);
    const body = conceptBody({ ...review.recipe, foto: { pad: "x", herkomst: "bron" } }, review);
    expect(body.concept.recept.foto).toBeNull();
    expect(body.concept.fotoUrl).toBe("https://cdn.example.org/foto.jpg");
  });
});

describe("sameSource", () => {
  it("herkent dezelfde link met of zonder www, slash of parameters", () => {
    expect(sameSource("https://www.example.org/recept/", "http://example.org/recept?utm_source=x")).toBe(true);
    expect(sameSource("https://example.org/a", "https://example.org/b")).toBe(false);
    expect(sameSource(null, null)).toBe(false);
  });
});

describe("reviewFromAi", () => {
  // Test values, not real model output.
  const ai: AiDraft = {
    titel: "Testbowl", porties: 2, tijden: { voorbereiding: null, totaal: 20 },
    ingredienten: ["1 cup rice", "200 g kipfilet"], stappen: ["Kook de rijst."],
    geschat: { porties: "midden" }, keuken: { naam: "aziatisch", betrouwbaarheid: "midden" }, afgekapt: false,
  };

  it("Scenario: aangevulde velden tonen geschat met een betrouwbaarheid", () => {
    const review = reviewFromAi(ai, null, "caption", "https://www.instagram.com/reel/test/", "00000000-0000-4000-8000-000000000009");
    expect(review.recipe.titel).toEqual({ waarde: "Testbowl", herkomst: "bron" });
    expect(review.recipe.porties).toEqual({ waarde: 2, herkomst: "geschat", betrouwbaarheid: "midden" });
    expect(review.recipe.tijden.totaal).toEqual({ waarde: 20, herkomst: "bron" });
    // The app converts units itself: a cup of a dry ingredient becomes an estimated weight.
    expect(review.recipe.ingredienten[0].hoeveelheid).toMatchObject({ waarde: 185, herkomst: "geschat", origineel: "1 cup" });
    expect(review.recipe.ingredienten[0].eenheid).toMatchObject({ waarde: "g", herkomst: "omgerekend" });
    expect(review.recipe.bron).toMatchObject({ type: "instagram", url: "https://www.instagram.com/reel/test/" });
    expect(review.suggestie).toEqual({ naam: "aziatisch", betrouwbaarheid: "midden" });
    expect(review.melding).toMatch(/Gelezen met AI/);
  });

  it("Scenario: de AI geeft de Nederlandse naam, merknamen blijven staan", () => {
    const review = reviewFromAi({
      ...ai,
      ingredienten: ["1 cup rice", "200 g Philadelphia cream cheese", "200 g kipfilet"],
      namenNl: { "1 cup rice": "rijst", "200 g Philadelphia cream cheese": "Philadelphia roomkaas" },
    }, null, "caption", "", "00000000-0000-4000-8000-000000000010");
    const [rice, cheese, chicken] = review.recipe.ingredienten;
    expect(rice.naam).toEqual({ waarde: "rijst", herkomst: "vertaald", origineel: "rice" });
    expect(cheese.naam).toEqual({ waarde: "Philadelphia roomkaas", herkomst: "vertaald", origineel: "Philadelphia cream cheese" });
    expect(chicken.naam).toEqual({ waarde: "kipfilet", herkomst: "bron" });
  });

  it("Scenario: de AI vertaalt de stappen; het origineel blijft bewaard", () => {
    const review = reviewFromAi({
      ...ai,
      stappen: ["Boil the rice.", "Bake at 400°F for 20 minutes."],
      stappenNl: ["Kook de rijst.", "Bak 20 minuten op 400°F."],
    }, null, "caption", "", "00000000-0000-4000-8000-000000000011");
    const [first, second] = review.recipe.stappen;
    expect(first.tekst).toEqual({ waarde: "Kook de rijst.", herkomst: "vertaald", origineel: "Boil the rice." });
    expect(second.tekst.herkomst).toBe("vertaald");
    expect(second.tekst.waarde).toBe("Bak 20 minuten op 205 °C.");
    expect(second.tekst.origineel).toBe("Bake at 400°F for 20 minutes.");
    // Not as many steps: the source steps stay.
    const kept = reviewFromAi({ ...ai, stappen: ["Boil the rice."], stappenNl: ["Kook.", "Extra."] }, null, "c", "", "00000000-0000-4000-8000-000000000012");
    expect(kept.recipe.stappen[0].tekst).toEqual({ waarde: "Boil the rice.", herkomst: "bron" });
  });
});
