import { useConfirm } from "../components/ConfirmDialog";
import { showToast } from "../components/Toast";
import { copyStoredPhoto } from "../recipes/photo";
import { RecipeSettings } from "../recipes/Settings";
import { useCallback, useMemo, useRef, useState } from "react";
import { AppShell, isRecipesOnly, type PageProps } from "../components/AppShell";
import { Icon } from "../components/Icon";
import { Panel, ResourceState } from "../components/Panel";
import { BulkImport } from "../recipes/BulkImport";
import { LINK_ONLY_NOTICE, isLinkOnly } from "../recipes/bulk";
import { CookingMode } from "../recipes/CookingMode";
import { RecipeDetail } from "../recipes/RecipeDetail";
import { FilterPanel } from "../recipes/FilterPanel";
import { RecipeEditor, type PhotoChoice } from "../recipes/RecipeEditor";
import { RecipeImport, RecipeReview } from "../recipes/RecipeImport";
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
  matchesStatus,
  newId,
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
import { libraryResolver } from "../recipes/nutrition";
import { MOMENTS, mondayOf, mondayOfWeekKey, planLabel, weekKey, type Moment } from "../recipes/planning";
import { useRecipes } from "../recipes/useRecipes";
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

/** Recepten | Week | Boodschappen: one calm switch above the list, the week and the shopping list (v2). */
function SectionNav({ active, navigate }: { active: Section; navigate: (route: RecipeRoute) => void }) {
  return (
    <nav className="recipe-section-nav" aria-label="Recepten, week en boodschappen">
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
  const meta = [time ? formatMinutes(time.waarde) : null, ...shownTags].filter(Boolean);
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

const STATUS_OPTIONS: { key: RecipeStatus; label: string }[] = [
  { key: "alle", label: "Alles" },
  { key: "gegeten", label: "Gegeten" },
  { key: "proberen", label: "Nog te proberen" },
];

export function RecipesPage(props: PageProps) {
  const { ask, dialog: confirmDialog } = useConfirm();
  const state = useRecipes(props.csrfToken, (message) => ask({ title: "Al in je recepten", message, confirm: "Toch toevoegen", cancel: "Niet toevoegen" }));
  const { resource, recipes, pending, unsavedIds, photos, photoStatus, mutate, setPhoto, retryPhoto, retryAll, discard, stale } = state;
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
  const shown = useMemo(() => sortRecipes(filterRecipes(all, filters, tagsOf), sort), [all, filters, sort, tagsOf]);
  const tags = useMemo(() => tagOptions(all, tagsOf), [all, tagsOf]);
  const tagNames = useMemo(() => tags.map((tag) => tag.naam), [tags]);
  // The counts follow the search and the other filters, so they say what a tap will show.
  const counts = useMemo(() => statusCounts(filterRecipes(all, { ...filters, status: "alle" }, tagsOf)), [all, filters, tagsOf]);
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
        <SectionNav active="boodschappen" navigate={navigate} />
        {shopping.items || !shopping.resource.error ? (
          <ShoppingList shopping={shopping} settings={settings} categoryOf={categoryOf} onSettings={() => navigate({ view: "instellingen" })} />
        ) : (
          <Panel title="Boodschappen" icon="check" resource={shopping.resource}>
            <ResourceState loading={shopping.resource.loading} empty="De boodschappenlijst kon niet geladen worden." />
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
          recipes={all}
          libraryKeys={nutrition.library.keys()}
          pantry={pantry}
          settings={settings}
          csrfToken={props.csrfToken}
          canSetLimit={!isRecipesOnly(props.user)}
        />
      </>
    );
  } else if (!recipes) {
    content = (
      <Panel title="Recepten" icon="pot" resource={resource} stale={stale}>
        {resource.notConfigured
          ? <p className="empty-state">Er is nog geen data-repository gekoppeld. Zet GITHUB_DATA_TOKEN en GITHUB_DATA_REPO op de server (dezelfde als voor Boeken).</p>
          : <ResourceState loading={resource.loading} empty="De recepten konden niet geladen worden." />}
      </Panel>
    );
  } else if (route.view === "nieuw" || route.view === "bewerken") {
    const existing = route.view === "bewerken" ? current : null;
    content = route.view === "bewerken" && !existing ? missing : (
      <Panel title={existing ? "Recept bewerken" : "Nieuw recept"} icon="pot" resource={resource} stale={stale}>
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
      <Panel title={review ? "Recept controleren" : "Recept importeren"} icon="pot" resource={resource} stale={stale}>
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
            csrfToken={props.csrfToken}
            canSetLimit={!isRecipesOnly(props.user)}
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
      <Panel title="Bulkimport" icon="pot" resource={conceptsState.resource}>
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
      <Panel title={review ? "Recept controleren" : "Recept aanvullen"} icon="pot" resource={resource} stale={stale}>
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
            canSetLimit={!isRecipesOnly(props.user)}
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
      <Panel title="Recept controleren" icon="pot" resource={resource} stale={stale}>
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
      <Panel title="Wat kan ik maken?" icon="pot" resource={resource} stale={stale}>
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
        <SectionNav active="week" navigate={navigate} />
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
          <Panel title="Week" icon="calendar" resource={planning.resource}>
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
          onMade={(score) => mutate({ type: "made", id: current.id, score, datum: belgianToday() }, `Gemaakt: ${current.titel.waarde}`)}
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
      <SectionNav active="lijst" navigate={navigate} />
      {concepts.length > 0 && (
        <Panel title={`Te beoordelen (${concepts.length})`} icon="pot" resource={conceptsState.resource}>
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
      <Panel title="Mijn recepten" icon="pot" resource={resource} stale={stale}>
        <div className="recipe-toolbar">
          <label className="book-search">
            <span className="visually-hidden">Zoek op titel, ingrediënt of tag</span>
            <input type="search" value={filters.query} placeholder="Zoek op titel of ingrediënt" onChange={(event) => { setFilters({ ...filters, query: event.target.value }); setVisible(PAGE_SIZE); }} />
          </label>
          <label className="book-sort">
            <span className="visually-hidden">Sorteren</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as RecipeSort)} aria-label="Sorteren">
              <option value="nieuwste">Laatst toegevoegd</option>
              <option value="score">Hoogste score</option>
              <option value="lang-niet">Lang niet meer gemaakt</option>
              <option value="titel">Titel A–Z</option>
              <option value="tijd">Snelste eerst</option>
            </select>
          </label>
        </div>
        <div className="recipe-segmented recipe-status-filter" role="radiogroup" aria-label="Status">
          {STATUS_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={filters.status === option.key}
              className={filters.status === option.key ? "is-active" : undefined}
              onClick={() => { setFilters({ ...filters, status: option.key }); setVisible(PAGE_SIZE); }}
            >
              {option.label} <span className="recipe-chip-count">{counts[option.key]}</span>
            </button>
          ))}
        </div>
        <div className="recipe-chips" role="group" aria-label="Filters">
          <button type="button" className={`recipe-chip${filters.favorieten ? " is-active" : ""}`} aria-pressed={filters.favorieten} onClick={() => { setFilters({ ...filters, favorieten: !filters.favorieten }); setVisible(PAGE_SIZE); }}>
            <Icon name="star" size={14} /> Favorieten
          </button>
          {tags.length > 0 && (
            <button ref={filterButton} type="button" className={`recipe-chip${filters.tags.length ? " is-active" : ""}`} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
              Filters{filters.tags.length > 0 && <> · {filters.tags.length}</>}
            </button>
          )}
        </div>
        {filters.tags.length > 0 && (
          <div className="recipe-active-filters" role="group" aria-label="Gekozen tags">
            {filters.tags.map((naam) => (
              <button key={naam} type="button" className="recipe-active-filter" aria-label={`Filter ${tagLabel(naam)} weghalen`} onClick={() => setFilters({ ...filters, tags: filters.tags.filter((entry) => entry !== naam) })}>
                {tagLabel(naam)} <span aria-hidden="true">×</span>
              </button>
            ))}
            <button type="button" className="recipe-link-button" onClick={() => setFilters(NO_FILTERS)}>Wis alles</button>
          </div>
        )}
        <FilterPanel
          open={filtersOpen}
          options={tags.filter((tag) => all.some((recipe) => matchesStatus(recipe, filters.status) && tagsOf(recipe).some((entry) => entry.naam === tag.naam)) || filters.tags.includes(tag.naam))}
          selected={filters.tags}
          resultCount={shown.length}
          onToggle={(naam) => { setFilters({ ...filters, tags: filters.tags.includes(naam) ? filters.tags.filter((entry) => entry !== naam) : [...filters.tags, naam] }); setVisible(PAGE_SIZE); }}
          onClear={() => setFilters({ ...filters, tags: [] })}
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
        ) : all.length ? (
          <p className="empty-state">Geen recepten die hierbij passen. <button type="button" className="button-ghost" onClick={() => setFilters(NO_FILTERS)}>Wis filters</button></p>
        ) : (
          <div className="recipe-empty">
            <p className="empty-state">Nog geen recepten. Importeer een recept uit een link of tekst, of typ er zelf een.</p>
            <div className="book-actions">
              <button type="button" className="button-primary" onClick={() => navigate({ view: "importeren" })}>Importeren</button>
              <button type="button" className="button-ghost" onClick={() => navigate({ view: "nieuw" })}><Icon name="plus" size={16} /> Nieuw recept</button>
            </div>
          </div>
        )}
      </Panel>
      </div>
    );
  }

  return (
    <AppShell
      {...props}
      title="Recepten"
      intro={route.view === "lijst" ? <p>Je recepten staan in je privé data-repository op GitHub; elke wijziging is een commit.</p> : undefined}
      actions={route.view === "lijst" && recipes ? (
        <>
          <button type="button" className="button-primary" onClick={() => { setReview(null); navigate({ view: "importeren" }); }}>Importeren</button>
          <button type="button" className="button-ghost" onClick={() => navigate({ view: "nieuw" })}><Icon name="plus" size={16} /> Nieuw recept</button>
          {all.length > 0 && <button type="button" className="button-ghost" onClick={() => navigate({ view: "maken" })}>Wat kan ik maken?</button>}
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
      {content}
    </AppShell>
  );
}
