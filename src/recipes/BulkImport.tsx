import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import type { Recipe, RecipeConcept } from "../types";
import { BULK_BATCH, bulkOutcome, linksFromFile, linksFromText, planBulk, type BulkLink, type BulkPlan } from "./bulk";
import { conceptBody } from "./importText";
import { newId } from "./recipes";
import { importLinks } from "./useConcepts";
import { useWakeLock } from "./useWakeLock";

type Phase = "kiezen" | "plan" | "bezig" | "klaar";

interface Report {
  verwerkt: number;
  recept: number;
  alleenLink: number;
  geenRecept: { link: BulkLink; titel: string }[];
  mislukt: { link: BulkLink; fout: string }[];
}

const EMPTY_REPORT: Report = { verwerkt: 0, recept: 0, alleenLink: 0, geenRecept: [], mislukt: [] };
const MAX_FILE_BYTES = 200 * 1024 * 1024;
/** At least this long per batch: two writes per batch stay well under the server's 30 per minute. */
const MIN_BATCH_MS = 4500;

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * Bulk import (phase 6, docs/recepten.md §10): the saved posts and favourite videos from the data
 * export of Instagram or TikTok, or pasted links, become concepts in "Te beoordelen". The links are
 * read in batches of 10 with the same import as a single link; you approve every recipe yourself.
 */
export function BulkImport({ csrfToken, recipes, concepts, saveMany, onDone, onCancel }: {
  csrfToken: string;
  recipes: Recipe[];
  concepts: RecipeConcept[] | null;
  saveMany: (concepten: object[]) => Promise<unknown>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("kiezen");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ name: string; links: BulkLink[] }[]>([]);
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  const [keepWithoutRecipe, setKeepWithoutRecipe] = useState(false);
  const [report, setReport] = useState<Report>(EMPTY_REPORT);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const stopRef = useRef(false);
  const remainingRef = useRef<BulkLink[]>([]);
  const textHelp = useId();
  const wakeLock = useWakeLock(phase === "bezig");

  // Leaving the screen stops after the current batch.
  useEffect(() => () => { stopRef.current = true; }, []);

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(event.target.files ?? [])];
    event.target.value = "";
    setError(null);
    const read: { name: string; links: BulkLink[] }[] = [];
    for (const file of chosen) {
      if (/\.zip$/i.test(file.name)) {
        setError(`"${file.name}" is een ZIP-bestand. Tik er in de app Bestanden op om het uit te pakken en kies dan het JSON-bestand erin (zie "Hoe vraag ik mijn gegevens aan?").`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" is te groot om te lezen.`);
        continue;
      }
      read.push({ name: file.name, links: linksFromFile(await file.text()) });
    }
    setFiles((current) => [...current.filter((entry) => !read.some((added) => added.name === entry.name)), ...read]);
  }

  function makePlan() {
    const links = [...files.flatMap((file) => file.links), ...linksFromText(text)];
    if (!links.length) {
      setError(files.length
        ? "In deze bestanden staan geen opgeslagen posts of favoriete video's. Kies saved_posts.json (Instagram) of user_data_tiktok.json (TikTok)."
        : "Kies een exportbestand of plak links.");
      return;
    }
    setError(null);
    setPlan(planBulk(links, recipes, concepts ?? []));
    setPhase("plan");
  }

  async function run(queue: BulkLink[], start: Report) {
    stopRef.current = false;
    setStopped(null);
    setReport(start);
    setTotal(start.verwerkt + queue.length);
    setPhase("bezig");
    remainingRef.current = queue;
    let current = start;
    let failuresInARow = 0;
    while (remainingRef.current.length && !stopRef.current) {
      const batch = remainingRef.current.slice(0, BULK_BATCH);
      const began = Date.now();
      try {
        const { resultaten } = await importLinks(batch.map((link) => link.url), csrfToken);
        const outcomes = batch.map((link, index) => bulkOutcome(link, resultaten[index]?.draft ?? null, resultaten[index]?.fout ?? null, newId(), keepWithoutRecipe));
        const concepten = outcomes.flatMap((outcome) => (outcome.soort === "recept" || outcome.soort === "alleen-link" ? [conceptBody(outcome.review.recipe, outcome.review).concept] : []));
        if (concepten.length) await saveMany(concepten);
        current = {
          verwerkt: current.verwerkt + batch.length,
          recept: current.recept + outcomes.filter((outcome) => outcome.soort === "recept").length,
          alleenLink: current.alleenLink + outcomes.filter((outcome) => outcome.soort === "alleen-link").length,
          geenRecept: [...current.geenRecept, ...outcomes.flatMap((outcome) => (outcome.soort === "geen-recept" ? [{ link: outcome.link, titel: outcome.titel }] : []))],
          mislukt: [...current.mislukt, ...outcomes.flatMap((outcome) => (outcome.soort === "mislukt" ? [{ link: outcome.link, fout: outcome.fout }] : []))],
        };
        remainingRef.current = remainingRef.current.slice(batch.length);
        failuresInARow = 0;
        setReport(current);
      } catch (caught) {
        // The batch stays in the queue: a second failure in a row pauses the run.
        failuresInARow += 1;
        if (failuresInARow >= 2) {
          setStopped(`Gepauzeerd: ${caught instanceof Error ? caught.message : "er ging iets mis."} Wat al verwerkt is, staat in de wachtrij.`);
          break;
        }
        await wait(5000);
        continue;
      }
      const rest = MIN_BATCH_MS - (Date.now() - began);
      if (remainingRef.current.length && rest > 0) await wait(rest);
    }
    if (stopRef.current && remainingRef.current.length) setStopped("Gestopt. Wat al verwerkt is, staat in de wachtrij; de rest kun je later verder doen.");
    setPhase("klaar");
  }

  const reset = () => {
    setPhase("kiezen");
    setPlan(null);
    setReport(EMPTY_REPORT);
    setStopped(null);
    remainingRef.current = [];
  };

  if (phase === "kiezen") {
    return (
      <div className="recipe-import">
        <p className="recipe-help">
          Kies het exportbestand van Instagram (je opgeslagen posts) of TikTok (je favoriete video's), of plak links. Elke link wordt een recept in "Te beoordelen"; niets komt in je recepten voor je het zelf goedkeurt.
        </p>
        <details className="recipe-bulk-help">
          <summary>Hoe vraag ik mijn gegevens aan?</summary>
          <h3>Instagram</h3>
          <ol>
            <li>Profiel → menu (☰) → Accountcentrum → Je gegevens en activiteit → Je gegevens downloaden.</li>
            <li>Kies "Een deel van je gegevens", vink alleen "Opgeslagen" aan, en kies "Naar apparaat downloaden".</li>
            <li>Formaat <strong>JSON</strong>, periode "Altijd". Na een tijdje krijg je een e-mail met een downloadlink.</li>
            <li>Pak het ZIP-bestand uit in de app Bestanden en kies hier <code>saved_posts.json</code> (in de map <code>your_instagram_activity/saved</code>).</li>
          </ol>
          <h3>TikTok</h3>
          <ol>
            <li>Profiel → menu (☰) → Instellingen en privacy → Account → Je gegevens downloaden.</li>
            <li>Kies het formaat <strong>JSON</strong> en vraag de gegevens aan. Dat kan enkele uren tot dagen duren.</li>
            <li>Download het bestand bij "Gegevens downloaden", pak het uit in de app Bestanden en kies hier <code>user_data_tiktok.json</code>.</li>
          </ol>
          <p>De namen van de menu's kunnen licht verschillen. De app leest alleen de links, de datum en (bij Instagram) de maker; de rest van het bestand blijft op je toestel.</p>
        </details>

        <div className="recipe-import-step">
          <label className="button-ghost recipe-file">
            Exportbestanden kiezen
            <input type="file" accept=".json,.txt,application/json,text/plain" multiple onChange={(event) => void chooseFiles(event)} />
          </label>
          {files.length > 0 && (
            <ul className="recipe-bulk-files">
              {files.map((file) => (
                <li key={file.name}>
                  <span>{file.name}: {file.links.length} {file.links.length === 1 ? "link" : "links"}</span>
                  <button type="button" className="button-ghost" aria-label={`${file.name} weghalen`} onClick={() => setFiles((current) => current.filter((entry) => entry !== file))}>×</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="recipe-import-step">
          <label>
            Of plak links
            <textarea value={text} rows={5} onChange={(event) => { setText(event.target.value); setError(null); }} placeholder={"Eén link per regel, bv.\nhttps://www.tiktok.com/@…/video/…\nhttps://www.instagram.com/reel/…"} aria-describedby={textHelp} />
          </label>
          <p id={textHelp} className="recipe-help">TikTok, Instagram en receptensites zoals Dagelijkse Kost.</p>
        </div>

        <div className="book-actions">
          <button type="button" className="button-primary" onClick={makePlan} disabled={!concepts}>{concepts ? "Links zoeken" : "Wachtrij laden…"}</button>
          <button type="button" className="button-ghost" onClick={onCancel}>Annuleren</button>
        </div>
        {error && <p className="book-error" role="alert">{error}</p>}
      </div>
    );
  }

  if (phase === "plan" && plan) {
    const count = plan.nieuw.length;
    return (
      <div className="recipe-import">
        <dl className="recipe-bulk-summary">
          <div><dt>Nieuw</dt><dd>{count}</dd></div>
          {plan.perType.tiktok > 0 && <div><dt>TikTok-video's</dt><dd>{plan.perType.tiktok}</dd></div>}
          {plan.perType.instagram > 0 && <div><dt>Instagram-posts</dt><dd>{plan.perType.instagram}</dd></div>}
          {plan.perType.website > 0 && <div><dt>Andere links</dt><dd>{plan.perType.website}</dd></div>}
          {plan.alAanwezig > 0 && <div><dt>Al in je recepten of wachtrij</dt><dd>{plan.alAanwezig}</dd></div>}
          {plan.dubbel > 0 && <div><dt>Dubbel</dt><dd>{plan.dubbel}</dd></div>}
        </dl>
        {plan.teVeel > 0 && <p className="notice-list recipe-import-notice" role="status">Er zijn nog {plan.teVeel} links meer. Doe na deze ronde opnieuw een bulkimport met hetzelfde bestand; wat al verwerkt is, wordt overgeslagen.</p>}
        {plan.perType.instagram > 0 && (
          <p className="recipe-help">Instagram geeft geen captions aan apps: die posts komen in de wachtrij met alleen de link. Daar voeg je later de caption of een screenshot toe.</p>
        )}
        {plan.perType.tiktok > 0 && (
          <p className="recipe-help">Van TikTok haalt de app de caption op. Ontbreekt die, dan komt de video in de wachtrij met alleen de link.</p>
        )}
        {count > 0 && (
          <label className="recipe-check">
            <input type="checkbox" checked={keepWithoutRecipe} onChange={(event) => setKeepWithoutRecipe(event.target.checked)} />
            Ook video's waarvan de tekst geen recept bevat in de wachtrij zetten (alleen de link)
          </label>
        )}
        <p className="recipe-help">Ongeveer {Math.max(1, Math.round((Math.ceil(count / BULK_BATCH) * MIN_BATCH_MS) / 60000))} min. Laat dit scherm open tot het klaar is.</p>
        <div className="book-actions">
          {count > 0 && <button type="button" className="button-primary" onClick={() => void run(plan.nieuw, EMPTY_REPORT)}>Importeren ({count})</button>}
          <button type="button" className="button-ghost" onClick={reset}>{count > 0 ? "Terug" : "Andere bestanden kiezen"}</button>
        </div>
      </div>
    );
  }

  const remaining = remainingRef.current.length;
  return (
    <div className="recipe-import">
      <div className="recipe-bulk-progress" role="status" aria-live="polite">
        <progress value={report.verwerkt} max={Math.max(total, 1)} aria-label="Voortgang van de bulkimport" />
        <p><strong>{report.verwerkt} van {total}</strong> verwerkt{phase === "bezig" ? "…" : "."}</p>
      </div>
      {phase === "bezig" && wakeLock !== "aan" && <p className="recipe-help">Laat het scherm aan: als je telefoon vergrendelt, pauzeert de import.</p>}

      <dl className="recipe-bulk-summary">
        <div><dt>In de wachtrij, met recept</dt><dd>{report.recept}</dd></div>
        <div><dt>In de wachtrij, alleen de link</dt><dd>{report.alleenLink}</dd></div>
        <div><dt>Overgeslagen: geen recept in tekst</dt><dd>{report.geenRecept.length}</dd></div>
        <div><dt>Mislukt</dt><dd>{report.mislukt.length}</dd></div>
      </dl>

      {stopped && <p className="notice-list recipe-import-notice" role="status">{stopped}</p>}

      {phase === "bezig" ? (
        <div className="book-actions">
          <button type="button" className="button-ghost" onClick={() => { stopRef.current = true; }}>Stoppen na deze reeks</button>
        </div>
      ) : (
        <>
          {report.geenRecept.length > 0 && (
            <details className="recipe-bulk-list">
              <summary>Overgeslagen: geen recept in tekst ({report.geenRecept.length})</summary>
              <ul>
                {report.geenRecept.map((entry) => (
                  <li key={entry.link.key}><a href={entry.link.url} target="_blank" rel="noreferrer">{entry.titel}</a></li>
                ))}
              </ul>
            </details>
          )}
          {report.mislukt.length > 0 && (
            <details className="recipe-bulk-list" open>
              <summary>Mislukt ({report.mislukt.length})</summary>
              <ul>
                {report.mislukt.map((entry) => (
                  <li key={entry.link.key}><a href={entry.link.url} target="_blank" rel="noreferrer">{entry.link.url}</a> <span className="recipe-muted">{entry.fout}</span></li>
                ))}
              </ul>
            </details>
          )}
          <div className="book-actions">
            <button type="button" className="button-primary" onClick={onDone}>Naar Te beoordelen</button>
            {(remaining > 0 || report.mislukt.length > 0) && (
              <button type="button" className="button-ghost" onClick={() => void run([...report.mislukt.map((entry) => entry.link), ...remainingRef.current], { ...report, verwerkt: report.verwerkt - report.mislukt.length, mislukt: [] })}>
                {remaining > 0 ? `Verder (${remaining + report.mislukt.length})` : `Mislukte opnieuw proberen (${report.mislukt.length})`}
              </button>
            )}
            <button type="button" className="button-ghost" onClick={reset}>Nog een bestand</button>
          </div>
        </>
      )}
    </div>
  );
}
