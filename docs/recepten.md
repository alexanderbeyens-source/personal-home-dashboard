# Recepten – specificatie

14 december 2026 · Alexander

Tab "Recepten" in Northstar: een persoonlijke receptenapp. Dit document beschrijft de opslag, het datamodel, de business rules en de acceptatiecriteria. De bouw gebeurt in zes fasen (één PR per fase); dit document wordt per fase aangevuld. De samenvatting van de keuzes staat ook in `docs/northstar-uitbreidingen.md` §7.

## 1. Fasen

| Fase | Inhoud | Status |
| --- | --- | --- |
| 1. Basis | Opslag, handmatig toevoegen/bewerken/verwijderen, foto, lijst, zoeken, favorieten, score, eenheden omrekenen, porties schalen, kookmodus | deze PR |
| 2. Import zonder AI | Link (Dagelijkse Kost en andere sites via JSON-LD, TikTok via oEmbed), tekst plakken, Instagram → caption plakken, reviewscherm, conceptenwachtrij | gepland |
| 3. Macro's | NEVO + Open Food Facts, ingrediëntenbibliotheek, macro's met dekking | gepland |
| 4. Tags + "Wat kan ik maken?" | Auto-tags, filters per categorie, matching op ingrediënten | gepland |
| 5. AI-import | Gemini free tier, harde maandlimiet, terugval naar handmatig | gepland, pas na akkoord |
| 6. Bulkimport | Data-export Instagram/TikTok → concepten | gepland |

Elke volgende fase start pas na akkoord van de eigenaar.

## 2. Opslag

- Privé data-repo `northstar-data`, map `recepten/` (instelbaar met `GITHUB_DATA_RECIPES_DIR`). Zelfde token en repo als Boeken (`GITHUB_DATA_TOKEN`, `GITHUB_DATA_REPO`).
- `recepten/recepten.json`: `{ "version": 1, "recipes": [...] }`. Bestaat het bestand nog niet, dan toont de app een lege lijst; het bestand wordt pas bij het eerste recept aangemaakt.
- `recepten/fotos/<recept-id>-<willekeurig>.jpg|webp`: één gecomprimeerde foto per recept. Een nieuwe foto krijgt een nieuwe bestandsnaam; de oude wordt daarna verwijderd.
- Elke wijziging is een commit op `main` van de data-repo (zoals Boeken). De app-repo blijft publiek en bevat geen receptdata.
- Grote bestanden (> 1 MB) leest de backend via de git-blob-API, omdat de Contents API dan geen inhoud meer meestuurt.
- De browser laadt foto's via `GET /api/recepten/foto/<id>`; de backend haalt ze met het token op en stuurt ze door met `cache-control: private, max-age=604800`.

## 3. Datamodel

Elk inhoudelijk veld is een "waarde met herkomst":

```ts
type Herkomst = "bron" | "omgerekend" | "geschat" | "handmatig";
type Betrouwbaarheid = "hoog" | "midden" | "laag";   // alleen bij "geschat"
interface Veld<T> { waarde: T; herkomst: Herkomst; betrouwbaarheid?: Betrouwbaarheid; origineel?: string }
```

Een recept bevat: `id` (uuid), `titel`, `bron` (`type`, `url`, `auteur`, `geimporteerdOp`), `foto` (`pad`, `herkomst` bron|eigen), `porties`, `tijden` (voorbereiding/totaal in minuten), `ingredienten`, `stappen` (`tekst`, optioneel `temperatuurC`), `macros` (`perPortie`, `per100g`, `dekking`), `tags` (`naam`, `categorie`, `herkomst` auto|handmatig), `verwijderdeAutoTags`, `notities`, `score`, `favoriet`, `aangemaakt`, `gewijzigd` en `varianten` (leeg, voorbereid voor "gezondere variant").

Een ingrediënt bevat: `id`, `tekstOrigineel`, `naam`, `ingredientKey` (koppeling voor macro's, matching en later de boodschappenlijst), `hoeveelheid`, `hoeveelheidTot` (voor "2–3"), `eenheid`, `gramEquivalent`, `groep` ("Voor de saus") en `optioneel`.

De volledige types staan in `src/types.ts`; de validatie in `server/recipes.js`.

**Waar het parsen gebeurt.** Het omzetten van ingrediënt- en stapregels en het omrekenen van eenheden gebeurt in fase 1 in de browser (`src/recipes/units.ts`), zodat je live een voorbeeld ziet tijdens het typen. Dat wijkt af van het plan (`server/units.js`); in fase 2 wordt dezelfde logica ook op de server gebruikt voor imports.

## 4. Business rules

- **BR-REC-01 – Herkomst:** Elk veld toont zijn herkomst. "Omgerekend" en "geschat" krijgen een zichtbaar label; "bron" en "handmatig" worden in de legende uitgelegd. Wijzig je een waarde, dan wordt de herkomst "handmatig". Ongewijzigde regels behouden hun herkomst.
- **BR-REC-02 – Eenheden omrekenen:** Imperiale eenheden worden deterministisch omgerekend naar metrisch (geen AI): cup = 240 ml, tbsp = 15 ml, tsp = 5 ml, fl oz = 29,57 ml, oz = 28,35 g (bij een vloeistof gelezen als fl oz), lb = 453,6 g, stick boter = 113 g, °F → °C afgerond op 5 °C. Het resultaat krijgt herkomst "omgerekend" en de originele tekst blijft zichtbaar. Nederlandse keukeneenheden (el, tl, teentje, snuf, …) blijven zoals ze zijn.
- **BR-REC-03 – Porties schalen:** Factor = gekozen porties / oorspronkelijke porties. Hoeveelheden worden leesbaar afgerond (grammen en milliliters op 0,5/1/5/10, stuks en lepels als breuk ¼ ⅓ ½ ⅔ ¾), met meervoud waar nodig ("2 teentjes"). Macro's per portie blijven gelijk; totalen schalen mee. Ontbrekende waarden worden niet als 0 getoond. Het schalen wordt niet opgeslagen.
- **BR-REC-04 – Duplicaten:** Bij dezelfde bronlink of dezelfde titel (hoofdletters, accenten en spaties genegeerd) vraagt de app of je echt een tweede recept wilt toevoegen.
- **BR-REC-05 – Gelijktijdige wijzigingen:** De backend schrijft met de laatst gekende sha. Is het bestand intussen gewijzigd, dan haalt hij de nieuwe versie op, past de wijziging opnieuw toe en probeert tot 3 keer opnieuw.
- **BR-REC-06 – Niet opgeslagen:** Lukt opslaan niet, dan blijft de wijziging zichtbaar met "niet opgeslagen" en de knoppen "Opnieuw proberen" en "Verwerp". Wachtende wijzigingen blijven op het toestel bewaard (ook na herladen). Er gaat geen invoer verloren.
- **BR-REC-07 – Foto's:** Foto's worden in de browser verkleind tot max. 1200 px en ≤ 300 KB (WebP, anders JPEG). De server weigert alles boven 400 KB en alles wat geen JPEG of WebP is.
- **BR-REC-08 – Verwijderen:** Verwijderen vraagt om bevestiging en verwijdert ook de foto.
- **BR-REC-09 – Score:** Score 0–10 met hoogstens één decimaal, zoals bij Boeken.
- **BR-REC-10 – Kookmodus:** Het scherm blijft aan via de Wake Lock API, die opnieuw wordt aangevraagd als je terugkeert naar de app. Werkt dat niet, dan toont de kookmodus een melding. Afgevinkte ingrediënten blijven op het toestel bewaard.
- **BR-REC-11 – Toegang:** Alle receptroutes vereisen de GitHub-sessie; schrijfroutes ook dezelfde origin en het CSRF-token.

## 5. Acceptatiecriteria – fase 1

```
Scenario: Recept handmatig toevoegen met foto
  Given ik ben op /recepten/nieuw
  When ik titel, porties, ingrediënten, stappen en een foto invul en opsla
  Then zie ik het recept met foto
  And staat het na herladen op mijn iPhone en desktop in de lijst
  And bevat recepten/recepten.json het recept en is de foto ≤ 300 KB

Scenario: Porties schalen
  Given een recept voor 4 porties met "400 g bloem" en "2–3 teentjes look"
  When ik de porties op 6 zet
  Then zie ik "600 g bloem" en "3–4½ teentjes look"
  And blijven de macro's per portie gelijk en schalen de totalen mee

Scenario: Imperiale eenheden
  Given ik voer "1 cup melk" en de stap "Bak op 350°F" in
  Then toont de app "240 ml melk" en "175 °C" met het label "omgerekend"
  And is "1 cup" en "350°F" zichtbaar als origineel

Scenario: Gelijktijdige wijziging
  Given ik wijzig een recept op mijn iPad en een ander recept op mijn desktop
  When beide wijzigingen opgeslagen worden
  Then staan beide wijzigingen in recepten.json

Scenario: Opslaan mislukt
  Given de data-repo is niet bereikbaar
  When ik een recept opsla
  Then blijft het recept zichtbaar met "niet opgeslagen" en een knop "Opnieuw proberen"

Scenario: Kookmodus
  Given ik open de kookmodus
  Then gaat het scherm niet uit zolang de kookmodus open is
  And kan ik ingrediënten afvinken en stap per stap door het recept gaan

Scenario: Ongeldige score
  Given ik geef score 11 of 7,25
  Then weigert de app met "Score tussen 0 en 10, één decimaal"

Scenario: Toegang
  Given ik heb geen sessie of geen CSRF-token
  When ik een receptroute aanroep
  Then krijg ik 401 of 403
```

**Dekking door tests (fase 1)**

| Scenario | Gedekt door |
| --- | --- |
| Recept toevoegen met foto | `server/recipes.test.js` (add, foto opslaan, validatie); handmatig getest in de browser |
| Porties schalen | `src/recipes/scale.test.ts` |
| Imperiale eenheden | `src/recipes/units.test.ts` |
| Gelijktijdige wijziging | `server/recipes.test.js` (sha-conflict met nieuwe poging) |
| Opslaan mislukt | `src/recipes/recipes.test.ts` (lokale wachtrij); handmatig getest |
| Kookmodus | handmatig: Wake Lock kan niet in een test (werkt in Safari vanaf iOS 16.4) |
| Ongeldige score | `server/recipes.test.js`, gedeelde validatie met Boeken |
| Toegang | `server/security.test.js` |
