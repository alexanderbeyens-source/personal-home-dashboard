import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { Icon, type IconName } from "../components/Icon";
import { LOCALE } from "../format";
import { bagelDoughWeight, calculateDough } from "../baking/calculator";
import { RECIPES, RECIPE_IDS, applyOverrides, isRecipeId, type RecipeId } from "../baking/recipes";
import {
  DEFAULT_TEMPERATURE,
  MAX_TEMPERATURE,
  MINUTE,
  MIN_TEMPERATURE,
  coldProofStep,
  completeStep,
  currentStepIndex,
  isNight,
  planBackwards,
  planEnd,
  type BakePlan,
} from "../baking/schedule";
import {
  loadCalculator,
  loadOverrides,
  loadPlan,
  saveCalculator,
  saveOverrides,
  savePlan,
  type CalculatorState,
  type OverridesByRecipe,
} from "../baking/storage";

// ---------- Opmaak ----------

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const timeFormat = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long" });

export function formatMoment(timestamp: number) {
  return dateTimeFormat.format(new Date(timestamp));
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} u` : `${hours} u ${String(rest).padStart(2, "0")}`;
}

const pad = (value: number) => String(value).padStart(2, "0");

function toInputValue(timestamp: number) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromInputValue(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return Number.NaN;
  const [, year, month, day, hour, minute] = match.map(Number);
  return new Date(year, month - 1, day, hour, minute).getTime();
}

/** Standaard doelmoment: overmorgen om 10:00, ruim genoeg voor een volledige planning. */
function defaultTarget(now: number) {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 2, 10, 0).getTime();
}

const parseNumber = (value: string) => (value.trim() === "" ? Number.NaN : Number(value.replace(",", ".")));
const grams = (value: number) => `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(value)} g`;

// ---------- Bouwstenen ----------

function Section({ title, icon, className = "", children }: { title: string; icon: IconName; className?: string; children: ReactNode }) {
  const headingId = `bake-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section className={`panel ${className}`} aria-labelledby={headingId}>
      <header className="panel-header">
        <div className="panel-title-group">
          <span className="panel-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
          <h2 id={headingId}>{title}</h2>
        </div>
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

type Feedback = { kind: "error"; text: string; earliest?: number } | null;

// ---------- Planner ----------

function PlannerForm({ onPlanned, overrides, onOverridesChange }: {
  onPlanned: (plan: BakePlan) => void;
  overrides: OverridesByRecipe;
  onOverridesChange: (next: OverridesByRecipe) => void;
}) {
  const [recipeId, setRecipeId] = useState<RecipeId>("sourdough");
  const [target, setTarget] = useState(() => toInputValue(defaultTarget(Date.now())));
  const [temperature, setTemperature] = useState(String(DEFAULT_TEMPERATURE));
  const [feedback, setFeedback] = useState<Feedback>(null);
  const recipe = useMemo(() => applyOverrides(RECIPES[recipeId], overrides[recipeId]), [recipeId, overrides]);

  function plan(targetMs: number) {
    const temp = parseNumber(temperature);
    const result = planBackwards(recipe, targetMs, temp, Date.now());
    if (result.status === "ok") {
      setFeedback(null);
      onPlanned(result.plan);
    } else if (result.status === "invalid-temperature") {
      setFeedback({ kind: "error", text: `De keukentemperatuur moet tussen ${MIN_TEMPERATURE} en ${MAX_TEMPERATURE} °C liggen.` });
    } else if (result.status === "invalid-target") {
      setFeedback({ kind: "error", text: "Kies een geldig doelmoment." });
    } else {
      setFeedback({
        kind: "error",
        text: `Dat doelmoment is niet haalbaar: de kortste planning duurt ${formatDuration(result.shortestMinutes)}. Vroegst mogelijk is ${formatMoment(result.earliest)}.`,
        earliest: result.earliest,
      });
    }
  }

  function setStepMinutes(stepId: string, value: string) {
    const minutes = parseNumber(value);
    const current = { ...(overrides[recipeId] ?? {}) };
    if (Number.isFinite(minutes) && minutes > 0) current[stepId] = minutes;
    else delete current[stepId];
    onOverridesChange({ ...overrides, [recipeId]: current });
  }

  return (
    <form
      className="bake-form"
      onSubmit={(event) => {
        event.preventDefault();
        plan(fromInputValue(target));
      }}
    >
      <label>
        Recept
        <select value={recipeId} onChange={(event) => isRecipeId(event.target.value) && setRecipeId(event.target.value)}>
          {RECIPE_IDS.map((id) => <option key={id} value={id}>{RECIPES[id].name}</option>)}
        </select>
      </label>
      <label>
        {RECIPES[recipeId].targetLabel} op
        <input type="datetime-local" value={target} required onChange={(event) => setTarget(event.target.value)} />
      </label>
      <label>
        Keukentemperatuur (°C)
        <input type="number" inputMode="decimal" min={MIN_TEMPERATURE} max={MAX_TEMPERATURE} step="0.5" value={temperature} onChange={(event) => setTemperature(event.target.value)} />
      </label>
      <button className="button-primary" type="submit">Plan</button>

      {feedback && (
        <div className="bake-notice is-error" role="alert">
          <p>{feedback.text}</p>
          {feedback.earliest && (
            <button className="button-ghost" type="button" onClick={() => {
              setTarget(toInputValue(feedback.earliest!));
              plan(feedback.earliest!);
            }}>
              Plan voor {formatMoment(feedback.earliest)}
            </button>
          )}
        </div>
      )}

      <details className="bake-durations">
        <summary>Stapduren aanpassen ({RECIPES[recipeId].name})</summary>
        <p className="bake-hint">In minuten, bewaard in deze browser. Bulkrijs en starter gelden bij 24 °C en worden daarna gecorrigeerd voor de keukentemperatuur.</p>
        <div className="bake-duration-grid">
          {recipe.steps.map((step) => (
            <label key={step.id}>
              {step.label}
              {step.coldProof && <small> ({formatDuration(step.coldProof.minMinutes)}–{formatDuration(step.coldProof.maxMinutes)})</small>}
              <input
                type="number"
                inputMode="numeric"
                min={step.coldProof?.minMinutes ?? 1}
                max={step.coldProof?.maxMinutes}
                value={step.minutes}
                onChange={(event) => setStepMinutes(step.id, event.target.value)}
              />
            </label>
          ))}
        </div>
        {overrides[recipeId] && Object.keys(overrides[recipeId] ?? {}).length > 0 && (
          <button className="button-ghost" type="button" onClick={() => onOverridesChange({ ...overrides, [recipeId]: {} })}>Standaardduren herstellen</button>
        )}
      </details>
    </form>
  );
}

// ---------- Tijdlijn ----------

function Timeline({ plan, now, onComplete, onReplan }: {
  plan: BakePlan;
  now: number;
  onComplete: (index: number) => void;
  onReplan: (target: number) => void;
}) {
  const cold = coldProofStep(plan);
  const coldAdjusted = cold !== null && plan.coldProofDefault !== null && cold.minutes !== plan.coldProofDefault;
  const active = currentStepIndex(plan);
  const end = planEnd(plan);
  const nightLabels = plan.steps.filter((step) => plan.nightSteps.includes(step.id)).map((step) => step.label.toLowerCase());

  return (
    <>
      <p className="bake-summary">
        <strong>{plan.recipeName}</strong> · {plan.targetLabel.toLowerCase()} op {dayFormat.format(new Date(end))} om {timeFormat.format(new Date(end))} · {plan.temperature} °C
        {end !== plan.target && <span className="bake-shifted"> (gepland was {formatMoment(plan.target)})</span>}
      </p>

      {coldAdjusted && cold && (
        <p className="bake-notice">
          Koude rijs: <strong>{formatDuration(cold.minutes)}</strong> in plaats van de standaard {formatDuration(plan.coldProofDefault!)}
          {plan.steps.some((step) => step.doneAt !== null) ? ", aangepast aan je planning." : ", zodat geen stap tussen 23:00 en 07:00 begint."}
        </p>
      )}

      {plan.nightSteps.length > 0 && (
        <div className="bake-notice is-warning" role="alert">
          <p>
            Let op: {nightLabels.join(", ")} {nightLabels.length === 1 ? "valt" : "vallen"} tussen 23:00 en 07:00.
            {cold && " De koude rijs kan binnen haar grenzen niet genoeg verlengd of ingekort worden om dat te vermijden."}
          </p>
          {plan.alternatives && (plan.alternatives.earlier || plan.alternatives.later) && (
            <div className="bake-actions">
              {plan.alternatives.earlier && <button className="button-ghost" type="button" onClick={() => onReplan(plan.alternatives!.earlier!)}>Vroeger: {formatMoment(plan.alternatives.earlier)}</button>}
              {plan.alternatives.later && <button className="button-ghost" type="button" onClick={() => onReplan(plan.alternatives!.later!)}>Later: {formatMoment(plan.alternatives.later)}</button>}
            </div>
          )}
        </div>
      )}

      <ol className="bake-timeline">
        {plan.steps.map((step, index) => {
          const done = step.doneAt !== null;
          const isActive = index === active;
          const night = !done && isNight(step.start);
          const late = !done && step.start + step.minutes * MINUTE < now;
          return (
            <li key={step.id} className={`bake-step${done ? " is-done" : ""}${isActive ? " is-active" : ""}`}>
              <label className="bake-check">
                <input
                  type="checkbox"
                  checked={done}
                  disabled={done}
                  onChange={() => onComplete(index)}
                  aria-label={`${step.label} afvinken`}
                />
              </label>
              <div className="bake-step-body">
                <div className="bake-step-head">
                  <time dateTime={new Date(step.start).toISOString()}>{formatMoment(step.start)}</time>
                  <span className="bake-duration">{formatDuration(step.minutes)}</span>
                </div>
                <strong>{step.label}</strong>
                <p>{step.instruction}</p>
                <div className="bake-tags">
                  {step.coldProof && <span>grenzen {formatDuration(step.coldProof.minMinutes)}–{formatDuration(step.coldProof.maxMinutes)}</span>}
                  {night && <span className="is-warning">nacht</span>}
                  {isActive && !late && <span className="is-accent">nu</span>}
                  {late && <span className="is-warning">loopt uit</span>}
                  {done && <span>klaar om {timeFormat.format(new Date(step.doneAt!))}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

// ---------- Calculator ----------

const RATIO_FIELDS = [
  { key: "hydration", label: "Hydratatie (%)" },
  { key: "salt", label: "Zout (%)" },
  { key: "starter", label: "Starter (%)" },
  { key: "starterHydration", label: "Starterhydratatie (%)" },
  { key: "honey", label: "Honing / moutstroop (%)" },
] as const;

function Calculator() {
  const [state, setState] = useState<CalculatorState>(loadCalculator);
  useEffect(() => saveCalculator(state), [state]);

  const update = (key: keyof CalculatorState, value: string) => {
    const number = parseNumber(value);
    setState((current) => ({ ...current, [key]: Number.isFinite(number) ? number : Number.NaN }));
  };

  const input = { hydration: state.hydration, salt: state.salt, starter: state.starter, starterHydration: state.starterHydration, honey: state.honey };
  const bagelWeight = bagelDoughWeight(state.bagelCount, state.bagelWeight);
  const calculation = state.mode === "flour"
    ? calculateDough({ ...input, flourTotal: state.flour })
    : calculateDough({ ...input, doughWeight: state.mode === "dough" ? state.doughWeight : bagelWeight ?? Number.NaN });

  const numberValue = (value: number) => (Number.isFinite(value) ? String(value) : "");

  return (
    <div className="bake-calculator">
      <div className="bake-segments" role="radiogroup" aria-label="Vertrekpunt">
        {([["flour", "Bloem"], ["dough", "Deeggewicht"], ["bagels", "Bagels"]] as const).map(([mode, label]) => (
          <button key={mode} type="button" role="radio" aria-checked={state.mode === mode} className={state.mode === mode ? "is-active" : ""} onClick={() => setState((current) => ({ ...current, mode }))}>
            {label}
          </button>
        ))}
      </div>

      <div className="bake-actions">
        {RECIPE_IDS.map((id) => (
          <button key={id} className="button-ghost" type="button" onClick={() => setState((current) => ({ ...current, ...RECIPES[id].ratios, mode: id === "bagels" ? "bagels" : current.mode === "bagels" ? "flour" : current.mode }))}>
            Percentages {RECIPES[id].name.toLowerCase()}
          </button>
        ))}
      </div>

      <div className="bake-form is-grid">
        {state.mode === "flour" && (
          <label>Totaal bloem (g)<input type="number" inputMode="decimal" min={0} value={numberValue(state.flour)} onChange={(event) => update("flour", event.target.value)} /></label>
        )}
        {state.mode === "dough" && (
          <label>Totaal deeggewicht (g)<input type="number" inputMode="decimal" min={0} value={numberValue(state.doughWeight)} onChange={(event) => update("doughWeight", event.target.value)} /></label>
        )}
        {state.mode === "bagels" && (
          <>
            <label>Aantal bagels<input type="number" inputMode="numeric" min={1} value={numberValue(state.bagelCount)} onChange={(event) => update("bagelCount", event.target.value)} /></label>
            <label>Gewicht per stuk (g)<input type="number" inputMode="decimal" min={1} value={numberValue(state.bagelWeight)} onChange={(event) => update("bagelWeight", event.target.value)} /></label>
          </>
        )}
        {RATIO_FIELDS.map((field) => (
          <label key={field.key}>{field.label}<input type="number" inputMode="decimal" min={0} step="0.5" value={numberValue(state[field.key])} onChange={(event) => update(field.key, event.target.value)} /></label>
        ))}
      </div>

      {calculation.ok ? (
        <dl className="bake-result" aria-live="polite">
          <div><dt>Bloem</dt><dd>{grams(calculation.result.flour)}</dd></div>
          <div><dt>Water</dt><dd>{grams(calculation.result.water)}</dd></div>
          <div><dt>Zout</dt><dd>{grams(calculation.result.salt)}</dd></div>
          <div><dt>Starter</dt><dd>{grams(calculation.result.starter)}</dd></div>
          {calculation.result.honey > 0 && <div><dt>Honing / moutstroop</dt><dd>{grams(calculation.result.honey)}</dd></div>}
          <div className="is-total"><dt>Totaal deeg</dt><dd>{grams(Math.round(calculation.result.doughWeight))}</dd></div>
        </dl>
      ) : (
        <p className="bake-notice is-error" role="alert">{calculation.error}</p>
      )}
      <p className="bake-hint">Percentages gelden tegenover alle bloem, inclusief de bloem in de starter. Gewichten zijn afgerond op 1 g, zout op 0,5 g.</p>
    </div>
  );
}

// ---------- Pagina ----------

export function BakingPage(props: PageProps) {
  const [plan, setPlan] = useState<BakePlan | null>(loadPlan);
  const [previous, setPrevious] = useState<BakePlan | null>(null);
  const [overrides, setOverrides] = useState<OverridesByRecipe>(loadOverrides);
  const now = useNow();

  useEffect(() => savePlan(plan), [plan]);
  useEffect(() => saveOverrides(overrides), [overrides]);

  function replan(target: number) {
    if (!plan) return;
    const recipe = applyOverrides(RECIPES[plan.recipeId], overrides[plan.recipeId]);
    const result = planBackwards(recipe, target, plan.temperature, Date.now());
    if (result.status === "ok") {
      setPrevious(null);
      setPlan(result.plan);
    }
  }

  const finished = plan !== null && plan.steps.every((step) => step.doneAt !== null);

  return (
    <AppShell {...props} wide title="Bakken" intro={<p>Kies wanneer je brood of bagels klaar moeten zijn; de planner rekent elke stap terug. De lopende planning blijft bewaard in deze browser.</p>}>
      <div className="page-grid">
        <Section title={plan ? "Bakplanning" : "Planner"} icon="flame" className="span-7">
          {plan ? (
            <>
              <Timeline
                plan={plan}
                now={now}
                onComplete={(index) => {
                  setPrevious(plan);
                  setPlan(completeStep(plan, index, Date.now()));
                }}
                onReplan={replan}
              />
              {finished && <p className="bake-notice">Alles afgevinkt. Smakelijk!</p>}
              <div className="bake-actions">
                {previous && <button className="button-ghost" type="button" onClick={() => { setPlan(previous); setPrevious(null); }}>Laatste afvinken ongedaan maken</button>}
                <button
                  className="button-ghost"
                  type="button"
                  onClick={() => {
                    if (finished || window.confirm("De lopende planning wissen?")) {
                      setPlan(null);
                      setPrevious(null);
                    }
                  }}
                >
                  Nieuwe planning
                </button>
              </div>
            </>
          ) : (
            <PlannerForm onPlanned={(next) => { setPrevious(null); setPlan(next); }} overrides={overrides} onOverridesChange={setOverrides} />
          )}
        </Section>
        <Section title="Calculator" icon="grid" className="span-5">
          <Calculator />
        </Section>
      </div>
    </AppShell>
  );
}
