import { describe, expect, it, vi } from "vitest";
import {
  cleanText,
  createRecipeImporter,
  draftFromJsonLd,
  findJsonLdRecipe,
  imageType,
  instructionLines,
  isoMinutes,
  sourceTypeOf,
  yieldNumber,
} from "./recipe-import.js";
import { isPublicAddress, parsePublicUrl, safeFetch } from "./safe-fetch.js";
import { createServer } from "node:http";

// Synthetic test pages with the same structure as real recipe pages (a site graph in one
// JSON-LD block and the Recipe in a second one, as on dagelijksekost.vrt.be).
const RECIPE_PAGE = `<!doctype html><html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Testsite"}]}</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Recipe","name":"Testgerecht met saus &amp; kruiden",
 "image":"https://cdn.example.org/foto_1500x1125","author":{"@type":"Person","name":"Test Kok"},
 "totalTime":"PT1H10M","prepTime":"PT20M","recipeYield":"4 personen",
 "recipeIngredient":["400 g pasta","2 eetlepel olijfolie","1 cup melk","snuifje zout"],
 "recipeInstructions":[{"@type":"HowToStep","text":"Kook de pasta."},{"@type":"HowToStep","text":"Bak op 350°F &amp; serveer."}]}
</script></head><body></body></html>`;

const page = (body, { status = 200, url = "https://www.example.org/recept", contentType = "text/html; charset=utf-8" } = {}) => ({ url, status, contentType, body: Buffer.from(body) });

describe("recipe import: reading recipe pages", () => {
  it("herkent de bron van een link", () => {
    expect(sourceTypeOf(new URL("https://www.instagram.com/p/abc/"))).toBe("instagram");
    expect(sourceTypeOf(new URL("https://vm.tiktok.com/ZMabc/"))).toBe("tiktok");
    expect(sourceTypeOf(new URL("https://www.tiktokv.com/share/video/7312345678901234567/"))).toBe("tiktok");
    expect(sourceTypeOf(new URL("https://dagelijksekost.vrt.be/gerechten/x"))).toBe("dagelijksekost");
    expect(sourceTypeOf(new URL("https://www.example.org/x"))).toBe("website");
  });

  it("vindt het Recipe-blok, ook na een ander JSON-LD-blok of in een @graph", () => {
    expect(findJsonLdRecipe(RECIPE_PAGE).name).toContain("Testgerecht");
    const graph = `<script type='application/ld+json'>{"@graph":[{"@type":"WebPage"},{"@type":["Recipe","NewsArticle"],"name":"In graph"}]}</script>`;
    expect(findJsonLdRecipe(graph).name).toBe("In graph");
    expect(findJsonLdRecipe(`<script type="application/ld+json">{kapot</script>`)).toBeNull();
  });

  it("leest tijden, porties en tekst", () => {
    expect(isoMinutes("PT1H10M")).toBe(70);
    expect(isoMinutes("PT45M")).toBe(45);
    expect(isoMinutes("P0D")).toBeNull();
    expect(isoMinutes("1 uur")).toBeNull();
    expect(yieldNumber("4 personen")).toBe(4);
    expect(yieldNumber(["6", "6 porties"])).toBe(6);
    expect(yieldNumber("enkele")).toBeNull();
    expect(cleanText("<b>Saus</b> &amp;&nbsp;kruiden &#8211; klaar", 100)).toBe("Saus & kruiden – klaar");
  });

  it("leest stappen als tekst, als lijst, als HowToStep en in secties", () => {
    expect(instructionLines("Stap een.<br>Stap twee.\nStap drie.")).toEqual(["Stap een.", "Stap twee.", "Stap drie."]);
    expect(instructionLines([{ "@type": "HowToSection", name: "Saus", itemListElement: [{ "@type": "HowToStep", text: "Roer." }] }, "Serveer."])).toEqual(["Roer.", "Serveer."]);
  });

  it("maakt een concept uit de receptgegevens, zonder iets te verzinnen", () => {
    const draft = draftFromJsonLd(findJsonLdRecipe(RECIPE_PAGE), new URL("https://www.example.org/recept"));
    expect(draft).toEqual({
      titel: "Testgerecht met saus & kruiden",
      auteur: "Test Kok",
      ingredienten: ["400 g pasta", "2 eetlepel olijfolie", "1 cup melk", "snuifje zout"],
      stappen: ["Kook de pasta.", "Bak op 350°F & serveer."],
      porties: 4,
      tijden: { voorbereiding: 20, totaal: 70 },
      fotoUrl: "https://cdn.example.org/foto_1500x1125",
    });
    // Missing values stay empty.
    expect(draftFromJsonLd({ name: "Kaal" }, new URL("https://example.org/"))).toMatchObject({ porties: null, tijden: { voorbereiding: null, totaal: null }, fotoUrl: null, ingredienten: [], stappen: [] });
  });

  it("herkent foto's aan hun eerste bytes", () => {
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("image/jpeg");
    expect(imageType(Buffer.from("\x89PNG\r\n\x1a\n0000", "latin1"))).toBe("image/png");
    expect(imageType(Buffer.from("<html>"))).toBeNull();
  });
});

describe("recipe import: links", () => {
  it("Scenario: Dagelijkse Kost-link: titel, ingrediënten, stappen, porties en foto komen uit de bron", async () => {
    const fetchPage = vi.fn(async () => page(RECIPE_PAGE, { url: "https://dagelijksekost.vrt.be/gerechten/test" }));
    const importer = createRecipeImporter({ fetchPage, fetchJson: vi.fn() });
    const draft = await importer.importUrl("https://dagelijksekost.vrt.be/gerechten/test#kookmodus");
    expect(draft).toMatchObject({
      bron: { type: "dagelijksekost", url: "https://dagelijksekost.vrt.be/gerechten/test", auteur: "Test Kok" },
      titel: "Testgerecht met saus & kruiden",
      porties: 4,
      gestructureerd: true,
      melding: null,
    });
    expect(draft.ingredienten).toHaveLength(4);
  });

  it("geeft een pagina zonder receptgegevens terug met de titel en een vraag om te plakken", async () => {
    const html = `<html><head><title>Mijn blog</title><meta property="og:title" content="Lekkere soep"><meta property="og:image" content="/img/soep.jpg"></head></html>`;
    const importer = createRecipeImporter({ fetchPage: async () => page(html), fetchJson: vi.fn() });
    const draft = await importer.importUrl("https://www.example.org/recept");
    expect(draft).toMatchObject({ titel: "Lekkere soep", fotoUrl: "https://www.example.org/img/soep.jpg", gestructureerd: false, ingredienten: [] });
    expect(draft.melding).toMatch(/plak/);
  });

  it("Scenario: Instagram-link: haalt niets op en vraagt meteen om de caption", async () => {
    const fetchPage = vi.fn();
    const importer = createRecipeImporter({ fetchPage, fetchJson: vi.fn() });
    const draft = await importer.importUrl("https://www.instagram.com/reel/abc123/?igsh=dGVzdA==");
    expect(fetchPage).not.toHaveBeenCalled();
    expect(draft.bron).toEqual({ type: "instagram", url: "https://www.instagram.com/reel/abc123/", auteur: null });
    expect(draft.melding).toMatch(/caption/);
  });

  it("Scenario: TikTok-link: gebruikt de caption uit oEmbed", async () => {
    const fetchJson = vi.fn(async () => ({ title: "Pasta pesto\n200 g pasta\n#food", author_name: "kok", thumbnail_url: "https://p16.example.com/cover.jpg" }));
    const importer = createRecipeImporter({ fetchPage: vi.fn(), fetchJson });
    const draft = await importer.importUrl("https://www.tiktok.com/@kok/video/7312345678901234567?is_from_webapp=1&sender_device=pc");
    expect(fetchJson.mock.calls[0][0]).toBe(`https://www.tiktok.com/oembed?url=${encodeURIComponent("https://www.tiktok.com/@kok/video/7312345678901234567")}`);
    expect(draft).toMatchObject({ bron: { type: "tiktok", url: "https://www.tiktok.com/@kok/video/7312345678901234567", auteur: "kok" }, tekst: "Pasta pesto\n200 g pasta\n#food", fotoUrl: "https://p16.example.com/cover.jpg" });
  });

  it("Scenario: TikTok-link uit een data-export: zet tiktokv.com/share om naar een link die oEmbed kent", async () => {
    const fetchPage = vi.fn();
    const fetchJson = vi.fn(async () => ({ title: "Wraps\n2 tortilla's", author_name: "Kok", author_unique_id: "kok.test" }));
    const importer = createRecipeImporter({ fetchPage, fetchJson });
    const draft = await importer.importUrl("https://www.tiktokv.com/share/video/7312345678901234567/");
    expect(fetchPage).not.toHaveBeenCalled();
    expect(fetchJson.mock.calls[0][0]).toBe(`https://www.tiktok.com/oembed?url=${encodeURIComponent("https://www.tiktok.com/@/video/7312345678901234567")}`);
    expect(draft.bron).toEqual({ type: "tiktok", url: "https://www.tiktok.com/@kok.test/video/7312345678901234567", auteur: "Kok" });
    // Without caption or maker the link stays in the form oEmbed accepted.
    const bare = await createRecipeImporter({ fetchPage, fetchJson: async () => ({ type: "video" }) }).importUrl("https://m.tiktok.com/v/7312345678901234567.html");
    expect(bare.bron.url).toBe("https://www.tiktok.com/@/video/7312345678901234567");
    expect(bare.tekst).toBeNull();
  });

  it("Scenario: TikTok zonder caption: de link blijft bewaard en de app vraagt om te plakken", async () => {
    const fetchPage = vi.fn(async () => page("<html></html>", { url: "https://www.tiktok.com/@kok/video/7312345678901234567?_t=abc" }));
    const importer = createRecipeImporter({ fetchPage, fetchJson: async () => ({ type: "video", html: "<iframe>" }) });
    const draft = await importer.importUrl("https://vm.tiktok.com/ZMabc/");
    expect(draft.bron.url).toBe("https://www.tiktok.com/@kok/video/7312345678901234567");
    expect(draft.tekst).toBeNull();
    expect(draft.melding).toMatch(/plak/);
  });

  it("geeft een duidelijke fout bij een verdwenen of geblokkeerde pagina", async () => {
    const gone = createRecipeImporter({ fetchPage: async () => page("", { status: 404 }), fetchJson: vi.fn() });
    await expect(gone.importUrl("https://www.example.org/x")).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/bestaat niet/) });
    const blocked = createRecipeImporter({ fetchPage: async () => page("", { status: 403 }), fetchJson: vi.fn() });
    await expect(blocked.importUrl("https://www.example.org/x")).rejects.toMatchObject({ status: 400, code: "blocked" });
    const pdf = createRecipeImporter({ fetchPage: async () => page("%PDF", { contentType: "application/pdf" }), fetchJson: vi.fn() });
    await expect(pdf.importUrl("https://www.example.org/x.pdf")).rejects.toMatchObject({ status: 400 });
  });
});

describe("safe fetch: only public addresses", () => {
  it("weigert private, lokale en gereserveerde adressen", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:a00:1", "::ffff:7f00:1"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPublicAddress(address), address).toBe(true);
    expect(isPublicAddress("niet-een-ip")).toBe(false);
  });

  it("aanvaardt alleen gewone http(s)-links naar een publieke host", () => {
    expect(parsePublicUrl(" https://www.example.org/recept#stap ").toString()).toBe("https://www.example.org/recept");
    for (const raw of ["ftp://example.org/", "file:///etc/passwd", "https://user:pw@example.org/", "https://example.org:8443/", "http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://169.254.169.254/latest", "http://printer.local/", "http://intranet/", "geen link"]) {
      expect(() => parsePublicUrl(raw), raw).toThrow(expect.objectContaining({ status: 400 }));
    }
  });

  it("maakt geen verbinding met een server op het eigen toestel", async () => {
    const hits = vi.fn();
    const server = createServer((request, response) => {
      hits();
      response.end("geheim");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      await expect(safeFetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({ status: 400 });
      await expect(safeFetch(`http://127.0.0.1/`)).rejects.toMatchObject({ status: 400 });
      // A host name that resolves to this machine is stopped at the DNS lookup.
      await expect(safeFetch(`http://localhost./`)).rejects.toMatchObject({ status: 502, kind: "network" });
      expect(hits).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });
});
