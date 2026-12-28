import { describe, expect, it, vi } from "vitest";
import { ingredientsHash } from "./healthier.js";
import {
  MAX_PHOTO_BYTES,
  applyConceptOperation,
  sourceKey,
  applyOperation,
  createRecipesService,
  decodePhoto,
  findDuplicate,
  photoType,
  recipesConfigFromEnv,
  serializeRecipes,
  validateConcept,
  validateRecipe,
} from "./recipes.js";

const NOW = Date.parse("2026-12-15T10:00:00Z");
const NOW_ISO = new Date(NOW).toISOString();
let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

const recipe = (overrides = {}) => ({
  id: uuid(),
  titel: { waarde: "Pasta ragù", herkomst: "handmatig" },
  porties: { waarde: 4, herkomst: "handmatig" },
  ingredienten: [
    { id: "i1", tekstOrigineel: "1 cup melk", naam: { waarde: "melk", herkomst: "handmatig" }, hoeveelheid: { waarde: 240, herkomst: "omgerekend", origineel: "1 cup" }, eenheid: { waarde: "ml", herkomst: "omgerekend", origineel: "cup" } },
    { id: "i2", tekstOrigineel: "1 ui", naam: { waarde: "ui", herkomst: "handmatig" }, hoeveelheid: { waarde: 1, herkomst: "handmatig" } },
  ],
  stappen: [{ tekst: { waarde: "Bak 25 min op 175 °C.", herkomst: "omgerekend", origineel: "Bak 25 min op 350°F." } }],
  gegeten: true,
  ...overrides,
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(50, 2)]);

// In-memory stand-in for the GitHub Contents API of one directory, with sha checks like GitHub.
function fakeGithub(initialRecipes = null) {
  const files = new Map();
  let version = 0;
  if (initialRecipes) files.set("recepten.json", { content: Buffer.from(serializeRecipes(initialRecipes)), sha: `sha-${++version}` });
  const state = { files, puts: [], deletes: [], beforePut: null, large: false };
  const github = async (method, path, body) => {
    if (method === "PUT" && state.beforePut && path === "recepten.json") {
      const hook = state.beforePut;
      state.beforePut = null;
      hook(state);
    }
    const file = files.get(path);
    if (method === "GET") {
      if (!file) return { status: 404, json: { message: "Not Found" } };
      if (state.large && path === "recepten.json") return { status: 200, json: { content: "", encoding: "none", size: file.content.length, sha: file.sha } };
      return { status: 200, json: { content: file.content.toString("base64"), sha: file.sha } };
    }
    if (method === "DELETE") {
      state.deletes.push(path);
      if (!file || body.sha !== file.sha) return { status: 409, json: {} };
      files.delete(path);
      return { status: 200, json: {} };
    }
    state.puts.push({ path, body });
    if (!file && body.sha) return { status: 404, json: {} };
    if (file && !body.sha) return { status: 422, json: {} };
    if (file && body.sha !== file.sha) return { status: 409, json: {} };
    files.set(path, { content: Buffer.from(body.content, "base64"), sha: `sha-${++version}` });
    return { status: file ? 200 : 201, json: {} };
  };
  const blob = async (sha) => {
    const file = [...files.values()].find((entry) => entry.sha === sha);
    return file ? { status: 200, json: { content: file.content.toString("base64") } } : { status: 404, json: {} };
  };
  const recipes = () => JSON.parse(files.get("recepten.json").content.toString("utf8")).recipes;
  const service = (options = {}) => createRecipesService({ github, blob, now: () => NOW, uuid, ...options });
  return { github, blob, state, recipes, service };
}

describe("recipesConfigFromEnv", () => {
  it("hergebruikt het token en de repo van de data-repository", () => {
    expect(recipesConfigFromEnv({})).toBeNull();
    expect(recipesConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/northstar-data" })).toEqual({ token: "t", repo: "me/northstar-data", dir: "recepten" });
    expect(recipesConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data", GITHUB_DATA_RECIPES_DIR: "eten/recepten/" }).dir).toBe("eten/recepten");
    expect(() => recipesConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data", GITHUB_DATA_RECIPES_DIR: "../x" })).toThrow(expect.objectContaining({ code: "invalid_config" }));
  });
});

describe("gegeten en nog te proberen", () => {
  it("BR-REC-48: een ouder recept zonder status telt als gegeten, nooit gemaakt", () => {
    const { gegeten, ...old } = recipe();
    expect(validateRecipe(old)).toMatchObject({ gegeten: true, gemaakt: { laatst: null, aantal: 0 } });
  });

  it("BR-REC-49: bij toevoegen kies je zelf of je het al gegeten hebt", () => {
    const { gegeten, ...unchosen } = recipe();
    expect(() => applyOperation([], { type: "add", recipe: unchosen }, NOW_ISO)).toThrow(/al gegeten/);
    expect(applyOperation([], { type: "add", recipe: recipe({ gegeten: false }) }, NOW_ISO).recipes[0].gegeten).toBe(false);
  });

  it("BR-REC-49: een score of een keer gemaakt kan alleen bij gegeten", () => {
    expect(() => validateRecipe(recipe({ gegeten: false, score: 8 }))).toThrow(/pas als je het recept gegeten/);
    expect(() => validateRecipe(recipe({ gegeten: false, gemaakt: { laatst: "2026-12-01", aantal: 1 } }))).toThrow(/gemaakt/);
    expect(() => validateRecipe(recipe({ gemaakt: { laatst: "2026-02-30", aantal: 1 } }))).toThrow(/datum/);
    expect(validateRecipe(recipe({ gemaakt: { laatst: "2026-12-01", aantal: 0 } })).gemaakt).toEqual({ laatst: "2026-12-01", aantal: 1 });
  });

  it("BR-REC-51: vandaag gemaakt telt één keer per dag, zet gegeten en neemt een score mee", () => {
    const start = applyOperation([], { type: "add", recipe: recipe({ gegeten: false }) }, NOW_ISO).recipes;
    const id = start[0].id;
    const once = applyOperation(start, { type: "made", id, score: 8.5 }, NOW_ISO);
    expect(once.recipes[0]).toMatchObject({ gegeten: true, score: 8.5, gemaakt: { laatst: "2026-12-15", aantal: 1 } });
    expect(applyOperation(once.recipes, { type: "made", id }, NOW_ISO).message).toBeNull();
    const nextDay = applyOperation(once.recipes, { type: "made", id }, "2026-12-16T09:00:00.000Z");
    expect(nextDay.recipes[0]).toMatchObject({ score: 8.5, gemaakt: { laatst: "2026-12-16", aantal: 2 } });
    expect(() => applyOperation(start, { type: "made", id, score: 11 }, NOW_ISO)).toThrow();
  });
});

describe("validateRecipe", () => {
  it("bewaart de herkomst en het origineel per veld", () => {
    const result = validateRecipe(recipe());
    expect(result.ingredienten[0].hoeveelheid).toEqual({ waarde: 240, herkomst: "omgerekend", origineel: "1 cup" });
    expect(result.stappen[0].tekst.origineel).toBe("Bak 25 min op 350°F.");
    expect(result).toMatchObject({ favoriet: false, score: null, tags: [], varianten: [], foto: null, bron: { type: "eigen", url: null } });
  });

  it("vereist een titel en geeft geschatte velden een betrouwbaarheid", () => {
    expect(() => validateRecipe(recipe({ titel: { waarde: "  " } }))).toThrow("Titel is verplicht.");
    const estimated = validateRecipe(recipe({ porties: { waarde: 2, herkomst: "geschat" } }));
    expect(estimated.porties).toEqual({ waarde: 2, herkomst: "geschat", betrouwbaarheid: "laag" });
    expect(() => validateRecipe(recipe({ porties: { waarde: 2, herkomst: "verzonnen" } }))).toThrow("Ongeldige herkomst");
    expect(validateRecipe(recipe({ porties: { waarde: 2, herkomst: "handmatig", betrouwbaarheid: "hoog" } })).porties).toEqual({ waarde: 2, herkomst: "handmatig" });
  });

  it("Scenario: Ongeldige score: weigert 11 en 7,25", () => {
    for (const score of [11, 7.25]) expect(() => validateRecipe(recipe({ score }))).toThrow("Score tussen 0 en 10, één decimaal");
    expect(validateRecipe(recipe({ score: 8.5 })).score).toBe(8.5);
  });

  it("weigert een bronlink die geen http(s) is en ongeldige foto-paden", () => {
    expect(() => validateRecipe(recipe({ bron: { type: "website", url: "javascript:alert(1)" } }))).toThrow("http of https");
    expect(() => validateRecipe(recipe({ foto: { pad: "../books.json" } }))).toThrow("Ongeldige foto.");
  });

  it("ontdubbelt tags en zet ze in kleine letters", () => {
    const result = validateRecipe(recipe({ tags: [{ naam: "Snel" }, "snel", { naam: "Italiaans", categorie: "keuken", herkomst: "auto" }] }));
    expect(result.tags).toEqual([{ naam: "snel", categorie: "eigen", herkomst: "handmatig" }, { naam: "italiaans", categorie: "keuken", herkomst: "auto" }]);
  });

  it("bewaart macro's per portie en laat lege macro's weg", () => {
    const result = validateRecipe(recipe({ macros: { perPortie: { kcal: { waarde: 520, herkomst: "handmatig" }, eiwit: { waarde: 32 } } } }));
    expect(result.macros.perPortie).toEqual({ kcal: { waarde: 520, herkomst: "handmatig" }, eiwit: { waarde: 32, herkomst: "handmatig" }, koolhydraten: null, vet: null });
    expect(validateRecipe(recipe({ macros: { perPortie: { kcal: null } } })).macros.perPortie).toBeNull();
  });
});

describe("basis (gezondere variant van)", () => {
  it("keeps the id of the recipe a variant is based on, and refuses anything else", () => {
    const base = "11111111-1111-4111-8111-111111111111";
    expect(validateRecipe(recipe()).basis).toBeNull();
    expect(validateRecipe(recipe({ basis: base.toUpperCase() })).basis).toBe(base);
    expect(() => validateRecipe(recipe({ basis: "../recepten" }))).toThrow("Ongeldig basisrecept.");
    const own = recipe();
    expect(() => validateRecipe({ ...own, basis: own.id })).toThrow("niet op zichzelf");
  });
});

describe("applyOperation", () => {
  it("voegt toe met datum, en een herhaalde add verandert niets", () => {
    const input = recipe();
    const { recipes, message } = applyOperation([], { type: "add", recipe: input }, NOW_ISO);
    expect(message).toBe("Recept toegevoegd via Northstar: Pasta ragù");
    expect(recipes[0]).toMatchObject({ aangemaakt: NOW_ISO, gewijzigd: NOW_ISO, bron: { geimporteerdOp: "2026-12-15" } });
    expect(applyOperation(recipes, { type: "add", recipe: input }, NOW_ISO).message).toBeNull();
  });

  it("BR-REC-04: vraagt bevestiging bij een dubbel recept (titel of bronlink)", () => {
    const { recipes } = applyOperation([], { type: "add", recipe: recipe({ bron: { type: "website", url: "https://example.com/a" } }) }, NOW_ISO);
    expect(findDuplicate(recipes, validateRecipe(recipe({ titel: { waarde: "PASTA  ragu" } })))).not.toBeNull();
    expect(() => applyOperation(recipes, { type: "add", recipe: recipe({ titel: { waarde: "Iets anders" }, bron: { type: "website", url: "https://example.com/a" } }) }, NOW_ISO)).toThrow(expect.objectContaining({ code: "duplicate", status: 409 }));
    expect(applyOperation(recipes, { type: "add", recipe: recipe(), confirmDuplicate: true }, NOW_ISO).recipes).toHaveLength(2);
  });

  it("wijzigt alleen bewerkbare velden en negeert foto en id", () => {
    const { recipes } = applyOperation([], { type: "add", recipe: recipe() }, NOW_ISO);
    const id = recipes[0].id;
    const later = "2026-12-16T09:00:00.000Z";
    const updated = applyOperation(recipes, { type: "update", id, changes: { favoriet: true, foto: { pad: "fotos/x.jpg" }, id: "other" } }, later);
    expect(updated.recipes[0]).toMatchObject({ id, favoriet: true, foto: null, gewijzigd: later, aangemaakt: NOW_ISO });
    expect(applyOperation(updated.recipes, { type: "update", id, changes: { favoriet: true } }, later).message).toBeNull();
    expect(() => applyOperation(recipes, { type: "update", id: uuid(), changes: {} }, NOW_ISO)).toThrow("Dit recept bestaat niet (meer).");
  });

  it("verwijdert en meldt de foto die opgeruimd moet worden", () => {
    const { recipes } = applyOperation([], { type: "add", recipe: recipe() }, NOW_ISO);
    const id = recipes[0].id;
    const pad = `fotos/${id}-abcdef123456.jpg`;
    const withPhoto = applyOperation(recipes, { type: "photo", id, foto: { pad } }, NOW_ISO).recipes;
    const result = applyOperation(withPhoto, { type: "delete", id }, NOW_ISO);
    expect(result).toMatchObject({ recipes: [], removedPhoto: pad });
    expect(applyOperation([], { type: "delete", id }, NOW_ISO).message).toBeNull();
  });
});

describe("photos", () => {
  it("herkent JPEG en WebP en weigert al de rest", () => {
    expect(photoType(JPEG)).toBe("jpg");
    expect(photoType(WEBP)).toBe("webp");
    expect(photoType(Buffer.from("<svg></svg>"))).toBeNull();
    expect(() => decodePhoto(Buffer.from("<svg onload=x>").toString("base64"))).toThrow("Alleen JPEG- of WebP-foto's");
    expect(() => decodePhoto(Buffer.concat([JPEG, Buffer.alloc(MAX_PHOTO_BYTES)]).toString("base64"))).toThrow("400 KB");
    expect(() => decodePhoto("niet base64!")).toThrow();
  });
});

describe("createRecipesService", () => {
  it("geeft een lege lijst zolang recepten.json niet bestaat, en maakt het bestand bij de eerste toevoeging", async () => {
    const fake = fakeGithub();
    const service = fake.service();
    expect((await service.get()).recipes).toEqual([]);
    expect(fake.state.puts).toHaveLength(0);
    const result = await service.apply({ type: "add", recipe: recipe() });
    expect(result.recipes).toHaveLength(1);
    expect(fake.recipes()[0].titel.waarde).toBe("Pasta ragù");
    expect(fake.state.puts[0].body.sha).toBeUndefined();
  });

  it("Scenario: Gelijktijdige wijziging: beide wijzigingen blijven bewaard", async () => {
    const first = validateRecipe(recipe({ titel: { waarde: "Eerste" } }));
    const second = validateRecipe(recipe({ titel: { waarde: "Tweede" } }));
    const fake = fakeGithub([first, second]);
    const service = fake.service();
    // Between our read and our write, the iPad marks the second recipe as favourite.
    fake.state.beforePut = (state) => {
      const file = state.files.get("recepten.json");
      const list = JSON.parse(file.content.toString("utf8")).recipes;
      list[1].favoriet = true;
      state.files.set("recepten.json", { content: Buffer.from(serializeRecipes(list)), sha: "sha-ipad" });
    };
    await service.apply({ type: "update", id: first.id, changes: { score: 9 } });
    expect(fake.recipes().map((entry) => [entry.score, entry.favoriet])).toEqual([[9, false], [null, true]]);
  });

  it("leest een groot bestand via de blob-API", async () => {
    const fake = fakeGithub([validateRecipe(recipe())]);
    fake.state.large = true;
    expect((await fake.service().get()).recipes).toHaveLength(1);
  });

  it("weigert een onleesbaar bestand in plaats van het te overschrijven", async () => {
    const fake = fakeGithub();
    fake.state.files.set("recepten.json", { content: Buffer.from("{ kapot"), sha: "sha-x" });
    await expect(fake.service().apply({ type: "add", recipe: recipe() })).rejects.toMatchObject({ status: 502 });
    expect(fake.state.puts).toHaveLength(0);
  });

  it("bewaart een foto als apart bestand, koppelt ze aan het recept en ruimt de vorige op", async () => {
    const fake = fakeGithub();
    const service = fake.service();
    const { recipes } = await service.apply({ type: "add", recipe: recipe() });
    const id = recipes[0].id;

    const first = await service.setPhoto({ id, data: JPEG.toString("base64") });
    const firstPath = first.recipes[0].foto.pad;
    expect(firstPath).toMatch(new RegExp(`^fotos/${id}-[a-z0-9]{12}\\.jpg$`));
    expect(fake.state.files.get(firstPath).content.equals(JPEG)).toBe(true);
    expect((await service.photo(id)).buffer.equals(JPEG)).toBe(true);

    const second = await service.setPhoto({ id, data: WEBP.toString("base64"), herkomst: "bron" });
    expect(second.recipes[0].foto).toMatchObject({ herkomst: "bron" });
    expect(second.recipes[0].foto.pad).toMatch(/\.webp$/);
    expect(fake.state.files.has(firstPath)).toBe(false);

    await service.apply({ type: "delete", id });
    expect(fake.state.files.has(second.recipes[0].foto.pad)).toBe(false);
    expect(await service.photo(id)).toBeNull();
  });

  it("weigert een foto voor een onbekend recept zonder iets te schrijven", async () => {
    const fake = fakeGithub([]);
    await expect(fake.service().setPhoto({ id: uuid(), data: JPEG.toString("base64") })).rejects.toMatchObject({ status: 404 });
    expect(fake.state.puts).toHaveLength(0);
  });

  it("toont de laatste geslaagde lijst als GitHub tijdelijk faalt", async () => {
    const fake = fakeGithub([validateRecipe(recipe())]);
    let down = false;
    const github = (...args) => (down ? Promise.resolve({ status: 500, json: null }) : fake.github(...args));
    const service = createRecipesService({ github, blob: fake.blob, now: () => NOW, uuid });
    expect((await service.get()).stale).toBe(false);
    down = true;
    const result = await service.get({ refresh: true });
    expect(result).toMatchObject({ stale: true });
    expect(result.recipes).toHaveLength(1);
    await expect(createRecipesService({ github, blob: fake.blob, now: () => NOW, uuid }).get()).rejects.toMatchObject({ status: 502 });
  });
});

describe("unreadable entries", () => {
  it("blijven in het bestand staan als er iets anders bewaard wordt", async () => {
    const fake = fakeGithub([recipe()]);
    const stored = () => JSON.parse(fake.state.files.get("recepten.json").content.toString("utf8")).recipes;
    const broken = { id: "kapot", titel: "oud formaat" };
    fake.state.files.get("recepten.json").content = Buffer.from(JSON.stringify({ version: 1, recipes: [...stored(), broken] }));
    const service = createRecipesService({ github: fake.github, blob: fake.blob, now: () => NOW, uuid });
    const value = await service.apply({ type: "add", recipe: recipe({ titel: { waarde: "Soep", herkomst: "handmatig" } }) });
    expect(value.recipes).toHaveLength(2);
    expect(stored()).toHaveLength(3);
    expect(stored()).toContainEqual(broken);
  });
});

describe("import files", () => {
  it("vindt de NEVO-tabel in recepten/import/ én in recepten/ zelf", async () => {
    const listing = { import: [{ name: "NEVO2023_8.0.csv", sha: "a".repeat(40), size: 1, type: "file" }], "": [{ name: "NEVO2025_v9.0.csv", sha: "b".repeat(40), size: 1, type: "file" }, { name: "recepten.json", sha: "c".repeat(40), size: 1, type: "file" }] };
    const github = vi.fn(async (method, path) => (path in listing ? { status: 200, json: listing[path] } : { status: 404, json: null }));
    const service = createRecipesService({ github, blob: async () => ({ status: 404 }), now: () => NOW, uuid });
    expect((await service.listImportDir()).map((entry) => entry.name)).toEqual(["NEVO2023_8.0.csv", "NEVO2025_v9.0.csv", "recepten.json"]);
    const onlyRoot = createRecipesService({ github: async (method, path) => (path === "" ? { status: 200, json: listing[""] } : { status: 404, json: null }), blob: async () => ({ status: 404 }), now: () => NOW, uuid });
    expect((await onlyRoot.listImportDir()).map((entry) => entry.name)).toContain("NEVO2025_v9.0.csv");
  });
});

describe("concepts (imports waiting for review)", () => {
  const imported = () => recipe({ titel: { waarde: "Uit TikTok", herkomst: "bron" }, bron: { type: "tiktok", url: "https://www.tiktok.com/@kok/video/1" } });

  it("bewaart een concept met de herkomst per veld, de brontekst en de link van de bronfoto", () => {
    const concept = validateConcept({ recept: imported(), tekst: "Uit TikTok\n200 g pasta", fotoUrl: "https://p16.example.com/c.jpg", melding: "Controleer" });
    expect(concept).toMatchObject({ recept: { titel: { waarde: "Uit TikTok", herkomst: "bron" }, foto: null }, tekst: "Uit TikTok\n200 g pasta", fotoUrl: "https://p16.example.com/c.jpg" });
    expect(concept.id).toBe(concept.recept.id);
    expect(() => validateConcept({ recept: imported(), fotoUrl: "javascript:alert(1)" })).toThrow();
  });

  it("voegt hetzelfde geïmporteerde recept maar één keer toe en verwijdert het na afhandeling", () => {
    const first = applyConceptOperation([], { type: "add", concept: { recept: imported() } }, NOW_ISO);
    expect(first.concepten).toHaveLength(1);
    expect(first.concepten[0].aangemaakt).toBe(NOW_ISO);
    expect(applyConceptOperation(first.concepten, { type: "add", concept: { recept: imported() } }, NOW_ISO).message).toBeNull();
    // The same concept reviewed again and kept for later is updated, not duplicated.
    const again = applyConceptOperation(first.concepten, { type: "add", concept: { recept: { ...first.concepten[0].recept, titel: { waarde: "Beter", herkomst: "handmatig" } } } }, "2026-12-16T10:00:00.000Z");
    expect(again.concepten).toHaveLength(1);
    expect(again.concepten[0]).toMatchObject({ aangemaakt: NOW_ISO, recept: { titel: { waarde: "Beter" } } });
    const removed = applyConceptOperation(first.concepten, { type: "delete", id: first.concepten[0].id }, NOW_ISO);
    expect(removed.concepten).toEqual([]);
  });

  it("Scenario: Goedkeuren: het recept komt in recepten.json en verdwijnt uit de wachtrij", async () => {
    const fake = fakeGithub([]);
    const service = fake.service();
    const draft = imported();
    await service.applyConcept({ type: "add", concept: { recept: draft } });
    expect((await service.getConcepts({ refresh: true })).concepten).toHaveLength(1);
    // Nothing is in recepten.json before approval.
    expect(fake.recipes()).toEqual([]);
    await service.apply({ type: "add", recipe: draft, conceptId: draft.id });
    expect(fake.recipes().map((entry) => entry.titel.waarde)).toEqual(["Uit TikTok"]);
    expect((await service.getConcepts({ refresh: true })).concepten).toEqual([]);
  });

  it("herkent dezelfde video in elke vorm van de link", () => {
    expect(sourceKey("https://www.tiktok.com/@kok/video/7312345678901234567?_t=1")).toBe("tiktok:7312345678901234567");
    expect(sourceKey("https://www.tiktokv.com/share/video/7312345678901234567/")).toBe("tiktok:7312345678901234567");
    expect(sourceKey("https://m.tiktok.com/v/7312345678901234567.html")).toBe("tiktok:7312345678901234567");
    expect(sourceKey("https://www.instagram.com/reel/AbC_d-12/?igsh=x")).toBe("instagram:AbC_d-12");
    expect(sourceKey("https://instagram.com/kok/p/AbC_d-12/")).toBe("instagram:AbC_d-12");
    expect(sourceKey("https://www.example.org/recept?id=3")).toBe("https://www.example.org/recept?id=3");
    expect(sourceKey(null)).toBeNull();
  });

  it("Scenario: Bulkimport: voegt meerdere concepten in één keer toe en slaat bestaande bronnen over", () => {
    const tiktok = (number, id) => ({ recept: recipe({ id, titel: { waarde: `Video ${number}`, herkomst: "bron" }, bron: { type: "tiktok", url: `https://www.tiktok.com/@/video/${number}` } }) });
    const first = applyConceptOperation([], { type: "add", concept: tiktok("1000000", "00000000-0000-4000-8000-000000000100") }, NOW_ISO).concepten;
    const result = applyConceptOperation(first, { type: "bulk", concepten: [
      { recept: recipe({ id: "00000000-0000-4000-8000-000000000101", titel: { waarde: "Zelfde", herkomst: "bron" }, bron: { type: "tiktok", url: "https://www.tiktokv.com/share/video/1000000/" } }) }, // same video, other link
      tiktok("2000000", "00000000-0000-4000-8000-000000000102"),
      tiktok("2000000", "00000000-0000-4000-8000-000000000103"), // twice in the same batch
    ] }, NOW_ISO);
    expect(result.concepten.map((entry) => entry.recept.titel.waarde)).toEqual(["Video 1000000", "Video 2000000"]);
    expect(result.message).toMatch(/^1 recept te beoordelen/);
    expect(applyConceptOperation(result.concepten, { type: "bulk", concepten: [tiktok("2000000", "00000000-0000-4000-8000-000000000104")] }, NOW_ISO).message).toBeNull();
    expect(() => applyConceptOperation([], { type: "bulk", concepten: [] }, NOW_ISO)).toThrow(/1 tot 10/);
    expect(() => applyConceptOperation([], { type: "bulk", concepten: Array.from({ length: 11 }, () => ({ recept: imported() })) }, NOW_ISO)).toThrow(/1 tot 10/);
  });

  it("weigert een kapot concepten.json in plaats van het te overschrijven", async () => {
    const fake = fakeGithub([]);
    fake.state.files.set("concepten.json", { content: Buffer.from("{kapot"), sha: "sha-x" });
    const service = fake.service();
    await expect(service.applyConcept({ type: "add", concept: { recept: imported() } })).rejects.toMatchObject({ status: 502 });
    expect(fake.state.files.get("concepten.json").content.toString()).toBe("{kapot");
  });
});


describe("AI-schatting van de voedingswaarden (BR-REC-63)", () => {
  const estimate = (basis, overrides = {}) => ({
    perPortie: { kcal: { waarde: 500, herkomst: "geschat", betrouwbaarheid: "midden" }, eiwit: null, koolhydraten: null, vet: null },
    per100g: null,
    dekking: null,
    schatting: { basis, totaal: { kcal: 2000, eiwit: null, koolhydraten: null, vet: null }, porties: null, gemaakt: NOW_ISO, betrouwbaarheid: "midden", toelichting: "Vooral de pasta." },
    ...overrides,
  });

  it("bewaart de schatting met het totaal; oude recepten zonder schatting blijven geldig", () => {
    const start = applyOperation([], { type: "add", recipe: recipe() }, NOW_ISO).recipes;
    expect(start[0].macros).toEqual({ perPortie: null, per100g: null, dekking: null });
    const basis = ingredientsHash(start[0].ingredienten);
    const next = applyOperation(start, { type: "macros", id: start[0].id, macros: estimate(basis) }, NOW_ISO).recipes[0];
    expect(next.macros.schatting).toMatchObject({ basis, totaal: { kcal: 2000 }, betrouwbaarheid: "midden" });
    expect(next.macros.perPortie.kcal).toEqual({ waarde: 500, herkomst: "geschat", betrouwbaarheid: "midden" });
    expect(() => validateRecipe(recipe({ macros: estimate("xyz") }))).toThrow(/AI-schatting/);
    expect(() => validateRecipe(recipe({ macros: estimate(basis, { schatting: { basis, totaal: {} } }) }))).toThrow(/kcal/);
  });

  it("schrijft niet weg als de ingrediënten intussen veranderden of als er eigen waarden zijn", () => {
    const start = applyOperation([], { type: "add", recipe: recipe() }, NOW_ISO).recipes;
    expect(applyOperation(start, { type: "macros", id: start[0].id, macros: estimate("00000000") }, NOW_ISO)).toMatchObject({ message: null, skipped: "verouderd" });
    const own = applyOperation([], { type: "add", recipe: recipe({ macros: { perPortie: { kcal: { waarde: 400, herkomst: "handmatig" } } } }) }, NOW_ISO).recipes;
    expect(applyOperation(own, { type: "macros", id: own[0].id, macros: estimate(ingredientsHash(own[0].ingredienten)) }, NOW_ISO)).toMatchObject({ message: null, skipped: "eigen" });
  });

  it("zonder porties in het recept worden de porties van de schatting bewaard als geschat", () => {
    const start = applyOperation([], { type: "add", recipe: recipe({ porties: null }) }, NOW_ISO).recipes;
    const basis = ingredientsHash(start[0].ingredienten);
    const next = applyOperation(start, { type: "macros", id: start[0].id, macros: estimate(basis, { schatting: { basis, totaal: { kcal: 2000 }, porties: 4 } }) }, NOW_ISO).recipes[0];
    expect(next.porties).toEqual({ waarde: 4, herkomst: "geschat", betrouwbaarheid: "midden" });
  });
});
