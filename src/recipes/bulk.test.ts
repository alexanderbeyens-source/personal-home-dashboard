import { describe, expect, it } from "vitest";
import type { Recipe, RecipeConcept, RecipeImportDraft } from "../types";
import { bulkLink, bulkOutcome, isLinkOnly, linksFromExport, linksFromFile, linksFromText, planBulk, provisionalTitle, sourceKey } from "./bulk";

// Test data only: the shapes of the exports, with made-up links.
const instagramExport = {
  saved_saved_media: [
    { title: "kok.test", string_map_data: { "Saved on": { href: "https://www.instagram.com/reel/AAAAA1/", timestamp: 1709460000 } } },
    { title: "bakker_test", string_map_data: { "Saved on": { href: "https://www.instagram.com/p/BBBBB2/", timestamp: 1709546400 } } },
  ],
};
const tiktokExport = {
  "Your Activity": {
    "Watch History": { VideoList: [{ Date: "2024-03-01 10:00:00", Link: "https://www.tiktokv.com/share/video/7000000000000000009/" }] },
    "Favorite Videos": { FavoriteVideoList: [
      { Date: "2024-03-03 10:11:12", Link: "https://www.tiktokv.com/share/video/7000000000000000001/" },
      { Date: "2024-03-04 08:00:00", Link: "https://www.tiktokv.com/share/video/7000000000000000002/" },
    ] },
  },
};

const draft = (changes: Partial<RecipeImportDraft> = {}): RecipeImportDraft => ({
  bron: { type: "tiktok", url: "https://www.tiktok.com/@/video/7000000000000000001", auteur: null },
  titel: null, ingredienten: [], stappen: [], porties: null, tijden: { voorbereiding: null, totaal: null },
  fotoUrl: null, tekst: null, gestructureerd: false, melding: null,
  ...changes,
});

describe("bulk import: links from exports", () => {
  it("leest opgeslagen Instagram-posts met maker en datum", () => {
    expect(linksFromExport(instagramExport)).toEqual([
      { url: "https://www.instagram.com/reel/AAAAA1/", type: "instagram", key: "instagram:AAAAA1", auteur: "kok.test", bewaardOp: "2024-03-03" },
      { url: "https://www.instagram.com/p/BBBBB2/", type: "instagram", key: "instagram:BBBBB2", auteur: "bakker_test", bewaardOp: "2024-03-04" },
    ]);
  });

  it("leest alleen de favoriete TikTok-video's, niet de kijkgeschiedenis", () => {
    const links = linksFromExport(tiktokExport);
    expect(links.map((link) => [link.key, link.bewaardOp])).toEqual([["tiktok:7000000000000000001", "2024-03-03"], ["tiktok:7000000000000000002", "2024-03-04"]]);
  });

  it("leest geplakte links en de TXT-export van TikTok", () => {
    const text = "Date: 2024-03-03 10:11:12\nLink: https://www.tiktokv.com/share/video/7000000000000000001/\n\nKijk: https://dagelijksekost.vrt.be/gerechten/test.\nhttps://www.instagram.com/kok.test/ (profiel)\ngeen link";
    expect(linksFromText(text).map((link) => [link.type, link.key, link.bewaardOp])).toEqual([
      ["tiktok", "tiktok:7000000000000000001", "2024-03-03"],
      ["website", "dagelijksekost.vrt.be/gerechten/test", "2024-03-03"],
    ]);
    expect(linksFromFile(JSON.stringify(tiktokExport))).toHaveLength(2);
    expect(linksFromFile("{ geen json https://www.instagram.com/p/CCCCC3/")).toHaveLength(1);
  });

  it("herkent dezelfde video of post in elke vorm van de link", () => {
    expect(sourceKey("https://www.tiktok.com/@kok/video/7000000000000000001?_t=x")).toBe(sourceKey("https://www.tiktokv.com/share/video/7000000000000000001/"));
    expect(sourceKey("https://m.tiktok.com/v/7000000000000000001.html")).toBe("tiktok:7000000000000000001");
    expect(sourceKey("https://instagram.com/reel/AAAAA1?igsh=y")).toBe("instagram:AAAAA1");
    expect(bulkLink("javascript:alert(1)")).toBeNull();
    expect(bulkLink("https://www.tiktok.com/@kok")).toBeNull();
    expect(bulkLink("https://vm.tiktok.com/ZMabc/")?.type).toBe("tiktok");
  });
});

describe("bulk import: plan and outcome", () => {
  const recipe = { bron: { url: "https://www.tiktok.com/@kok/video/7000000000000000001" } } as Recipe;
  const concept = { recept: { bron: { url: "https://www.instagram.com/p/BBBBB2/" } } } as RecipeConcept;

  it("slaat over wat al in je recepten of de wachtrij staat, en dubbele links", () => {
    const links = [...linksFromExport(tiktokExport), ...linksFromExport(instagramExport), ...linksFromExport(instagramExport)];
    const plan = planBulk(links, [recipe], [concept]);
    expect(plan.nieuw.map((link) => link.key)).toEqual(["tiktok:7000000000000000002", "instagram:AAAAA1"]);
    expect(plan).toMatchObject({ alAanwezig: 2, dubbel: 2, teVeel: 0, perType: { tiktok: 1, instagram: 1, website: 0 } });
  });

  it("maakt een concept met het recept uit een caption met ingrediënten", () => {
    const link = linksFromExport(tiktokExport)[0];
    const outcome = bulkOutcome(link, draft({ tekst: "Wraps met kip\n\nIngrediënten:\n2 tortilla's\n200 g kip\n\nBereiding:\n1. Bak de kip.", melding: "De caption komt van TikTok." }), null, "00000000-0000-4000-8000-000000000001");
    expect(outcome.soort).toBe("recept");
    if (outcome.soort !== "recept") return;
    expect(outcome.review.recipe.titel).toEqual({ waarde: "Wraps met kip", herkomst: "bron" });
    expect(outcome.review.recipe.ingredienten).toHaveLength(2);
    expect(outcome.review.melding).toMatch(/TikTok/);
  });

  it("Scenario: video zonder tekstrecept wordt overgeslagen, tenzij je die links wilt bewaren", () => {
    const link = linksFromExport(tiktokExport)[0];
    const spoken = draft({ tekst: "Mijn favoriete pasta! Recept in de video #food" });
    expect(bulkOutcome(link, spoken, null, "00000000-0000-4000-8000-000000000002")).toMatchObject({ soort: "geen-recept", titel: "Mijn favoriete pasta! Recept in de video" });
    const kept = bulkOutcome(link, spoken, null, "00000000-0000-4000-8000-000000000002", true);
    expect(kept.soort).toBe("alleen-link");
    if (kept.soort === "alleen-link") expect(kept.review.recipe.stappen).toEqual([]);
  });

  it("Scenario: Instagram en TikTok zonder caption worden een concept met alleen de link", () => {
    const link = linksFromExport(instagramExport)[0];
    const outcome = bulkOutcome(link, draft({ bron: { type: "instagram", url: link.url, auteur: null } }), null, "00000000-0000-4000-8000-000000000003");
    expect(outcome.soort).toBe("alleen-link");
    if (outcome.soort !== "alleen-link") return;
    expect(outcome.review.recipe.titel).toEqual({ waarde: "Instagram-post van @kok.test (bewaard op 3 maart 2024)", herkomst: "geschat", betrouwbaarheid: "laag" });
    expect(outcome.review.recipe.bron).toMatchObject({ type: "instagram", url: link.url, auteur: "kok.test" });
    expect(outcome.review.melding).toMatch(/Tekst of screenshot toevoegen/);
    expect(isLinkOnly({ recept: outcome.review.recipe })).toBe(true);
  });

  it("meldt een mislukte link zonder concept", () => {
    const link = linksFromExport(tiktokExport)[1];
    expect(bulkOutcome(link, null, "Deze link kon nu niet opgehaald worden.", "00000000-0000-4000-8000-000000000004")).toEqual({ soort: "mislukt", link, fout: "Deze link kon nu niet opgehaald worden." });
    expect(provisionalTitle({ ...link, bewaardOp: null }, null)).toBe("TikTok-video");
  });
});
