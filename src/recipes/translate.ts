// English → Dutch ingredient names (owner's decision, docs/recepten.md §11). A fixed word list,
// free and without AI: a name is only translated when every word of it is known, so brand names
// ("Philadelphia", "Sriracha") and anything unknown stay as they are. The Dutch names match the
// keys of the weights and densities in nutrition.ts, and the Belgian words ("look", "selder").
// Words that mean something else in Belgian Dutch are left out on purpose: "paprika" (the
// vegetable, not the powder) and "pickles" (the sauce, not gherkins).

/** Whole phrases, singular. Plurals are handled by translateName. */
export const ENGLISH_NL: Record<string, string> = {
  // Flour, sugar, baking
  flour: "bloem", "all purpose flour": "bloem", "all-purpose flour": "bloem", "plain flour": "bloem", "self raising flour": "zelfrijzend bakmeel", "self-rising flour": "zelfrijzend bakmeel",
  "whole wheat flour": "volkorenmeel", "wholemeal flour": "volkorenmeel", "bread flour": "bloem", cornstarch: "maizena", "corn starch": "maizena", cornflour: "maizena",
  sugar: "suiker", "granulated sugar": "kristalsuiker", "caster sugar": "fijne kristalsuiker", "brown sugar": "bruine suiker", "light brown sugar": "lichtbruine basterdsuiker",
  "powdered sugar": "poedersuiker", "icing sugar": "poedersuiker", "confectioners sugar": "poedersuiker", "vanilla sugar": "vanillesuiker", "coconut sugar": "kokosbloesemsuiker",
  "baking powder": "bakpoeder", "baking soda": "zuiveringszout", "bicarbonate of soda": "zuiveringszout", yeast: "gist", "dry yeast": "droge gist", "instant yeast": "droge gist",
  "vanilla extract": "vanille-extract", vanilla: "vanille", "vanilla bean": "vanillestokje", "vanilla pod": "vanillestokje", "cocoa powder": "cacaopoeder", cocoa: "cacao",
  "dark chocolate": "pure chocolade", "milk chocolate": "melkchocolade", "white chocolate": "witte chocolade", chocolate: "chocolade", "chocolate chips": "chocoladedruppels",
  honey: "honing", "maple syrup": "ahornsiroop", syrup: "siroop", "golden syrup": "goudsiroop", molasses: "melasse", gelatin: "gelatine", gelatine: "gelatine",
  // Dairy and eggs
  milk: "melk", "whole milk": "volle melk", "skim milk": "magere melk", "semi skimmed milk": "halfvolle melk", buttermilk: "karnemelk", butter: "boter",
  "unsalted butter": "ongezouten boter", "salted butter": "gezouten boter", cream: "room", "heavy cream": "room", "whipping cream": "slagroom", "double cream": "room",
  "single cream": "kookroom", "cooking cream": "kookroom", "sour cream": "zure room", "creme fraiche": "crème fraîche", "crème fraîche": "crème fraîche",
  yogurt: "yoghurt", yoghurt: "yoghurt", "greek yogurt": "griekse yoghurt", "greek yoghurt": "griekse yoghurt", "plain yogurt": "natuuryoghurt", quark: "kwark",
  cheese: "kaas", "grated cheese": "geraspte kaas", "cheddar cheese": "cheddar", "parmesan cheese": "parmezaan", parmesan: "parmezaan", "cream cheese": "roomkaas",
  "cottage cheese": "hüttenkäse", "goat cheese": "geitenkaas", "goats cheese": "geitenkaas", "blue cheese": "blauwe kaas", egg: "ei", "egg yolk": "eigeel", "egg white": "eiwit",
  "condensed milk": "gecondenseerde melk", "evaporated milk": "koffiemelk", "coconut milk": "kokosmelk", "coconut cream": "kokosroom", "almond milk": "amandelmelk", "oat milk": "havermelk",
  // Oil, vinegar, sauces
  oil: "olie", "olive oil": "olijfolie", "extra virgin olive oil": "olijfolie", "vegetable oil": "zonnebloemolie", "sunflower oil": "zonnebloemolie", "canola oil": "koolzaadolie",
  "rapeseed oil": "koolzaadolie", "sesame oil": "sesamolie", "coconut oil": "kokosolie", vinegar: "azijn", "white vinegar": "witte azijn", "wine vinegar": "wijnazijn",
  "red wine vinegar": "rodewijnazijn", "white wine vinegar": "wittewijnazijn", "balsamic vinegar": "balsamicoazijn", "apple cider vinegar": "appelazijn", "cider vinegar": "appelazijn",
  "rice vinegar": "rijstazijn", "soy sauce": "sojasaus", "light soy sauce": "lichte sojasaus", "dark soy sauce": "donkere sojasaus", "fish sauce": "vissaus", "oyster sauce": "oestersaus",
  "worcestershire sauce": "worcestershiresaus", "hot sauce": "hete saus", "tomato sauce": "tomatensaus", "tomato paste": "tomatenpuree", "tomato puree": "tomatenpuree",
  "passata": "passata", ketchup: "ketchup", mustard: "mosterd", "dijon mustard": "dijonmosterd", "whole grain mustard": "grove mosterd", mayonnaise: "mayonaise", mayo: "mayonaise",
  "peanut butter": "pindakaas", tahini: "tahin", stock: "bouillon", broth: "bouillon", "chicken stock": "kippenbouillon", "chicken broth": "kippenbouillon",
  "vegetable stock": "groentebouillon", "vegetable broth": "groentebouillon", "beef stock": "runderbouillon", "beef broth": "runderbouillon", "stock cube": "bouillonblokje",
  "bouillon cube": "bouillonblokje", "white wine": "witte wijn", "red wine": "rode wijn", wine: "wijn", beer: "bier", water: "water", "lemon juice": "citroensap", "lime juice": "limoensap",
  "orange juice": "sinaasappelsap", "lemon zest": "citroenrasp", "lime zest": "limoenrasp", "orange zest": "sinaasappelrasp",
  // Spices and herbs
  salt: "zout", "sea salt": "zeezout", "kosher salt": "grof zout", pepper: "peper", "black pepper": "zwarte peper", "white pepper": "witte peper", "ground pepper": "gemalen peper",
  // Not "paprika" alone: in Dutch that is the vegetable, in English the powder.
  "smoked paprika": "gerookt paprikapoeder", "sweet paprika": "zoet paprikapoeder", "chili powder": "chilipoeder", "chilli powder": "chilipoeder",
  "chili flakes": "chilivlokken", "chilli flakes": "chilivlokken", "red pepper flakes": "chilivlokken", "cayenne pepper": "cayennepeper", cayenne: "cayennepeper", cumin: "komijn",
  "ground cumin": "gemalen komijn", coriander: "koriander", "ground coriander": "gemalen koriander", cilantro: "koriander", turmeric: "kurkuma", cinnamon: "kaneel",
  "ground cinnamon": "kaneel", "cinnamon stick": "kaneelstokje", nutmeg: "nootmuskaat", ginger: "gember", "ground ginger": "gemberpoeder", "fresh ginger": "gember",
  cloves: "kruidnagel", clove: "kruidnagel", cardamom: "kardemom", "curry powder": "kerriepoeder", "garam masala": "garam masala", oregano: "oregano", "dried oregano": "gedroogde oregano",
  basil: "basilicum", "basil leaves": "basilicum", thyme: "tijm", rosemary: "rozemarijn", parsley: "peterselie", "flat leaf parsley": "platte peterselie", dill: "dille",
  mint: "munt", "mint leaves": "muntblaadjes", chives: "bieslook", sage: "salie", tarragon: "dragon", "bay leaf": "laurierblad", "bay leaves": "laurierblad",
  "garlic powder": "knoflookpoeder", "onion powder": "uienpoeder", "italian seasoning": "italiaanse kruiden", "mixed herbs": "gemengde kruiden", "sesame seeds": "sesamzaad",
  "fennel seeds": "venkelzaad", "mustard seeds": "mosterdzaad", "poppy seeds": "maanzaad", "chia seeds": "chiazaad", "flax seeds": "lijnzaad", flaxseed: "lijnzaad",
  // Vegetables
  onion: "ui", "red onion": "rode ui", "white onion": "witte ui", "yellow onion": "ui", "spring onion": "lente-ui", "green onion": "lente-ui", scallion: "lente-ui", shallot: "sjalot",
  garlic: "look", "garlic clove": "look", "clove garlic": "look", "clove of garlic": "look", leek: "prei", celery: "selder", "celery stalk": "selder", "celery stick": "selder",
  carrot: "wortel", potato: "aardappel", "sweet potato": "zoete aardappel", tomato: "tomaat", "cherry tomato": "kerstomaat", "canned tomatoes": "tomatenblokjes",
  "diced tomatoes": "tomatenblokjes", "chopped tomatoes": "tomatenblokjes", "crushed tomatoes": "gepelde tomaten", "sun dried tomato": "zongedroogde tomaat", "sun-dried tomato": "zongedroogde tomaat",
  "bell pepper": "paprika", "red bell pepper": "rode paprika", "green bell pepper": "groene paprika", "yellow bell pepper": "gele paprika", "sweet pepper": "paprika",
  "chili pepper": "chilipeper", chili: "chilipeper", chilli: "chilipeper", "red chili": "rode chilipeper", jalapeno: "jalapeño", "jalapeño": "jalapeño", cucumber: "komkommer",
  zucchini: "courgette", courgette: "courgette", eggplant: "aubergine", aubergine: "aubergine", spinach: "spinazie", "baby spinach": "jonge spinazie", lettuce: "sla",
  "iceberg lettuce": "ijsbergsla", "romaine lettuce": "romeinse sla", arugula: "rucola", rocket: "rucola", kale: "boerenkool", cabbage: "kool", "red cabbage": "rodekool",
  "white cabbage": "witte kool", "savoy cabbage": "savooiekool", broccoli: "broccoli", cauliflower: "bloemkool", "brussels sprout": "spruitjes", asparagus: "asperges",
  "green beans": "sperziebonen", "green bean": "sperziebonen", peas: "erwten", pea: "erwten", "frozen peas": "diepvrieserwten", corn: "maïs", "sweet corn": "maïs", sweetcorn: "maïs",
  mushroom: "champignon", "button mushroom": "champignon", "chestnut mushroom": "kastanjechampignon", "shiitake mushroom": "shiitake", beetroot: "rode biet", beet: "rode biet",
  pumpkin: "pompoen", "butternut squash": "butternut", squash: "pompoen", radish: "radijs", fennel: "venkel", "fennel bulb": "venkel", artichoke: "artisjok", olive: "olijf",
  "black olive": "zwarte olijf", "green olive": "groene olijf", caper: "kappertjes", capers: "kappertjes", gherkin: "augurk", "bean sprouts": "taugé",
  // Fruit
  lemon: "citroen", lime: "limoen", orange: "sinaasappel", apple: "appel", pear: "peer", banana: "banaan", strawberry: "aardbei", raspberry: "framboos", blueberry: "blauwe bes",
  blackberry: "braam", cherry: "kers", grape: "druif", peach: "perzik", apricot: "abrikoos", plum: "pruim", mango: "mango", pineapple: "ananas", kiwi: "kiwi", melon: "meloen",
  watermelon: "watermeloen", pomegranate: "granaatappel", "pomegranate seeds": "granaatappelpitjes", avocado: "avocado", coconut: "kokos", "shredded coconut": "kokosrasp",
  "desiccated coconut": "kokosrasp", raisin: "rozijn", raisins: "rozijnen", date: "dadel", "dried apricot": "gedroogde abrikoos", 
  // Grains, pasta, bread
  rice: "rijst", "white rice": "witte rijst", "brown rice": "zilvervliesrijst", "basmati rice": "basmatirijst", "jasmine rice": "jasmijnrijst", "arborio rice": "risottorijst",
  "risotto rice": "risottorijst", pasta: "pasta", spaghetti: "spaghetti", noodles: "noedels", noodle: "noedels", "rice noodles": "rijstnoedels", "egg noodles": "eiernoedels",
  couscous: "couscous", quinoa: "quinoa", bulgur: "bulgur", oats: "havermout", "rolled oats": "havermout", oatmeal: "havermout", "breadcrumbs": "paneermeel", breadcrumb: "paneermeel",
  panko: "panko", bread: "brood", "sourdough bread": "zuurdesembrood", tortilla: "tortilla", "flour tortilla": "tortilla", "corn tortilla": "maïstortilla", wrap: "wrap", pita: "pita",
  "puff pastry": "bladerdeeg", "shortcrust pastry": "kruimeldeeg", "pizza dough": "pizzadeeg", lasagna: "lasagne", "lasagna sheets": "lasagnebladen", "lasagne sheets": "lasagnebladen",
  // Legumes, nuts, seeds
  chickpeas: "kikkererwten", chickpea: "kikkererwten", lentils: "linzen", lentil: "linzen", "red lentils": "rode linzen", "black beans": "zwarte bonen", "kidney beans": "kidneybonen",
  "white beans": "witte bonen", "cannellini beans": "cannellinibonen", beans: "bonen", tofu: "tofu", tempeh: "tempeh", edamame: "edamame",
  almonds: "amandelen", almond: "amandel", "ground almonds": "gemalen amandelen", "almond flour": "amandelmeel", walnuts: "walnoten", walnut: "walnoot", hazelnuts: "hazelnoten",
  hazelnut: "hazelnoot", cashews: "cashewnoten", cashew: "cashewnoot", peanuts: "pinda's", peanut: "pinda", pecans: "pecannoten", pistachios: "pistachenoten", "pine nuts": "pijnboompitten",
  "pumpkin seeds": "pompoenpitten", "sunflower seeds": "zonnebloempitten", nuts: "noten",
  // Meat and fish
  chicken: "kip", "chicken breast": "kipfilet", "chicken breast fillet": "kipfilet", "chicken thigh": "kippendij", "chicken thighs": "kippendij", "chicken drumstick": "kippenbout",
  "chicken wings": "kippenvleugels", "whole chicken": "hele kip", beef: "rundvlees", "ground beef": "rundergehakt", "minced beef": "rundergehakt", "beef mince": "rundergehakt",
  "ground pork": "varkensgehakt", "minced pork": "varkensgehakt", "ground meat": "gehakt", "minced meat": "gehakt", mince: "gehakt", steak: "steak", "beef steak": "biefstuk",
  pork: "varkensvlees", "pork chop": "varkenskotelet", "pork tenderloin": "varkenshaasje", "pork belly": "buikspek", lamb: "lamsvlees", "ground lamb": "lamsgehakt", turkey: "kalkoen",
  "turkey breast": "kalkoenfilet", sausage: "worst", sausages: "worsten", salmon: "zalm", "salmon fillet": "zalmfilet", "smoked salmon": "gerookte zalm", tuna: "tonijn",
  "canned tuna": "tonijn uit blik", cod: "kabeljauw", "white fish": "witvis", shrimp: "garnalen", prawns: "scampi", prawn: "scampi", mussels: "mosselen", anchovies: "ansjovis",
};

/** One English adjective in front of a known name: "red lentils" is in the list, "fresh basil" loses "fresh". */
const ADJECTIVES: Record<string, string> = {
  red: "rode", green: "groene", yellow: "gele", white: "witte", black: "zwarte", brown: "bruine", sweet: "zoete", smoked: "gerookte", dried: "gedroogde", frozen: "diepvries",
  ground: "gemalen", grated: "geraspte", toasted: "geroosterde", roasted: "geroosterde",
};

/** Words that describe preparation or size and are left out of the name. */
const DROP = new Set([
  "fresh", "freshly", "large", "small", "medium", "big", "chopped", "finely", "roughly", "coarsely", "diced", "minced", "sliced", "thinly", "peeled", "crushed",
  "softened", "melted", "cold", "warm", "hot", "room", "temperature", "ripe", "boneless", "skinless", "organic", "extra", "virgin", "packed", "heaping", "level",
  "about", "approximately", "of", "a", "an", "the", "and", "or", "for", "to", "taste", "serving", "garnish", "plus", "more", "optional", "cut", "into", "pieces",
  "cubed", "cubes", "halved", "quartered", "rinsed", "drained", "washed", "trimmed", "deseeded", "seeded", "pitted", "zested", "juiced", "beaten", "whisked", "sifted",
  "leaves", "leaf", "sprigs", "sprig", "stalks", "bunch", "handful", "pinch", "dash", "can", "tin", "jar", "pack", "package", "uncooked", "raw", "cooked", "lean",
]);

function singularForms(word: string): string[] {
  const forms = [word];
  if (/ies$/.test(word)) forms.push(word.replace(/ies$/, "y"));
  if (/oes$/.test(word)) forms.push(word.replace(/es$/, ""));
  if (/(ch|sh|ss|x)es$/.test(word)) forms.push(word.replace(/es$/, ""));
  if (/[^s]s$/.test(word)) forms.push(word.replace(/s$/, ""));
  if (/ves$/.test(word)) forms.push(word.replace(/ves$/, "f"));
  return forms;
}

function lookup(phrase: string): string | null {
  if (ENGLISH_NL[phrase]) return ENGLISH_NL[phrase];
  const words = phrase.split(" ");
  for (const form of singularForms(words.at(-1)!)) {
    const candidate = [...words.slice(0, -1), form].join(" ");
    if (ENGLISH_NL[candidate]) return ENGLISH_NL[candidate];
  }
  return null;
}

/**
 * The Dutch name of an English ingredient name, or null when it is not (fully) known or is
 * already Dutch. "2 cups" is not part of the name; "finely chopped onions" → "ui".
 */
/**
 * Flemish kitchen words that NEVO and the weight tables know under their Dutch name.
 * Only words that mean one thing: "patatjes" (fries or small potatoes) is left alone.
 */
export const BELGIAN_NL: Record<string, string> = {
  ajuin: "ui", ajuinen: "ui", ajuintje: "ui", ajuintjes: "ui",
  patat: "aardappel", patatten: "aardappel",
  hesp: "ham", confituur: "jam", kippenwit: "kipfilet",
};

/** "rode ajuin" → "rode ui"; null when no word is Flemish. The name is expected in lower case. */
export function belgianName(name: string): string | null {
  const words = name.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.some((word) => BELGIAN_NL[word])) return null;
  return words.map((word) => BELGIAN_NL[word] ?? word).join(" ");
}

export function translateName(name: string): string | null {
  const clean = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[,;]| - /)[0]
    .replace(/[^a-zà-ÿ' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return null;
  const whole = lookup(clean);
  const words = clean.split(" ").filter((word) => !DROP.has(word));
  const stripped = words.join(" ");
  let result = whole ?? (stripped ? lookup(stripped) : null);
  if (!result && words.length >= 2 && ADJECTIVES[words[0]]) {
    const noun = lookup(words.slice(1).join(" "));
    if (noun && !noun.includes(" ")) result = `${ADJECTIVES[words[0]]} ${noun}`;
  }
  if (!result) return null;
  // Same word in both languages ("pasta", "avocado"): nothing to translate.
  return result === clean || result === stripped ? null : result;
}
