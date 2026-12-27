export interface LiveResource<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  notConfigured: boolean;
  updatedAt: Date | null;
  /** The last failure never reached Northstar's server (offline, restarting): the page shows one message for it. */
  unreachable?: boolean;
  refresh: () => Promise<void>;
}

export interface WeatherDay {
  date: string;
  weatherCode: number | null;
  temperatureMax: number | null;
  temperatureMin: number | null;
  precipitationSum: number | null;
  precipitationProbabilityMax: number | null;
  sunrise: string | null;
  sunset: string | null;
  uvIndexMax: number | null;
  windSpeedMax: number | null;
}

export interface WeatherDaypart {
  id: "morning" | "afternoon" | "evening";
  label: string;
  from: number;
  to: number;
  averageTemperature: number | null;
  weatherCode: number | null;
  precipitationProbabilityMax: number | null;
  status: "past" | "current" | "upcoming";
}

export interface WeatherHour {
  time: string;
  temperature: number | null;
  precipitationProbability: number | null;
  precipitation: number | null;
  weatherCode: number | null;
  windSpeed: number | null;
  isDay: boolean | null;
}

export interface WeatherData {
  location: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  windSpeed: number;
  weatherCode: number;
  isDay: boolean;
  observedAt?: string;
  today?: WeatherDay | null;
  dayparts?: WeatherDaypart[];
  nextDays?: WeatherDay[];
  days?: WeatherDay[];
  hours?: WeatherHour[];
}

export interface NewsArticle {
  id: string;
  title: string;
  link: string;
  sourceId: string;
  source: string;
  sourceKind: "journalism" | "official-company" | "official-institution" | "personal-blog" | "community-aggregator";
  category: string;
  language: string;
  publishedAt: string | null;
  description?: string;
  tags?: string[];
  feedPosition?: number;
  sportGroup?: "jupiler-pro-league" | "red-devils";
  coverage: {
    sourceId: string;
    source: string;
    sourceKind: NewsArticle["sourceKind"];
    category: string;
    language: string;
    title: string;
    link: string;
    publishedAt: string | null;
    description?: string;
    tags?: string[];
    feedPosition?: number;
    sportGroup?: NewsArticle["sportGroup"];
  }[];
}

export interface NewsSource {
  id: string;
  name: string;
  category: string;
  language: string;
  kind: NewsArticle["sourceKind"];
}

export interface NewsWarning {
  sourceId: string;
  source: string;
  message: string;
  stale: boolean;
  fetchedAt: string | null;
  latestPublishedAt?: string;
}

export interface NewsResponse {
  articles: NewsArticle[];
  availableCount: number;
  hasMore: boolean;
  sources: NewsSource[];
  feedStatus: {
    sourceId: string;
    fetchedAt: string | null;
    stale: boolean;
    contentStale: boolean;
    itemCount: number;
  }[];
  warnings: NewsWarning[];
  stale: boolean;
  updatedAt: string;
}

export interface ScoreEvent {
  id: string;
  name: string;
  date: string;
  state: "pre" | "in" | "post" | null;
  status: string;
  shortStatus: string;
  competitors: {
    name: string;
    abbreviation: string;
    score: string;
    homeAway: string;
    logo: string | null;
    winner: boolean;
  }[];
}

export interface SportsData {
  events: ScoreEvent[];
  news: NewsArticle[];
  featuredPlayers?: { name: string; team: string; url: string }[];
  warnings?: string[];
}

export interface CalendarEvent {
  id?: string;
  title: string;
  start: string;
  end?: string;
  allDay?: boolean;
  startDate?: string | null;
  location: string | null;
  calendar?: string;
  color?: string;
}

export interface CalendarData {
  events: CalendarEvent[];
  calendars?: { name: string; color: string; status: "ok" | "stale" | "unavailable" }[];
  warnings?: { source: string; message: string; stale: boolean }[];
  rangeEnd?: string;
}

export interface HomeData {
  configured: boolean;
  devices: { name: string; state: string; domain: string }[];
  temperature: { name: string; value: string; unit: string } | null;
  vacuum: { name: string; state: string } | null;
}

export interface FinanceData {
  base: string;
  date: string;
  rates: Record<string, number>;
}

export interface EconomicMetric {
  value: number;
  unit: string;
  period: string;
  previousValue: number | null;
  change: number | null;
  history: { period: string; value: number }[];
  frequency: string;
  source: string;
  sourceUrl: string;
  sourceUpdatedAt?: string;
  observationStale?: boolean;
  stale: boolean;
  fetchedAt: string | null;
  disclaimer?: string;
  consumptionBand?: string;
}

export interface EconomicPolicyRate {
  id: string;
  label: string;
  value: number;
  unit: string;
  period: string;
  lastChangeDate: string | null;
  history: { period: string; value: number }[];
  frequency: string;
  source: string;
  sourceUrl: string;
  observationStale?: boolean;
  stale: boolean;
  fetchedAt: string | null;
}

export interface EconomicSnapshot {
  value: number;
  unit: string;
  period: string;
  frequency: string;
  source: string;
  sourceUrl: string;
  priceType: string;
  observationStale: boolean;
  stale: boolean;
  fetchedAt: string | null;
}

export interface EconomicData {
  generatedAt: string;
  policyRates: {
    rates: EconomicPolicyRate[];
    source: string;
    sourceUrl: string;
  } | null;
  worldGrowth: EconomicMetric | null;
  belgiumInflation: EconomicMetric | null;
  euroAreaInflation: EconomicMetric | null;
  mortgageRates: EconomicMetric | null;
  electricityPrices: EconomicMetric | null;
  gasPrices: EconomicMetric | null;
  imiePrice: EconomicSnapshot | null;
  imieQuote: ImieQuote | null;
  warnings: { source: string; message: string; stale: boolean }[];
}

export interface NewsletterSource {
  name: string;
  url: string;
}

export interface NewsletterItem {
  title: string;
  verification: string | null;
  body: string | null;
  bullets: string[];
  why: string | null;
  table: { columns: string[]; rows: string[][] } | null;
  sources: NewsletterSource[];
}

export interface NewsletterSection {
  title: string;
  paragraphs: string[];
  items: NewsletterItem[];
  table: { columns: string[]; rows: string[][] } | null;
  tableTitle: string | null;
  bullets: string[];
  sources: NewsletterSource[];
}

export interface Newsletter {
  version: 1;
  date: string;
  title: string;
  edition: "weekdag" | "maandag" | "vrijdag" | "weekend" | "update" | null;
  publishedAt: string | null;
  docUrl: string | null;
  summary: string[];
  sections: NewsletterSection[];
  watchlist: { when: string | null; what: string }[];
  notIncluded: string | null;
  editorialNotes: string | null;
}

export interface NewsletterResponse {
  newsletter: Newsletter;
  today: string;
  isToday: boolean;
  stale: boolean;
  updatedAt: string;
}

export interface Project {
  name: string;
  url: string;
  description?: string;
}

export interface ImieQuote extends EconomicSnapshot {
  venue: string;
  ticker: string;
  isin: string;
  previousClose: number | null;
  changePercent: number | null;
  dayLow: number | null;
  dayHigh: number | null;
  tradingOpen: boolean;
}

export type SportLeagueId = "nba" | "pro-league" | "premier-league";

export interface StandingEntry {
  teamId: string;
  name: string;
  shortName: string;
  abbreviation: string;
  logo: string | null;
  rank: number;
  gamesPlayed: number | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  points: number | null;
  goalDifference: number | null;
  winPercent: string | null;
  gamesBehind: string | null;
  streak: string | null;
  focus: boolean;
}

export interface StandingGroup {
  name: string;
  entries: StandingEntry[];
}

export interface FeaturedPlayerLine {
  name: string;
  team: string | null;
  profile: string | null;
  lastGame: {
    date: string;
    opponent: string | null;
    atVs: string | null;
    result: string | null;
    score: string | null;
    minutes: string | null;
    points: string | null;
    rebounds: string | null;
    assists: string | null;
    link: string | null;
  } | null;
}

export interface SportLeagueInfo {
  id: SportLeagueId;
  label: string;
  standingsLink: string;
}

export interface SportWarning {
  source: string;
  message: string;
  stale: boolean;
}

export interface SportOverview {
  league: SportLeagueInfo;
  live: ScoreEvent[];
  past: ScoreEvent[];
  upcoming: ScoreEvent[];
  standings: StandingGroup | null;
  players: FeaturedPlayerLine[];
  stale: boolean;
  warnings: SportWarning[];
}

export interface SportDetail {
  league: SportLeagueInfo;
  live: ScoreEvent[];
  past: ScoreEvent[];
  upcoming: ScoreEvent[];
  standings: StandingGroup[];
  news: NewsArticle[];
  players: FeaturedPlayerLine[];
  stale: boolean;
  warnings: SportWarning[];
}

export interface HealthDay {
  date: string;
  sleepSeconds: number | null;
  sleepScore: number | null;
  restingHr: number | null;
  hrv: number | null;
  steps: number | null;
  avgSleepingHr: number | null;
  readiness: number | null;
  spO2: number | null;
  respiration: number | null;
  weight: number | null;
}

export type HealthMetricId = "sleepSeconds" | "sleepScore" | "restingHr" | "hrv" | "steps";

export interface HealthActivity {
  id: string;
  name: string | null;
  type: string | null;
  start: string;
  movingSeconds: number | null;
  distanceMeters: number | null;
  averageHr: number | null;
  calories: number | null;
  trainingLoad: number | null;
  /** Totals per exercise of a strength session (only /api/garmin). */
  exercises?: { name: string; sets: number | null; reps: number | null; maxKg: number | null; volumeKg: number | null }[];
}

export interface HealthData {
  today: string;
  days: HealthDay[];
  summary: Record<HealthMetricId, { value: number | null; date: string | null; average7d: number | null }>;
  activities: HealthActivity[];
  stale: boolean;
  warnings: { source: string; message: string; stale: boolean }[];
  source: string;
  sourceUrl: string;
}

/** GET /api/garmin (server/garmin-service.js). null = Garmin gave no value; activities null = not loaded. */
export interface GarminData {
  today: string;
  sleep: { date: string; seconds: number; deepSeconds: number | null; lightSeconds: number | null; remSeconds: number | null; awakeSeconds: number | null } | null;
  bodyBattery: { date: string; value: number; highest: number | null; lowest: number | null } | null;
  steps: { date: string; value: number; goal: number | null } | null;
  /** Garmin's advice for the coming night. */
  tonight: { needMinutes: number | null; bedtimeFrom: string | null; bedtimeTo: string | null } | null;
  restingHr: { date: string; value: number } | null;
  stress: { date: string; value: number; level: "calm" | "balanced" | "stressful" | "very_stressful" | null } | null;
  /** This week from Monday; vigorous minutes count twice, as in Garmin Connect. */
  intensity: { minutes: number; goal: number | null } | null;
  activities: HealthActivity[] | null;
  warnings: { source: string; message: string }[];
  stale: boolean;
  updatedAt: string;
}

export interface GarminExtraItems {
  hrv: { date: string; lastNight: number; weekly: number | null; normalLow: number | null; normalHigh: number | null; status: "POOR" | "LOW" | "UNBALANCED" | "BALANCED" | null };
  vo2Max: { general: { date: string; value: number } | null; cycling: { date: string; value: number } | null };
  fitnessAge: { value: number; actualAge: number | null; achievable: number | null };
  weight: { date: string; kg: number; change: { kg: number; since: string } | null; bmi: number | null; fatPercent: number | null; waterPercent: number | null; muscleKg: number | null; boneKg: number | null };
}

/** An item is null when the server has not fetched it (yet); its value is null when Garmin has none. */
export type GarminExtraResults = { [Id in keyof GarminExtraItems]: { value: GarminExtraItems[Id] | null; fetchedAt: string } | null };

/** GET /api/garmin/extra: at most `maxPerDay` rounds a day, an hour apart. */
export interface GarminExtraData {
  today: string;
  items: GarminExtraResults;
  warnings: { source: string; message: string }[];
  usedToday: number | null;
  maxPerDay: number;
  nextFrom: string | null;
}

export type ImieRange = "1d" | "5d" | "1m" | "3m" | "6m" | "ytd" | "1y" | "3y" | "5y" | "10y";

export interface ImieHistory {
  range: ImieRange;
  basis: "xetra-intraday" | "nav-eur";
  currency: "EUR";
  points: { t: string; v: number }[];
  changePercent: number | null;
  from: string | null;
  to: string | null;
  session?: string | null;
  previousClose?: number | null;
  source: string;
  sourceUrl: string;
  note: string;
  stale: boolean;
  splits: { date: string; ratio: number }[];
}

export interface DuolingoCourse {
  id: string;
  title: string;
  learningLanguage: string | null;
  xp: number | null;
}

export interface DuolingoData {
  today: string;
  streak: number | null;
  streakStart: string | null;
  lastPracticeDate: string | null;
  /** practiced: streak extended today; pending: extended yesterday, still to do today; broken: lost. */
  status: "practiced" | "pending" | "broken" | null;
  totalXp: number | null;
  currentCourse: DuolingoCourse | null;
  courses: DuolingoCourse[];
  stale: boolean;
  updatedAt: string;
  profileUrl: string;
}

export interface VehicleInfo {
  make: string | null;
  model: string | null;
  year: number | null;
}

/** /api/vehicle: read-only Mercedes-Benz data via Smartcar. Values are null when the car or plan does not provide them. */
export interface VehicleData {
  /** access_denied: the connection has the right permissions, yet Smartcar/the OEM refuses every signal. */
  state: "connected" | "not_connected" | "reauth_required" | "access_denied";
  vehicle: VehicleInfo | null;
  batteryPercent?: number | null;
  rangeKm?: number | null;
  isCharging?: boolean | null;
  cableConnected?: boolean | null;
  /** When the car itself last reported these values (Smartcar oemUpdatedAt). */
  reportedAt?: string | null;
  retrievedAt?: string | null;
  /** True when the last good value is shown because the newest request failed. */
  stale: boolean;
  unavailableReason: "vehicle-offline" | "rate-limited" | "plan-limit" | "no-signals" | "upstream" | null;
  /** Time of the last successful request to Smartcar. */
  updatedAt: string;
}

export type BookStatus = "wil-lezen" | "bezig" | "gelezen" | "gestopt";
export type BookLanguage = "NL" | "EN" | "andere";

export interface Book {
  id: string;
  title: string;
  author: string;
  status: BookStatus;
  score: number | null;
  startDate: string | null;
  endDate: string | null;
  tags: string[];
  language: BookLanguage | null;
  notes: string | null;
  recommendedBy: string | null;
  coverUrl: string | null;
  isbn: string | null;
  /** Year of first publication. */
  year: number | null;
  genre: string | null;
  /** Community rating from Open Library: average 1–5 and number of ratings. */
  rating: { average: number; count: number } | null;
  workKey: string | null;
  addedAt: string | null;
  /** Date of the Open Library lookup; null while it still has to happen. */
  enrichedAt: string | null;
}

export interface BooksData {
  books: Book[];
  today: string;
  /** True while the server looks up covers, genres and ratings in the background. */
  enriching?: boolean;
  stale: boolean;
  updatedAt: string;
}

export interface BookSearchResult {
  title: string;
  author: string;
  year: number | null;
  isbn: string | null;
  coverUrl: string | null;
}

export interface FplPlayerStatus {
  status: string;
  statusLabel: string;
  chance: number | null;
  news: string | null;
}

export interface FplTeamFixture {
  event: number;
  kickoff: string | null;
  home: boolean;
  opponent: string;
  difficulty: number;
}

export interface FplSummary {
  team: { name: string | null; totalPoints: number | null; overallRank: number | null; rankChange: "up" | "down" | "same" | null };
  gameweek: {
    current: { id: number; name: string; points: number | null; live: boolean; finished: boolean } | null;
    next: { id: number; name: string; deadline: string } | null;
  };
  mainLeague: { id: number; name: string; rank: number | null; lastRank: number | null; rankChange: "up" | "down" | "same" | null } | null;
  injuredStarters: ({ id: number; name: string } & FplPlayerStatus)[];
  warnings: string[];
  stale: boolean;
  updatedAt: string;
}

export interface FplTransferPlayer extends FplPlayerStatus {
  id: number;
  name: string;
  team: string;
  position: string;
  price: number | null;
  form: number;
  outlook: number;
  fixtures: FplTeamFixture[];
}

export interface FplTransferSuggestion {
  kind: "team" | "algemeen";
  in: FplTransferPlayer;
  out: FplTransferPlayer | null;
  gain: number | null;
  reason: string;
}

export interface FplDetails extends FplSummary {
  lineup: {
    gameweek: number;
    label: string;
    activeChip: string | null;
    players: ({
      id: number;
      name: string;
      position: string;
      team: string;
      bench: boolean;
      isCaptain: boolean;
      isViceCaptain: boolean;
      price: number | null;
      form: number;
      totalPoints: number | null;
      gameweekPoints: number | null;
      nextFixtures: FplTeamFixture[];
    } & FplPlayerStatus)[];
  } | null;
  captains: { id: number; name: string; score: number; form: number; chance: number; reason: string }[];
  captainGameweek: number | null;
  injuries: ({ id: number; name: string; team: string; bench: boolean } & FplPlayerStatus)[];
  league: {
    id: number;
    name: string;
    rank: number | null;
    available: boolean;
    standings: { rank: number; lastRank: number | null; entryName: string; playerName: string; total: number; eventTotal: number; isMe: boolean }[];
  } | null;
  transfers: {
    gameweek: number;
    gameweeks: number[];
    bank: number | null;
    items: FplTransferSuggestion[];
  } | null;
  fixtures: { gameweeks: number[]; teams: { id: number; name: string; shortName: string; cells: FplTeamFixture[][] }[] };
}

// ---------- Recepten (server/recipes.js, docs/recepten.md) ----------

/** Where a value comes from: the source, a deterministic conversion, an estimate, or the owner. */
export type Herkomst = "bron" | "omgerekend" | "vertaald" | "geschat" | "handmatig";
export type Betrouwbaarheid = "hoog" | "midden" | "laag";

/** A value with its origin; origineel is the literal source text (e.g. "1 cup"). */
export interface Veld<T> {
  waarde: T;
  herkomst: Herkomst;
  /** Only for estimated values. */
  betrouwbaarheid?: Betrouwbaarheid;
  origineel?: string;
}

export type BronType = "instagram" | "tiktok" | "dagelijksekost" | "website" | "tekst" | "screenshot" | "eigen";
export type TagCategorie = "keuken" | "maaltijd" | "eiwitbron" | "dieet" | "macro" | "eigen";
export type MacroKey = "kcal" | "eiwit" | "koolhydraten" | "vet";
export type Macros = Record<MacroKey, Veld<number> | null>;

export interface RecipeIngredient {
  id: string;
  /** The line as entered or imported, always kept. */
  tekstOrigineel: string;
  naam: Veld<string>;
  /** Link to the ingredient library (from phase 3); basis for matching and macros. */
  ingredientKey: string | null;
  hoeveelheid: Veld<number> | null;
  /** Upper bound of a range such as "2-3 teentjes". */
  hoeveelheidTot: number | null;
  eenheid: Veld<string> | null;
  gramEquivalent: Veld<number> | null;
  /** Group heading such as "Voor de saus". */
  groep: string | null;
  optioneel: boolean;
}

export interface RecipeStep {
  tekst: Veld<string>;
  temperatuurC?: Veld<number>;
}

export interface RecipeTag {
  naam: string;
  categorie: TagCategorie;
  herkomst: "auto" | "handmatig";
}

/** The AI estimate behind macros.perPortie (BR-REC-63). */
export interface MacroEstimate {
  /** ingredientsHash of the ingredients it was made for; a different hash means it is out of date. */
  basis: string;
  /** For the whole recipe; per portion = this ÷ the portions. */
  totaal: Record<MacroKey, number | null>;
  /** The portions AI assumed when the recipe had none. */
  porties: number | null;
  gemaakt: string | null;
  betrouwbaarheid: Betrouwbaarheid;
  toelichting: string | null;
}

export interface Recipe {
  id: string;
  titel: Veld<string>;
  bron: { type: BronType; url: string | null; auteur: string | null; geimporteerdOp: string | null };
  foto: { pad: string; herkomst: "bron" | "eigen" } | null;
  porties: Veld<number> | null;
  tijden: { voorbereiding: Veld<number> | null; totaal: Veld<number> | null };
  ingredienten: RecipeIngredient[];
  stappen: RecipeStep[];
  macros: { perPortie: Macros | null; per100g: Macros | null; dekking: number | null; schatting?: MacroEstimate | null };
  tags: RecipeTag[];
  verwijderdeAutoTags: string[];
  notities: string | null;
  /** Eaten already, or still to try (BR-REC-48). Only an eaten recipe has a score. */
  gegeten: boolean;
  /** When you last made it (JJJJ-MM-DD) and how often; null/0 when never counted. */
  gemaakt: { laatst: string | null; aantal: number };
  /** 0–10, one decimal. */
  score: number | null;
  favoriet: boolean;
  /** The recipe this one is based on (a healthier variant of it); null or absent otherwise. */
  basis?: string | null;
  aangemaakt: string | null;
  gewijzigd: string | null;
  /** Reserved for "gezondere variant" (not in v1). */
  varianten: never[];
}

export interface RecipesData {
  recipes: Recipe[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

/** What the server read from a pasted link (POST /api/recepten/import); see server/recipe-import.js. */
export interface RecipeImportDraft {
  bron: { type: BronType; url: string; auteur: string | null };
  titel: string | null;
  ingredienten: string[];
  stappen: string[];
  porties: number | null;
  tijden: { voorbereiding: number | null; totaal: number | null };
  fotoUrl: string | null;
  /** A caption (TikTok) that still has to be split into ingredients and steps. */
  tekst: string | null;
  /** true when the page had schema.org recipe data. */
  gestructureerd: boolean;
  melding: string | null;
}

/** An imported recipe waiting for review (recepten/concepten.json). */
export interface RecipeConcept {
  id: string;
  aangemaakt: string | null;
  recept: Recipe;
  tekst: string | null;
  fotoUrl: string | null;
  melding: string | null;
}

export interface RecipeConceptsData {
  concepten: RecipeConcept[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

/** A food from NEVO or Open Food Facts, macros per 100 g (null = not known). */
export interface Food {
  bron: "nevo" | "off";
  code: string | null;
  naam: string;
  naamEn?: string | null;
  merk?: string | null;
  /** Open Food Facts: "Delhaize" or "AH" for a house brand or a product of those shops. */
  winkel?: "Delhaize" | "AH" | null;
  groep: string | null;
  synoniemen: string[];
  per100g: Record<MacroKey, number | null>;
  score?: number;
}

export interface NevoStatus {
  beschikbaar: boolean;
  versie: string | null;
  aantal: number;
}

export interface FoodSearchResult {
  query: string;
  nevo: NevoStatus;
  nevoResultaten: Food[];
  /** null when Open Food Facts could not be reached. */
  offResultaten: Food[] | null;
  /** True when NEVO had a good match for fresh produce and Open Food Facts was not asked. */
  offOvergeslagen?: boolean;
}

export interface FoodSuggestions {
  nevo: NevoStatus;
  voorstellen: Record<string, { zeker: boolean; kandidaten: Food[] }>;
}

/** An ingredient linked to a food (recepten/ingredienten.json). */
export interface LibraryEntry {
  key: string;
  naam: string;
  bron: { type: "nevo" | "off" | "handmatig"; code: string | null; naam: string | null; versie: string | null };
  /** The NEVO food group, when known; used for automatic tags. */
  groep?: string | null;
  per100g: Record<MacroKey, number | null>;
  /** Grams per piece ("1 ui"), entered or confirmed by you. */
  stukgewicht: number | null;
  /** "ai": the piece weight is an AI estimate you accepted (BR-REC-19a); missing: your own weight. */
  stukgewichtBron?: "ai";
  /** g per ml, for volumes. */
  dichtheid: number | null;
  gewijzigd: string | null;
  /** Own values as typed (bron "handmatig"): per 100 g or per portion of the product (BR-REC-58). */
  invoer?: {
    basis: "100g" | "portie";
    portieGram: number | null;
    portieNaam: string | null;
    waarden: Record<MacroKey, number | null>;
  };
}

export interface IngredientLibraryData {
  ingredienten: LibraryEntry[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

/** GET /api/recepten/ai: whether AI can be used and the use this month (phase 5). */
export interface AiStatus {
  beschikbaar: boolean;
  model: string;
  /** "2026-12" */
  maand: string;
  gebruikt: number;
  /** 0 = AI off. */
  limiet: number;
  mislukt: number;
  invoerTokens: number;
  uitvoerTokens: number;
}

/** What Gemini read from a text or screenshots; the app converts units itself. */
export interface AiDraft {
  titel: string | null;
  porties: number | null;
  tijden: { voorbereiding: number | null; totaal: number | null };
  ingredienten: string[];
  stappen: string[];
  /** Fields that were not in the source but estimated, with how sure. */
  geschat: Partial<Record<"titel" | "porties" | "voorbereiding" | "totaal", Betrouwbaarheid>>;
  keuken: { naam: string; betrouwbaarheid: Betrouwbaarheid } | null;
  /** Dutch ingredient names, keyed by ingredient line (only lines not already in Dutch; brand names kept). */
  namenNl?: Record<string, string>;
  /** The steps in Dutch, as many as `stappen` and in the same order (null when they were already Dutch). */
  stappenNl?: string[] | null;
  /** The answer was cut off (too long): check the end. */
  afgekapt: boolean;
}

export interface AiImportResult {
  draft: AiDraft;
  gebruik: Omit<AiStatus, "beschikbaar" | "model"> | null;
}
