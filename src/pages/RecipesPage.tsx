import { useConfirm } from "../components/ConfirmDialog";
import { showToast } from "../components/Toast";
import { copyStoredPhoto } from "../recipes/photo";
import { RecipeSettings } from "../recipes/Settings";
import { Sheet } from "../recipes/Sheet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell, isRecipesOnly, type PageProps } from "../components/AppShell";
import { Icon } from "../components/Icon";
import { Panel, ResourceState } from "../components/Panel";
import { BulkImport } from "../recipes/BulkImport";
import { LINK_ONLY_NOTICE, isLinkOnly } from "../recipes/bulk";
import { CookingMode } from "../recipes/CookingMode";
import { RecipeDetail } from "../recipes/RecipeDetail";
import { FilterPanel, STATUS_OPTIONS } from "../recipes/FilterPanel";
import { RecipeEditor, type PhotoChoice } from "../recipes/RecipeEditor";
import { RecipeImport, RecipeReview, type ImportMode } from "../recipes/RecipeImport";
import { useNutrition } from "../recipes/useNutrition";
import { conceptBody, reviewFromConcept, type ReviewInput } from "../recipes/importText";
import { useRecipeRoute, type RecipeRoute } from "../recipes/navigation";
import { RecipePhoto, ScoreBadge, photoUrl } from "../recipes/parts";
import {
  NO_FILTERS,
  belgianToday,
  filterRecipes,
  formatMinutes,
  hasFilters,
  newId,
  operationId,
  sortRecipes,
  sourceLabel,
  statusCounts,
  statusLabel,
  tagOptions,
  type RecipeFilters,
  type RecipeSort,
  type RecipeStatus,
} from "../recipes/recipes";
import { effectiveTags, tagLabel } from "../recipes/tags";
import { WhatCanIMake } from "../recipes/WhatCanIMake";
import { useConcepts } from "../recipes/useConcepts";
import { usePlanning } from "../recipes/usePlanning";
import { PlanSheet, WeekPlanner } from "../recipes/WeekPlanner";
import { MakeListSheet, ShoppingList, addToList, useCategoryOf, usePantry } from "../recipes/ShoppingList";
import { contributionsFor } from "../recipes/shopping";
import { useSettings, useShopping } from "../recipes/useShopping";
import { useVariants } from "../recipes/useVariants";
import { HealthierSheet } from "../recipes/HealthierSheet";
import { ownRecipeFrom } from "../recipes/healthier";
import { computeMacros, libraryResolver, recipeMacros, withLinks } from "../recipes/nutrition";
import { MOMENTS, mondayOf, mondayOfWeekKey, planLabel, weekKey, type Moment } from "../recipes/planning";
import { useRecipes } from "../recipes/useRecipes";
import { AiError, aiMacros, useAiStatus } from "../recipes/useAi";
import { needsEstimate, toEstimate } from "../recipes/estimate";
import type { Recipe, RecipeTag } from "../types";

const PAGE_SIZE = 24;
const MOMENT_KEY = "northstar.planning-moment";

function readMoment(): Moment {
  try {
    const value = window.localStorage.getItem(MOMENT_KEY);
    return MOMENTS.includes(value as Moment) ? (value as Moment) : "diner";
  } catch {
    return "diner";
  }
}

type Section = "lijst" | "week" | "boodschappen";
const SECTIONS: { key: Section; label: string; route: RecipeRoute }[] = [
  { key: "lijst", label: "Recepten", route: { view: "lijst" } },
  { key: "week", label: "Week", route: { view: "week", week: null } },
  { key: "boodschappen", label: "Boodschappen", route: { view: "boodschappen" } },
];

// Sub-screens with their own page title, so you can see where you are (the rest stays "Recepten").
const SUBSCREEN_TITLES: Partial<Record<RecipeRoute["view"], string>> = {
  week: "Week",
  boodschappen: "Boodschappen",
  instellingen: "Instellingen",
};

/** Recepten | Week | Boodschappen: one calm switch above the list, the week and the shopping list (v2).
    With `inTabBar` (the second user, whose phone tab bar already shows
    these three) it is hidden on phones, so the same choice isn't shown twice. */
function SectionNav({ active, navigate, inTabBar = false }: { active: Section; navigate: (route: RecipeRoute) => void; inTabBar?: boolean }) {
  return (
    <nav className={`recipe-section-nav${inTabBar ? " is-in-tabbar" : ""}`} aria-label="Recepten, week en boodschappen">
      <div className="recipe-segmented">
        {SECTIONS.map((section) => (
          <button key={section.key} type="button" aria-current={active === section.key ? "page" : undefined} className={active === section.key ? "is-active" : undefined} onClick={() => navigate(section.route)}>{section.label}</button>
        ))}
      </div>
    </nav>
  );
}

function RecipeCard({ recipe, tags, today, unsaved, preview, onOpen }: { recipe: Recipe; tags: RecipeTag[]; today: string; unsaved: boolean; preview: string | null | undefined; onOpen: () => void }) {
  const time = recipe.tijden.totaal ?? recipe.tijden.voorbereiding;
  // At most two tags on the card: cuisine and protein source tell the most (BR-REC-54).
  const order = ["keuken", "eiwitbron", "dieet", "maaltijd"];
  const shownTags = tags.filter((tag) => order.includes(tag.categorie)).sort((a, b) => order.indexOf(a.categorie) - order.indexOf(b.categorie)).slice(0, 2).map((tag) => tagLabel(tag.naam));
  // "≈" when the value is estimated or not every ingredient is linked (BR-REC-41).
  const kcal = recipe.macros.perPortie?.kcal ?? null;
  const approximate = kcal !== null && (kcal.herkomst === "geschat" || (recipe.macros.dekking !== null && recipe.macros.dekking < 1));
  const energy = kcal !== null ? `${approximate ? "≈ " : ""}${Math.round(kcal.waarde)} kcal/portie` : null;
  const meta = [time ? formatMinutes(time.waarde) : null, energy, ...shownTags].filter(Boolean);
  const status = statusLabel(recipe, today);
  return (
    <li className={`recipe-card${unsaved ? " is-unsaved" : ""}`}>
      <a href={`/recepten/${recipe.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); onOpen(); }}>
        <RecipePhoto recipe={recipe} preview={preview} size="card" />
        <span className="recipe-card-text">
          <strong>{recipe.titel.waarde}</strong>
          {meta.length > 0 && <small>{meta.join(" · ")}</small>}
          {status && <small className={recipe.gegeten ? "recipe-card-made" : "recipe-status-badge"}>{status}</small>}
          {unsaved && <small className="book-unsaved">niet opgeslagen</small>}
        </span>
        <span className="recipe-card-badges">
          {recipe.favoriet && <span className="recipe-card-fav" aria-label="Favoriet"><Icon name="star" size={16} /></span>}
          <ScoreBadge score={recipe.score} />
        </span>
      </a>
    </li>
  );
}

const statusName = (status: RecipeStatus) => STATUS_OPTIONS.find((option) => option.key === status)?.label ?? status;

/** "Recept toevoegen": one button, then the way you have the recipe (UX report UC02). */
function AddRecipeSheet({ open, onChoose, onClose }: { open: boolean; onChoose: (kind: ImportMode | "zelf" | "bulk") => void; onClose: () => void }) {
  const choices: { kind: ImportMode | "zelf" | "bulk"; title: string; text: string }[] = [
    { kind: "link", title: "Link plakken", text: "Een receptensite, TikTok of Instagram" },
    { kind: "tekst", title: "Tekst plakken", text: "Een caption of een recept uit een bericht" },
    { kind: "screenshots", title: "Screenshots", text: "Foto's van een recept, gelezen met AI" },
    { kind: "zelf", title: "Zelf typen", text: "Een eigen recept of een uit een kookboek" },
    { kind: "bulk", title: "Veel tegelijk", text: "Je opgeslagen video's van Instagram of TikTok" },
  ];
  return (
    <Sheet open={open} title="Recept toevoegen" onClose={onClose}>
      <ul className="recipe-add-choices">
        {choices.map((choice) => (
          <li key={choice.kind}>
            <button type="button" onClick={() => onChoose(choice.kind)}>
              <strong>{choice.title}</strong>
              <small>{choice.text}</small>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function RecipesPage(props: PageProps) {
  const recipesOnly = isRecipesOnly(props.user);
  const { ask, dialog: confirmDialog } = useConfirm();
  const state = useRecipes(props.csrfToken, (message) => ask({ title: "Al in je recepten", message, confirm: "Toch toevoegen", cancel: "Niet toevoegen" }));
  const { resource, recipes, pending, unsavedIds, photos, photoStatus, mutate, setPhoto, retryPhoto, retryAll, discard, stale, accept } = state;
  const { route, navigate } = useRecipeRoute();
  const [filters, setFilters] = useState<RecipeFilters>(NO_FILTERS);
  const [sort, setSort] = useState<RecipeSort>("nieuwste");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [cookPortions, setCookPortions] = useState<number | null>(null);
  const [review, setReview] = useState<ReviewInput | null>(null);
  const [allConcepts, setAllConcepts] = useState(false);
  const conceptsState = useConcepts(props.csrfToken);
  const nutrition = useNutrition(props.csrfToken);
  // An empty token: started from the device before the session was confirmed (App.tsx); changes wait.
  const confirmedToken = props.csrfToken || null;
  const planning = usePlanning(confirmedToken);
  const shopping = useShopping(confirmedToken);
  const settings = useSettings(confirmedToken);
  const variants = useVariants(confirmedToken);
  const hasVariant = useCallback((receptId: string) => variants.byRecipe.has(receptId), [variants.byRecipe]);
  const [healthierFor, setHealthierFor] = useState<string | null>(null);
  const categoryOf = useCategoryOf(nutrition.library, settings);
  const pantry = usePantry(settings);
  const [makeListFor, setMakeListFor] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [planFor, setPlanFor] = useState<{ id: string; portions: number; versie?: "origineel" | "gezonder" } | null>(null);
  const [lastMoment, setLastMoment] = useState<Moment>(readMoment);
  const rememberMoment = (moment: Moment) => {
    setLastMoment(moment);
    try {
      window.localStorage.setItem(MOMENT_KEY, moment);
    } catch {
      // Not remembered: diner stays the default.
    }
  };
  const concepts = conceptsState.concepts ?? [];
  // Concepts with a recipe first: those only need a check; link-only ones need your input.
  const queue = useMemo(() => [...concepts].sort((a, b) => Number(isLinkOnly(a)) - Number(isLinkOnly(b))), [concepts]);
  const CONCEPTS_SHOWN = 5;

  const all = useMemo(() => recipes ?? [], [recipes]);
  // Your own tags plus the automatic ones, recalculated with the current ingredient library.
  const tagsById = useMemo(() => new Map(all.map((recipe) => [recipe.id, effectiveTags(recipe, nutrition.library)])), [all, nutrition.library]);
  const tagsOf = useCallback((recipe: Recipe) => tagsById.get(recipe.id) ?? effectiveTags(recipe, nutrition.library), [tagsById, nutrition.library]);
  // ---------- AI estimate of the macros (BR-REC-63) ----------
  const aiStatus = useAiStatus();
  const [estimating, setEstimating] = useState<Set<string>>(new Set());
  const estimatingRef = useRef<Set<string>>(new Set());
  // Recipes saved in this session that may need an estimate once the save is confirmed.
  const wantEstimate = useRef<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number; stopped: string | null } | null>(null);

  /** One counted AI call; the server stores the estimate in the recipe. Returns an error code or null. */
  const runEstimate = useCallback(async (recipe: Recipe, quiet = false): Promise<string | null> => {
    if (!props.csrfToken || estimatingRef.current.has(recipe.id)) return null;
    estimatingRef.current.add(recipe.id);
    setEstimating(new Set(estimatingRef.current));
    try {
      const result = await aiMacros(recipe.id, props.csrfToken);
      if (result.lijst) accept(result.lijst);
      const kcal = result.macros.perPortie?.kcal?.waarde ?? result.macros.schatting?.totaal.kcal ?? null;
      if (!quiet) showToast({ message: `Voedingswaarden geschat${kcal !== null ? `: ≈ ${Math.round(kcal)} kcal${result.macros.perPortie ? " per portie" : ""}` : ""}` });
      return null;
    } catch (caught) {
      const error = caught instanceof AiError ? caught : new AiError("AI is nu niet beschikbaar.", null);
      if (!quiet) showToast({ message: `Voedingswaarden niet geschat: ${error.message}` });
      return error.code ?? "ai_failed";
    } finally {
      estimatingRef.current.delete(recipe.id);
      setEstimating(new Set(estimatingRef.current));
      void aiStatus.refresh();
    }
  }, [props.csrfToken, accept, aiStatus]);

  // After a save is confirmed (the change left the queue), estimate when needed: once per save.
  useEffect(() => {
    for (const id of [...wantEstimate.current]) {
      const recipe = all.find((entry) => entry.id === id);
      if (!recipe) {
        wantEstimate.current.delete(id);
        continue;
      }
      if (unsavedIds.has(id) || pending.some((change) => operationId(change.operation) === id)) continue;
      wantEstimate.current.delete(id);
      if (needsEstimate(recipe) && aiStatus.data?.beschikbaar !== false) void runEstimate(recipe);
    }
  }, [all, pending, unsavedIds, runEstimate, aiStatus.data]);

  /** "Schat alle recepten": one at a time, stops at the monthly limit. */
  async function estimateAll() {
    const list = toEstimate(all);
    setBulk({ done: 0, total: list.length, stopped: null });
    for (const [index, recipe] of list.entries()) {
      const code = await runEstimate(recipe, true);
      if (code === "ai_limit" || code === "ai_quota" || code === "ai_not_configured") {
        setBulk({ done: index, total: list.length, stopped: code === "ai_not_configured" ? "AI is niet ingesteld op de server." : "De AI-limiet is bereikt." });
        return;
      }
      setBulk({ done: index + 1, total: list.length, stopped: null });
    }
    showToast({ message: "Voedingswaarden geschat voor alle recepten" });
  }

  // Stored macros are computed when a recipe is saved. When the library (or a synonym) now links
  // more of its ingredients, the detail offers to update them; own values are never replaced.
  const recalculate = (recipe: Recipe) => {
    // An AI estimate is replaced only on request ("Opnieuw schatten" or linking in the editor).
    if (!recipe.ingredienten.length || unsavedIds.has(recipe.id) || recipe.macros.schatting) return null;
    const own = Object.values(recipe.macros.perPortie ?? {}).some((value) => value?.herkomst === "handmatig");
    if (own) return null;
    const fresh = computeMacros(recipe.ingredienten, libraryResolver(nutrition.library, nutrition.proposals));
    if (!fresh.totaal || fresh.dekking === null) return null;
    if (fresh.dekking <= (recipe.macros.dekking ?? 0) + 0.01) return null;
    return {
      dekking: fresh.dekking,
      onApply: () => {
        mutate({ type: "update", id: recipe.id, changes: { macros: recipeMacros(fresh, recipe.porties?.waarde ?? null), ingredienten: withLinks(recipe.ingredienten, fresh) } }, `Macro's: ${recipe.titel.waarde}`);
        showToast({ message: "Macro's bijgewerkt" });
      },
    };
  };
  const shown = useMemo(() => sortRecipes(filterRecipes(all, filters, tagsOf), sort), [all, filters, sort, tagsOf]);
  const tags = useMemo(() => tagOptions(all, tagsOf), [all, tagsOf]);
  const tagNames = useMemo(() => tags.map((tag) => tag.naam), [tags]);
  // The counts follow the search and the other filters, so they say what a tap will show.
  const counts = useMemo(() => statusCounts(filterRecipes(all, { ...filters, status: "alle" }, tagsOf)), [all, filters, tagsOf]);
  const favoriteCount = useMemo(() => filterRecipes(all, { ...filters, favorieten: true }, tagsOf).length, [all, filters, tagsOf]);
  // Live counts: what a tap on a tag would show with everything else as it is (UX report UC01).
  const tagChoices = useMemo(() => tags.map((tag) => ({
    ...tag,
    count: filters.tags.includes(tag.naam) ? filterRecipes(all, filters, tagsOf).length : filterRecipes(all, { ...filters, tags: [...filters.tags, tag.naam] }, tagsOf).length,
  })), [tags, all, filters, tagsOf]);
  const activeFilterCount = filters.tags.length + (filters.status !== "alle" ? 1 : 0) + (filters.favorieten ? 1 : 0);
  const [addOpen, setAddOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>("link");
  const startAdd = (kind: ImportMode | "zelf" | "bulk") => {
    setAddOpen(false);
    setReview(null);
    if (kind === "zelf") navigate({ view: "nieuw" });
    else if (kind === "bulk") navigate({ view: "bulk" });
    else {
      setImportMode(kind);
      navigate({ view: "importeren" });
    }
  };
  const today = resource.data?.today ?? belgianToday();
  const failed = pending.filter((change) => change.error !== null);
  const filtered = hasFilters(filters);
  const current = "id" in route ? all.find((recipe) => recipe.id === route.id) ?? null : null;
  const preview = (id: string) => (photos.has(id) ? photos.get(id)!.preview : undefined);

  function save(recipe: Recipe, photo: PhotoChoice | undefined, existing: Recipe | null, conceptId: string | null = null) {
    if (existing) {
      const changes: Partial<Recipe> = {};
      for (const key of ["titel", "bron", "porties", "tijden", "ingredienten", "stappen", "macros", "tags", "verwijderdeAutoTags", "notities", "gegeten", "gemaakt", "score", "favoriet"] as const) {
        if (JSON.stringify(recipe[key]) !== JSON.stringify(existing[key])) (changes as Record<string, unknown>)[key] = recipe[key];
      }
      if (Object.keys(changes).length) {
        mutate({ type: "update", id: existing.id, changes }, `Gewijzigd: ${recipe.titel.waarde}`);
        showToast({ message: "Bewaard" });
      }
    } else {
      mutate({ type: "add", recipe, conceptId }, `Toegevoegd: ${recipe.titel.waarde}`);
      if (conceptId) conceptsState.hide(conceptId);
      showToast({ message: "Recept bewaard" });
    }
    if (photo) setPhoto(recipe.id, photo.data, photo.preview, photo.herkomst ?? "eigen");
    if (needsEstimate(recipe)) wantEstimate.current.add(recipe.id);
    navigate({ view: "detail", id: recipe.id }, { replace: true });
  }

  const missing = (
    <div className="recipe-missing">
      <p className="empty-state">{recipes ? "Dit recept bestaat niet (meer)." : "Recept laden…"}</p>
      <button type="button" className="button-ghost" onClick={() => navigate({ view: "lijst" })}>Naar alle recepten</button>
    </div>
  );

  let content;
  const concept = route.view === "concept" ? concepts.find((entry) => entry.id === route.id) ?? null : null;
  if (route.view === "boodschappen") {
    // Shown from the device at once: it never waits for the recipes or the server (BR-REC-73).
    content = (
      <>
        <SectionNav active="boodschappen" navigate={navigate} inTabBar={recipesOnly} />
        {shopping.items || !shopping.resource.error ? (
          <ShoppingList shopping={shopping} settings={settings} categoryOf={categoryOf} onSettings={() => navigate({ view: "instellingen" })} />
        ) : (
          <Panel title="Je lijst" icon="check" resource={shopping.resource} loadingText="Lijst laden…" refreshable={false}>
            <ResourceState loading={shopping.resource.loading} loadingLabel="Lijst laden" empty="De boodschappenlijst kon niet geladen worden." />
          </Panel>
        )}
      </>
    );
  } else if (route.view === "instellingen") {
    content = (
      <>
        <p className="recipe-back-line">
          <button type="button" className="recipe-link-button" onClick={() => (window.history.length > 1 ? window.history.back() : navigate({ view: "lijst" }))}>← Terug</button>
        </p>
        <RecipeSettings
          estimateAll={{ count: toEstimate(all).length, busy: bulk !== null && bulk.done < bulk.total && !bulk.stopped, progress: bulk, run: () => void estimateAll() }}
          recipes={all}
          libraryKeys={nutrition.library.keys()}
          pantry={pantry}
          settings={settings}
          csrfToken={props.csrfToken}
          canSetLimit={!recipesOnly}
        />
      </>
    );
  } else if (!recipes || (route.view === "lijst" && conceptsState.resource.loading && conceptsState.concepts === null)) {
    // On the list, also wait for the review queue: it sits above the recipes, so showing it later would push them down.
    content = (
      <Panel title="Recepten" icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        {resource.notConfigured
          ? <p className="empty-state">Er is nog geen data-repository gekoppeld. Zet GITHUB_DATA_TOKEN en GITHUB_DATA_REPO op de server (dezelfde als voor Boeken).</p>
          : <ResourceState loading={resource.loading} reserve="recipes" loadingLabel="Recepten laden" empty="De recepten konden niet geladen worden." />}
      </Panel>
    );
  } else if (route.view === "nieuw" || route.view === "bewerken") {
    const existing = route.view === "bewerken" ? current : null;
    content = route.view === "bewerken" && !existing ? missing : (
      <Panel title={existing ? "Recept bewerken" : "Nieuw recept"} icon="pot" resource={resource} stale={stale} loadingText="Recept laden…" refreshable={false}>
        <RecipeEditor
          key={existing?.id ?? "nieuw"}
          recipe={existing}
          currentPhoto={existing ? preview(existing.id) : undefined}
          nutrition={nutrition}
          tagSuggestions={tagNames}
          onSave={(recipe, photo) => save(recipe, photo, existing)}
          onCancel={() => (existing ? navigate({ view: "detail", id: existing.id }) : navigate({ view: "lijst" }))}
          onDelete={existing ? () => { mutate({ type: "delete", id: existing.id }, `Verwijderd: ${existing.titel.waarde}`); navigate({ view: "lijst" }, { replace: true }); } : undefined}
        />
      </Panel>
    );
  } else if (route.view === "importeren") {
    content = (
      <Panel title={review ? "Recept controleren" : "Recept importeren"} icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        {review ? (
          <RecipeReview
            key={review.recipe.id}
            review={review}
            csrfToken={props.csrfToken}
            nutrition={nutrition}
            tagSuggestions={tagNames}
            onApprove={(recipe, photo) => { setReview(null); save(recipe, photo, null); }}
            onLater={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, review)); setReview(null); navigate({ view: "lijst" }, { replace: true }); }}
            onAutoSave={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, review)); setReview(null); }}
            onCancel={() => setReview(null)}
          />
        ) : (
          <RecipeImport
            key={importMode}
            csrfToken={props.csrfToken}
            initialMode={importMode}
            recipes={all}
            onReview={setReview}
            onOpenRecipe={(id) => navigate({ view: "detail", id })}
            onCancel={() => navigate({ view: "lijst" })}
            onBulk={() => navigate({ view: "bulk" })}
          />
        )}
      </Panel>
    );
  } else if (route.view === "bulk") {
    content = (
      <Panel title="Bulkimport" icon="pot" resource={conceptsState.resource} loadingText="Recepten laden…" refreshable={false}>
        <BulkImport
          csrfToken={props.csrfToken}
          recipes={all}
          concepts={conceptsState.concepts}
          saveMany={conceptsState.saveMany}
          onDone={() => navigate({ view: "lijst" })}
          onCancel={() => navigate({ view: "importeren" })}
        />
      </Panel>
    );
  } else if (route.view === "aanvullen") {
    const base = concepts.find((entry) => entry.id === route.id) ?? null;
    content = !base ? (
      <div className="recipe-missing">
        <p className="empty-state">{conceptsState.concepts ? "Dit recept wacht niet (meer) op controle." : "Laden…"}</p>
        <button type="button" className="button-ghost" onClick={() => navigate({ view: "lijst" })}>Naar alle recepten</button>
      </div>
    ) : (
      <Panel title={review ? "Recept controleren" : "Recept aanvullen"} icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        {review ? (
          <RecipeReview
            key={review.recipe.id}
            review={review}
            csrfToken={props.csrfToken}
            nutrition={nutrition}
            tagSuggestions={tagNames}
            onApprove={(recipe, photo) => { setReview(null); save(recipe, photo, null, base.id); }}
            onLater={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, review)); setReview(null); navigate({ view: "lijst" }, { replace: true }); }}
            onAutoSave={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, review)); setReview(null); }}
            onCancel={() => setReview(null)}
          />
        ) : (
          <RecipeImport
            csrfToken={props.csrfToken}
            recipes={all}
            basis={{ conceptId: base.id, recipe: base.recept, fotoUrl: base.fotoUrl }}
            onReview={setReview}
            onOpenRecipe={(id) => navigate({ view: "detail", id })}
            onCancel={() => navigate({ view: "concept", id: base.id })}
          />
        )}
      </Panel>
    );
  } else if (route.view === "concept") {
    const fromConcept = concept ? reviewFromConcept(concept) : null;
    // The block above the review already explains a link-only concept.
    const reviewInput = fromConcept && concept && isLinkOnly(concept) && fromConcept.melding === LINK_ONLY_NOTICE ? { ...fromConcept, melding: null } : fromConcept;
    content = !concept || !reviewInput ? (
      <div className="recipe-missing">
        <p className="empty-state">{conceptsState.concepts ? "Dit recept wacht niet (meer) op controle." : "Laden…"}</p>
        <button type="button" className="button-ghost" onClick={() => navigate({ view: "lijst" })}>Naar alle recepten</button>
      </div>
    ) : (
      <Panel title="Recept controleren" icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        {isLinkOnly(concept) && (
          <div className="notice-list recipe-import-notice recipe-link-only" role="status">
            <p>Van dit recept is alleen de link bekend. Open de {concept.recept.bron.type === "instagram" ? "post" : "video"}, kopieer de caption of maak een screenshot, en voeg die toe.</p>
            <div className="book-actions">
              <button type="button" className="button-primary" onClick={() => { setReview(null); navigate({ view: "aanvullen", id: concept.id }); }}>Tekst of screenshot toevoegen</button>
              {concept.recept.bron.url && <a className="button-ghost" href={concept.recept.bron.url} target="_blank" rel="noreferrer">Open {concept.recept.bron.type === "instagram" ? "de post" : concept.recept.bron.type === "tiktok" ? "de video" : "de link"}</a>}
            </div>
          </div>
        )}
        <RecipeReview
          key={concept.id}
          review={reviewInput}
          csrfToken={props.csrfToken}
          nutrition={nutrition}
          tagSuggestions={tagNames}
          onApprove={(recipe, photo) => save(recipe, photo, null, concept.id)}
          onLater={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, reviewInput)); navigate({ view: "lijst" }, { replace: true }); }}
          onAutoSave={async (recipe) => { await conceptsState.saveForLater(conceptBody(recipe, reviewInput)); }}
          onReject={() => {
            conceptsState.reject(concept.id).catch((caught: unknown) => window.alert(caught instanceof Error ? caught.message : "Verwijderen is mislukt."));
            navigate({ view: "lijst" }, { replace: true });
          }}
          onCancel={() => navigate({ view: "lijst" })}
        />
      </Panel>
    );
  } else if (route.view === "maken") {
    content = (
      <Panel title="Wat kan ik maken?" icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        <WhatCanIMake
          recipes={all}
          libraryKeys={nutrition.library.keys()}
          pantry={pantry}
          onSettings={() => navigate({ view: "instellingen" })}
          onAddMissing={(recipe, ids) => addToList(shopping, contributionsFor([{ recipe, porties: recipe.porties?.waarde ?? 1, soort: "maken", datum: today, moment: null, ingredientIds: new Set(ids) }]), pantry, categoryOf)}
          onOpen={(id) => navigate({ view: "detail", id })}
          onBack={() => navigate({ view: "lijst" })}
        />
      </Panel>
    );
  } else if (route.view === "week") {
    const monday = (route.week && mondayOfWeekKey(route.week)) || mondayOf(planning.today ?? today);
    content = (
      <>
        <SectionNav active="week" navigate={navigate} inTabBar={recipesOnly} />
        {listNotice && (
          <p className="recipe-help plan-planned" role="status">
            {listNotice}{" "}
            <button type="button" className="recipe-link-button" onClick={() => { setListNotice(null); navigate({ view: "boodschappen" }); }}>Naar de lijst</button>
          </p>
        )}
        {planning.items ? (
          <WeekPlanner
            planning={planning}
            recipes={all}
            today={planning.today ?? today}
            monday={monday}
            lastMoment={lastMoment}
            hasVariant={hasVariant}
            onMoment={rememberMoment}
            onWeek={(next) => navigate({ view: "week", week: next === mondayOf(planning.today ?? today) ? null : weekKey(next) }, { replace: true })}
            onOpenRecipe={(id) => navigate({ view: "detail", id })}
            onMakeList={() => { setListNotice(null); setMakeListFor(monday); }}
          />
        ) : (
          <Panel title="Weekplanning" icon="calendar" resource={planning.resource} loadingText="Week laden…" refreshable={false}>
            <ResourceState loading={planning.resource.loading} empty="De weekplanning kon niet geladen worden." />
          </Panel>
        )}
        {makeListFor && planning.items && (
          <MakeListSheet
            monday={makeListFor}
            planItems={planning.items}
            recipes={all}
            variants={variants.byRecipe}
            shopping={shopping}
            pantry={pantry}
            categoryOf={categoryOf}
            onDone={(message) => { setMakeListFor(null); setListNotice(message); }}
            onClose={() => setMakeListFor(null)}
            onSettings={() => { setMakeListFor(null); navigate({ view: "instellingen" }); }}
          />
        )}
      </>
    );
  } else if (route.view === "detail" || route.view === "koken") {
    content = !current ? missing : (
      <>
        <RecipeDetail
          key={current.id}
          recipe={current}
          tags={tagsOf(current)}
          today={today}
          library={nutrition.library}
          unsaved={unsavedIds.has(current.id)}
          photoPreview={preview(current.id)}
          photoStatus={photoStatus.get(current.id)}
          onBack={() => navigate({ view: "lijst" })}
          onEdit={() => navigate({ view: "bewerken", id: current.id })}
          onCook={(portions) => { setCookPortions(portions); navigate({ view: "koken", id: current.id }); }}
          onPlan={(portions) => setPlanFor({ id: current.id, portions })}
          onShop={(portions) => showToast({ message: addToList(shopping, contributionsFor([{ recipe: current, porties: portions, soort: "recept", datum: today, moment: null }]), pantry, categoryOf), duration: 5000 })}
          onHealthier={() => setHealthierFor(current.id)}
          onToggleFavorite={() => mutate({ type: "update", id: current.id, changes: { favoriet: !current.favoriet } }, `${current.favoriet ? "Geen favoriet meer" : "Favoriet"}: ${current.titel.waarde}`)}
          onRetryPhoto={() => void retryPhoto(current.id)}
          onMade={(score) => { mutate({ type: "made", id: current.id, score, datum: belgianToday() }, `Gemaakt: ${current.titel.waarde}`); showToast({ message: "Vandaag gemaakt: bewaard" }); }}
          onScore={(score) => { mutate({ type: "update", id: current.id, changes: { score } }, `Score: ${current.titel.waarde}`); showToast({ message: "Score bewaard" }); }}
          onTags={(tagList, removedAuto) => {
            mutate({ type: "update", id: current.id, changes: { tags: tagList, verwijderdeAutoTags: [...new Set([...current.verwijderdeAutoTags, ...removedAuto])].slice(0, 50) } }, `Tags: ${current.titel.waarde}`);
            showToast({ message: "Tags bewaard" });
          }}
          onDelete={() => {
            mutate({ type: "delete", id: current.id }, `Verwijderd: ${current.titel.waarde}`);
            navigate({ view: "lijst" }, { replace: true });
            showToast({ message: `${current.titel.waarde} verwijderd` });
          }}
          basis={current.basis ? all.find((recipe) => recipe.id === current.basis) ?? null : null}
          onOpenRecipe={(id) => navigate({ view: "detail", id })}
          recalculate={recalculate(current)}
          estimate={{ busy: estimating.has(current.id), available: aiStatus.data ? aiStatus.data.beschikbaar && aiStatus.data.gebruikt < aiStatus.data.limiet : false, onEstimate: () => void runEstimate(current) }}
        />
        {planFor?.id === current.id && (
          <PlanSheet
            open
            recipes={all}
            recipe={{ ...current, porties: { waarde: planFor.portions, herkomst: "handmatig" } }}
            startDay={planning.today ?? today}
            today={planning.today ?? today}
            lastMoment={lastMoment}
            versie={planFor.versie}
            hasVariant={hasVariant}
            onPlan={(item) => {
              rememberMoment(item.moment);
              planning.change([{ type: "add", item: { ...item, receptId: current.id } }]);
              setPlanFor(null);
              showToast({ message: `Ingepland: ${current.titel.waarde}${item.versie === "gezonder" ? " (gezondere versie)" : ""}, ${planLabel(item.datum, item.moment)}.` });
            }}
            onClose={() => setPlanFor(null)}
          />
        )}
        {healthierFor === current.id && (
          <HealthierSheet
            recipe={current}
            variants={variants}
            settings={settings}
            nutrition={nutrition}
            csrfToken={props.csrfToken}
            onPlan={() => { setHealthierFor(null); setPlanFor({ id: current.id, portions: current.porties?.waarde ?? 2, versie: "gezonder" }); }}
            onSaveOwn={(variant) => {
              setHealthierFor(null);
              const own = ownRecipeFrom(current, variant, libraryResolver(nutrition.library, nutrition.proposals), newId(), new Date().toISOString());
              save(own, undefined, null);
              showToast({ message: "Eigen recept bewaard: de gezondere versie staat bij je recepten." });
              // The variant gets a copy of the photo of the original; it is sent once the recipe exists.
              const url = photoUrl(current);
              if (url) {
                void copyStoredPhoto(url).then((photo) => {
                  if (photo) setPhoto(own.id, photo.data, photo.preview, current.foto?.herkomst ?? "eigen");
                });
              }
            }}
            onClose={() => setHealthierFor(null)}
            onSettings={() => { setHealthierFor(null); navigate({ view: "instellingen" }); }}
          />
        )}
        {route.view === "koken" && (
          <CookingMode
            recipe={current}
            today={today}
            initialPortions={cookPortions}
            onMade={(score) => mutate({ type: "made", id: current.id, score, datum: belgianToday() }, `Gemaakt: ${current.titel.waarde}`)}
            onClose={() => navigate({ view: "detail", id: current.id }, { replace: true })}
          />
        )}
      </>
    );
  } else {
    content = (
      <div className="recipe-stack">
      <SectionNav active="lijst" navigate={navigate} inTabBar={recipesOnly} />
      {concepts.length > 0 && (
        <Panel title={`Te beoordelen (${concepts.length})`} icon="pot" resource={conceptsState.resource} loadingText="Recepten laden…" refreshable={false}>
          <ul className="recipe-concepts">
            {(allConcepts ? queue : queue.slice(0, CONCEPTS_SHOWN)).map((entry) => (
              <li key={entry.id}>
                <a href={`/recepten/concept/${entry.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); navigate({ view: "concept", id: entry.id }); }}>
                  <strong>{entry.recept.titel.waarde || "Zonder titel"}</strong>
                  <small>{[sourceLabel(entry.recept), isLinkOnly(entry) ? "alleen de link" : `${entry.recept.ingredienten.length} ingrediënten`].filter(Boolean).join(" · ")}</small>
                </a>
              </li>
            ))}
          </ul>
          {queue.length > CONCEPTS_SHOWN && (
            <button className="button-secondary is-block" type="button" onClick={() => setAllConcepts((value) => !value)}>
              {allConcepts ? "Toon minder" : `Toon alle ${queue.length}`}
            </button>
          )}
        </Panel>
      )}
      <Panel title="Mijn recepten" icon="pot" resource={resource} stale={stale} loadingText="Recepten laden…" refreshable={false}>
        {all.length === 0 ? (
          <div className="recipe-empty">
            <Icon name="pot" size={40} className="recipe-empty-icon" />
            <p className="empty-state">Nog geen recepten. Plak een link, de tekst van een recept of een screenshot, of typ er zelf een.</p>
            <button type="button" className="button-primary" onClick={() => setAddOpen(true)}><Icon name="plus" size={16} /> Eerste recept toevoegen</button>
          </div>
        ) : (
          <>
            <div className="recipe-toolbar">
              <label className="book-search">
                <span className="visually-hidden">Zoek op titel, ingrediënt of tag</span>
                <input type="search" value={filters.query} placeholder="Zoek op titel of ingrediënt" onChange={(event) => { setFilters({ ...filters, query: event.target.value }); setVisible(PAGE_SIZE); }} />
              </label>
              <button ref={filterButton} type="button" className={`button-ghost recipe-filter-button${activeFilterCount ? " is-active" : ""}`} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
                Filters{activeFilterCount > 0 && <span className="recipe-chip-count">{activeFilterCount}</span>}
              </button>
            </div>
            {activeFilterCount > 0 && (
              <div className="recipe-active-filters" role="group" aria-label="Gekozen filters">
                {filters.status !== "alle" && (
                  <button type="button" className="recipe-active-filter" aria-label={`Filter ${statusName(filters.status)} weghalen`} onClick={() => setFilters({ ...filters, status: "alle" })}>
                    {statusName(filters.status)} <span aria-hidden="true">×</span>
                  </button>
                )}
                {filters.favorieten && (
                  <button type="button" className="recipe-active-filter" aria-label="Filter favorieten weghalen" onClick={() => setFilters({ ...filters, favorieten: false })}>
                    Favorieten <span aria-hidden="true">×</span>
                  </button>
                )}
                {filters.tags.map((naam) => (
                  <button key={naam} type="button" className="recipe-active-filter" aria-label={`Filter ${tagLabel(naam)} weghalen`} onClick={() => setFilters({ ...filters, tags: filters.tags.filter((entry) => entry !== naam) })}>
                    {tagLabel(naam)} <span aria-hidden="true">×</span>
                  </button>
                ))}
                <button type="button" className="recipe-link-button" onClick={() => setFilters({ ...NO_FILTERS, query: filters.query })}>Wis filters</button>
              </div>
            )}
            <FilterPanel
              open={filtersOpen}
              options={tagChoices}
              selected={filters.tags}
              status={filters.status}
              statusCounts={counts}
              favorites={filters.favorieten}
              favoriteCount={favoriteCount}
              sort={sort}
              resultCount={shown.length}
              onToggle={(naam) => { setFilters({ ...filters, tags: filters.tags.includes(naam) ? filters.tags.filter((entry) => entry !== naam) : [...filters.tags, naam] }); setVisible(PAGE_SIZE); }}
              onStatus={(status) => { setFilters({ ...filters, status }); setVisible(PAGE_SIZE); }}
              onFavorites={(favorieten) => { setFilters({ ...filters, favorieten }); setVisible(PAGE_SIZE); }}
              onSort={setSort}
              onClear={() => setFilters({ ...NO_FILTERS, query: filters.query })}
              onClose={() => { setFiltersOpen(false); filterButton.current?.focus(); }}
            />
            <p className="visually-hidden" role="status" aria-live="polite">{filtered ? `${shown.length} van ${all.length} recepten` : `${all.length} recepten`}</p>
            {shown.length ? (
              <>
                <ul className="recipe-grid">
                  {shown.slice(0, visible).map((recipe) => (
                    <RecipeCard key={recipe.id} recipe={recipe} tags={tagsOf(recipe)} today={today} unsaved={unsavedIds.has(recipe.id)} preview={preview(recipe.id)} onOpen={() => navigate({ view: "detail", id: recipe.id })} />
                  ))}
                </ul>
                {shown.length > visible && (
                  <button className="button-secondary is-block" type="button" onClick={() => setVisible((value) => value + PAGE_SIZE)}>Toon meer ({shown.length - visible})</button>
                )}
              </>
            ) : (
              <div className="recipe-no-results">
                <p className="empty-state">
                  {filters.query.trim() ? `Geen recept met "${filters.query.trim()}"${activeFilterCount ? " en deze filters" : ""}.` : "Geen recepten die bij deze filters passen."}
                </p>
                <div className="book-actions">
                  {filters.query.trim() && <button type="button" className="button-ghost" onClick={() => setFilters({ ...filters, query: "" })}>Wis zoekterm</button>}
                  {activeFilterCount > 0 && <button type="button" className="button-ghost" onClick={() => setFilters({ ...NO_FILTERS, query: filters.query })}>Wis filters</button>}
                </div>
              </div>
            )}
          </>
        )}
      </Panel>
      </div>
    );
  }

  return (
    <AppShell
      {...props}
      wide={route.view === "lijst"}
      title={SUBSCREEN_TITLES[route.view] ?? "Recepten"}
      intro={route.view === "lijst" ? <p>Bewaar, plan en kook je recepten.</p> : undefined}
      actions={route.view === "lijst" && recipes && all.length > 0 ? (
        <>
          <button type="button" className="button-primary" onClick={() => setAddOpen(true)}><Icon name="plus" size={16} /> Recept toevoegen</button>
          <button type="button" className="button-ghost" onClick={() => navigate({ view: "maken" })}>Wat kan ik maken?</button>
        </>
      ) : undefined}
    >
      {(failed.length > 0 || [...photoStatus.values()].some((status) => status.state === "fout")) && (
        <div className="notice-list book-pending" role={failed.some((change) => change.tijdelijk === false) ? "alert" : "status"}>
          {failed.length > 0 && <p><strong>Nog niet bewaard:</strong> {failed.map((change) => change.label).join(" · ")}</p>}
          {failed.length > 0 && <p className="book-pending-reason">{failed[failed.length - 1].error} Je wijziging blijft op dit toestel tot ze bewaard is.</p>}
          {failed.length === 0 && <p><strong>Een foto is niet bewaard.</strong></p>}
          <div className="book-actions">
            <button className="button-primary" type="button" onClick={retryAll}>Opnieuw proberen</button>
            {failed.map((change) => (
              <button
                key={change.key}
                className="button-ghost"
                type="button"
                onClick={async () => {
                  const yes = await ask({ title: "Wijziging weggooien?", message: `"${change.label}" is nog niet bewaard. Weggooien kan niet ongedaan gemaakt worden.`, confirm: "Weggooien", cancel: "Bewaren", destructive: true });
                  if (yes) discard(change.key);
                }}
              >
                {failed.length > 1 ? `Weggooien: ${change.label}` : "Wijziging weggooien"}
              </button>
            ))}
          </div>
        </div>
      )}
      {confirmDialog}
      <AddRecipeSheet open={addOpen} onChoose={startAdd} onClose={() => setAddOpen(false)} />
      {content}
    </AppShell>
  );
}
