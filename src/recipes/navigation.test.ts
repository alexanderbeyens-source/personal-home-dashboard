import { describe, expect, it } from "vitest";
import { parseRoute, routePath, type RecipeRoute } from "./navigation";

describe("recipe routes", () => {
  const id = "00000000-0000-4000-8000-000000000001";

  it("leest en schrijft elk subpad van /recepten", () => {
    const routes: RecipeRoute[] = [
      { view: "lijst" }, { view: "nieuw" }, { view: "importeren" }, { view: "maken" }, { view: "bulk" },
      { view: "concept", id }, { view: "aanvullen", id }, { view: "detail", id }, { view: "bewerken", id }, { view: "koken", id },
      { view: "week", week: null }, { view: "week", week: "2026-W52" }, { view: "boodschappen" },
    ];
    for (const route of routes) expect(parseRoute(routePath(route))).toEqual(route);
    expect(routePath({ view: "aanvullen", id })).toBe(`/recepten/concept/${id}/aanvullen`);
    expect(parseRoute("/recepten/bulk/")).toEqual({ view: "bulk" });
    expect(parseRoute("/recepten/concept/niet-een-id/aanvullen")).toEqual({ view: "lijst" });
    expect(parseRoute("/recepten/week/2026-52")).toEqual({ view: "lijst" });
  });
});
