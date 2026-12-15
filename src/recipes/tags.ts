// Automatic tags for the Recepten tab (phase 4, BR-REC-27…): deterministic rules on the
// ingredients, the title and the macros. No AI. When a rule is unsure, it sets no tag: no tag
// is better than a wrong one.

import type { LibraryEntry, MacroKey, Recipe, RecipeIngredient, RecipeTag, TagCategorie } from "../types";
import { ingredientKey, missingMacros, preferredKey, singularForms, weightOf } from "./nutrition";

const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// ---------- What an ingredient is ----------

/** vlees … honing are animal; "vegetarisch" is vegetarian but maybe not vegan (pesto, mayonaise). */
export type IngredientKind = "vlees" | "vis" | "zeevruchten" | "zuivel" | "ei" | "honing" | "vegetarisch" | "plant" | "onbekend";

interface WordRule { test: RegExp; kind: IngredientKind; eiwit?: string }

// Checked in order per word: the first rule that matches wins.
const WORD_RULES: WordRule[] = [
  // Plant versions of animal products ("kokosmelk", "pindakaas", "groentebouillon").
  { test: /^(kokos|amandel|haver|soja|rijstmelk|rijstdrank|cashew|pinda|noten|hazelnoot|groente|plantaardig|vegan|vega$|vegetarisch|veggie|ijsblok)/, kind: "plant" },
  { test: /^(tofu|tempeh|seitan)/, kind: "plant", eiwit: "tofu" },
  { test: /^(worcester|vissaus|ansjovis|fish)/, kind: "vis" },
  { test: /^(garna|scampi|mossel|inktvis|octopus|calamar|kreeft|krab|langoustine|coquille|jakobsschelp|oester|zeevruchten|shrimp|prawn)/, kind: "zeevruchten", eiwit: "zeevruchten" },
  { test: /^(vis$|visfilet|zalm|tonijn|kabeljauw|forel|makreel|haring|sardien|sardine|tilapia|pangasius|heek|zeebaars|dorade|zeetong|tong$|scholvis|koolvis|schelvis|bokking|paling|wijting|snoekbaars|surimi|salmon|tuna|cod$)/, kind: "vis", eiwit: "vis" },
  { test: /^(kip|kippe|kuiken|haantje|chicken)/, kind: "vlees", eiwit: "kip" },
  { test: /^(kalkoen|turkey)/, kind: "vlees", eiwit: "kalkoen" },
  { test: /^(eend|gans|parelhoen|fazant|gevogelte)/, kind: "vlees", eiwit: "gevogelte" },
  { test: /^(rund|kalf|biefstuk|entrecote|ossenhaas|rosbief|steak|beef|stoofvlees|carpaccio)/, kind: "vlees", eiwit: "rund" },
  { test: /^(varken|spek|ham$|hamblok|bacon|pancetta|chorizo|salami|prosciutto|serrano|lardon|ribbetje|spareribs|worst|braadworst|chipolata|pork)/, kind: "vlees", eiwit: "varken" },
  { test: /^(lam$|lams|schapenvlees|lamb)/, kind: "vlees", eiwit: "lam" },
  { test: /^(gehakt$|gehaktbal|balletje|vlees|konijn|hert|everzwijn|wild$|gelatine|reuzel|bouillon.*(kip|rund|vlees)|mince)/, kind: "vlees", eiwit: "vlees" },
  { test: /^(eiwitpoeder|whey)/, kind: "zuivel" },
  { test: /^(ei|eieren|eitje|eitjes|eigeel|eiwit|eidooier|eidooiers|egg|eggs)$/, kind: "ei", eiwit: "ei" },
  { test: /^honing|^honey/, kind: "honing" },
  {
    test: /^(melk|boter|room|slagroom|kookroom|yoghurt|yogurt|kaas|kwark|mascarpone|ricotta|mozzarella|burrata|parmezaan|parmigiano|pecorino|feta|halloumi|cheddar|gruyere|emmentaler|gouda|gorgonzola|brie|camembert|geitenkaas|roomkaas|creme|karnemelk|ghee|skyr|paneer|cottage|platte ?kaas|ijs$|butter|cream|cheese|milk)|(kaas|melk|boter|room|yoghurt)$/,
    kind: "zuivel",
  },
  { test: /^(pesto|mayonaise|mayo$|chocolade|tzatziki|aioli|hollandaise|bearnaise|lange ?vinger|koekje|speculoos|bladerdeeg|kruimeldeeg|taartdeeg|brioche|naan|wafel|cake)/, kind: "vegetarisch" },
  { test: /^(bouillon|fond$|jus$)/, kind: "onbekend" },
  { test: /^(kikkererwt|linze|kidneybon|bonen$|bonenmix|spliterwt|kapucijner|edamame|chickpea|lentil|beans$)/, kind: "plant", eiwit: "peulvruchten" },
  {
    test: /^(ui|uien|sjalot|bosui|lente|look|knoflook|tomaat|tomaten|kerstomaat|cherrytomaat|passata|paprika|courgette|aubergine|wortel|aardappel|kriel|prei|selder|spinazie|sla$|rucola|broccoli|bloemkool|kool|spruit|sperzie|tuinbon|erwt|doperwt|mais|komkommer|champignon|paddenstoel|shiitake|oesterzwam|pompoen|venkel|asperge|radijs|biet|jalapeno|chili|peper|avocado|olijf|kappertje|witloof|andijvie|boerenkool|pastinaak|knolselder|raap|zoete|aardappelen|groenten?|appel|peer|banaan|citroen|limoen|sinaasappel|aardbei|framboos|frambozen|bes$|bessen|bosbes|blauwe|mango|ananas|kiwi|druif|druiven|rozijn|dadel|vijg|perzik|abrikoos|kers|granaatappel|meloen|fruit|bloem$|meel|rijst|pasta|spaghetti|penne|tagliatelle|linguine|fusilli|rigatoni|macaroni|farfalle|lasagne|orzo|gnocchi|noedel|mie$|couscous|bulgur|quinoa|havermout|oats|granola|muesli|brood|tortilla|wrap|pita|panko|paneermeel|maizena|zetmeel|gist|bakpoeder|bakingsoda|zuiveringszout|amandel|walnoot|pecan|pistache|sesam|zonnebloempit|pitten|chiazaad|lijnzaad|zaad|zaden|noot|zout|paprikapoeder|komijn|kurkuma|kaneel|nootmuskaat|oregano|basilicum|peterselie|koriander|dille|bieslook|munt|tijm|rozemarijn|laurier|salie|gember|kerrie|curry|cayenne|vanille|kardemom|kruidnagel|steranijs|saffraan|kruiden|specerij|garam|ras$|zaatar|sumak|harissa|olie|olijfolie|azijn|balsamico|sojasaus|ketjap|ketchup|mosterd|tomatenpuree|sambal|sriracha|tahin|suiker|siroop|stroop|ahorn|agave|cacao|water|wijn|bier|limonade|sap$|sinaasappelsap|citroensap|limoensap|miso|mirin|hoisin|wasabi|nori|zeewier|kokos|pindakaas|jam|confituur|augurk|zuurkool|tomatensaus|salsa|guacamole|hummus|falafel|onion|garlic|tomato|potato|carrot|lemon|lime|rice|flour|sugar|salt|pepper|oil|vinegar|spinach|ginger)/,
    kind: "plant",
  },
];

const ANIMAL: IngredientKind[] = ["vlees", "vis", "zeevruchten"];
const NOT_VEGAN: IngredientKind[] = [...ANIMAL, "zuivel", "ei", "honing", "vegetarisch"];

/** The names to look an ingredient up by: its link, its Dutch name, its own name. */
function namesOf(ingredient: RecipeIngredient) {
  return [...new Set([ingredient.ingredientKey, preferredKey(ingredient.naam.waarde), ingredientKey(ingredient.naam.waarde)].filter((key): key is string => Boolean(key)))];
}

function classifyWord(word: string): WordRule | null {
  for (const form of [word, ...singularForms(word)]) {
    const rule = WORD_RULES.find((entry) => entry.test.test(form));
    if (rule) return rule;
  }
  return null;
}

/** NEVO food groups, as a fallback for names the word rules do not know. */
function kindFromGroup(group: string | null | undefined): IngredientKind {
  const value = normalize(group ?? "");
  if (!value) return "onbekend";
  if (/vlees|gevogelte/.test(value)) return "vlees";
  if (/^vis/.test(value)) return "vis";
  if (/^eieren/.test(value)) return "ei";
  if (/kaas|melk/.test(value)) return "zuivel";
  if (/groente|fruit|aardappel|peulvrucht|graan|brood|noten|kruiden|soja|vegetarisch/.test(value)) return "plant";
  return "onbekend";
}

/** What an ingredient is, and which protein source it counts as. */
export function classifyIngredient(ingredient: RecipeIngredient, library: Map<string, LibraryEntry> = new Map()): { kind: IngredientKind; eiwit: string | null } {
  for (const name of namesOf(ingredient)) {
    const words = name.split(" ");
    // "vegan kaas", "vegetarisch gehakt": the whole ingredient is plant-based.
    if (words.some((word) => /^(vegan|vega|vegetarisch\w*|veggie|plantaardig\w*)$/.test(word))) return { kind: "plant", eiwit: words.some((word) => /gehakt|burger|kip|balletje/.test(word)) ? "tofu" : null };
    // The whole name first ("zure room"), then word by word; an animal word wins over a plant word.
    const rules = [classifyWord(words.join("")), ...words.map(classifyWord)].filter((rule): rule is WordRule => rule !== null);
    if (!rules.length) continue;
    const strongest = rules.find((rule) => ANIMAL.includes(rule.kind))
      ?? rules.find((rule) => rule.kind !== "plant" && rule.kind !== "onbekend")
      ?? rules.find((rule) => rule.kind === "plant")
      ?? rules[0];
    return { kind: strongest.kind, eiwit: strongest.eiwit ?? rules.find((rule) => rule.eiwit)?.eiwit ?? null };
  }
  const entry = namesOf(ingredient).map((name) => library.get(name)).find(Boolean);
  return { kind: kindFromGroup(entry?.groep), eiwit: null };
}

// ---------- Rules ----------

/** Words in the title or the ingredients that point to a cuisine, with a weight. A title word counts double. */
const CUISINES: { naam: string; title: RegExp; ingredients: [RegExp, number][] }[] = [
  {
    naam: "mexicaans",
    title: /(taco|burrito|quesadilla|fajita|enchilada|nacho|chili con carne|guacamole|mexica)/,
    ingredients: [[/tortilla|taco/, 1], [/jalapeno|chipotle|taco ?kruiden/, 1], [/koriander/, 1], [/zwarte bonen|kidneybon/, 1], [/limoen|avocado|komijn|mais/, 0.5]],
  },
  {
    naam: "italiaans",
    title: /(pasta|risotto|pizza|lasagne|carbonara|bolognese|pesto|tiramisu|gnocchi|focaccia|bruschetta|minestrone|ossobuco|saltimbocca|parmigiana|arrabbiata|cacio|italia)/,
    ingredients: [[/^(spaghetti|penne|tagliatelle|linguine|fusilli|rigatoni|lasagne|gnocchi|orzo|pasta)/, 1], [/parmezaan|parmigiano|pecorino/, 1], [/mozzarella|burrata|ricotta|mascarpone/, 0.5], [/pancetta|prosciutto/, 1], [/pesto|arborio|risottorijst/, 1], [/basilicum|oregano|balsamico|passata/, 0.5]],
  },
  {
    naam: "aziatisch",
    title: /(\bwok|\bramen\b|\bpho\b|pad thai|sushi|teriyaki|bibimbap|noedel|dumpling|gyoza|satay|\bsate\b|\bnasi\b|\bbami\b|\bthai|stir ?fry|\bpoke\b|katsu|\bbao\b)/,
    ingredients: [[/sojasaus|ketjap/, 1], [/gember/, 1], [/sesamolie|rijstazijn|mirin|vissaus|oestersaus|hoisin|miso|wasabi|citroengras|pak ?choi|currypasta|limoenblad|nori/, 1], [/noedel|^mie/, 1], [/sriracha|sambal|kokosmelk|bosui|tofu/, 0.5]],
  },
  {
    naam: "indisch",
    title: /(masala|tikka|\bdal\b|dahl|korma|biryani|tandoori|\bnaan\b|vindaloo|samosa|madras|\bindi|curry)/,
    ingredients: [[/garam masala/, 2], [/kurkuma|currypoeder|kerriepoeder|ghee|paneer|fenegriek|mosterdzaad/, 1], [/komijn|kardemom|koriander|linze/, 0.5]],
  },
  {
    naam: "belgisch",
    title: /(stoofvlees|stoverij|waterzooi|vol-au-vent|vol au vent|stoemp|witloof|frieten|chicon|balletjes in tomatensaus|garnaalkroket|speculoos|belgi)/,
    ingredients: [[/bruin bier|trappist|kriek/, 1], [/witloof|grijze garnalen|appelstroop|speculoos/, 1]],
  },
  {
    naam: "grieks",
    title: /(moussaka|souvlaki|gyros|tzatziki|spanakopita|griek)/,
    ingredients: [[/feta/, 1], [/tzatziki|kalamata/, 1], [/oregano|pita/, 0.5]],
  },
  {
    naam: "frans",
    title: /(quiche|ratatouille|gratin|crepe|bouillabaisse|coq au vin|bourguignon|croque|souffle|creme brulee|\btarte|\bfrans)/,
    ingredients: [[/gruyere|herbes de provence|dijon/, 1], [/creme fraiche|sjalot|dragon/, 0.5]],
  },
  {
    naam: "midden-oosters",
    title: /(shakshuka|falafel|hummus|shoarma|tabouleh|baba ganoush|kofta|libanees|marokkaans)/,
    ingredients: [[/tahin|zaatar|za atar|sumak|harissa|ras el hanout/, 1], [/kikkererwt|couscous|granaatappel/, 0.5]],
  },
  {
    naam: "amerikaans",
    title: /(burger|mac and cheese|mac n cheese|brownie|\bbbq|barbecue|pulled pork|cheesecake|cookie|coleslaw|amerika)/,
    ingredients: [[/cheddar|bbq ?saus|barbecuesaus/, 1], [/ahornsiroop|karnemelk|pickles/, 0.5]],
  },
];

const MEALS: { naam: string; test: RegExp }[] = [
  { naam: "ontbijt", test: /(ontbijt|breakfast|\boats\b|havermout|porridge|granola|muesli|pannenkoek|pancake|smoothie|omelet|roerei|wentelteef|french toast|chiapudding|yoghurtbowl)/ },
  { naam: "dessert", test: /(dessert|taart|cake\b|brownie|mousse|tiramisu|\bijs(je)?\b|pudding|crumble|koekje|cookie|muffin|panna cotta|sorbet|creme brulee|gebak|nagerecht|tarte tatin|tiramisu)/ },
  { naam: "soep", test: /(soep|veloute|bisque|\bramen\b|\bpho\b|gazpacho|minestrone)/ },
  { naam: "lunch", test: /(lunch|broodje|sandwich|tosti|\btoast|\bwrap|croque)/ },
  { naam: "snack", test: /(snack|hapje|\bdip\b|tapenade|\bbites\b|energy ?ball|bitterbal|borrel)/ },
];

/** Thresholds for the macro tags (per portion unless stated). */
export const MACRO_THRESHOLDS = {
  /** EU "high protein": ≥ 20 % of the energy from protein, and here also ≥ 20 g per portion. */
  eiwitrijkAandeel: 0.2,
  eiwitrijkGram: 20,
  koolhydraatarmGram: 20,
  /** EU "low fat": ≤ 3 g per 100 g. */
  vetarmPer100g: 3,
  lichtKcal: 500,
  /** Macro tags need at least this share of the weight linked. */
  minimaleDekking: 0.8,
};

export const TAG_CATEGORIES: { key: TagCategorie; label: string }[] = [
  { key: "maaltijd", label: "Maaltijd" },
  { key: "keuken", label: "Keuken" },
  { key: "eiwitbron", label: "Eiwitbron" },
  { key: "dieet", label: "Dieet" },
  { key: "macro", label: "Macro's" },
  { key: "eigen", label: "Eigen tags" },
];

const words = (text: string) => normalize(text).replace(/[^a-z0-9 -]+/g, " ").replace(/\s+/g, " ").trim();

type TagInput = Pick<Recipe, "titel" | "ingredienten" | "macros">;

/** Every automatic tag the rules give for a recipe (before the ones you removed are taken out). */
export function autoTags(recipe: TagInput, library: Map<string, LibraryEntry> = new Map()): RecipeTag[] {
  const tags: RecipeTag[] = [];
  const add = (naam: string, categorie: TagCategorie) => tags.push({ naam, categorie, herkomst: "auto" });
  const title = words(recipe.titel.waarde);
  const ingredients = recipe.ingredienten.filter((ingredient) => !ingredient.optioneel);
  const names = ingredients.map((ingredient) => words(ingredient.naam.waarde));
  const classified = ingredients.map((ingredient) => ({ ingredient, ...classifyIngredient(ingredient, library) }));

  // Meal type: from the title; at most one.
  const meal = MEALS.find((entry) => entry.test.test(title));

  // Cuisine: the best score, only when it is clear (≥ 2 and ahead of the second).
  const scores = CUISINES.map((cuisine) => {
    let score = cuisine.title.test(title) ? 2 : 0;
    for (const [test, weight] of cuisine.ingredients) if (names.some((name) => test.test(name))) score += weight;
    return { naam: cuisine.naam, score };
  }).sort((a, b) => b.score - a.score);
  if (scores[0].score >= 2 && scores[0].score > scores[1].score) add(scores[0].naam, "keuken");

  // Protein source: the heaviest one (≥ 10 % of the known weight); meat and fish before egg, tofu or pulses.
  const grams = new Map<string, { gram: number; onbekend: boolean }>();
  let totalGrams = 0;
  for (const entry of classified) {
    const key = entry.ingredient.ingredientKey ?? preferredKey(entry.ingredient.naam.waarde);
    const weight = weightOf(entry.ingredient, key, key ? library.get(key) ?? null : null)?.grams ?? null;
    if (weight !== null) totalGrams += weight;
    if (!entry.eiwit) continue;
    const current = grams.get(entry.eiwit) ?? { gram: 0, onbekend: false };
    grams.set(entry.eiwit, { gram: current.gram + (weight ?? 0), onbekend: current.onbekend || weight === null });
  }
  // A source whose weight is unknown cannot be judged as too small, so it stays in.
  const candidates = [...grams.entries()]
    .filter(([, value]) => value.onbekend || totalGrams === 0 || value.gram >= totalGrams * 0.1)
    .map(([source, value]) => [source, value.gram] as const)
    .filter(([source]) => !(source === "ei" && meal?.naam === "dessert"))
    .sort((a, b) => Number(["ei", "tofu", "peulvruchten"].includes(a[0])) - Number(["ei", "tofu", "peulvruchten"].includes(b[0])) || b[1] - a[1]);
  if (candidates.length) add(candidates[0][0], "eiwitbron");

  if (meal) add(meal.naam, "maaltijd");
  else if (candidates.length && !["ei"].includes(candidates[0][0])) add("hoofdgerecht", "maaltijd");

  // Vegetarian / vegan: only when every ingredient is known.
  if (classified.length && classified.every((entry) => entry.kind !== "onbekend")) {
    if (classified.every((entry) => !ANIMAL.includes(entry.kind))) add("vegetarisch", "dieet");
    if (classified.every((entry) => !NOT_VEGAN.includes(entry.kind))) add("vegan", "dieet");
  }

  // Macro tags: only with enough coverage.
  const { perPortie, per100g, dekking } = recipe.macros;
  const reliable = dekking === null ? true : dekking >= MACRO_THRESHOLDS.minimaleDekking;
  // A total that misses an ingredient's value is too low: no tag on it (BR-REC-61). Own values per portion are complete.
  const missing = missingMacros(recipe.ingredienten, library);
  const complete = (macro: MacroKey) => perPortie?.[macro]?.herkomst === "handmatig" || !missing[macro].length;
  if (reliable && perPortie) {
    const kcal = complete("kcal") ? perPortie.kcal?.waarde ?? null : null;
    const eiwit = complete("eiwit") ? perPortie.eiwit?.waarde ?? null : null;
    const kh = complete("koolhydraten") ? perPortie.koolhydraten?.waarde ?? null : null;
    if (kcal !== null && eiwit !== null && kcal > 0 && (eiwit * 4) / kcal >= MACRO_THRESHOLDS.eiwitrijkAandeel && eiwit >= MACRO_THRESHOLDS.eiwitrijkGram) add("eiwitrijk", "macro");
    if (kh !== null && kh <= MACRO_THRESHOLDS.koolhydraatarmGram) add("koolhydraatarm", "macro");
    if (kcal !== null && kcal <= MACRO_THRESHOLDS.lichtKcal) add("licht", "macro");
  }
  if (reliable && complete("vet") && per100g?.vet && per100g.vet.waarde <= MACRO_THRESHOLDS.vetarmPer100g) add("vetarm", "macro");
  return tags;
}

/**
 * The tags to show and filter on: your own tags, plus the automatic ones that are still true
 * and that you did not remove (BR-REC-28). Automatic tags are recalculated, so they follow the
 * recipe and the ingredient library.
 */
export function effectiveTags(recipe: TagInput & Pick<Recipe, "tags" | "verwijderdeAutoTags">, library: Map<string, LibraryEntry> = new Map()): RecipeTag[] {
  const own = recipe.tags.filter((tag) => tag.herkomst === "handmatig");
  const removed = new Set(recipe.verwijderdeAutoTags);
  const names = new Set(own.map((tag) => tag.naam));
  return [...own, ...autoTags(recipe, library).filter((tag) => !removed.has(tag.naam) && !names.has(tag.naam))];
}

/** A tag as shown: stored in lower case, shown with a capital ("meal prep" → "Meal prep"). */
export const tagLabel = (naam: string) => naam.charAt(0).toLocaleUpperCase("nl-BE") + naam.slice(1);

/** Category of a tag name: an automatic one keeps its category, anything else is "eigen". */
export function categoryOf(naam: string): TagCategorie {
  if (CUISINES.some((cuisine) => cuisine.naam === naam)) return "keuken";
  if (MEALS.some((meal) => meal.naam === naam) || naam === "hoofdgerecht") return "maaltijd";
  if (["vegetarisch", "vegan"].includes(naam)) return "dieet";
  if (["eiwitrijk", "koolhydraatarm", "vetarm", "licht"].includes(naam)) return "macro";
  if (["kip", "kalkoen", "gevogelte", "rund", "varken", "lam", "vlees", "vis", "zeevruchten", "ei", "tofu", "peulvruchten"].includes(naam)) return "eiwitbron";
  return "eigen";
}
