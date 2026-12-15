import { useCallback, useEffect, useState } from "react";

// Sub-pages of /recepten without a router library: the address bar stays meaningful (a recipe can
// be bookmarked or shared to yourself) and the back button of the iPhone works.

export type RecipeRoute =
  | { view: "lijst" }
  | { view: "nieuw" }
  | { view: "importeren" }
  | { view: "maken" }
  | { view: "bulk" }
  | { view: "concept"; id: string }
  | { view: "aanvullen"; id: string }
  | { view: "detail"; id: string }
  | { view: "bewerken"; id: string }
  | { view: "koken"; id: string }
  /** The week planning; week is "2026-W52", or null for the current week. */
  | { view: "week"; week: string | null }
  /** The shopping list (v2, fase 1b). */
  | { view: "boodschappen" }
  /** Pantry, rules for "Gezonder maken" and AI use. */
  | { view: "instellingen" };

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function parseRoute(pathname: string): RecipeRoute {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/recepten/nieuw") return { view: "nieuw" };
  if (path === "/recepten/importeren") return { view: "importeren" };
  if (path === "/recepten/wat-kan-ik-maken") return { view: "maken" };
  if (path === "/recepten/bulk") return { view: "bulk" };
  if (path === "/recepten/week") return { view: "week", week: null };
  if (path === "/recepten/boodschappen") return { view: "boodschappen" };
  if (path === "/recepten/instellingen") return { view: "instellingen" };
  const week = /^\/recepten\/week\/(\d{4}-W\d{2})$/.exec(path);
  if (week) return { view: "week", week: week[1] };
  const concept = new RegExp(`^/recepten/concept/(${ID})(/aanvullen)?$`, "i").exec(path);
  if (concept) return concept[2] ? { view: "aanvullen", id: concept[1].toLowerCase() } : { view: "concept", id: concept[1].toLowerCase() };
  const match = new RegExp(`^/recepten/(${ID})(?:/(bewerken|koken))?$`, "i").exec(path);
  if (!match) return { view: "lijst" };
  const id = match[1].toLowerCase();
  if (match[2] === "bewerken") return { view: "bewerken", id };
  if (match[2] === "koken") return { view: "koken", id };
  return { view: "detail", id };
}

export function routePath(route: RecipeRoute) {
  if (route.view === "lijst") return "/recepten";
  if (route.view === "nieuw") return "/recepten/nieuw";
  if (route.view === "importeren") return "/recepten/importeren";
  if (route.view === "maken") return "/recepten/wat-kan-ik-maken";
  if (route.view === "bulk") return "/recepten/bulk";
  if (route.view === "boodschappen") return "/recepten/boodschappen";
  if (route.view === "instellingen") return "/recepten/instellingen";
  if (route.view === "week") return route.week ? `/recepten/week/${route.week}` : "/recepten/week";
  if (route.view === "concept") return `/recepten/concept/${route.id}`;
  if (route.view === "aanvullen") return `/recepten/concept/${route.id}/aanvullen`;
  if (route.view === "detail") return `/recepten/${route.id}`;
  return `/recepten/${route.id}/${route.view}`;
}

export function useRecipeRoute() {
  const [route, setRoute] = useState<RecipeRoute>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((next: RecipeRoute, { replace = false } = {}) => {
    const path = routePath(next);
    if (window.location.pathname !== path) window.history[replace ? "replaceState" : "pushState"](null, "", path);
    setRoute(next);
    window.scrollTo?.({ top: 0 });
  }, []);

  return { route, navigate };
}
