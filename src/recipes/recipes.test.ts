import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  applyLocally,
  belgianToday,
  madeOn,
  operationBody,
  statusCounts,
  statusLabel,
  filterRecipes,
  formatMinutes,
  herkomstLabel,
  needsLabel,
  sortRecipes,
  sourceLabel,
  sourceTypeFromUrl,
  tagOptions,
} from "./recipes";
import type { Recipe } from "../types";

const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({
  id: "00000000-0000-4000-8000-000000000001",
  titel: { waarde: "Pasta ragù", herkomst: "handmatig" },
  bron: { type: "eigen", url: null, auteur: null, geimporteerdOp: null },
  foto: null,
  porties: { waarde: 4, herkomst: "handmatig" },
  tijden: { voorbereiding: null, totaal: null },
  ingredienten: [
    { id: "a", tekstOrigineel: "300 g kippenborst", naam: { waarde: "kippenborst", herkomst: "handmatig" }, ingredientKey: null, hoeveelheid: null, hoeveelheidTot: null, eenheid: null, gramEquivalent: null, groep: null, optioneel: false },
  ],
  stappen: [],
  macros: { perPortie: null, per100g: null, dekking: null },
  tags: [],
  verwijderdeAutoTags: [],
  notities: null,
  gegeten: true,
  gemaakt: { laatst: null, aantal: 0 },
  score: null,
  favoriet: false,
  aangemaakt: "2026-12-01T10:00:00.000Z",
  gewijzigd: null,
  varianten: [],
  ...overrides,
});

describe("zoeken en filteren", () => {
  const list = [
    recipe({ id: "1", titel: { waarde: "Taco's met kip", herkomst: "bron" }, favoriet: true, tags: [{ naam: "snel", categorie: "eigen", herkomst: "handmatig" }] }),
    recipe({ id: "2", titel: { waarde: "Crème brûlée", herkomst: "bron" }, ingredienten: [] }),
  ];

  it("zoekt op titel en ingrediënt, zonder hoofdletters of accenten", () => {
    expect(filterRecipes(list, { ...NO_FILTERS, query: "creme" }).map((entry) => entry.id)).toEqual(["2"]);
    expect(filterRecipes(list, { ...NO_FILTERS, query: "kippenborst taco" }).map((entry) => entry.id)).toEqual(["1"]);
    expect(filterRecipes(list, { ...NO_FILTERS, query: "SNEL" }).map((entry) => entry.id)).toEqual(["1"]);
  });

  it("filtert op favorieten en tags", () => {
    expect(filterRecipes(list, { ...NO_FILTERS, favorieten: true }).map((entry) => entry.id)).toEqual(["1"]);
    expect(filterRecipes(list, { ...NO_FILTERS, tags: ["snel"] }).map((entry) => entry.id)).toEqual(["1"]);
    expect(tagOptions(list)).toEqual([{ naam: "snel", categorie: "eigen", count: 1 }]);
  });

  it("vindt kippenborst ook via kipfilet", () => {
    expect(filterRecipes(list, { ...NO_FILTERS, query: "kipfilet" }).map((entry) => entry.id)).toEqual(["1"]);
  });

  it("combineert tags binnen een categorie met OF, en tussen categorieën met EN", () => {
    const tag = (naam: string, categorie: "keuken" | "maaltijd") => ({ naam, categorie, herkomst: "auto" as const });
    const tagged = [
      recipe({ id: "a", tags: [tag("italiaans", "keuken"), tag("hoofdgerecht", "maaltijd")] }),
      recipe({ id: "b", tags: [tag("mexicaans", "keuken"), tag("hoofdgerecht", "maaltijd")] }),
      recipe({ id: "c", tags: [tag("mexicaans", "keuken"), tag("lunch", "maaltijd")] }),
    ];
    expect(filterRecipes(tagged, { ...NO_FILTERS, tags: ["italiaans", "mexicaans"] }).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(filterRecipes(tagged, { ...NO_FILTERS, tags: ["italiaans", "mexicaans", "hoofdgerecht"] }).map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("sorteert op nieuwste, score, titel en tijd", () => {
    const a = recipe({ id: "a", titel: { waarde: "B", herkomst: "handmatig" }, score: 7, aangemaakt: "2026-12-02T00:00:00.000Z", tijden: { voorbereiding: null, totaal: { waarde: 60, herkomst: "handmatig" } } });
    const b = recipe({ id: "b", titel: { waarde: "A", herkomst: "handmatig" }, score: 9, aangemaakt: "2026-12-01T00:00:00.000Z", tijden: { voorbereiding: null, totaal: { waarde: 20, herkomst: "handmatig" } } });
    const c = recipe({ id: "c", titel: { waarde: "C", herkomst: "handmatig" }, score: null, aangemaakt: "2026-12-03T00:00:00.000Z" });
    expect(sortRecipes([a, b, c], "nieuwste").map((entry) => entry.id)).toEqual(["c", "a", "b"]);
    expect(sortRecipes([a, b, c], "score").map((entry) => entry.id)).toEqual(["b", "a", "c"]);
    expect(sortRecipes([a, b, c], "titel").map((entry) => entry.id)).toEqual(["b", "a", "c"]);
    expect(sortRecipes([a, b, c], "tijd").map((entry) => entry.id)).toEqual(["b", "a", "c"]);
  });
});

describe("labels", () => {
  it("toont de herkomst met betrouwbaarheid, en labelt alleen omgerekende en geschatte waarden", () => {
    expect(herkomstLabel({ herkomst: "geschat", betrouwbaarheid: "midden" })).toBe("geschat · midden");
    expect(herkomstLabel({ herkomst: "omgerekend" })).toBe("omgerekend");
    expect(needsLabel({ herkomst: "handmatig" })).toBe(false);
    expect(needsLabel({ herkomst: "bron" })).toBe(false);
    expect(needsLabel({ herkomst: "geschat" })).toBe(true);
    expect(needsLabel(null)).toBe(false);
  });

  it("herkent de bron van een link en toont tijden leesbaar", () => {
    expect(sourceTypeFromUrl("https://www.instagram.com/p/abc/")).toBe("instagram");
    expect(sourceTypeFromUrl("https://vm.tiktok.com/xyz")).toBe("tiktok");
    expect(sourceTypeFromUrl("https://dagelijksekost.vrt.be/gerechten/stoofvlees")).toBe("dagelijksekost");
    expect(sourceTypeFromUrl("https://www.example.com/recept")).toBe("website");
    expect(sourceTypeFromUrl("geen link")).toBe("eigen");
    expect(sourceLabel({ bron: { type: "website", url: "https://www.example.com/x", auteur: null, geimporteerdOp: null } })).toBe("example.com");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(90)).toBe("1 u 30 min");
    expect(formatMinutes(120)).toBe("2 u");
  });
});

describe("applyLocally", () => {
  it("toont toevoegen, wijzigen en verwijderen meteen, zonder de foto te overschrijven", () => {
    const base = recipe({ foto: { pad: "fotos/x.jpg", herkomst: "eigen" } });
    const added = applyLocally([], { type: "add", recipe: base });
    expect(added).toHaveLength(1);
    expect(applyLocally(added, { type: "add", recipe: base })).toHaveLength(1);
    const updated = applyLocally(added, { type: "update", id: base.id, changes: { favoriet: true, foto: null } });
    expect(updated[0]).toMatchObject({ favoriet: true, foto: { pad: "fotos/x.jpg" } });
    expect(applyLocally(updated, { type: "delete", id: base.id })).toEqual([]);
  });
});

describe("gegeten en nog te proberen", () => {
  const list = [
    recipe({ id: "1", titel: { waarde: "Gegeten lang geleden", herkomst: "bron" }, gemaakt: { laatst: "2026-01-10", aantal: 3 } }),
    recipe({ id: "2", titel: { waarde: "Nog te proberen", herkomst: "bron" }, gegeten: false }),
    recipe({ id: "3", titel: { waarde: "Gegeten zonder datum", herkomst: "bron" } }),
    recipe({ id: "4", titel: { waarde: "Gegeten vorige week", herkomst: "bron" }, gemaakt: { laatst: "2026-12-08", aantal: 1 } }),
  ];

  it("Scenario: filter op status, met het aantal per status", () => {
    expect(filterRecipes(list, { ...NO_FILTERS, status: "proberen" }).map((entry) => entry.id)).toEqual(["2"]);
    expect(filterRecipes(list, { ...NO_FILTERS, status: "gegeten" }).map((entry) => entry.id)).toEqual(["1", "3", "4"]);
    expect(statusCounts(list)).toEqual({ alle: 4, gegeten: 3, proberen: 1 });
  });

  it("Lang niet meer gemaakt: oudste datum eerst, dan zonder datum, nog te proberen laatst", () => {
    expect(sortRecipes(list, "lang-niet").map((entry) => entry.id)).toEqual(["1", "4", "3", "2"]);
  });

  it("Vandaag gemaakt telt één keer per dag en zet het recept op gegeten", () => {
    const once = madeOn(list[1], "2026-12-15", 8);
    expect(once).toMatchObject({ gegeten: true, score: 8, gemaakt: { laatst: "2026-12-15", aantal: 1 } });
    expect(madeOn(once, "2026-12-15", null).gemaakt.aantal).toBe(1);
    expect(madeOn(once, "2026-12-16", null)).toMatchObject({ score: 8, gemaakt: { aantal: 2 } });
    const local = applyLocally(list, { type: "made", id: "2", score: null, datum: "2026-12-15" });
    expect(local[1].gegeten).toBe(true);
    // The server uses its own date: only the score is sent.
    expect(operationBody({ type: "made", id: "2", score: 7.5, datum: "2026-12-15" })).toEqual({ id: "2", score: 7.5 });
  });

  it("labels op de kaart", () => {
    expect(statusLabel(list[1], "2026-12-15")).toBe("Nog te proberen");
    expect(statusLabel(list[2], "2026-12-15")).toBeNull();
    expect(statusLabel(list[3], "2026-12-15")).toMatch(/^Laatst gemaakt 8 dec\.?$/);
    expect(statusLabel(list[0], "2027-02-01")).toMatch(/^Laatst gemaakt 10 jan\.? 2026$/);
    expect(statusLabel({ gegeten: true, gemaakt: { laatst: "2026-12-15", aantal: 1 } }, "2026-12-15")).toBe("Laatst gemaakt vandaag");
    expect(belgianToday(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});
