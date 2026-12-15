import { useEffect, useRef, useState, type PointerEvent } from "react";
import { MadeToday } from "./MadeToday";
import { Icon } from "../components/Icon";
import type { Recipe } from "../types";
import { groupIngredients, PortionStepper } from "./RecipeDetail";
import { basePortions, formatQuantity, scaleFactor, scaledName } from "./scale";
import { useWakeLock } from "./useWakeLock";

const CHECKED_KEY = "northstar.recipes-cooking";

/** Ticked-off ingredients per recipe stay on this device, so a reload mid-cooking keeps them. */
function loadChecked(id: string): Set<string> {
  try {
    const all = JSON.parse(window.localStorage.getItem(CHECKED_KEY) ?? "{}") as Record<string, unknown>;
    const list = all[id];
    return new Set(Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : []);
  } catch {
    return new Set();
  }
}

function saveChecked(id: string, checked: Set<string>) {
  try {
    const all = JSON.parse(window.localStorage.getItem(CHECKED_KEY) ?? "{}") as Record<string, unknown>;
    if (checked.size) all[id] = [...checked];
    else delete all[id];
    window.localStorage.setItem(CHECKED_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: ticking still works in this session.
  }
}

const WAKE_LOCK_TEXT = {
  aan: "Scherm blijft aan",
  uit: "Scherm kan uitgaan",
  geweigerd: "Scherm aan houden lukte niet: zet automatisch vergrendelen even uit.",
  "niet-ondersteund": "Deze browser kan het scherm niet aan houden: zet automatisch vergrendelen even uit.",
} as const;

export function CookingMode({ recipe, today, initialPortions, onMade, onClose }: { recipe: Recipe; today: string; initialPortions: number | null; onMade: (score: number | null) => void; onClose: () => void }) {
  const base = basePortions(recipe);
  const [portions, setPortions] = useState(initialPortions ?? base ?? 1);
  const [step, setStep] = useState(0);
  // After "Klaar" on the last step: ask whether you ate it (BR-REC-51).
  const [finished, setFinished] = useState(false);
  const [tab, setTab] = useState<"ingredienten" | "stappen">("ingredienten");
  const [checked, setChecked] = useState(() => loadChecked(recipe.id));
  const wakeLock = useWakeLock(true);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const factor = scaleFactor(recipe, portions);
  const steps = recipe.stappen;
  const last = steps.length - 1;

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") setStep((value) => Math.min(last, value + 1));
      if (event.key === "ArrowLeft") setStep((value) => Math.max(0, value - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [last, onClose]);

  function toggle(id: string) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveChecked(recipe.id, next);
      return next;
    });
  }

  function resetChecked() {
    setChecked(new Set());
    saveChecked(recipe.id, new Set());
  }

  const onPointerDown = (event: PointerEvent) => {
    swipeStart.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(event.clientY - start.y)) return;
    setStep((value) => (dx < 0 ? Math.min(last, value + 1) : Math.max(0, value - 1)));
  };

  const ingredients = (
    <section className="cook-ingredients" aria-labelledby="cook-ingredients-title">
      <div className="cook-section-head">
        <h3 id="cook-ingredients-title">Ingrediënten</h3>
        {checked.size > 0 && <button type="button" className="button-ghost" onClick={resetChecked}>Alles terugzetten</button>}
      </div>
      <PortionStepper portions={portions} onChange={setPortions} base={base} />
      {groupIngredients(recipe.ingredienten).map((group, index) => (
        <div key={`${group.groep ?? ""}-${index}`}>
          {group.groep && <h4 className="recipe-group">{group.groep}</h4>}
          <ul className="cook-checklist">
            {group.items.map((ingredient) => (
              <li key={ingredient.id}>
                <label className={checked.has(ingredient.id) ? "is-checked" : undefined}>
                  <input type="checkbox" checked={checked.has(ingredient.id)} onChange={() => toggle(ingredient.id)} />
                  <span className="recipe-amount">{formatQuantity(ingredient, factor)}</span>
                  <span>{scaledName(ingredient, factor)}{ingredient.optioneel && " (optioneel)"}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!recipe.ingredienten.length && <p className="empty-state">Geen ingrediënten.</p>}
    </section>
  );

  const stepsView = (
    <section className="cook-steps" aria-labelledby="cook-steps-title">
      <h3 id="cook-steps-title" className="visually-hidden">Bereiding</h3>
      {steps.length ? (
        <>
          <p className="cook-step-count">Stap {step + 1} van {steps.length}</p>
          {finished ? (
            <div className="cook-done" role="status">
              <p><strong>Klaar!</strong> Heb je het gegeten? Geef eventueel een score.</p>
              <MadeToday recipe={recipe} today={today} onMade={onMade} label="Ja, vandaag gemaakt" />
            </div>
          ) : (
            <div className="cook-step" onPointerDown={onPointerDown} onPointerUp={onPointerUp} aria-live="polite">
              <p>{steps[step].tekst.waarde}</p>
            </div>
          )}
          <div className="cook-step-nav">
            <button type="button" className="button-ghost" disabled={step === 0 && !finished} onClick={() => (finished ? setFinished(false) : setStep(step - 1))}>← {finished ? "Terug" : "Vorige"}</button>
            {finished ? null : step === last
              ? <button type="button" className="button-primary" onClick={() => setFinished(true)}>Klaar ✓</button>
              : <button type="button" className="button-primary" onClick={() => setStep(step + 1)}>Volgende →</button>}
          </div>
          <ol className="cook-step-dots" aria-label="Ga naar stap">
            {steps.map((_, index) => (
              <li key={index}>
                <button type="button" aria-label={`Stap ${index + 1}`} aria-current={index === step ? "step" : undefined} className={index === step ? "is-active" : undefined} onClick={() => { setStep(index); setFinished(false); }} />
              </li>
            ))}
          </ol>
        </>
      ) : <p className="empty-state">Dit recept heeft nog geen stappen.</p>}
    </section>
  );

  return (
    <div className="cook-mode" role="dialog" aria-modal="true" aria-labelledby="cook-title">
      <header className="cook-header">
        <div>
          <h2 id="cook-title">{recipe.titel.waarde}</h2>
          <p className={`cook-wakelock is-${wakeLock}`} role="status">{WAKE_LOCK_TEXT[wakeLock]}</p>
        </div>
        <button ref={closeRef} type="button" className="icon-button cook-close" aria-label="Kookmodus sluiten" onClick={onClose}>
          <Icon name="close" size={22} />
        </button>
      </header>
      <div className="cook-tabs book-tabs" role="tablist" aria-label="Kookmodus">
        <button type="button" role="tab" aria-selected={tab === "ingredienten"} className={tab === "ingredienten" ? "is-active" : undefined} onClick={() => setTab("ingredienten")}>
          Ingrediënten <span>{checked.size}/{recipe.ingredienten.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "stappen"} className={tab === "stappen" ? "is-active" : undefined} onClick={() => setTab("stappen")}>
          Stappen <span>{steps.length}</span>
        </button>
      </div>
      <div className={`cook-body is-${tab}`}>
        {ingredients}
        {stepsView}
      </div>
    </div>
  );
}
