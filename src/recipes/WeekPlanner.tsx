// The week planning (v2, fase 1a; docs/recepten.md §14): Monday to Sunday as a vertical list
// of days, so it works on a phone without a wide table. Adding, moving and changing portions
// happen in a sheet; nothing is dragged.

import { useMemo, useState } from "react";
import type { Recipe } from "../types";
import { formatTime } from "../format";
import { formatNumber } from "./scale";
import { Sheet } from "./Sheet";
import { normalize, newId } from "./recipes";
import {
  MOMENTS,
  MOMENT_LABELS,
  addDays,
  copyWeekOperations,
  dayLabel,
  itemsOfDay,
  mondayOf,
  newPlanItem,
  nextPlanPortions,
  shortDayLabel,
  weekDays,
  weekLabel,
  type Moment,
  type PlanItem,
} from "./planning";
import type { PlanningState } from "./usePlanning";
import type { SyncedState } from "./useSyncedOps";

const portionsLabel = (value: number) => `${formatNumber(value)} ${value === 1 ? "portie" : "porties"}`;
const defaultPortions = (recipe: Recipe | undefined) => {
  const value = recipe?.porties?.waarde;
  return value && value > 0 && value <= 20 ? Math.round(value * 2) / 2 : 2;
};

/** Day, moment and portions; used to plan a dish and to move one. */
function PlanFields({ days, today, day, moment, portions, onDay, onMoment, onPortions }: {
  days: string[];
  today: string;
  day: string;
  moment: Moment;
  portions: number;
  onDay: (day: string) => void;
  onMoment: (moment: Moment) => void;
  onPortions: (portions: number) => void;
}) {
  const weeks = [days.slice(0, 7), days.slice(7, 14)].filter((week) => week.length);
  return (
    <>
      {weeks.map((week, index) => (
        <fieldset key={week[0]} className="recipe-filter-group">
          <legend>{index === 0 ? weekLabel(week[0]) : `Volgende week · ${weekLabel(week[0]).split(" · ")[1]}`}</legend>
          <div className="plan-days">
            {week.map((option) => (
              <button
                key={option} type="button" aria-pressed={option === day}
                className={`plan-day-choice${option === day ? " is-active" : ""}${option === today ? " is-today" : ""}`}
                onClick={() => onDay(option)}
              >
                <span>{shortDayLabel(option)}</span>
                <strong>{Number(option.slice(8))}</strong>
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="recipe-filter-group">
        <legend>Moment</legend>
        <div className="recipe-segmented" role="radiogroup" aria-label="Moment">
          {MOMENTS.map((option) => (
            <button key={option} type="button" role="radio" aria-checked={moment === option} className={moment === option ? "is-active" : undefined} onClick={() => onMoment(option)}>
              {MOMENT_LABELS[option]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="recipe-filter-group">
        <legend>Porties</legend>
        <div className="recipe-portions">
          <button type="button" className="button-ghost" aria-label="Minder porties" disabled={portions <= 0.5} onClick={() => onPortions(nextPlanPortions(portions, -1))}>−</button>
          <output aria-live="polite">{portionsLabel(portions)}</output>
          <button type="button" className="button-ghost" aria-label="Meer porties" disabled={portions >= 20} onClick={() => onPortions(nextPlanPortions(portions, 1))}>+</button>
        </div>
      </fieldset>
    </>
  );
}

/** "Plan in": a dish on a day of this week or the next (from the detail screen or the week). */
/** "Gezondere versie" on or off, only when a proposal exists (fase 2). */
function VersionField({ value, onChange }: { value: PlanItem["versie"]; onChange: (value: PlanItem["versie"]) => void }) {
  return (
    <fieldset className="recipe-filter-group">
      <legend>Versie</legend>
      <div className="recipe-segmented" role="radiogroup" aria-label="Versie">
        <button type="button" role="radio" aria-checked={value === "origineel"} className={value === "origineel" ? "is-active" : undefined} onClick={() => onChange("origineel")}>Origineel</button>
        <button type="button" role="radio" aria-checked={value === "gezonder"} className={value === "gezonder" ? "is-active" : undefined} onClick={() => onChange("gezonder")}>Gezondere versie</button>
      </div>
    </fieldset>
  );
}

export function PlanSheet({ open, recipes, recipe: fixed, startDay, today, lastMoment, versie: startVersion = "origineel", hasVariant, onPlan, onClose }: {
  open: boolean;
  recipes: Recipe[];
  /** A recipe chosen already (from the detail screen); without it you pick one here. */
  recipe?: Recipe | null;
  startDay: string;
  today: string;
  lastMoment: Moment;
  /** "Plan deze versie in" from "Gezonder maken" starts on the healthier version. */
  versie?: PlanItem["versie"];
  /** Whether a recipe has a healthier proposal (then the version can be chosen). */
  hasVariant?: (receptId: string) => boolean;
  onPlan: (item: PlanItem) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Recipe | null>(fixed ?? null);
  const [version, setVersion] = useState<PlanItem["versie"]>(startVersion);
  const [query, setQuery] = useState("");
  const [day, setDay] = useState(startDay);
  const [moment, setMoment] = useState<Moment>(lastMoment);
  const [portions, setPortions] = useState(defaultPortions(fixed ?? undefined));
  const days = useMemo(() => [...weekDays(mondayOf(startDay)), ...weekDays(addDays(mondayOf(startDay), 7))], [startDay]);
  const recipe = fixed ?? chosen;

  // Favourites first, then by title; the search looks at the title.
  const options = useMemo(() => {
    const wanted = normalize(query);
    return recipes
      .filter((option) => !wanted || normalize(option.titel.waarde).includes(wanted))
      .sort((a, b) => Number(b.favoriet) - Number(a.favoriet) || a.titel.waarde.localeCompare(b.titel.waarde, "nl"))
      .slice(0, 40);
  }, [recipes, query]);

  return (
    <Sheet
      open={open}
      title={recipe ? "Plan in" : "Gerecht toevoegen"}
      onClose={onClose}
      footer={recipe ? (
        <>
          {!fixed && <button type="button" className="button-ghost" onClick={() => setChosen(null)}>Ander recept</button>}
          <button type="button" className="button-primary" onClick={() => onPlan(newPlanItem(newId(), day, moment, recipe.id, portions, hasVariant?.(recipe.id) ? version : "origineel"))}>Inplannen</button>
        </>
      ) : undefined}
    >
      {recipe ? (
        <>
          <p className="plan-chosen"><strong>{recipe.titel.waarde}</strong></p>
          <PlanFields days={days} today={today} day={day} moment={moment} portions={portions} onDay={setDay} onMoment={setMoment} onPortions={setPortions} />
          {hasVariant?.(recipe.id) && <VersionField value={version} onChange={setVersion} />}
        </>
      ) : (
        <>
          <label className="plan-search">
            Zoek een recept
            <input type="search" value={query} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" placeholder="bv. lasagne" onChange={(event) => setQuery(event.target.value)} />
          </label>
          {options.length ? (
            <ul className="plan-recipe-list">
              {options.map((option) => (
                <li key={option.id}>
                  <button type="button" onClick={() => { setChosen(option); setPortions(defaultPortions(option)); }}>
                    <strong>{option.titel.waarde}</strong>
                    {option.favoriet && <small>Favoriet</small>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="recipe-muted">{recipes.length ? "Geen recept gevonden." : "Nog geen recepten."}</p>}
        </>
      )}
    </Sheet>
  );
}

/** Move a planned dish, change its portions or remove it. */
function EditSheet({ item, recipe, today, hasVariant, onSave, onDelete, onClose }: {
  item: PlanItem;
  recipe: Recipe | undefined;
  today: string;
  hasVariant: boolean;
  onSave: (changes: { datum: string; moment: Moment; porties: number; versie: PlanItem["versie"] }) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [day, setDay] = useState(item.datum);
  const [moment, setMoment] = useState<Moment>(item.moment);
  const [portions, setPortions] = useState(item.porties);
  const [version, setVersion] = useState(item.versie);
  const days = useMemo(() => [...weekDays(mondayOf(item.datum)), ...weekDays(addDays(mondayOf(item.datum), 7))], [item.datum]);
  return (
    <Sheet
      open
      title="Gerecht wijzigen"
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="button-ghost" onClick={onDelete}>Verwijderen</button>
          <button type="button" className="button-primary" onClick={() => onSave({ datum: day, moment, porties: portions, versie: version })}>Bewaren</button>
        </>
      )}
    >
      <p className="plan-chosen"><strong>{recipe?.titel.waarde ?? "Verwijderd recept"}</strong></p>
      <PlanFields days={days} today={today} day={day} moment={moment} portions={portions} onDay={setDay} onMoment={setMoment} onPortions={setPortions} />
      {(hasVariant || item.versie === "gezonder") && <VersionField value={version} onChange={setVersion} />}
      {version === "gezonder" && !hasVariant && <p className="recipe-help">Er is geen voorstel meer voor dit recept: de boodschappenlijst gebruikt het origineel.</p>}
    </Sheet>
  );
}

export function WeekPlanner({ planning, recipes, today, monday, lastMoment, hasVariant, onMoment, onWeek, onOpenRecipe, onMakeList }: {
  planning: PlanningState;
  recipes: Recipe[];
  today: string;
  monday: string;
  lastMoment: Moment;
  /** Whether a recipe has a healthier proposal (fase 2). */
  hasVariant?: (receptId: string) => boolean;
  onMoment: (moment: Moment) => void;
  onWeek: (monday: string) => void;
  onOpenRecipe: (id: string) => void;
  /** "Maak boodschappenlijst" for this week (v2, fase 1b). */
  onMakeList?: () => void;
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlanItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const byId = useMemo(() => new Map(recipes.map((recipe) => [recipe.id, recipe])), [recipes]);
  const items = planning.items ?? [];
  const days = weekDays(monday);
  const thisWeek = mondayOf(today);
  const planned = items.filter((item) => days.includes(item.datum)).length;

  function copyToNextWeek() {
    const operations = copyWeekOperations(items, monday, newId);
    const before = items.length;
    planning.change(operations);
    // What is planned next week already is skipped, so count what really gets added.
    const after = before + operations.filter((operation) => operation.type === "add" && !items.some((other) => other.receptId === operation.item.receptId && other.datum === operation.item.datum && other.moment === operation.item.moment)).length;
    setNotice(after > before ? `${after - before} ${after - before === 1 ? "gerecht" : "gerechten"} gekopieerd naar volgende week.` : "Alles stond volgende week al ingepland.");
  }

  return (
    <div className="plan-week">
      <div className="plan-week-head">
        <button type="button" className="button-ghost" aria-label="Vorige week" onClick={() => onWeek(addDays(monday, -7))}>‹</button>
        <h3 aria-live="polite">{weekLabel(monday)}</h3>
        <button type="button" className="button-ghost" aria-label="Volgende week" onClick={() => onWeek(addDays(monday, 7))}>›</button>
      </div>
      {monday !== thisWeek && <button type="button" className="button-ghost plan-this-week" onClick={() => onWeek(thisWeek)}>Deze week</button>}
      <PlanStatus planning={planning} />
      {notice && <p className="recipe-help" role="status">{notice}</p>}
      <ol className="plan-days-list">
        {days.map((day) => {
          const dayItems = itemsOfDay(items, day);
          return (
            <li key={day} className={`plan-day${day === today ? " is-today" : ""}`}>
              <h4>{dayLabel(day)}{day === today && <span className="plan-today"> · vandaag</span>}</h4>
              {dayItems.length > 0 && (
                <ul className="plan-items">
                  {dayItems.map((item) => {
                    const recipe = byId.get(item.receptId);
                    return (
                      <li key={item.id}>
                        <span className="plan-moment">{MOMENT_LABELS[item.moment]}</span>
                        {recipe ? (
                          <a href={`/recepten/${recipe.id}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); onOpenRecipe(recipe.id); }}>{recipe.titel.waarde}</a>
                        ) : <span className="recipe-muted">Verwijderd recept</span>}
                        <small>{portionsLabel(item.porties)}{item.versie === "gezonder" && " · gezonder"}</small>
                        <button type="button" className="button-ghost plan-edit" aria-label={`Wijzig ${recipe?.titel.waarde ?? "gerecht"} op ${dayLabel(day)}`} onClick={() => setEditing(item)}>Wijzig</button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button type="button" className="button-ghost plan-add" onClick={() => { setNotice(null); setAdding(day); }}>+ Toevoegen</button>
            </li>
          );
        })}
      </ol>
      <div className="plan-week-foot">
        {onMakeList && <button type="button" className="button-primary" disabled={planned === 0} onClick={onMakeList}>Maak boodschappenlijst</button>}
        <button type="button" className="button-ghost" disabled={planned === 0} onClick={copyToNextWeek}>Kopieer naar volgende week</button>
      </div>
      {adding && (
        <PlanSheet
          open
          recipes={recipes}
          startDay={adding}
          today={today}
          lastMoment={lastMoment}
          hasVariant={hasVariant}
          onPlan={(item) => { onMoment(item.moment); planning.change([{ type: "add", item }]); setAdding(null); }}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && (
        <EditSheet
          item={editing}
          recipe={byId.get(editing.receptId)}
          today={today}
          hasVariant={hasVariant?.(editing.receptId) ?? false}
          onSave={(changes) => {
            planning.change([{ type: "update", id: editing.id, ...changes, tijdstip: new Date().toISOString() }]);
            setEditing(null);
          }}
          onDelete={() => { planning.change([{ type: "delete", id: editing.id }]); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Saved, waiting or shown from the device (BR-REC-66). */
export function PlanStatus({ planning }: { planning: Pick<SyncedState<unknown, unknown>, "error" | "pendingCount" | "retry" | "fromDevice" | "updatedAt"> }) {
  if (planning.error && planning.pendingCount > 0) {
    return (
      <p className="plan-status is-waiting" role="status">
        {planning.pendingCount} {planning.pendingCount === 1 ? "wijziging" : "wijzigingen"} nog niet bewaard. {planning.error}{" "}
        <button type="button" className="button-ghost" onClick={planning.retry}>Opnieuw proberen</button>
      </p>
    );
  }
  if (planning.error) return <p className="book-error" role="alert">{planning.error}</p>;
  if (planning.pendingCount > 0) return <p className="plan-status" role="status">Bewaren…</p>;
  if (planning.fromDevice) return <p className="plan-status" role="status">Bewaard op dit toestel{planning.updatedAt ? ` · bijgewerkt om ${formatTime(planning.updatedAt)}` : ""}. De server wordt gewekt…</p>;
  return null;
}
