// Shows what the Garmin Connect Personal API returns for your own account:
//   node scripts/garmin-test.js [--activiteit <id>] [--zonder-waarden]
// Needs GARMIN_API_KEY. Prints to the terminal only and never writes a file: the output is
// health data and must not be committed. --zonder-waarden leaves out every value.
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatFetchError } from "../server/fetch-errors.js";
import { createGarminClient, garminConfigFromEnv } from "../server/garmin.js";
import { localDate } from "../server/health.js";
import { readFitSets } from "./garmin-fit.js";

const SEARCH_LIMIT = 50;
const known = (value) => value !== null && value !== undefined && value !== "";
const show = (value, unit = "") => (known(value) ? `${String(value).replace(/[\p{Cc}\p{Cf}]/gu, " ")}${unit}` : "niet beschikbaar");
const minutes = (seconds) => {
  if (!known(seconds)) return null;
  const total = Math.round(seconds / 60);
  return `${Math.floor(total / 60)} u ${total % 60} min`;
};
const kilos = (grams) => (known(grams) ? grams / 1000 : null);
const isStrength = (activity) =>
  activity?.summarizedExerciseSets?.length > 0 || /strength/.test(activity?.activityType?.typeKey ?? "");

function describe(error) {
  // Own messages have a code or a fixed Dutch text; anything else is shown as a safe category.
  const wait = known(error.retryAfterSeconds) ? ` Wacht minstens ${error.retryAfterSeconds} seconden.` : "";
  return `${error.code && error.upstreamStatus ? `${error.message}${wait} ` : ""}(${formatFetchError(error)})`;
}

export async function run({ client, fitSdk, activityId = null, withValues = true, now = Date.now(), log = console.log }) {
  const overview = [];
  const value = (text) => { if (withValues) log(text); };
  const field = (label, content, unit) => {
    overview.push([label, known(content) ? "beschikbaar" : "leeg"]);
    value(`  ${label}: ${show(content, unit)}`);
  };
  let stopped = false;

  // One attempt per part. A rejected key/token or a reached limit stops all further calls.
  async function part(title, load, print) {
    if (stopped) {
      overview.push([title, "overgeslagen"]);
      return null;
    }
    log(`\n${title}`);
    try {
      const data = await load();
      print(data);
      return data;
    } catch (error) {
      overview.push([title, "fout"]);
      log(`  Fout: ${describe(error)}`);
      if (["key_rejected", "token_rejected", "rate_limited"].includes(error.code)) stopped = true;
      return null;
    }
  }

  const today = localDate(now);
  await part("Toegangstoken", () => client.tokenExpiresAt(), (expiresAt) => {
    overview.push(["Toegangstoken", "beschikbaar"]);
    log(`  In orde, geldig tot ${new Date(expiresAt).toLocaleString("nl-BE", { timeZone: "Europe/Brussels" })}.`);
  });
  if (overview.at(-1)[1] === "fout") stopped = true;

  await part("Slaap (vandaag wakker geworden)", () => client.sleep(today), (sleep) => {
    field("Slaapduur", minutes(sleep?.sleepTimeSeconds));
    field("Diepe slaap", minutes(sleep?.deepSleepSeconds));
    field("Lichte slaap", minutes(sleep?.lightSleepSeconds));
    field("REM-slaap", minutes(sleep?.remSleepSeconds));
    field("Wakker", minutes(sleep?.awakeSleepSeconds));
    const scores = Object.entries(sleep?.sleepScores ?? {});
    if (!scores.length) field("Slaapscores", null);
    for (const [name, score] of scores) field(`Slaapscore ${show(name)}`, score?.value ?? score?.qualifierKey);
  });

  await part("Body Battery en stappen (vandaag)", () => client.dailySummaries(today, today), (days) => {
    const day = days?.data?.find((entry) => entry.calendarDate === today);
    field("Body Battery nu", day?.bodyBattery?.latestValue);
    field("Body Battery hoogste", day?.bodyBattery?.maxValue);
    field("Body Battery laagste", day?.bodyBattery?.minValue);
    field("Stappen", day?.movement?.steps?.value);
    field("Stappendoel", day?.movement?.steps?.goal);
  });

  const activities = await part("Laatste 5 activiteiten", () => client.activities({ limit: SEARCH_LIMIT }), (list) => {
    overview.push(["Activiteiten", list?.length ? "beschikbaar" : "leeg"]);
    if (!list?.length) log("  Geen activiteiten gevonden.");
    for (const item of (list ?? []).slice(0, 5)) {
      value(`  ${show(item.startTimeLocal)} | ${show(item.activityType?.typeKey)} | ${show(item.activityName)} | ${show(minutes(item.duration))} | id ${show(item.activityId)}`);
    }
  });

  const listed = activities?.find((item) => (activityId ? String(item.activityId) === activityId : isStrength(item)));
  const strengthId = activityId ?? listed?.activityId;
  if (!strengthId) {
    if (activities) log(`\nKrachttraining\n  Geen gevonden in je laatste ${SEARCH_LIMIT} activiteiten. Kies er zelf een met --activiteit <id>.`);
    overview.push(["Krachttraining", activities ? "niet gevonden" : "overgeslagen"]);
  } else {
    log(`\nKrachttraining${withValues ? ` ${show(listed?.startTimeLocal)} (id ${strengthId})` : ""}`);
    if (listed) {
      const totals = listed.summarizedExerciseSets ?? [];
      log("\nA. API: totaal per oefening");
      overview.push(["Kracht via API, totaal per oefening", totals.length ? "beschikbaar" : "leeg"]);
      if (!totals.length) log("  Leeg.");
      for (const item of totals) {
        value(`  ${show(item.subCategory ?? item.category)}: ${show(item.sets)} sets, ${show(item.reps)} reps samen, zwaarste ${show(kilos(item.maxWeight), " kg")}`);
      }
    } else if (activities) {
      log(`\nA. API: totaal per oefening\n  Deze activiteit staat niet in je laatste ${SEARCH_LIMIT}.`);
      overview.push(["Kracht via API, totaal per oefening", "niet gevonden"]);
    }

    await part("B. API: gepland schema (niet wat je echt deed)", () => client.activityWorkouts(strengthId), (workouts) => {
      const steps = (workouts ?? []).flatMap((workout) => workout.steps ?? []).filter((step) => step.exerciseCategory);
      overview.push(["Kracht via API, gepland schema", steps.length ? "beschikbaar" : "leeg"]);
      if (!steps.length) log("  Leeg: er was geen schema gekoppeld.");
      for (const step of steps) {
        const reps = step.durationType === "REPS" ? step.durationValue : null;
        value(`  ${show(step.exerciseName ?? step.exerciseCategory)}: ${show(reps)} reps, ${show(step.exerciseWeightValue, " kg")}`);
      }
    });

    if (!fitSdk) {
      log("\nC. Origineel bestand: elke set apart\n  Overgeslagen. Voer eerst uit: npm install --no-save @garmin/fitsdk");
      overview.push(["Kracht via FIT-bestand", "overgeslagen"]);
    } else {
      await part("C. Origineel bestand: elke set apart", async () => readFitSets(await client.activityFile(strengthId), fitSdk), (fit) => {
        const sets = fit?.sets.filter((set) => set.type !== "rest") ?? [];
        if (!fit) log("  Het originele bestand is geen FIT-bestand.");
        else if (!sets.length) log("  Geen sets in het bestand.");
        if (fit?.damaged) log("  Let op: het bestand is niet volledig leesbaar.");
        sets.forEach((set, index) => {
          value(`  Set ${index + 1}: ${show(set.exercise)}, ${show(set.reps)} reps, ${show(set.kg, " kg")}, ${show(known(set.seconds) ? Math.round(set.seconds) : null, " s")}`);
        });
        for (const [label, key] of [["oefening", "exercise"], ["reps", "reps"], ["gewicht", "kg"]]) {
          const filled = sets.filter((set) => known(set[key])).length;
          overview.push([`Kracht via FIT-bestand, ${label} per set`, !filled ? "leeg" : filled === sets.length ? "beschikbaar" : "deels beschikbaar"]);
        }
      });
    }
  }

  log("\nOverzicht");
  for (const [label, state] of overview) log(`  ${state.padEnd(18)} ${label}`);
  return overview;
}

async function main() {
  let options;
  try {
    options = parseArgs({ options: { activiteit: { type: "string" }, "zonder-waarden": { type: "boolean" } } }).values;
  } catch {
    options = null;
  }
  if (!options || (options.activiteit !== undefined && !/^[1-9]\d{0,18}$/.test(options.activiteit))) {
    console.error("Gebruik: node scripts/garmin-test.js [--activiteit <id>] [--zonder-waarden]");
    return 2;
  }
  try {
    loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let config;
  try {
    config = garminConfigFromEnv(process.env);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  if (!config) {
    console.error("GARMIN_API_KEY is niet ingesteld. Zie README, \"Garmin Connect Personal API\".");
    return 1;
  }
  const fitSdk = await import("@garmin/fitsdk").catch(() => null);
  const overview = await run({
    client: createGarminClient(config),
    fitSdk,
    activityId: options.activiteit ?? null,
    withValues: !options["zonder-waarden"],
  });
  return overview.some(([, state]) => state === "fout") ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
