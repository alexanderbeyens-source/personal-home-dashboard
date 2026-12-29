# Recepten – specificatie

14 december 2026 · Alexander

Tab "Recepten" in Northstar: een persoonlijke receptenapp. Dit document beschrijft de opslag, het datamodel, de business rules en de acceptatiecriteria. De bouw gebeurt in zes fasen (één PR per fase); dit document wordt per fase aangevuld. De samenvatting van de keuzes staat ook in `docs/northstar-uitbreidingen.md` §7.

## 1. Fasen

| Fase | Inhoud | Status |
| --- | --- | --- |
| 1. Basis | Opslag, handmatig toevoegen/bewerken/verwijderen, foto, lijst, zoeken, favorieten, score, eenheden omrekenen, porties schalen, kookmodus | klaar (PR #36) |
| 2. Import zonder AI | Link (Dagelijkse Kost en andere sites via JSON-LD, TikTok via oEmbed), tekst plakken, Instagram → caption plakken, reviewscherm, wachtrij "Te beoordelen" | klaar (zie §6) |
| 3. Macro's | NEVO + Open Food Facts, ingrediëntenbibliotheek, macro's met dekking | klaar (zie §7) |
| 4. Tags + "Wat kan ik maken?" | Auto-tags, filters per categorie, matching op ingrediënten | klaar (zie §8) |
| 5. AI-import | Gemini free tier, harde maandlimiet, terugval naar handmatig | klaar (zie §9) |
| 6. Bulkimport | Data-export Instagram/TikTok → concepten | klaar (zie §10) |
| Release: NEVO eerst, winkels, vertaling | NEVO ook in `recepten/`, groenten en fruit eerst in NEVO, Open Food Facts eerst Delhaize/AH, Engelse ingrediënten naar het Nederlands | klaar (PR #42, zie §11) |
| Release: nog te proberen, rustiger tags | Status gegeten/nog te proberen, score alleen na eten, laatst gemaakt en aantal keer, filterpaneel, één tagveld | zie §12 |
| Release: eigen voedingswaarden | Ingrediënt koppelen met zelf ingegeven waarden per 100 g of per portie | klaar (PR #46, zie §13) |
| v2 fase 1a: weekplanning | Week ma–zo, inplannen, verplaatsen, kopiëren, "Plan in" | klaar (PR #47, zie §14) |
| v2 fase 1b: boodschappenlijst | Samenvoegen, basisvoorraad, winkelcategorieën, offline, delen | klaar (PR #48, zie §15) |
| v2 fase 2: gezondere variant | AI stelt ruilingen voor, de app rekent, verboden ruilingen, inplannen en lijst | klaar (PR #49, zie §16) |
| v2 fase 3: tweede gebruiker | Aanmelden met Google, alleen de tab Recepten, 30 dagen aangemeld | zie §17 |

Elke volgende fase start pas na akkoord van de eigenaar.

## 2. Opslag

- Privé data-repo `northstar-data`, map `recepten/` (instelbaar met `GITHUB_DATA_RECIPES_DIR`). Zelfde token en repo als Boeken (`GITHUB_DATA_TOKEN`, `GITHUB_DATA_REPO`).
- `recepten/recepten.json`: `{ "version": 1, "recipes": [...] }`. Bestaat het bestand nog niet, dan toont de app een lege lijst; het bestand wordt pas bij het eerste recept aangemaakt.
- `recepten/concepten.json`: `{ "version": 1, "concepten": [...] }`, de wachtrij "Te beoordelen" (fase 2; de bulkimport van fase 6 vult ze ook, tot 500 concepten). Een concept bevat het recept zoals de import het las (met herkomst per veld), de originele brontekst en de link van de bronfoto.
- `recepten/ingredienten.json`: `{ "version": 1, "ingredienten": [...] }`, de ingrediëntenbibliotheek (fase 3, zie §7).
- `recepten/ai-gebruik.json`: `{ "version": 1, "gebruik": [...] }`, de AI-teller per maand en de ingestelde maandlimiet (fase 5, zie §9).
- `recepten/import/` of `recepten/` zelf: bestanden die je zelf uploadt, zoals de NEVO-tabel (fase 3; beide mappen sinds §11). De app leest ze alleen.
- `recepten/weekplanning.json`: `{ "version": 1, "items": [...] }`, de weekplanning (v2, zie §14).
- `recepten/boodschappen.json`: `{ "version": 1, "items": [...] }`, de boodschappenlijst, en `recepten/instellingen.json`: `{ "version": 1, "instellingen": [...] }`, de gedeelde basisvoorraad en je winkelcategorieën (v2, zie §15).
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

## 6. Fase 2 – Import zonder AI

### Hoe het werkt

1. Tik op **Importeren** en plak een link, de tekst van het recept, of allebei.
2. **Ophalen** leest de link op de server:
   - **Dagelijkse Kost en andere receptensites:** de pagina bevat gestructureerde receptgegevens (schema.org `Recipe`, JSON-LD). Titel, ingrediënten, stappen, porties, tijden, maker en foto worden overgenomen en het controlescherm opent meteen.
   - **TikTok:** de app vraagt de caption op via de officiële, publieke oEmbed-dienst (zonder login of sleutel). Korte links (`vm.tiktok.com`) worden eerst gevolgd. Op 14 december 2026 gaf oEmbed vanaf onze server **geen** caption meer mee; de app vraagt dan om de caption te plakken. Komt de caption wel mee, dan staat ze al in het tekstvak.
   - **Instagram:** de server haalt niets op, want Meta geeft captions alleen aan goedgekeurde apps. De app vraagt meteen om de caption te plakken; de link wordt bewaard als bron.
   - **Een pagina zonder receptgegevens:** de app neemt de titel en de deelfoto (`og:image`) over en vraagt om de ingrediënten en de bereiding te plakken.
3. **Verwerken** splitst geplakte tekst met vaste regels (`src/recipes/importText.ts`): kopjes als "Ingrediënten" en "Bereiding", hoeveelheden, genummerde stappen, "voor 4 personen". Emoji, opsommingstekens en hashtags vallen weg. Wat de regels niet kunnen plaatsen, komt niet in het recept; het blijft zichtbaar onder "Originele tekst".
4. Het **controlescherm** toont alles bewerkbaar, met een samenvatting ("Gelezen uit de bron: 7 ingrediënten, 4 stappen; 1 waarde omgerekend"), de labels en de foto van de bron (op de server opgehaald en in de browser verkleind zoals een eigen foto).
   - **Goedkeuren** bewaart het recept.
   - **Later beoordelen** zet het in de wachtrij "Te beoordelen".
   - **Annuleren** gooit de import weg, na bevestiging.
5. **Te beoordelen** staat boven "Mijn recepten" zolang er concepten zijn. Een concept opent in hetzelfde controlescherm, met daarbij **Niet bewaren**.

Screenshots: zonder AI leest de app geen beelden. Op de iPhone open je de screenshot in Foto's, houd je de tekst ingedrukt (Live Text), kies je "Kopieer" en plak je ze in het tekstvak. Met AI (fase 5, §9) leest de app screenshots zelf.

### Business rules

- **BR-REC-12 – Eerst controleren:** Een import wordt pas bewaard na "Goedkeuren" (of als concept na "Later beoordelen"). Niets komt in `recepten.json` zonder dat je het gezien hebt.
- **BR-REC-13 – Herkomst bij import:** Waarden uit de bron (pagina of geplakte caption) krijgen herkomst "bron", omrekeningen "omgerekend" met het origineel. Wat je in het controlescherm wijzigt, wordt "handmatig" (BR-REC-01). Niets wordt geschat of verzonnen: ontbrekende porties of tijden blijven leeg.
- **BR-REC-14 – Instagram:** De app haalt niets op bij Instagram en vraagt om de caption. De link (zonder trackingparameters) wordt de bron.
- **BR-REC-15 – TikTok:** Alleen de publieke oEmbed-dienst. Zonder caption vraagt de app om ze te plakken; de link (zonder trackingparameters) blijft de bron.
- **BR-REC-16 – Links veilig ophalen:** De server haalt alleen publieke websites op (`server/safe-fetch.js`):
  - alleen http(s), op de gewone poort, zonder gebruikersnaam of wachtwoord in de link;
  - geen adressen van het eigen netwerk; dat wordt gecontroleerd op het adres waarmee echt verbonden wordt, ook na elke doorverwijzing;
  - hoogstens 4 doorverwijzingen, 3 MB per pagina, 4 MB per foto, 12–15 s per verzoek;
  - de geplakte link komt nooit in de logs.
- **BR-REC-17 – Wachtrij:** Hetzelfde geïmporteerde recept (zelfde link) staat maar één keer in de wachtrij. "Later beoordelen" op een bestaand concept werkt het bij. Goedkeuren haalt het concept uit de wachtrij. Lukt dat laatste niet, dan blijft het concept staan, en een tweede goedkeuring wordt opgevangen door BR-REC-04. "Niet bewaren" vraagt om bevestiging.
- **BR-REC-18 – Dubbele link:** Staat een recept met dezelfde link (zonder rekening te houden met `www.`, een slash of parameters) al in je recepten, dan meldt het importscherm dat meteen, met een knop om het te openen. Importeren mag toch (BR-REC-04 vraagt nog eens bij het bewaren).

### Acceptatiecriteria – fase 2

```
Scenario: Dagelijkse Kost-link
  Given ik plak een link van dagelijksekost.vrt.be
  When ik op "Ophalen" tik
  Then toont het controlescherm titel, alle ingrediënten, stappen, porties en de foto
  And zegt de samenvatting dat de waarden uit de bron gelezen zijn
  And wordt er pas iets bewaard na "Goedkeuren"

Scenario: TikTok-link
  Given ik plak een TikTok-link
  When TikTok de caption meegeeft
  Then staat de caption in het tekstvak en wordt ze na "Verwerken" gesplitst
  When TikTok de caption niet meegeeft
  Then vraagt de app de caption te plakken en blijft mijn link de bron

Scenario: Instagram-link
  Given ik plak een Instagram-link
  Then vraagt de app meteen om de caption of de tekst van een screenshot
  And wordt de link zonder trackingparameters bewaard als bron

Scenario: Imperiale eenheden in een caption
  Given ik plak een caption met "2 tbsp olive oil"
  Then toont het controlescherm "30 ml olive oil" met het label "omgerekend (2 tbsp)"

Scenario: Later beoordelen
  Given een import in het controlescherm
  When ik op "Later beoordelen" tik
  Then staat het recept onder "Te beoordelen" en niet in recepten.json
  When ik het later open en goedkeur
  Then staat het in mijn recepten en niet meer onder "Te beoordelen"

Scenario: Link naar het eigen netwerk
  Given ik (of iemand met mijn sessie) plak http://169.254.169.254/ of een link naar localhost
  Then weigert de server met een foutmelding, zonder verbinding te maken
```

**Dekking door tests (fase 2)**

| Scenario | Gedekt door |
| --- | --- |
| Dagelijkse Kost-link | `server/recipe-import.test.js` (JSON-LD lezen) en `src/recipes/importText.test.ts` (herkomst); in de browser getest met een nagebootste server |
| TikTok-link | `server/recipe-import.test.js` (met en zonder caption, korte link) |
| Instagram-link | `server/recipe-import.test.js` |
| Imperiale eenheden in een caption | `src/recipes/importText.test.ts` |
| Later beoordelen | `server/recipes.test.js` (wachtrij en goedkeuren); in de browser getest |
| Link naar het eigen netwerk | `server/recipe-import.test.js` en `server/security.test.js` |

## 7. Fase 3 – Macro's

### NEVO toevoegen (eenmalig, door de eigenaar)

De NEVO-tabel (RIVM) is gratis, maar je moet ze zelf downloaden en de gebruiksvoorwaarden aanvaarden. Ze komt alleen in de **privé** data-repo, nooit in de publieke app-repo.

1. Ga naar NEVO-online van het RIVM, kies de downloadpagina en download de volledige NEVO-tabel (zip) na het aanvaarden van de voorwaarden.
2. Pak de zip uit. Er zit een CSV-bestand in met `NEVO` in de naam (bv. `NEVO2025_v9.0.csv`).
3. Open `northstar-data` op github.com, ga naar de map `recepten/` en kies **Add file → Upload files**. Upload het bestand daar, of typ `import/` voor de bestandsnaam zodat het in `recepten/import/` komt, en bewaar (commit). Beide mappen werken (sinds §11).
4. Klaar. De server leest het binnen 10 minuten (of na een herstart). Staan er meerdere NEVO-bestanden, dan gebruikt hij het laatste op naam (de nieuwste versie).

Zolang er geen NEVO-bestand is, werkt zoeken via Open Food Facts gewoon, en zegt de app dat NEVO ontbreekt.

### Hoe het werkt

- **Ingrediëntenbibliotheek** (`recepten/ingredienten.json`): per ingrediënt één koppeling. Een regel bevat `key` (genormaliseerde naam, bv. `kippenborst`), `naam`, `bron` (`{ type: "nevo" | "off" | "handmatig", code, naam, versie }`), `per100g` (`kcal`, `eiwit`, `koolhydraten`, `vet`; ontbrekend = `null`), `stukgewicht` (g per stuk, optioneel), `dichtheid` (g/ml, optioneel) en `gewijzigd`.
- **Koppelen** gebeurt in het bewerk- en controlescherm, in het blok "Voedingswaarden": per ingrediënt zie je de koppeling en het gebruikte gewicht. "Koppelen" zoekt in NEVO (eerst) en Open Food Facts (merkproducten). Je keuze geldt meteen voor elk recept met dat ingrediënt.
- **Routes:** `GET /api/recepten/ingredienten`, `POST /api/recepten/ingredienten/set|delete` (sessie, origin en CSRF zoals elke schrijfactie), `GET /api/voeding/zoek?q=…` en `GET /api/voeding/voorstel?naam=…` (meerdere namen). Naar Open Food Facts gaat alleen de zoekterm, met een algemene User-Agent.
- In elk recept bewaart elk ingrediënt zijn koppeling (`ingredientKey`) en zijn gewicht (`gramEquivalent`, met herkomst). `macros.perPortie`, `macros.per100g` en `macros.dekking` worden bij het bewaren berekend.

### Business rules

- **BR-REC-19 – Gewicht van een ingrediënt:** gram en kg uit het recept tellen zoals ze staan. Een volume wordt gram via de dichtheid (vaste tabel, of die van het ingrediënt; een onbekende vloeistof telt als water) en krijgt "omgerekend". Stuks gebruiken jouw stukgewicht ("geschat · hoog") of een typisch gewicht ("geschat · midden"; "rode paprika" weegt als "paprika"). Een snufje of scheutje telt niet mee. Bij een bereik ("2–3") telt het midden. Zonder bruikbaar gewicht telt het ingrediënt niet mee, en de app zegt dat.
- **BR-REC-19a – Stukgewicht van AI.** Staat een ingrediënt in stuks zonder gewicht (geen eigen stukgewicht, niet in de vaste tabel), dan toont het paneel Voedingswaarden "Gewicht per stuk laten schatten": één getelde AI-aanroep (`POST /api/recepten/ai/stukgewichten`, hoogstens 20 ingrediënten) voor alle zulke ingrediënten samen. De volledige regel gaat mee, zodat "16 gepelde scampi's" het gewicht van één gepelde scampi geeft. AI geeft alleen het gewicht van één stuk (0,5–5000 g, anders weggelaten), nooit totalen of macro's. Je ziet het voorstel, past aan wat niet klopt en neemt het in één tik over. Een gekoppeld ingrediënt krijgt het gewicht meteen in de bibliotheek; bij een niet-gekoppeld ingrediënt staat het ingevuld in het koppelvenster en wordt het met de koppeling bewaard. Een ongewijzigd AI-gewicht krijgt `stukgewichtBron: "ai"` en telt als "geschat · midden" ("± 15 g per stuk (AI-schatting)"); pas je het aan, dan is het jouw gewicht ("geschat · hoog"). In het koppelvenster kan het ook voor één ingrediënt ("Schat met AI"). Zonder AI of boven de limiet geef je het gewicht zelf in.
- **BR-REC-19b – Eén ingrediënt, één koppeling.** Opvul- en stukwoorden in een naam ("ontdarmd", "en", "een", "sneetjes", "klont", "el" …) horen niet bij de sleutel: "scampi ontdarmd en" gebruikt de koppeling (en het stukgewicht) van "scampi". Een koppeling onder een oude sleutel met zulke woorden blijft gevonden. Is alleen het hoofdwoord gekoppeld ("witte ui" → "ui"), dan wordt die koppeling gebruikt, gelabeld als automatisch gekoppeld zodat je ze kunt controleren.
- **BR-REC-19c – Breuk met spatie.** "1 ½ el" is anderhalve eetlepel, net als "1½" en "1 1/2". Bakboter weegt per volume als boter (0,91 g/ml).
- **BR-REC-20 – Dekking:** de dekking is het gekoppelde gewicht gedeeld door het totale bekende gewicht. Ze staat altijd bij de macro's. Onder 95 % is de betrouwbaarheid hoogstens "midden", onder 80 % "laag". Is niets gekoppeld, dan zijn er geen macro's (nooit nullen).
- **BR-REC-21 – Herkomst van de macro's:** berekende macro's zijn "geschat", met de laagste betrouwbaarheid van alle onderdelen (gewichten, automatische koppelingen, dekking). Alleen als elk gewicht exact is en de dekking 100 % is, zijn ze "omgerekend".
- **BR-REC-22 – Eigen waarden winnen:** een macro die je zelf invult ("handmatig") vervangt het berekende getal voor dat veld. Per 100 g en dekking vervallen dan, omdat ze de berekening beschrijven.
- **BR-REC-23 – Automatisch koppelen:** voor een ingrediënt zonder koppeling vraagt de app NEVO om een voorstel. Alleen een zekere match (exacte naam of synoniem, duidelijk beter dan de tweede) wordt automatisch gebruikt, gemarkeerd als "automatisch gekoppeld" en hoogstens "geschat · hoog". Bij het bewaren van het recept komt die koppeling in de bibliotheek. Twijfelgevallen koppel je zelf.
- **BR-REC-24 – Open Food Facts:** alleen een aanvulling, voor merkproducten of wat NEVO niet heeft. Is de dienst onbereikbaar, dan zegt de app dat; NEVO werkt verder.
- **BR-REC-25 – Kookverlies:** macro's per 100 g gelden voor het rauwe gewicht van de gekoppelde ingrediënten. Gewichtsverlies bij het koken wordt niet meegerekend; dat staat bij de macro's.
- **BR-REC-26 – Bronvermelding:** bij berekende macro's staan de gebruikte bronnen ("NEVO-online <versie>, RIVM", "Open Food Facts").

### Acceptatiecriteria – fase 3

```
Scenario: Macro's met bron
  Given een recept met gekoppelde ingrediënten en 2 porties
  Then toont het recept kcal, eiwit, koolhydraten en vet per portie, voor 2 porties en per 100 g
  And staat de NEVO-bron eronder

Scenario: Geschat stukgewicht
  Given het ingrediënt "1 ui" zonder eigen stukgewicht
  Then telt het als 150 g met het label "geschat · midden"
  And zijn de macro's van het recept ook "geschat · midden"

Scenario: Eenmaal koppelen
  Given ik koppel "kippenborst" één keer
  When ik een volgend recept met "2 kippenborsten" invoer
  Then is het meteen gekoppeld, zonder te zoeken

Scenario: Onvolledige koppeling
  Given een ingrediënt met een bekend gewicht is niet gekoppeld
  Then toont de app "Gebaseerd op 81 % van het gewicht" in plaats van een stil getal
  And is de betrouwbaarheid hoogstens "midden"

Scenario: Niets gekoppeld
  Then toont het recept geen macro's, en geen nullen

Scenario: Eigen waarde
  Given ik vul zelf 450 kcal per portie in
  Then bewaart het recept 450 kcal met "handmatig" en de andere velden berekend
```

**Dekking door tests (fase 3)**

| Scenario | Gedekt door |
| --- | --- |
| Macro's met bron | `src/recipes/nutrition.test.ts` (per portie, per 100 g); bron en tabel in de browser getest met een nagebootste server |
| Geschat stukgewicht | `src/recipes/nutrition.test.ts` |
| Eenmaal koppelen | `src/recipes/nutrition.test.ts` en `server/nutrition.test.js` (bibliotheek bewaren) |
| Onvolledige koppeling | `src/recipes/nutrition.test.ts` (dekking 0,67 → laag); in de browser getest (81 %) |
| Niets gekoppeld | `src/recipes/nutrition.test.ts` |
| Eigen waarde | in de browser getest (het formulier zelf heeft geen unit-test) |
| NEVO lezen en matchen | `server/nutrition.test.js` (met verzonnen testwaarden, geen NEVO-data) |
| Routes beveiligd | `server/security.test.js` |

## 8. Fase 4 – Tags en "Wat kan ik maken?"

### Hoe het werkt

- **Automatische tags** komen uit vaste regels in `src/recipes/tags.ts`, zonder AI. Ze steunen op de titel, de ingrediënten en de macro's.
- **Geen opslag nodig.** De tags worden bij elke weergave opnieuw berekend. Een recept krijgt zo meteen tags, ook als het van vóór deze fase is, en volgt wijzigingen in de ingrediëntenbibliotheek. Bij het bewaren gaan ze ook mee in `tags` (met herkomst `auto`), zodat het bestand op zichzelf leesbaar blijft.
- **Bewerken.** Je eigen tags typ je in "Eigen tags". De automatische tags staan eronder als chips; met × haal je er een weg. Die naam komt in `verwijderdeAutoTags`, en "terugzetten" maakt dat ongedaan.
- **Filteren.** In de lijst staan de filters per categorie: maaltijd, keuken, eiwitbron, dieet, macro's en eigen tags.
- **"Wat kan ik maken?"** staat op `/recepten/wat-kan-ik-maken`. Je kiest wat je in huis hebt, met suggesties uit je eigen recepten. Je keuze, de basisvoorraad en het minimum worden op het toestel onthouden (localStorage, geen opslag op de server).

### Business rules

- **BR-REC-27 – Automatische tags.** Elke tag heeft een regel, en bij twijfel komt er geen tag.
  - *Keuken:* titelwoorden tellen dubbel, typische ingrediënten enkel of half. Voorbeelden: tortilla en koriander wijzen op Mexicaans; sojasaus en gember op Aziatisch. Een keuken krijgt de tag pas bij een score van minstens 2, en alleen als ze duidelijk voor staat op de tweede.
  - *Maaltijd:* uit de titel (ontbijt, lunch, soep, dessert, snack). Zonder zo'n titelwoord krijgt een recept met vlees, vis, tofu of peulvruchten de tag "hoofdgerecht".
  - *Eiwitbron:* het zwaarste eiwitrijke ingrediënt (minstens 10 % van het bekende gewicht). Vlees en vis gaan voor ei, tofu of peulvruchten. Ei telt niet bij desserts.
  - *Vegetarisch / vegan:* alleen als elk ingrediënt herkend wordt, aan zijn naam of aan de NEVO-groep van zijn koppeling. Bij een onbekend ingrediënt (bv. "bouillon") komt er geen dieettag.
  - *Macro's:*
    - eiwitrijk: ≥ 20 % van de kcal uit eiwit (EU-norm) en ≥ 20 g eiwit per portie;
    - koolhydraatarm: ≤ 20 g koolhydraten per portie;
    - licht: ≤ 500 kcal per portie;
    - vetarm: ≤ 3 g vet per 100 g (EU-norm).
    - Deze tags komen er alleen bij een dekking van minstens 80 % of bij waarden die je zelf invulde. De drempels staan als vaste waarden in `MACRO_THRESHOLDS`.
- **BR-REC-28 – Weggehaalde tags.** Een automatische tag die je weghaalt, komt niet terug, ook niet als de regel hem later opnieuw zou geven. Typ je dezelfde naam zelf bij "Tag toevoegen", dan wordt het jouw tag.
- **BR-REC-29 – Filters.** Binnen één categorie volstaat één van de gekozen tags (bv. Italiaans of Mexicaans). Tussen categorieën moeten ze allemaal kloppen (bv. Italiaans en vegetarisch).
- **BR-REC-30 – Synoniemen en families.**
  - Namen worden genormaliseerd: Nederlands, enkelvoud, zonder kleur ("2 rode paprika's" wordt "paprika"), met synoniemen ("kippenborst" = "kipfilet", "knoflook" = "look").
  - Een familie is één niveau hoger: kipfilet en kippendij horen allebei bij kip, basmatirijst bij rijst.
  - Zoeken in de lijst gebruikt ook de genormaliseerde namen. Zo vindt "kipfilet" ook een recept met kippenborst.
- **BR-REC-31 – Wat kan ik maken?**
  - Een recept verschijnt als minstens X van je ingrediënten erin zitten. X staat standaard op 3 en is instelbaar van 1 tot 10. Een familiematch ("bijna") telt mee voor X, maar weegt maar half in de rangorde.
  - De volgorde: eerst het meeste dat je hebt, dan het minste dat ontbreekt.
  - De basisvoorraad (standaard zout, peper, olie, olijfolie, water, bloem en suiker; aanpasbaar) telt niet als "heb je" en niet als "ontbreekt".
  - Optionele ingrediënten staan apart en tellen niet als ontbrekend.

### Acceptatiecriteria – fase 4

```
Scenario: Keuken
  Given een recept "Taco's met kip" met tortilla's, avocado, limoen en koriander
  Then krijgt het de automatische tags "mexicaans", "kip" en "hoofdgerecht"

Scenario: Weggehaalde tag
  Given ik haal de tag "mexicaans" weg en bewaar
  Then komt "mexicaans" niet terug, ook niet na opnieuw bewaren

Scenario: Eiwitrijk
  Given een recept met 25 g eiwit en 400 kcal per portie
  Then krijgt het "eiwitrijk"

Scenario: Wat kan ik maken
  Given ik kies kipfilet, paprika, ui en rijst
  Then staat een recept met kippenborst, paprika, ui en rijst bovenaan met 4 ✓
  And verschijnt een recept met maar 2 overeenkomsten niet bij X = 3
  And tellen zout en peper niet als ontbrekend

Scenario: Filters
  Given ik kies "italiaans" en "mexicaans"
  Then zie ik recepten uit beide keukens
  When ik ook "hoofdgerecht" kies
  Then zie ik alleen de hoofdgerechten daarvan
```

**Dekking door tests (fase 4)**

| Scenario | Gedekt door |
| --- | --- |
| Keuken | `src/recipes/tags.test.ts`; in de browser getest |
| Weggehaalde tag | `src/recipes/tags.test.ts` (`effectiveTags`); in de browser getest (bewaren, `verwijderdeAutoTags`) |
| Eiwitrijk | `src/recipes/tags.test.ts` |
| Wat kan ik maken | `src/recipes/tags.test.ts` (`whatCanIMake`); in de browser getest |
| Filters | `src/recipes/recipes.test.ts`; in de browser getest |
| Vegetarisch / vegan, dekking, twijfel | `src/recipes/tags.test.ts` |

## 9. Fase 5 – AI-import (Gemini)

### Instellen (eenmalig, door de eigenaar)

1. Ga naar Google AI Studio (aistudio.google.com) en meld je aan met je Google-account.
2. Kies "Get API key" en maak een sleutel in een nieuw project. **Koppel geen factuuraccount** (geen "billing"): zonder factuuraccount kan Google niets aanrekenen, en je blijft op de gratis versie.
3. Zet de sleutel in Render, bij de dienst `northstar-dashboard` → Environment, als `GEMINI_API_KEY`. Nooit in code, een commit of een chatbericht.
4. Optioneel: `GEMINI_MODEL` (standaard `gemini-3.5-flash-lite`). Pas dit alleen aan als Google het model stopzet of als screenshots niet gelezen worden.

Zonder sleutel werkt alles zoals in fase 2: de knop "Lezen met AI" verschijnt dan niet.

**Privacy.** Bij de gratis versie mag Google wat je stuurt gebruiken om zijn diensten te verbeteren. Stuur dus alleen recepten, geen persoonlijke gegevens. De app stuurt enkel de geplakte tekst en de gekozen screenshots, geen naam, e-mail of link naar je account.

### Hoe het werkt

- Op het importscherm kies je tot 4 screenshots (in de browser verkleind tot ongeveer 1 MB) of plak je tekst, en tik je op "Lezen met AI". "Verwerken zonder AI" doet hetzelfde als in fase 2.
- De server (`server/ai.js`) vraagt Gemini om het recept letterlijk over te nemen: titel, ingrediëntregels, stappen, porties, tijden en een keukensuggestie. Wat niet in de bron staat, mag Gemini schatten, met de vermelding "geschat" en een betrouwbaarheid.
- De app parseert daarna de ingrediëntregels zelf, net als bij geplakte tekst. Omrekenen ("1 cup" → 240 ml) en macro's blijven dus deterministisch.
- Het resultaat opent in hetzelfde reviewscherm. Er wordt pas iets bewaard na "Goedkeuren".
- Onder het importscherm staat "AI deze maand: X van Y". Daar stel je de maandlimiet in (0 = AI uit).

### Business rules

- **BR-REC-32 – Herkomst van AI-velden.** Wat Gemini letterlijk overneemt, krijgt herkomst `bron`. Wat Gemini schat (titel, porties, voorbereiding, totale tijd), krijgt `geschat` met de betrouwbaarheid hoog, midden of laag. Het label staat bij het veld zolang je het niet aanpast; pas je het aan, dan wordt het `handmatig`.
- **BR-REC-33 – Harde maandlimiet.**
  - De limiet staat standaard op 50 aanroepen per maand (Europe/Brussels-kalendermaand), instelbaar van 0 tot 1000. 0 zet AI uit.
  - Vóór elke aanroep reserveert de server een plaats in `ai-gebruik.json` (een commit). Is de limiet bereikt of lukt die reservatie niet, dan gebeurt er geen aanroep.
  - Een mislukte aanroep telt niet mee voor de limiet (Google rekent fouten niet aan), maar wordt apart getoond.
  - Na een geslaagde aanroep worden de tokens bijgehouden, ter informatie.
- **BR-REC-34 – Terugval naar handmatig.** Bij elk AI-probleem (geen sleutel, limiet bereikt, gratis quota van Google op, fout of onbruikbaar antwoord, geen recept herkend) opent de app het reviewscherm met wat de regelparser zelf kon lezen, en een melding waarom. Er gaat geen invoer verloren, en de rest van de app werkt gewoon verder.
- **BR-REC-35 – Wat AI niet doet.** AI rekent geen eenheden om. Macro's berekent het alleen als schatting van het hele recept (BR-REC-63); de app deelt door de porties en controleert de waarden. Eén uitzondering: op jouw vraag stelt AI het gewicht van één stuk voor (BR-REC-19a); de app rekent daarmee, en jij bevestigt het. De keukensuggestie wordt voorgesteld ("Als tag toevoegen"), niet automatisch toegevoegd.
- De sleutel staat alleen op de server. Alle AI-routes (`GET /api/recepten/ai`, `POST /api/recepten/ai/import`, `POST /api/recepten/ai/limiet`) vragen een sessie, en de POST-routes ook een CSRF-token.

### Acceptatiecriteria – fase 5

```
Scenario: Screenshot lezen met AI
  Given AI is ingesteld en de limiet is niet bereikt
  When ik een screenshot van een recept kies en op "Lezen met AI" tik
  Then opent het reviewscherm met titel, ingrediënten en stappen
  And tonen velden die Gemini schatte het label "geschat" met hoog, midden of laag
  And wordt "1 cup rice" getoond als "240 ml rice" met het label "omgerekend"
  And wordt er pas iets bewaard na "Goedkeuren"

Scenario: Limiet bereikt
  Given de limiet staat op 2 en er zijn deze maand al 2 AI-imports
  When ik een derde recept importeer met "Lezen met AI"
  Then meldt de app "De AI-limiet van deze maand is bereikt (2 van 2)"
  And opent het reviewscherm met wat de regelparser kon lezen
  And wordt Gemini niet aangeroepen

Scenario: Geen sleutel of een fout bij Gemini
  Given er is geen GEMINI_API_KEY, of Gemini geeft een fout
  Then werken de lijst, het handmatig toevoegen en de import zonder AI gewoon
  And telt een mislukte aanroep niet mee voor de limiet

Scenario: Keukensuggestie
  Given Gemini stelt de keuken "aziatisch" voor
  Then toont de review "AI stelt de keuken "aziatisch" voor" met een knop "Als tag toevoegen"
  And wordt de tag pas toegevoegd als ik op die knop tik
```

**Dekking door tests (fase 5)**

| Scenario | Gedekt door |
| --- | --- |
| Screenshot lezen met AI | `server/ai.test.js` (verzoek en antwoord), `src/recipes/importText.test.ts` (`reviewFromAi`); in de browser getest met een gesimuleerde AI |
| Limiet bereikt | `server/ai.test.js` (geen aanroep bij limiet 2); in de browser getest |
| Geen sleutel of een fout | `server/ai.test.js` (503 zonder sleutel, mislukte aanroep telt niet, quota op), `server/security.test.js` |
| Keukensuggestie | in de browser getest |

## 10. Fase 6 – Bulkimport

**Afwijking van het plan.** Het plan voorzag een stappenplan (`recepten/import/TAAK.md`) en een eenmalige Claude Code-sessie. Het is een scherm in de app geworden (`/recepten/bulk`): je kiest het exportbestand op je iPhone, en de app gebruikt dezelfde import als voor één link. Zo is er geen aparte sessie nodig, en kun je het later opnieuw doen met een nieuwere export.

### Je gegevens aanvragen (door de eigenaar)

- **Instagram:** Profiel → menu → Accountcentrum → Je gegevens en activiteit → Je gegevens downloaden → "Een deel van je gegevens" → alleen "Opgeslagen" → formaat JSON, periode "Altijd". Pak het ZIP-bestand uit en kies `your_instagram_activity/saved/saved_posts.json`.
- **TikTok:** Profiel → menu → Instellingen en privacy → Account → Je gegevens downloaden → formaat JSON. Pak het ZIP-bestand uit en kies `user_data_tiktok.json`. Een TXT-export ("Favorite Videos.txt") werkt ook.
- De menunamen kunnen licht verschillen. De uitleg staat ook in de app, onder "Hoe vraag ik mijn gegevens aan?".

### Hoe het werkt

1. Op het importscherm tik je op "Importeer je opgeslagen video's". Je kiest een of meer exportbestanden of plakt links.
2. De browser leest het bestand zelf (`src/recipes/bulk.ts`). Alleen de gevonden links gaan naar de server; de rest van het bestand blijft op je toestel.
3. Je ziet hoeveel links nieuw zijn, per bron, en hoeveel er al in je recepten of de wachtrij staan.
4. "Importeren" verwerkt de links in reeksen van 10 (`POST /api/recepten/import/bulk`), met dezelfde regels als één geplakte link (§6). Elke reeks wordt één commit in `concepten.json` (`POST /api/recepten/concepten/bulk`).
5. Daarna staan de recepten in "Te beoordelen". Recepten mét ingrediënten staan bovenaan; onderaan staan die met alleen de link.
6. Van een concept met alleen de link tik je op "Tekst of screenshot toevoegen". Het importscherm opent met de link al ingevuld. Je plakt de caption of kiest screenshots (met AI) en controleert het resultaat. Na "Goedkeuren" verdwijnt het concept uit de wachtrij.

**TikTok-links in een export** hebben de vorm `tiktokv.com/share/video/<nummer>`. TikTok's oEmbed kent die vorm niet; de server zet ze om naar `tiktok.com/@/video/<nummer>` en, als oEmbed de maker meegeeft, naar `tiktok.com/@<maker>/video/<nummer>`. Getest op 15 december 2026: oEmbed gaf voor het voorbeeld uit TikTok's eigen documentatie geen caption terug. Krijgen je video's ook geen caption, dan komen ze in de wachtrij met alleen de link.

### Business rules

- **BR-REC-36 – Wat de bulkimport leest.**
  - TikTok-JSON: alleen de lijsten met favoriete video's (`FavoriteVideoList`). De kijkgeschiedenis en de likes in hetzelfde bestand worden genegeerd.
  - Instagram-JSON: elke link naar een post of reel (`/p/`, `/reel/`, `/tv/`), met de maker (`title`) en de datum (`timestamp`) uit hetzelfde item.
  - Tekst en TXT-bestanden: elke link. Profiel-, geluid- en hashtaglinks van TikTok en Instagram tellen niet mee.
  - Hoogstens 500 nieuwe links per keer. De rest volgt bij een volgende keer met hetzelfde bestand.
  - Een ZIP-bestand leest de app niet: ze vraagt het eerst uit te pakken.
- **BR-REC-37 – Uitkomst per link.**
  - Een pagina met receptgegevens, of een caption met minstens één ingrediënt: een concept met het recept (herkomst `bron`).
  - Geen caption (Instagram, TikTok zonder caption) of geen receptgegevens: een concept met alleen de link.
  - Een caption zonder ingrediënten (het recept wordt wellicht alleen verteld): overgeslagen en vermeld als "geen recept in tekst", met de link. Wie dat aanvinkt, krijgt ook die links in de wachtrij.
  - Een link die faalt: vermeld met de reden, en opnieuw te proberen. Een fout bij één link breekt de rest niet.
  - Zonder titel uit de bron krijgt een concept een voorlopige naam, zoals "Instagram-post van @maker (bewaard op 3 maart 2024)", met het label "geschat · laag".
- **BR-REC-38 – Geen dubbels.** Dezelfde video of post wordt herkend in elke vorm van de link: TikTok op het videonummer, Instagram op de postcode (`sourceKey`, in de app en op de server). Wat al in je recepten of de wachtrij staat, wordt overgeslagen. Dezelfde export opnieuw importeren voegt dus niets toe.
- **BR-REC-39 – Tempo, pauze en hervatten.**
  - Reeksen van 10 links, elk minstens 4,5 s, zodat de server per minuut ruim onder zijn schrijflimiet blijft. TikTok krijgt één vraag tegelijk.
  - Het scherm blijft aan (Wake Lock) zolang de import loopt.
  - "Stoppen" stopt na de lopende reeks. Mislukt een reeks twee keer na elkaar, dan pauzeert de import.
  - Wat al verwerkt is, staat in de wachtrij. "Verder" gaat door met de rest en met de mislukte links.
- **BR-REC-40 – Aanvullen.** Een concept met alleen de link vul je aan via het gewone importscherm. Het recept houdt het id, de bron en de maker van het concept. "Goedkeuren" haalt het concept uit de wachtrij; "Later beoordelen" werkt hetzelfde concept bij. Niets komt in `recepten.json` voor je het goedkeurt.

### Acceptatiecriteria – fase 6

```
Scenario: TikTok-export
  Given een user_data_tiktok.json met 3 favoriete video's en een kijkgeschiedenis
  When ik het bestand kies en op "Links zoeken" tik
  Then toont de app 3 nieuwe TikTok-video's
  And telt de kijkgeschiedenis niet mee

Scenario: Concepten na de import
  Given ik importeer de links
  Then toont "Te beoordelen" één concept per gevonden recept, met de bronlink
  And staat er niets in recepten.json voor ik het goedkeur

Scenario: Video zonder tekstrecept
  Given een TikTok-video waarvan de caption geen ingrediënten bevat
  Then wordt die vermeld als "Overgeslagen: geen recept in tekst", met de link

Scenario: Instagram-post
  Given een opgeslagen Instagram-post
  Then komt die in de wachtrij met alleen de link en de naam "Instagram-post van @maker (bewaard op …)"
  When ik op "Tekst of screenshot toevoegen" tik, de caption plak en goedkeur
  Then staat het recept in mijn recepten met de Instagram-link als bron
  And verdwijnt het concept uit de wachtrij

Scenario: Opnieuw importeren
  Given ik importeer dezelfde export een tweede keer
  Then zijn er 0 nieuwe links en wordt er niets toegevoegd

Scenario: Een link faalt
  Given TikTok antwoordt niet voor één video
  Then wordt die vermeld bij "Mislukt" met de reden
  And worden de andere links gewoon verwerkt
  And kan ik met "Mislukte opnieuw proberen" alleen die link opnieuw doen
```

**Dekking door tests (fase 6)**

| Scenario | Gedekt door |
| --- | --- |
| TikTok-export | `src/recipes/bulk.test.ts` (alleen favorieten); in de browser getest |
| Concepten na de import | `server/recipes.test.js` (bulk: één commit, niets in recepten.json); in de browser getest |
| Video zonder tekstrecept | `src/recipes/bulk.test.ts`; in de browser getest |
| Instagram-post | `src/recipes/bulk.test.ts` (voorlopige naam, maker, datum); in de browser getest (aanvullen en goedkeuren) |
| Opnieuw importeren | `src/recipes/bulk.test.ts` (`planBulk`), `server/recipes.test.js` (`sourceKey`, bulk slaat bestaande over) |
| Een link faalt | `src/recipes/bulk.test.ts`; in de browser getest; `server/security.test.js` (een geweigerde link faalt alleen zichzelf) |
| TikTok-links uit een export | `server/recipe-import.test.js` (`tiktokv.com/share` → oEmbed) |

## 11. Release – NEVO eerst, winkels en vertaling

Op vraag van de eigenaar, na fase 6: Engelse ingrediënten naar het Nederlands, Open Food Facts met producten van Delhaize en Albert Heijn, en voor groenten en fruit eerst NEVO. Geen nieuwe diensten, €0.

### Hoe het werkt

- **NEVO werd niet gebruikt.** De app zocht de NEVO-tabel alleen in `recepten/import/`, maar het bestand stond in `recepten/`. Nu leest de server beide mappen (het nieuwste `nevo*.csv`-bestand op naam).
- **NEVO eerst voor verse producten.** Voor groenten, fruit, aardappelen, peulvruchten, kruiden en noten (de NEVO-groepen) geeft de rangschikking voorrang aan de rauwe versie ("appel" → appel, niet appelstroop; "look" → knoflook). Is de beste NEVO-match zeker en uit zo'n groep, dan wordt Open Food Facts niet doorzocht; de knop "Toch zoeken in Open Food Facts" doet het toch.
- **Open Food Facts, eerst je winkels.** De server zoekt in drie rondes: producten van de merken Delhaize en AH/Albert Heijn, dan producten die in België of Nederland verkocht worden, en pas bij weinig resultaten zonder filter. Producten van je winkels staan bovenaan, met het label "Delhaize" of "AH". Open Food Facts wordt door vrijwilligers aangevuld: niet elk product staat erin. Delhaize en Albert Heijn hebben geen open API, en hun websites worden niet uitgelezen.
- **Vertaling zonder AI.** Een vaste woordenlijst (`src/recipes/translate.ts`, een paar honderd ingrediënten en bijvoeglijke naamwoorden) vertaalt Engelse ingrediëntnamen bij de import. Dubbelzinnige woorden blijven staan (in België is "paprika" ook de groente).
- **Vertaling met AI.** Gemini geeft per Engelstalige regel de Nederlandse naam (`namenNl`), zonder hoeveelheid of eenheid. Merknamen blijven staan ("Philadelphia roomkaas", "Sriracha"). De regel zelf blijft in de brontaal, en de app rekent de eenheden zelf om (§9).

### Business rules

- **BR-REC-41 – NEVO-bestand:** de server zoekt de NEVO-tabel in `recepten/import/` en in `recepten/`, en neemt het laatste bestand op naam.
- **BR-REC-42a – Vlaamse woorden:** bij het zoeken en automatisch koppelen gelden ajuin(en) als ui, patat(ten) als aardappel, hesp als ham, confituur als jam en kippenwit als kipfilet (ook "rode ajuin" → rode ui); look, selder, witloof, boontjes, princessenbonen en pompelmoes kende de app al. Een bestaande koppeling onder de Vlaamse naam blijft werken. Het zoekveld van "Koppelen" en het ingrediëntveld van "Wat kan ik maken?" verbeteren niet automatisch (de iPhone maakt anders van "ui" "uit").
- **BR-REC-42 – NEVO eerst voor verse producten:** in de groepen groente, fruit, aardappelen en knolgewassen, peulvruchten, kruiden en specerijen, en noten en zaden wint de rauwe of gemiddelde versie van een bereide versie (blik, glas, siroop, gekookt …). Een zekere NEVO-match uit die groepen slaat Open Food Facts over, tot je er zelf om vraagt.
- **BR-REC-43 – Volgorde in Open Food Facts:** eerst Delhaize en AH/Albert Heijn, dan producten uit België en Nederland, dan de rest (alleen bij minder dan 6 resultaten). Hoogstens 8 resultaten, zonder dubbels. Mislukt een ronde, dan tellen de andere.
- **BR-REC-44 – Winkellabel:** een product van het merk Delhaize of AH/Albert Heijn (of verkocht bij die winkel volgens Open Food Facts) krijgt het label "Delhaize" of "AH". De app zegt dat Open Food Facts door vrijwilligers wordt aangevuld.
- **BR-REC-45 – Vertaalde naam:** bij een import wordt een Engelse ingrediëntnaam vertaald als het woord in de lijst staat, of als de AI een Nederlandse naam gaf. De naam krijgt het label "vertaald", met de originele naam ernaast; de originele regel blijft bewaard. Wat je zelf typt, wordt niet vertaald.
- **BR-REC-46 – Merknamen:** merk- en productnamen worden niet vertaald. Wat de woordenlijst niet volledig kent, blijft staan.
- **BR-REC-47 – Bestaande recepten:** bestaande recepten veranderen niet vanzelf. In het bewerkscherm staat "Ingrediënten vertalen" zodra er Engelse namen zijn; pas bij "Bewaren" wordt het opgeslagen.

### Acceptatiecriteria – release

```
Scenario: NEVO in de map recepten
  Given NEVO2025_v9.0.csv staat in recepten/ (niet in recepten/import/)
  When ik "paprika" koppel
  Then is de eerste suggestie "Paprika rauw gem" uit NEVO

Scenario: Groenten eerst in NEVO
  Given ik zoek "appel"
  Then staat een rauwe appel boven appelstroop en appelmoes
  And zegt Open Food Facts "Niet gezocht: voor groenten, fruit en dergelijke volstaat NEVO."
  When ik op "Toch zoeken in Open Food Facts" tik
  Then zie ik ook resultaten van Open Food Facts

Scenario: Delhaize en AH eerst
  Given ik zoek een merkproduct, bv. "hummus"
  Then staan producten van Delhaize en AH bovenaan, met het label "Delhaize" of "AH"

Scenario: Engelse caption
  Given ik importeer een caption met "2 cups chopped onions" en "1 red bell pepper"
  Then heten de ingrediënten "ui" en "rode paprika", met het label "vertaald"
  And staat de originele naam ernaast

Scenario: Merknaam met AI
  Given de AI leest "200 g Philadelphia cream cheese"
  Then heet het ingrediënt "Philadelphia roomkaas"

Scenario: Bestaand recept
  Given een bewaard recept met "olive oil"
  Then verandert er niets tot ik in het bewerkscherm op "Ingrediënten vertalen" tik en bewaar
```

**Dekking door tests (release)**

| Scenario | Gedekt door |
| --- | --- |
| NEVO in de map recepten | `server/recipes.test.js` (import files: beide mappen); live nagekeken met de echte NEVO-tabel |
| Groenten eerst in NEVO | `server/nutrition.test.js` (rangschikking, overslaan van Open Food Facts, `off=1`); in de browser getest |
| Delhaize en AH eerst | `server/nutrition.test.js` (volgorde van de rondes, `shopOf`, `offTerm`); in de browser getest |
| Engelse caption | `src/recipes/translate.test.ts`, `src/recipes/importText.test.ts` |
| Merknaam met AI | `server/ai.test.js` (`namenNl`), `src/recipes/importText.test.ts` |
| Bestaand recept | in de browser getest |

## 12. Release – Nog te proberen en rustiger tags

Op vraag van de eigenaar: recepten bewaren die je nog niet gegeten hebt, er duidelijk op filteren, en de tags rustiger tonen. Keuzes van de eigenaar: bestaande recepten tellen als gegeten; bij elk nieuw recept en elke import kies je zelf; een score geef je pas als je het gegeten hebt; de app houdt bij wanneer en hoe vaak je een recept maakte; de tagfilters staan in een paneel.

### Datamodel

Elk recept krijgt twee velden (geen omzetting van `recepten.json` nodig):

- `gegeten`: `true` (al gegeten) of `false` (nog te proberen). Een ouder recept zonder dit veld telt als gegeten.
- `gemaakt`: `{ laatst: "JJJJ-MM-DD" | null, aantal: getal }`. Een ouder recept zonder dit veld is nooit geteld (`laatst: null`, `aantal: 0`).

Nieuwe route: `POST /api/recepten/gemaakt` met `{ id, score? }` (sessie, origin en CSRF zoals elke schrijfactie). De server gebruikt de Belgische datum van vandaag.

### Business rules

- **BR-REC-48 – Status.** Een recept is "Gegeten" of "Nog te proberen". Bestaande recepten (zonder status) zijn gegeten.
- **BR-REC-49 – Zelf kiezen, score pas na eten.** Bij een nieuw recept en bij elke import (ook vanuit "Te beoordelen") kies je "Ja, al gegeten" of "Nog te proberen"; zonder keuze wordt het niet bewaard ("Kies of je dit recept al gegeten hebt."). "Later beoordelen" vraagt de keuze nog niet. De score, de datum en het aantal keer gemaakt staan er alleen bij "gegeten"; zet je een recept terug op "Nog te proberen", dan worden ze weggehaald (het formulier zegt dat). De server weigert een score of een keer gemaakt bij een recept dat nog te proberen is.
- **BR-REC-50 – Laatst gemaakt.** Per recept: de datum waarop je het laatst maakte en hoe vaak. Je kunt beide in het bewerkscherm aanpassen; een datum in de toekomst wordt geweigerd. Een datum zonder aantal telt als 1 keer.
- **BR-REC-51 – Vandaag gemaakt.** In het detailscherm ("Vandaag gemaakt") en na de laatste stap van de kookmodus ("Klaar ✓" → "Ja, vandaag gemaakt") bewaar je dat je het recept vandaag maakte, met een optionele score. Dat telt hoogstens één keer per dag, en een recept dat nog te proberen was, wordt gegeten.
- **BR-REC-52 – Filteren op status.** Bovenaan de lijst: Alles | Gegeten | Nog te proberen, met het aantal recepten per keuze (volgens de zoekterm en de andere filters). Sorteren kan ook op "Lang niet meer gemaakt" (oudste datum eerst, dan gegeten zonder datum, nog te proberen laatst) en op "Laatst toegevoegd".
- **BR-REC-53 – Filterpaneel.** De tagfilters staan niet meer als rijen op de pagina, maar in een paneel achter de knop "Filters" (op de gsm van onderen, op een groter scherm aan de zijkant). Per categorie de tags met het aantal recepten, en een knop "Toon N recepten". Gekozen tags staan als één rij onder de knoppen, elk met ×, plus "Wis alles". De regel van BR-REC-29 blijft.
- **BR-REC-54 – Rustige weergave.** Tags staan overal met een hoofdletter, in één stijl. Een kaart toont hoogstens twee tags (keuken en eiwitbron eerst) en de status ("Nog te proberen" of "Laatst gemaakt 3 dec."); de bron staat alleen in het detailscherm. In het detailscherm staat de score naast de titel. Alleen in het bewerkscherm zie je welke tags automatisch zijn ("auto"). Daar staan al je tags in één blok met ×, een veld "Tag toevoegen" met suggesties uit je andere recepten, en weggehaalde automatische tags onder "Weggehaald (n)" met "terugzetten".
- **BR-REC-55 – Iets nieuws.** In "Wat kan ik maken?" toont de knop "Iets nieuws" alleen recepten die je nog niet gegeten hebt; zulke recepten hebben daar ook het label "Nog te proberen".

### Acceptatiecriteria – release

```
Scenario: Bestaande recepten
  Given recepten van voor deze release
  Then staan ze bij "Gegeten" met hun score

Scenario: Nieuw recept zonder keuze
  Given ik typ een nieuw recept of keur een import goed
  When ik bewaar zonder "Al gegeten?" te kiezen
  Then zegt de app "Kies of je dit recept al gegeten hebt." en wordt er niets bewaard

Scenario: Nog te proberen
  Given ik kies "Nog te proberen"
  Then zie ik geen scoreveld
  And staat het recept in de lijst met het label "Nog te proberen"
  And vind ik het met de filter "Nog te proberen"

Scenario: Vandaag gemaakt
  Given een recept dat nog te proberen is
  When ik in het detailscherm op "Vandaag gemaakt" tik, 8,5 invul en bewaar
  Then staat het op "Gegeten" met score 8,5, "Laatst gemaakt vandaag" en "1 keer gemaakt"
  When ik dat dezelfde dag nog eens doe
  Then blijft het 1 keer

Scenario: Kookmodus
  Given ik ben bij de laatste stap van de kookmodus
  When ik op "Klaar ✓" tik
  Then vraagt de app "Heb je het gegeten?" met een optionele score

Scenario: Filterpaneel
  Given recepten met verschillende tags
  Then staan boven de lijst alleen zoeken, sorteren, de status, Favorieten en "Filters"
  When ik in het paneel "Mexicaans" en "Snel" kies
  Then toont de knop "Toon 1 recept" en staan beide als chips met × onder de knoppen

Scenario: Iets nieuws
  Given ik kies ingrediënten in "Wat kan ik maken?" en tik op "Iets nieuws"
  Then zie ik alleen recepten die ik nog niet gegeten heb
```

**Dekking door tests (release)**

| Scenario | Gedekt door |
| --- | --- |
| Bestaande recepten | `server/recipes.test.js` (BR-REC-48) |
| Nieuw recept zonder keuze | `server/recipes.test.js` (BR-REC-49); in de browser getest |
| Nog te proberen | `server/recipes.test.js` (geen score bij nog te proberen), `src/recipes/recipes.test.ts` (filter, aantallen, label); in de browser getest |
| Vandaag gemaakt | `server/recipes.test.js` (BR-REC-51, één keer per dag), `src/recipes/recipes.test.ts` (`madeOn`, `applyLocally`); in de browser getest |
| Kookmodus | in de browser getest |
| Filterpaneel | `src/recipes/recipes.test.ts` (filters); in de browser getest op iPhone en desktop, en in een licht thema |
| Iets nieuws | niet apart getest (een filter op `gegeten` vóór de bestaande matching uit `src/recipes/pantry.ts`) |

## 13. Release – Eigen voedingswaarden per ingrediënt

Op vraag van de eigenaar: een ingrediënt koppelen door de voedingswaarden zelf in te geven, bv. van een verpakking, als NEVO of Open Food Facts het product niet (goed) kent. Keuzes van de eigenaar: kcal is verplicht en de rest is optioneel; "per portie" is een portie van het product (1 wrap, 30 g); de waarden gelden voor elk recept met dat ingrediënt; ze vervangen een bestaande koppeling.

### Datamodel

Een koppeling in `recepten/ingredienten.json` met `bron.type: "handmatig"` krijgt het veld `invoer`, met wat je typte: `{ basis: "100g" | "portie", portieGram, portieNaam, waarden: { kcal, eiwit, koolhydraten, vet } }` (een lege waarde is `null`). De server rekent `per100g` daaruit zelf om. Er is geen nieuwe route (`POST /api/recepten/ingredienten/set`) en geen omzetting van bestaande data.

### Business rules

- **BR-REC-56 – Zelf ingeven.** In het koppelvenster tik je op "Niet gevonden? Zelf waarden ingeven". Je kiest "Per 100 g" of "Per portie". Per portie geef je het gewicht van die portie in gram (verplicht, het staat op de verpakking) en optioneel een naam ("1 wrap"). Zo blijven de dekking en de macro's per 100 g kloppen.
- **BR-REC-57 – Welke waarden.** kcal is verplicht. Eiwit, koolhydraten en vet zijn optioneel. Leeg is niet hetzelfde als 0: wie 0 bedoelt, typt 0. Omgerekend naar 100 g mag kcal hoogstens 950 zijn en elke andere waarde hoogstens 100 g. Eiwit, koolhydraten en vet samen mogen niet boven 100 g komen. Een decimale komma mag. Bij een fout bewaart de app niets en zegt ze wat er mis is.
- **BR-REC-58 – Opslag en omrekening.** De koppeling heeft bron "eigen waarden". Wat je typte, blijft bewaard, zodat het formulier bij "Wijzig" weer zo ingevuld staat. Per 100 g = waarde ÷ portiegewicht × 100. De server rekent dat zelf, de app toont hetzelfde.
- **BR-REC-59 – Overal geldig.** Net zoals een NEVO-koppeling gelden eigen waarden voor elk recept met dat ingrediënt. Ze vervangen een NEVO- of OFF-koppeling onder dezelfde naam. Opnieuw een NEVO- of OFF-product kiezen vervangt de eigen waarden.
- **BR-REC-60 – Portie = stuk.** Telt het recept het ingrediënt in stuks ("2 wraps") en geef je per portie in, dan staat "1 stuk = 1 portie" aangevinkt (als er nog geen eigen stukgewicht is). Het portiegewicht wordt dan het gewicht per stuk. Vink je het uit, dan geef je het gewicht per stuk apart in.
- **BR-REC-61 – Onvolledige macro.** Mist een gekoppeld ingrediënt eiwit, koolhydraten of vet, dan staat bij die macro "(onvolledig)", met een regel als "Eiwit onvolledig · zonder pesto." De betrouwbaarheid is dan "laag". Heeft geen enkel gekoppeld ingrediënt een waarde voor een macro, dan is die macro "onbekend", nooit 0. Op een onvolledige macro zet de app geen macro-tag (eiwitrijk, koolhydraatarm, licht, vetarm). Eigen macro's per portie van het hele recept (BR-REC-22) zijn volledig.
- **BR-REC-61a – Waar komen de kcal vandaan?** Het paneel Voedingswaarden toont per gekoppeld ingrediënt "≈ … kcal per portie" (zonder porties: "in totaal") en markeert de grootste bijdrage. Het detail toont, onder de macro's, een inklapbare lijst met de vijf grootste bijdragen per portie en de rest, uit het bewaarde gewicht × de kcal van de koppeling (niet bij eigen waarden per portie). Een vers kruid (dille, peterselie, basilicum …) gekoppeld aan iets met meer dan 100 kcal per 100 g, zonder "gedroogd" in de naam, krijgt "Controleer: lijkt gedroogd"; de lijst staat dan open.
- **BR-REC-63 – Voedingswaarden als AI-schatting (standaard).** Na het bewaren van een recept met ingrediënten en zonder eigen waarden vraagt de app één getelde AI-aanroep (`POST /api/recepten/ai/macros { receptId }`): kcal, eiwit, koolhydraten en vet voor het hele recept, een betrouwbaarheid en een korte toelichting. De server bewaart het in `macros.schatting` (`basis` = ingrediëntenhash, `totaal`, `porties` als het recept er geen had, `gemaakt`, `betrouwbaarheid`, `toelichting`) en per portie = totaal ÷ porties als "geschat". Controle in code: waarden buiten de grenzen worden null (nooit 0); wijken 4·eiwit + 4·kh + 9·vet meer dan 30 % af van de kcal, dan is de betrouwbaarheid "laag". De schatting wordt niet bewaard als de ingrediënten intussen veranderden of als er eigen waarden zijn. Andere porties: de app deelt het bewaarde totaal opnieuw, zonder aanroep; andere ingrediënten: na het bewaren een nieuwe schatting. Zonder porties in het recept worden de geschatte porties bewaard als "geschat". Eigen waarden per portie gaan altijd voor. Ingrediënten koppelen (BR-REC-19, §13) is optioneel ("Nauwkeuriger berekenen" in de editor); bewaren met dat paneel open vervangt de schatting door de berekening, en een recept met zo'n berekening wordt niet vanzelf geschat. Instellingen heeft "Schat voedingswaarden voor alle recepten": recepten zonder schatting en zonder eigen waarden, één aanroep per recept, stopt bij de maandlimiet. Het detail toont "≈ AI-schatting", de betrouwbaarheid, de toelichting, of de ingrediënten intussen veranderden, en "Opnieuw schatten".
- **BR-REC-62 – Weergave.** Per ingrediënt staat bv. "Eigen waarden · 180 kcal per 1 wrap (60 g) · 120 g" of "Eigen waarden · 450 kcal/100 g · 50 g". In de bronvermelding van het recept staat "eigen waarden". Een ingrediënt met eigen waarden heeft geen NEVO-voedingsgroep: vegetarisch/vegan en de eiwitbron komen van de woordregels.

### Acceptatiecriteria

```
Scenario: Eigen waarden per portie
  Given ik geef bij "wrap" per portie in: 60 g, "1 wrap", 180 kcal en 5 g eiwit
  When een recept "2 wraps" bevat
  Then telt het 120 g en 360 kcal
  And zijn koolhydraten en vet "onbekend", niet 0

Scenario: Eigen waarden per 100 g
  Given ik geef bij "pesto" 450 kcal per 100 g in
  Then telt "50 g pesto" 225 kcal, met de bron "eigen waarden"
  And staat er "Eiwit onvolledig · zonder pesto" als een ander ingrediënt wel eiwit heeft

Scenario: Vervangt NEVO
  Given "ui" is aan NEVO gekoppeld
  When ik eigen waarden voor ui ingeef
  Then gebruikt elk recept met ui de eigen waarden
  And geldt NEVO weer als ik daarna een NEVO-product kies

Scenario: Ongeldige invoer
  When ik kcal leeg laat, 1200 kcal per 100 g ingeef of een portiegewicht van 0
  Then weigert de app met een duidelijke melding en wordt er niets bewaard

Scenario: Aanpassen
  Given een ingrediënt met eigen waarden
  When ik op "Wijzig" tik
  Then staat het formulier ingevuld zoals ik het typte
```

**Dekking door tests (release)**

| Scenario | Gedekt door |
| --- | --- |
| Eigen waarden per portie | `src/recipes/nutrition.test.ts` (2 wraps, onbekend), `server/nutrition.test.js` (omrekening); in de browser getest |
| Eigen waarden per 100 g | `src/recipes/nutrition.test.ts` (50 g pesto); in de browser getest |
| Vervangt NEVO | `src/recipes/nutrition.test.ts` (dezelfde sleutel); NEVO opnieuw kiezen gebruikt de bestaande koppelstap |
| Ongeldige invoer | `server/nutrition.test.js` (BR-REC-57); in de browser getest (lege kcal, 1200 kcal) |
| Aanpassen | in de browser getest op iPhone en desktop, en in een licht thema |
| Geen macro-tag op onvolledig | `src/recipes/tags.test.ts` (BR-REC-61) |

## 14. v2 fase 1a – Weekplanning

Op vraag van de eigenaar: recepten inplannen op een dag en een moment, met porties, en tussen weken bladeren. De boodschappenlijst (fase 1b) en de gezondere variant (fase 2) bouwen hierop verder. Keuzes van de eigenaar: fase 1 in twee PR's; "Maak boodschappenlijst" vult later aan; optionele ingrediënten komen met een label op de lijst.

### Datamodel

`recepten/weekplanning.json` → `items`, één regel per ingepland gerecht: `{ id, datum: "JJJJ-MM-DD", moment: "ontbijt" | "lunch" | "diner" | "snack", receptId, porties (0,5–20), versie: "origineel" | "gezonder", gewijzigd, tijdstip, door }`. Het plan staat op datum en niet per week, zodat verplaatsen en kopiëren eenvoudig blijven. `versie` is voorbereid voor fase 2 en `door` voor een tweede gebruiker; beide hebben nu een vaste waarde. Er is geen omzetting van bestaande data.

**Routes:**
- `GET /api/recepten/week`.
- `POST /api/recepten/week/ops` met `{ operations: [...] }`: hoogstens 50 tegelijk, samen één commit. Sessie, origin en CSRF-token zoals elke schrijfactie.
- De bewerkingen zijn `add { item, overslaanAlsBestaat? }`, `update { id, datum?, moment?, porties?, tijdstip }` en `delete { id }` (`server/planning.js`).

### Business rules

- **BR-REC-63 – Week.** Bovenaan Recepten kies je "Recepten" of "Week". Week toont de huidige week (maandag t.e.m. zondag, Belgische tijd) als een verticale lijst van dagen, met vandaag gemarkeerd. Met ‹ › blader je naar een andere week, en "Deze week" brengt je terug. Een andere week staat in de adresbalk (`/recepten/week/2026-W52`).
- **BR-REC-64 – Inplannen.** "+ Toevoegen" bij een dag opent een onderblad: zoek een recept (favorieten eerst), en kies het moment (standaard het laatst gekozen, eerst diner) en de porties (standaard die van het recept, in stappen van ½). In het receptdetail doet "Plan in" hetzelfde, voor een dag van deze of volgende week. Hetzelfde recept mag meerdere keren op een dag staan.
- **BR-REC-65 – Wijzigen.** "Wijzig" bij een gerecht verplaatst het naar een andere dag of een ander moment, past de porties aan of verwijdert het. Komen twee wijzigingen aan hetzelfde gerecht van verschillende toestellen, dan wint de laatste volgens het tijdstip op het toestel. Een verwijderd gerecht blijft verwijderd. Ongeldige invoer wordt altijd geweigerd.
- **BR-REC-66 – Bewaren zonder wachten.** Een wijziging staat meteen op het scherm en blijft op het toestel tot de server ze heeft. Wijzigingen kort na elkaar gaan samen in één commit. Antwoordt de server niet (Render slaapt, geen netwerk), dan staat er "n wijzigingen nog niet bewaard" met "Opnieuw proberen". De app probeert het ook zelf opnieuw: elke 30 s, bij een herverbinding en bij terugkeer naar de app. De laatst geladen planning wordt meteen getoond, met "Bewaard op dit toestel", tot de server antwoordt.
- **BR-REC-67 – Kopiëren.** "Kopieer naar volgende week" zet elk gerecht van deze week 7 dagen later. Wat daar al staat (zelfde recept, dag en moment), wordt niet verdubbeld. De app zegt hoeveel gerechten ze kopieerde.
- **BR-REC-68 – Opruimen.** Gerechten ouder dan 26 weken worden bij het bewaren verwijderd, zodat het bestand klein blijft. Een gerecht van een verwijderd recept toont "Verwijderd recept" en kan verwijderd worden.

### Acceptatiecriteria

```
Scenario: Huidige week
  When ik Week open
  Then zie ik maandag t.e.m. zondag van deze week onder elkaar, met vandaag gemarkeerd
  And brengt ‹ › me naar een andere week en "Deze week" terug

Scenario: Inplannen vanuit de week
  When ik bij woensdag Lasagne toevoeg als diner voor 2 porties
  Then staat het op woensdag, ook na herladen en op een ander toestel

Scenario: Plan in vanuit het recept
  When ik in het receptdetail op "Plan in" tik en vrijdag kies
  Then staat het recept vrijdag in de week, met de porties van het detailscherm

Scenario: Verplaatsen en verwijderen
  When ik Lasagne naar zaterdag als lunch verplaats en een ander gerecht verwijder
  Then blijven beide wijzigingen bewaard

Scenario: Zonder netwerk
  Given de server is niet bereikbaar
  When ik een gerecht verwijder
  Then is het meteen weg en staat er "1 wijziging nog niet bewaard"
  And wordt het bewaard zodra de server weer antwoordt

Scenario: Week kopiëren
  When ik "Kopieer naar volgende week" tik, en nog eens
  Then staat elk gerecht één keer 7 dagen later

Scenario: Twee toestellen
  When twee toestellen tegelijk een gerecht toevoegen
  Then staan beide gerechten in de planning

Scenario: Toegang
  Then weigert POST /api/recepten/week/ops zonder sessie, met een andere origin of zonder CSRF-token
```

**Dekking door tests (fase 1a)**

| Scenario | Gedekt door |
| --- | --- |
| Huidige week | `src/recipes/planning.test.ts` (weken, ISO-weeknummers, ook rond nieuwjaar), `navigation.test.ts`; in de browser getest |
| Inplannen vanuit de week | `server/planning.test.js` (add, twee keer dezelfde bewerking); in de browser getest |
| Plan in vanuit het recept | in de browser getest |
| Verplaatsen en verwijderen | `server/planning.test.js` (update, laatste wint, klok van de gsm achter, verwijderen wint); in de browser getest |
| Zonder netwerk | in de browser getest (verzoek afgebroken, daarna "Opnieuw proberen") |
| Week kopiëren | `server/planning.test.js`, `src/recipes/planning.test.ts`; in de browser getest (twee keer kopiëren) |
| Twee toestellen | `server/planning.test.js` (bewerkingen op de nieuwste versie) |
| Toegang | `server/security.test.js` |

## 15. v2 fase 1b – Boodschappenlijst

Op vraag van de eigenaar: van de weekplanning een boodschappenlijst maken die ook in de winkel werkt, zonder netwerk en terwijl de gratis Render-server nog opstart. Keuzes van de eigenaar: "Maak boodschappenlijst" vult de lijst aan (niets dubbel); optionele ingrediënten komen met een label op de lijst; de app mag de lijst die op het toestel staat tonen voor de aanmelding bevestigd is.

### Datamodel

- `recepten/boodschappen.json` → `items`, één lijn per ingrediënt: `{ id, key, naam, categorie, categorieHerkomst: "geschat" | "handmatig", afgevinkt, gewijzigd, tijdstip, door, bijdragen: [...] }`. `key` is de genormaliseerde naam (`canonical()`, ajuin = ui); een zelf getypte lijn heeft `key: null` en wordt nooit samengevoegd. Een lijn bewaart haar **bijdragen**: `{ sleutel, soort: "planning" | "recept" | "maken" | "los", receptId, titel, datum, moment, hoeveelheid, eenheid, tekst, optioneel, omgerekend }`. De `sleutel` (soort + recept + dag + moment + ingrediënt) zorgt dat hetzelfde recept op dezelfde dag nooit twee keer meetelt.
- `recepten/instellingen.json` → `instellingen`, kleine items: `{ id: "basisvoorraad", waarde: [...] }` en `{ id: "categorie:feta", waarde: "zuivel-eieren" }`.
- Winkelcategorieën (vaste volgorde): groenten & fruit, vlees & vis, zuivel & eieren, brood, droge voeding, conserven, diepvries, kruiden & sauzen, overige.
- Er is geen omzetting van bestaande data. De basisvoorraad van "Wat kan ik maken?" stond alleen in de browser; de eerste keer dat de server nog geen basisvoorraad heeft, neemt de app die van dit toestel over (anders de standaardlijst).

**Routes** (sessie, origin en CSRF-token zoals elke schrijfactie; `server/shopping.js`):
- `GET /api/recepten/boodschappen` en `POST /api/recepten/boodschappen/ops` met `{ operations: [...] }` (hoogstens 50, één commit): `add { item }`, `check { id, afgevinkt, tijdstip }`, `update { id, naam?, categorie?, tijdstip }`, `delete { id }`, `deleteMany { ids }`. Hoogstens 300 lijnen en 40 bijdragen per lijn.
- `GET /api/recepten/instellingen` en `POST /api/recepten/instellingen/ops`: `setPantry { lijst }` (hoogstens 200), `setCategory { key, categorie | null }`.

### Business rules

- **BR-REC-69 – Maak boodschappenlijst.** In Week opent "Maak boodschappenlijst" een onderblad met de dagen van die week; de dagen met gerechten staan aangevinkt. Elk ingrediënt telt mee volgens de geplande porties (hoeveelheid × geplande porties ÷ porties van het recept). Een geschaalde hoeveelheid krijgt het label "omgerekend". Bij een bereik ("2–3") telt de bovengrens. In het receptdetail zet "Op boodschappenlijst" de ingrediënten voor de gekozen porties op de lijst, en in "Wat kan ik maken?" zet "Ontbrekende op lijst" alleen de ontbrekende, niet-optionele ingrediënten erop.
- **BR-REC-70 – Aanvullen zonder dubbels.** De lijst wordt aangevuld, nooit vervangen. Een bijdrage die er al is (zelfde recept, dag, moment en ingrediënt), komt er niet nog eens bij, ook niet als die lijn al afgevinkt is. Een nieuw ingrediënt komt bij de niet-afgevinkte lijn met dezelfde naam; staat die lijn al in je kar, dan komt er een nieuwe lijn naast. Het onderblad zegt vooraf hoeveel ingrediënten en nieuwe lijnen erbij komen.
- **BR-REC-71 – Optellen.** Per lijn: gewichten samen in g (kg vanaf 1000 g); volumes samen in ml (l vanaf 1000 ml), met el = 15 ml, tl = 5 ml en kl = 2,5 ml (dan "omgerekend"; alleen eetlepels blijven eetlepels); stuks, blikken, bossen… alleen per eenheid. Verschillende soorten blijven naast elkaar ("2 stuks + 100 g") en worden nooit in elkaar omgerekend. Een ingrediënt zonder hoeveelheid toont "zonder hoeveelheid". Families (kipfilet en kippendij) worden niet samengevoegd. Elke lijn toont waarvoor ze nodig is ("Soep (ma) · Curry (wo)") en "optioneel" als alle bijdragen optioneel zijn.
- **BR-REC-72 – Winkelcategorie.** Eerst je eigen keuze voor dat ingrediënt, dan de NEVO-groep van de koppeling, dan een vaste woordenlijst, anders "overige". Een automatische categorie heet "geschat". Kies je bij een lijn een andere categorie, dan wordt die onthouden en geldt ze voortaan voor dat ingrediënt.
- **BR-REC-73 – In de winkel.** Afvinken met één tik; een afgevinkte lijn zakt naar "In je kar". Wijzigingen staan meteen op het scherm, wachten op het toestel en gaan na 2 s samen in één commit (zoals BR-REC-66). De app is een web-app voor je beginscherm met een eigen service worker (`public/sw.js`): de app opent zonder netwerk, en wacht hoogstens 3 s op een slapende server. Gegevens (`/api/`) gaan nooit via die cache. Was je op dit toestel eerder aangemeld, dan toont `/recepten/boodschappen` de lijst van het toestel meteen, ook zonder bevestigde aanmelding ("Geen verbinding met de server" of "Je bent afgemeld"); wijzigingen wachten tot de server je sessie bevestigt. Afmelden wist de lijst, de week, de instellingen en de wachtrij van het toestel.
- **BR-REC-74 – Twee toestellen.** Elke bewerking is klein en mag twee keer toekomen. Per lijn wint de laatste tik volgens het tijdstip op het toestel; verwijderen wint van afvinken. "Lijst leegmaken" en "Afgevinkte verwijderen" verwijderen alleen de lijnen die je op dat moment zag: wat een ander toestel intussen toevoegde, blijft staan.
- **BR-REC-75 – Los item, leegmaken en delen.** "Iets toevoegen" zet een lijn zoals getypt ("2 rollen wc-papier") op de lijst, met een geschatte categorie. "Afgevinkte verwijderen" en "Lijst leegmaken" (met bevestiging) kun je 5 s ongedaan maken. "Delen" opent het deelmenu van de gsm met platte tekst per categorie, zonder wat in je kar zit; zonder deelmenu wordt de tekst gekopieerd.
- **BR-REC-76 – Basisvoorraad.** De basisvoorraad staat op de server en geldt voor de boodschappenlijst en voor "Wat kan ik maken?". Wat erin staat, komt niet vanzelf op de lijst: het onderblad toont "Niet op de lijst (basisvoorraad)", en een tik voegt het toch toe.

### Acceptatiecriteria

```
Scenario: Lijst uit de week
  Given Soep (ma) met 200 g ui en Curry (wo) met 150 g ajuin
  When ik "Maak boodschappenlijst" tik
  Then staat er één lijn "ui 350 g" met "Soep (ma) · Curry (wo)"

Scenario: Verschillende eenheden
  Then worden "2 uien" en "100 g ui" één lijn "2 stuks + 100 g"
  And worden "2 el olijfolie" en "100 ml olijfolie" "130 ml", met "omgerekend"

Scenario: Porties
  Given Lasagne voor 4 porties met 500 g gehakt, ingepland voor 2
  Then staat er "gehakt 250 g", met "omgerekend"

Scenario: Basisvoorraad
  Given zout staat in de basisvoorraad
  Then komt zout niet op de lijst
  And kan ik het in het onderblad toch toevoegen

Scenario: Nog eens maken
  When ik "Maak boodschappenlijst" voor dezelfde dagen nog eens open
  Then staat er "Alles staat al op de lijst" en blijven losse items staan

Scenario: Categorie onthouden
  When ik feta naar een andere categorie verplaats
  Then staat feta de volgende keer meteen in die categorie

Scenario: In de winkel zonder netwerk
  Given ik opende de lijst eerder op dit toestel
  When ik de app zonder netwerk open en 2 lijnen afvink
  Then zie ik de lijst meteen en staat er "2 wijzigingen nog niet bewaard"
  And zijn ze bewaard, in één commit, zodra de server weer antwoordt

Scenario: Twee toestellen
  When toestel A melk afvinkt terwijl toestel B brood toevoegt
  Then blijven beide bewaard
  And verwijdert "Lijst leegmaken" op A niet wat B intussen toevoegde

Scenario: Delen
  When ik "Delen" tik
  Then opent het deelmenu met de lijst per categorie, of wordt ze gekopieerd

Scenario: Toegang
  Then weigeren de nieuwe schrijfroutes een verzoek zonder sessie, met een andere origin of zonder CSRF-token
```

**Dekking door tests (fase 1b)**

| Scenario | Gedekt door |
| --- | --- |
| Lijst uit de week | `src/recipes/shopping.test.ts`; in de browser getest |
| Verschillende eenheden, porties | `src/recipes/shopping.test.ts` (`quantityOf`, `contributionsFor`) |
| Basisvoorraad | `src/recipes/shopping.test.ts`; in de browser getest (ook de eenmalige overname) |
| Nog eens maken | `src/recipes/shopping.test.ts`, `server/shopping.test.js`; in de browser getest |
| Categorie onthouden | `src/recipes/shopping.test.ts`, `server/shopping.test.js` (instellingen); in de browser getest |
| In de winkel zonder netwerk | in de browser getest op de gebouwde app (service worker, offline herladen, daarna één commit, afgemeld) |
| Twee toestellen | `server/shopping.test.js` (laatste tik wint, verwijderen wint, leegmaken met ids) |
| Delen, leegmaken en ongedaan maken | `src/recipes/shopping.test.ts` (`shareText`); in de browser getest (klembord) |
| Toegang | `server/security.test.js` |

## 16. v2 fase 2 – Gezondere variant

Op vraag van de eigenaar: van een recept een gezondere versie zien, met minder kcal en meer eiwit, zonder de smaak te verliezen. De AI stelt alleen ruilingen voor; de app rekent alle macro's zelf uit. Er komt geen nieuwe dienst of sleutel bij: het gebruikt de bestaande Gemini-koppeling (gratis tier) en dezelfde harde maandlimiet als de AI-import (§9).

### Datamodel

- `recepten/varianten.json` → `varianten`, één voorstel per recept, apart van `recepten.json` zodat een voorstel nooit botst met het bewerken van een recept: `{ id, receptId, gemaakt, model, basis, ruilingen: [{ id: "r1"…, origineelId | null, nieuw, uitleg, doelen, aan }], kleinerePortie: { factor, uitleg, aan } | null, weggelaten }`. `basis` is een vingerafdruk van de ingrediëntregels; `doelen` komt uit kcal, eiwit, groente, suiker en bewerkt. Er staan geen macro's in.
- `recepten/instellingen.json` krijgt twee kleine items: `{ id: "verbodenRuilingen", waarde: [{ id, van: [...], naar: [...], tekst }] }` (hoogstens 20) en `{ id: "portieDrempelKcal", waarde: 300–2000 }`. Zolang ze niet bewaard zijn, gelden de standaardregel (pasta nooit door courgette of groentepasta) en 750 kcal.
- "Opslaan als eigen recept" maakt een gewoon recept: er komt geen nieuw veld in `recepten.json`. Er is geen omzetting van bestaande data.

**Routes** (sessie, origin en CSRF-token zoals elke schrijfactie; `server/healthier.js`, `server/ai.js`):
- `POST /api/recepten/ai/gezonder { receptId, opnieuw? }` → `{ variant, gebruik, nieuw }`. Een bewaard voorstel komt terug zonder AI-aanroep; zonder voorstel of met `opnieuw` volgt één getelde aanroep.
- `POST /api/recepten/ai/stukgewichten { ingredienten: [{ id, naam, regel }] }` → `{ gewichten: [{ id, gram, toelichting }], gebruik }`. Eén getelde aanroep (BR-REC-19a); 422 `ai_no_weight` als er geen bruikbaar gewicht is.
- `GET /api/recepten/varianten` en `POST /api/recepten/varianten/ops`: `toggle { variantId, ruilingId | "portie", aan }`, `delete { receptId }`.
- `POST /api/recepten/instellingen/ops` kent ook `setForbidden { regels }` en `setThreshold { kcal }`.

### Business rules

- **BR-REC-77 – Rustig.** In de lijst, op kaarten en in het detail verschijnt niets nieuws, behalve één tekstlink "Gezonder maken" onder de macro's. Die opent een onderblad.
- **BR-REC-78 – Eén aanroep, bewaard.** "Maak voorstel" kost 1 AI-aanroep binnen de maandlimiet (gereserveerd vóór de aanroep, zoals BR-REC-33). Het voorstel wordt bewaard: opnieuw openen kost niets. "Opnieuw genereren" vraagt eerst een bevestiging met het aantal resterende aanroepen en vervangt het voorstel. Zonder sleutel, boven de limiet of bij een fout zegt het onderblad waarom; een bewaard voorstel blijft zichtbaar en de rest van de app werkt gewoon.
- **BR-REC-79 – Wat naar Gemini gaat.** Alleen receptinhoud: titel, keuken-tag, porties, ingrediëntregels met hun id, hoogstens 12 stappen, de macro's per portie als context en de verboden ruilingen. Geen naam, account of link. De AI geeft geen voedingswaarden: het antwoordschema heeft er geen veld voor.
- **BR-REC-80 – Controle in code.** Een ruiling voor een onbekend ingrediënt, een lege regel of een regel langer dan 120 tekens valt weg; hoogstens 6 ruilingen, de uitleg hoogstens 140 tekens. Een **verboden ruiling** valt weg en wordt geteld ("1 voorstel weggelaten: verboden ruiling"): de oorspronkelijke regel is een "van" (een woord dat zo heet of erop eindigt: volkorenspaghetti is spaghetti, pastasaus niet) en de nieuwe regel noemt een "naar". Een toevoeging is alleen verboden als hetzelfde voorstel ook een "van" vervangt (100 g spaghetti plus 150 g courgetti).
- **BR-REC-81 – Kleinere portie.** Alleen als de kcal per portie van het recept boven de portiedrempel liggen (standaard 750 kcal, instelbaar); dat beslist de app, niet de AI. Onbekende kcal: nooit. De factor ligt tussen 0,6 en 0,9 en staat standaard uit.
- **BR-REC-82 – De app rekent.** Origineel en aangepaste versie worden met de ingrediëntenbibliotheek en NEVO-voorstellen berekend (`computeMacros`), per portie als de porties bekend zijn. Het effect van een ruiling = met − zonder die ruiling. Alles heet "geschat". Is een nieuw ingrediënt niet gekoppeld, dan staat er "effect onbekend" en is de vergelijking "onvolledig" (BR-REC-61).
- **BR-REC-83 – Schakelaars.** Elke ruiling en de kleinere portie hebben een eigen schakelaar; de vergelijking rekent meteen mee. De standen worden bewaard zoals de week (wachtrij op het toestel, één commit). Een schakelaar voor een ouder voorstel telt niet.
- **BR-REC-84 – Gewijzigd recept.** Verschilt de vingerafdruk van de ingrediënten, dan staat er "Het recept is gewijzigd sinds dit voorstel". Een ruiling voor een ingrediënt dat er niet meer is, wordt niet toegepast.
- **BR-REC-85 – Regels.** In het onderblad staat een blok "Regels" met de verboden ruilingen ("Vervang nooit X door Y") en de portiedrempel. Ze gelden voor elk volgend voorstel.
- **BR-REC-86 – Inplannen en lijst.** "Plan deze versie in" plant de gezondere versie (`versie: "gezonder"`); in de week staat dan "gezonder", en bij inplannen of wijzigen kies je de versie zodra er een voorstel is. De boodschappenlijst gebruikt voor zo'n gerecht de ruilingen die op dat moment aan staan (room → magere kwark).
- **BR-REC-87 – Eigen recept.** "Opslaan als eigen recept" maakt een nieuw recept "<titel> (gezonder)" met de ruilingen die aan staan, bron "eigen", de tag "gezondere variant", in de notities "Gezondere variant van <titel>: /recepten/<id>", nog niet gegeten en zonder score; de macro's worden opnieuw berekend. Het origineel blijft ongewijzigd.

### Acceptatiecriteria

```
Scenario: Rustig
  Then verschijnt in de lijst, op kaarten en in het detail niets nieuws behalve "Gezonder maken"

Scenario: Voorstel maken
  When ik "Maak voorstel" tik
  Then gaat de AI-teller met 1 omhoog
  And zie ik de ruilingen met hun effect en een vergelijking per portie, "geschat"

Scenario: Ruiling uitzetten
  When ik een ruiling uitzet
  Then past de vergelijking zich meteen aan

Scenario: Verboden ruiling
  Given de AI stelt "spaghetti → courgetti" voor
  Then wordt die weggelaten met "1 voorstel weggelaten: verboden ruiling"

Scenario: Portiedrempel
  Then krijgt een recept van 500 kcal per portie nooit "kleinere portie"
  And kan een recept van 900 kcal het wel krijgen

Scenario: Opnieuw openen
  When ik het onderblad opnieuw open
  Then gebeurt er geen nieuwe AI-aanroep
  And vraagt "Opnieuw genereren" eerst een bevestiging

Scenario: Limiet bereikt
  Given de AI-limiet is bereikt
  Then zie ik waarom er geen nieuw voorstel kan
  And blijft een bewaard voorstel zichtbaar, en werken de week en de lijst gewoon

Scenario: Inplannen en lijst
  When ik de gezondere versie inplan en een boodschappenlijst maak
  Then staat "magere kwark" op de lijst in plaats van "room"

Scenario: Eigen recept
  When ik "Opslaan als eigen recept" tik
  Then is er een nieuw recept met de tag "gezondere variant" en een link naar het origineel
  And blijft het origineel ongewijzigd
```

**Dekking door tests (fase 2)**

| Scenario | Gedekt door |
| --- | --- |
| Rustig | in de browser getest |
| Voorstel maken, opnieuw openen | `server/healthier.test.js` (service); in de browser getest met een vast testantwoord |
| Ruiling uitzetten | `src/recipes/healthier.test.ts`; in de browser getest (één commit) |
| Verboden ruiling | `server/healthier.test.js` (`isForbidden`, toevoegingen) |
| Portiedrempel | `server/healthier.test.js` (500, 900 en onbekende kcal, drempel uit de instellingen) |
| Limiet bereikt | `server/healthier.test.js`; in de browser getest |
| Inplannen en lijst | `src/recipes/healthier.test.ts`; in de browser getest |
| Eigen recept | `src/recipes/healthier.test.ts`; in de browser getest |
| Toegang | `server/security.test.js` |

Een echte Gemini-aanroep is niet getest in deze omgeving (geen sleutel): test na de merge één voorstel op de gsm.

## 17. v2 fase 3 – Tweede gebruiker (Google)

Een tweede persoon gebruikt de tab Recepten (recepten, week, boodschappen, AI) met haar Google-account. De eigenaar houdt zijn GitHub-login en volledige toegang. Geen database, geen nieuwe dienst: alleen een gratis Google OAuth-client.

### Business rules

- **BR-REC-88 – Aanmelden.** GitHub laat alleen `ALLOWED_GITHUB_ID` toe (rol `eigenaar`). Google laat alleen een **bevestigd** adres toe dat in `ALLOWED_GOOGLE_EMAILS` staat (komma's ertussen, hoofdletters tellen niet; rol `recepten`). Elk ander account wordt geweigerd.
- **BR-REC-89 – Optioneel.** Google staat alleen aan als `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` en een geldige `ALLOWED_GOOGLE_EMAILS` ingevuld zijn. Zonder die drie werkt alles zoals vroeger, alleen met GitHub.
- **BR-REC-90 – Wat de rol `recepten` mag.** Alleen `/api/recepten…` (lezen en schrijven) en `/api/voeding/…` (lezen). `POST /api/recepten/ai/limiet` en elke andere route (nieuws, agenda, taken, boeken, Home Assistant, economie, auto, gezondheid, …) geven **403 "Geen toegang"** op de server, ook als de URL zelf getypt wordt. Wat niet in de lijst staat, is geweigerd (`server/access.js`).
- **BR-REC-91 – Sessie.** De sessie heeft een glijdende vervaltijd (`geldigTot`): zowel de eigenaar als de tweede gebruiker 30 dagen na het laatste gebruik. Bij **elk** verzoek wordt opnieuw nagekeken of het account nog toegelaten is: haal je het adres weg uit `ALLOWED_GOOGLE_EMAILS`, dan geeft het volgende verzoek 401. Een sessie van vóór deze fase blijft geldig tot haar eigen vervaltijd.
- **BR-REC-92 – Privacy.** Het Google-adres staat alleen in het versleutelde sessiecookie. De browser krijgt alleen `{ id, rol }`, en de server logt nooit een adres of profiel.
- **BR-REC-93 – Scherm.** Met de rol `recepten` opent elke andere pagina Recepten. Het menu toont alleen Recepten; de tabbalk op de gsm toont Recepten, Week en Boodschappen. De AI-teller is zichtbaar, het aanpassen van de limiet niet. AI-import en "Gezonder maken" tellen mee in dezelfde maandlimiet.
- **BR-REC-94 – Wie.** Bij toevoegen aan de week en de lijst en bij afvinken vult de server `door` in met `eigenaar` of `partner` (uit de sessie, nooit uit de browser). De app toont dat (nog) niet.

### Google OAuth-client aanmaken (eenmalig, €0)

1. Ga naar console.cloud.google.com en maak een nieuw project (bv. "Northstar"). Er is geen factuuraccount nodig.
2. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding/Audience): type **External**, appnaam "Northstar", je eigen adres als contact. Laat de app in **Testing** staan en voeg onder **Test users** haar Gmail-adres (en het jouwe) toe.
3. **Data access / Scopes:** alleen `openid`, `email` en `profile` (de standaard).
4. **Clients → Create client:** type **Web application**. Bij **Authorized redirect URIs**: `<AUTH_URL>/api/auth/callback/google` (je Render-adres, zonder `/` op het einde vóór `/api`).
5. Kopieer de Client ID en het Client secret. Deel ze met niemand en zet ze niet in de chat.
6. Op Render (Environment): `AUTH_GOOGLE_ID` = Client ID, `AUTH_GOOGLE_SECRET` = Client secret, `ALLOWED_GOOGLE_EMAILS` = haar Gmail-adres. Opslaan start de service opnieuw.
7. Zij opent de site, tikt "Aanmelden" → "Sign in with Google". In testmodus toont Google een waarschuwing "Google heeft deze app niet geverifieerd": dat is normaal voor een app in testmodus; "Doorgaan".

Toegang intrekken: haal het adres weg uit `ALLOWED_GOOGLE_EMAILS` (of verwijder het als testgebruiker).

### Acceptatiecriteria

```
Scenario: Aanmelden met Google
  Given haar adres staat in ALLOWED_GOOGLE_EMAILS
  When zij zich met Google aanmeldt
  Then komt zij op Recepten
  And toont het menu alleen Recepten

Scenario: Andere routes geweigerd
  Given zij is aangemeld
  When zij /api/books, /api/news of /api/smartcar/connect opvraagt
  Then antwoordt de server 403
  And geeft POST /api/recepten/ai/limiet ook 403

Scenario: Onbekend account
  When een Google-account dat niet in de lijst staat of een onbevestigd adres heeft, zich aanmeldt
  Then wordt het geweigerd

Scenario: Toegang intrekken
  Given zij is aangemeld
  When de eigenaar haar adres uit ALLOWED_GOOGLE_EMAILS haalt
  Then geeft haar volgende verzoek 401

Scenario: Eigenaar ongewijzigd
  Then heeft de GitHub-login volledige toegang en verloopt hij 30 dagen na het laatste gebruik
  And blijft een bestaande sessie na de deploy geldig

Scenario: Zonder Google-instellingen
  Given AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET of ALLOWED_GOOGLE_EMAILS ontbreekt
  Then biedt de aanmeldpagina alleen GitHub aan en werkt alles zoals vroeger
```

## 18. UX-verbeteringen (na de UX-test)

De nummers (UC01–UC31) in de code verwijzen naar het rapport van die test, `docs/ux-rapport.md` (verwijderd bij het opruimen; terug te lezen in de geschiedenis op commit `45e0980`).

Geen nieuwe dienst en geen nieuwe opslag. Wel twee optionele velden: `stappenNl` in het AI-antwoord en `basis` in een recept.

### Business rules

- **BR-REC-95 – Verbinding.**
  - Na 3 s zegt de app "De server wordt gewekt; dit kan tot een minuut duren."
  - Een tijdelijke fout (netwerk, 5xx of 429) toont "Even geduld" met "Opnieuw proberen", en de app probeert het zelf opnieuw na 2, 5, 10 en daarna elke 30 s.
  - Ook bij `online` en wanneer de pagina weer zichtbaar wordt, probeert de app het opnieuw.
  - Alleen "niet geconfigureerd" of een andere 4xx-fout blijft een vaste foutmelding.
- **BR-REC-96 – Wachtende wijzigingen.**
  - Week, lijst en varianten tonen één statusregel: "Offline · n wijzigingen wachten", "Server wordt gewekt…", "Bewaren…" of "Alles bewaard ✓" (3 s).
  - Komt de sessie of de verbinding terug, dan worden de wachtende wijzigingen meteen verstuurd, ook na herladen zonder netwerk, en zonder opnieuw te laden.
  - Een recept dat niet bewaard werd, probeert de app vanzelf opnieuw te bewaren; je kunt de wijziging ook weggooien.
- **BR-REC-97 – Ongedaan maken.**
  - Een gerecht uit de week halen, een lijn uit de lijst halen en de lijst leegmaken tonen een melding met "Ongedaan maken" (5 s). Het verwijderen wordt pas daarna verstuurd.
  - Andere bevestigingen gebruiken een eigen dialoog, nooit het venster van de browser.
- **BR-REC-98 – Synoniemen.**
  - `src/recipes/synonyms.ts` (bv. kippenborst → kipfilet) geldt voor "Wat kan ik maken?" én voor het koppelen van voedingswaarden.
  - Families gelden alleen voor "Wat kan ik maken?".
  - Koppelt de bibliotheek nu meer van een bewaard recept dan toen het bewaard werd, dan biedt het detail "Macro's bijwerken" aan. Eigen waarden worden nooit vervangen.
- **BR-REC-99 – Hoeveelheden.**
  - Een cup van een vaste stof (bloem, suiker, rijst, kaas, …) wordt een gewicht in g ("omgerekend", "geschat"), geen ml.
  - Pas je in de review alleen een hoeveelheid aan, dan blijven de vertaalde naam en de koppeling van die regel bewaard.
  - Bij schalen wordt een naam enkelvoud bij ≤ 1 (2 tomaten → 1 tomaat). Minder dan ⅛ tl/el heet "snufje".
- **BR-REC-100 – Stappen vertalen.**
  - Met AI geeft hetzelfde antwoord ook `stappenNl`, zonder extra aanroep.
  - Alleen als het aantal stappen gelijk is, geen stap leeg is en minstens één stap echt verschilt, krijgen de stappen de herkomst "vertaald", met het origineel bewaard. Temperaturen worden daarna omgerekend.
- **BR-REC-101 – Eigen recept uit een variant.**
  - Het nieuwe recept krijgt `basis` (de id van het origineel). Het detail toont dan "Gebaseerd op …" met een link.
  - De foto van het origineel gaat mee.
  - Een weggelaten verboden ruiling wordt bij naam genoemd ("spaghetti → courgetti").
- **BR-REC-102 – Instellingen.**
  - `/recepten/instellingen` bundelt de basisvoorraad, de regels voor "Gezonder maken" en het AI-gebruik (de limiet aanpassen alleen voor de eigenaar).
  - Bereikbaar via het tandwiel op de boodschappenlijst, via "Wat kan ik maken?" en via "Maak boodschappenlijst".
- **BR-REC-103 – Boodschappenlijst.**
  - Nieuwe categorie "Huishouden & verzorging".
  - De bronregel is kort ("Soep (ma)" of "3 recepten · ma–wo"); de details staan in het itemblad.
  - "omgerekend" staat alleen bij een echte eenheidsomrekening.
  - Een afgevinkte lijn blijft 1 s staan voor ze naar "In je kar" gaat.
- **BR-REC-104 – Eenvoudiger schermen.**
  - Eén knop "Recept toevoegen" met keuzes (link, tekst, screenshots, zelf typen, veel tegelijk).
  - Zoeken en "Filters" staan op één regel, en actieve filters als chips.
  - Kaarten tonen "≈ kcal/portie".
  - Het detail heeft Kookmodus, Plan in en "⋯" (de rest).
  - Een herkomstlabel is één label per regel; tik erop voor uitleg en de betrouwbaarheid (1–3 bolletjes).
  - Macro's tonen per portie, per 100 g of totaal.
  - De review heeft inklapbare blokken en een vaste knoppenbalk; bij import staat "Al gegeten?" standaard op "Nog te proberen".
  - Wie met de terugknop een review verlaat, vindt ze terug bij "Later beoordelen".
- **BR-REC-105 – Toegankelijkheid (app-breed).**
  - Lettergroottes in rem (ze volgen de tekstgrootte van het toestel).
  - Tikdoelen minstens 44 px; velden 48 px hoog met 16 px tekst.
  - Labels in de tabbalk 13 px.
  - Geen horizontale scroll vanaf 260 px breed.

### Acceptatiecriteria

```
Scenario: Offline afvinken, herladen en weer online
  Given de boodschappenlijst staat op dit toestel
  When ik offline 5 lijnen afvink en de pagina herlaad
  Then zie ik "Offline · 5 wijzigingen wachten"
  When de verbinding terugkomt
  Then staan de 5 lijnen op de server zonder dat ik herlaad

Scenario: Server slaapt
  When de server na 3 s nog niet antwoordt
  Then zie ik "De server wordt gewekt; dit kan tot een minuut duren."
  When de server een 502 geeft
  Then zie ik "Even geduld" en probeert de app het zelf opnieuw

Scenario: Gerecht per ongeluk uit de week gehaald
  When ik op × tik bij een gerecht
  Then verdwijnt het en zie ik "Ongedaan maken"
  When ik binnen 5 s "Ongedaan maken" tik
  Then staat het gerecht er weer en is er niets verstuurd

Scenario: Synoniem bij voedingswaarden
  Given de bibliotheek kent "kipfilet"
  When een recept "kippenborst" bevat
  Then telt de kippenborst mee in de macro's
  And biedt een eerder bewaard recept "Macro's bijwerken" aan

Scenario: Smal scherm
  Given een scherm van 260 px breed of 150 % tekst
  Then is er geen horizontale scroll en zijn knoppen minstens 44 px hoog
```
