
# Northstar uitbreidingen – specificatie

3 december 2026 · Alexander

## 1. Overzicht en keuzes

Drie uitbreidingen voor Northstar 2.0 (React + Vite + TypeScript, Node-backend, Render Free, GitHub OAuth). Dit document is de input voor Claude Code: per onderdeel staan er functies, business rules en acceptatiecriteria.

**Vastgelegde keuzes**

| Onderwerp | Keuze |
| --- | --- |
| FPL | Widget op de startpagina + detailtab |
| Bakplanner | Eigen tab in Northstar |
| Leeslijst | Eigen tab in Northstar (plus een kleine widget "Nu aan het lezen") |
| Opslag | JSON-bestanden in een **aparte private repo** `northstar-data` |
| Kosten | €0: alleen gratis API's, geen betaalde diensten |
| Toestellen | Mobile-first: iPhone, iPad, desktop |

**Waarom een aparte data-repo?** Je main-branch vereist een pull request, dus de app kan daar niet rechtstreeks naar schrijven. Bovendien zou elke wijziging aan de leeslijst een nieuwe deploy op Render starten. Een aparte repo lost beide op: de app schrijft er via de GitHub API naar, zonder PR en zonder redeploy.

**Gedeelde technische basis**

- Nieuwe tabs in de bestaande navigatie: *FPL*, *Bakken*, *Boeken*.
- Alle externe calls lopen via de Node-backend (geen CORS-problemen, tokens blijven geheim).
- De backend cachet antwoorden in het geheugen. Na een herstart van Render is de cache leeg, dat is aanvaardbaar.
- Nieuwe geheimen staan als environment variables op Render, nooit in de code.
- Elke wijziging via een aparte branch en een PR, zoals je ruleset vraagt.

## 2. FPL-widget

**Doel:** in één oogopslag zien wanneer de volgende deadline is, hoe je team en mini-leagues ervoor staan en wie een goede kapitein is.

### Databron

De openbare (onofficieel gedocumenteerde) FPL-API op `fantasy.premierleague.com/api/`, zonder login:

- `bootstrap-static/`: spelers, teams, speelrondes, deadlines, vorm, blessurestatus
- `fixtures/`: wedstrijden met moeilijkheidsgraad (FDR 1–5)
- `entry/{teamId}/`: je teamnaam, totaalpunten, rang, je mini-leagues
- `entry/{teamId}/event/{gw}/picks/`: je opstelling per speelronde
- `event/{gw}/live/`: live punten van de lopende speelronde
- `leagues-classic/{leagueId}/standings/`: klassement van een mini-league

De browser mag deze API niet rechtstreeks aanspreken (CORS), dus de backend krijgt een proxy: `GET /api/fpl/...`.

### Functies

**Widget (startpagina)**

- Countdown naar de volgende deadline, in Belgische tijd
- Punten van de laatste of lopende speelronde + totaal + algemene rang (met pijl omhoog/omlaag)
- Positie in je belangrijkste mini-league
- Waarschuwing als een speler in je basisopstelling geblesseerd of twijfelachtig is
- Tik op de widget → FPL-tab

**FPL-tab**

- **Mijn team:** opstelling met per speler de komende 3 tegenstanders, kleur volgens FDR
- **Kapiteinsuggestie:** top 3 uit je eigen team met een korte uitleg ("goede vorm, thuis tegen zwakke tegenstander")
- **Blessures en twijfels:** spelers uit je team met hun status en kans om te spelen
- **Mini-leagues:** klassementen, met je eigen rij gemarkeerd
- **Fixtures:** een rooster van de komende 5 speelrondes voor alle teams

### Business rules

- **BR-FPL-01:** Het team-ID staat in de configuratie (env var `FPL_TEAM_ID` = `6913295`), niet hardgecodeerd. De hoofd-mini-league voor de widget is **PL moatjes**: de backend zoekt het league-ID op naam in de lijst van leagues uit `entry/{teamId}/` (env var `FPL_MAIN_LEAGUE_NAME`). Wordt de naam niet gevonden, dan toont de widget de eerste klassieke mini-league. De FPL-tab toont al je klassieke mini-leagues.
- **BR-FPL-02:** Je opstelling voor de komende speelronde is pas openbaar na de deadline. Vóór de deadline toont de app de opstelling van de vorige speelronde, met het label "opstelling GW x".
- **BR-FPL-03:** Kapiteinscore = vorm × fixturefactor × speelkans. Fixturefactor: FDR 2 = 1,2; FDR 3 = 1,0; FDR 4 = 0,85; FDR 5 = 0,7; +0,1 bij een thuismatch. Speelkans = `chance_of_playing_next_round` (leeg = 100%). Bij een dubbele speelronde tellen beide fixtures op.
- **BR-FPL-04:** Spelers met een speelkans onder 50% komen niet in de kapiteinstop 3.
- **BR-FPL-05:** Cache: `bootstrap-static` en fixtures 30 minuten; live punten 2 minuten tijdens een speelronde; klassementen 10 minuten.
- **BR-FPL-06:** Tijden worden in de tijdzone Europe/Brussels getoond.
- **BR-FPL-07:** Kleuren FDR: 1–2 groen, 3 grijs, 4 oranje, 5 rood.

### Acceptatiecriteria

```
Scenario: Countdown naar de deadline
  Given de volgende deadline is zaterdag om 12:30 Belgische tijd
  When ik het dashboard open
  Then zie ik de tijd tot die deadline in dagen, uren en minuten
  And toont de widget "Deadline voorbij" zodra de deadline verstreken is, tot de volgende speelronde bekend is

Scenario: FPL-API niet bereikbaar
  Given de FPL-API antwoordt niet of met een fout
  When ik het dashboard open
  Then toont de widget de laatst gecachete gegevens met "bijgewerkt om hh:mm"
  And als er geen cache is, toont de widget "FPL tijdelijk niet beschikbaar" zonder de rest van het dashboard te blokkeren

Scenario: Seizoensstart of pauze
  Given er is geen volgende speelronde (zomer)
  Then toont de widget "Geen speelronde gepland"
```

- De widget laadt in minder dan 2 seconden als de cache gevuld is.
- Op een iPhone (390 px breed) past de widget zonder horizontaal scrollen.

## 3. Bakplanner voor zuurdesem en bagels

**Doel:** je kiest wanneer het brood of de bagels klaar moeten zijn, en de planner rekent terug wanneer je elke stap moet doen. Daarnaast een calculator voor de hoeveelheden op basis van bakkerspercentages.

### Functies

**Planner**

1. Kies een recept: zuurdesembrood, zuurdesembagels (later uitbreidbaar).
2. Kies het doelmoment ("zondag 10:00 brood uit de oven" of "zaterdag 9:00 bagels klaar").
3. Geef de keukentemperatuur in (standaard 21 °C).
4. De planner toont een tijdlijn met per stap het begin, de duur en een korte instructie.
5. Stappen afvinken tijdens het bakken. De rest van de planning schuift mee als een stap langer duurde.
6. Waarschuwing als een stap tussen 23:00 en 7:00 valt, met een voorstel om de koude rijs te verlengen of in te korten.

**Calculator**

- Invoer: totaal deeggewicht of hoeveelheid bloem, hydratatie %, zout %, starter %, starterhydratatie (standaard 100%).
- Uitvoer: grammen bloem, water, zout en starter. De bloem en het water uit de starter worden meegerekend.
- Extra veld voor bagels: aantal stuks × gewicht per stuk → totaal deeg.

**Mijn recepten**

- Eigen recepten bewaren met hun percentages en stapduren (opgeslagen in de data-repo, zie leeslijst).
- Twee standaardrecepten om mee te starten (hieronder).

### Standaardschema's (aanpasbaar per recept)

| Stap | Zuurdesembrood | Bagels |
| --- | --- | --- |
| Starter voeden tot piek | 6 u | 6 u |
| Autolyse / mengen | 45 min | 15 min (stevig kneden) |
| Bulkrijs | 5 u bij 24 °C | 4 u bij 24 °C |
| Vormen | 20 min | 30 min (verdelen en vormen) |
| Koude rijs (koelkast) | 12 u (8–16) | 12 u (8–18) |
| Oven voorverwarmen | 45 min | 30 min |
| Koken | – | 1 min per kant |
| Bakken | 45 min | 20 min |
| Afkoelen | 1 u | 15 min |

Standaardverhoudingen: brood 75% hydratatie, 2% zout, 20% starter. Bagels 58% hydratatie, 2% zout, 20% starter, 2% honing of moutstroop.

Kneden gebeurt met de hand; de broodmachine wordt niet gebruikt.

### Business rules

- **BR-BAK-01:** Temperatuurcorrectie geldt voor de bulkrijs en het voeden van de starter: per graad onder 24 °C wordt de duur 10% langer, per graad erboven 10% korter. Grenzen: 16–30 °C.
- **BR-BAK-02:** De koude rijs heeft een minimum en een maximum. De planner past eerst de koude rijs aan om nachtelijke stappen te vermijden, binnen die grenzen.
- **BR-BAK-03:** Kan een nachtelijke stap niet vermeden worden, dan toont de planner een waarschuwing en een vroeger of later alternatief doelmoment.
- **BR-BAK-04:** Een doelmoment dat niet haalbaar is (minder tijd dan de kortste planning) wordt geweigerd met het vroegst mogelijke moment.
- **BR-BAK-05:** Bakkerspercentages zijn relatief tegenover het totaal aan bloem, inclusief de bloem in de starter.
- **BR-BAK-06:** Gewichten afronden op 1 g, zout op 0,5 g.
- **BR-BAK-07:** Een lopende bakplanning blijft bewaard in de browser, zodat je het scherm kunt sluiten en later verder kunt afvinken.

### Acceptatiecriteria

```
Scenario: Terugrekenen vanaf het doelmoment
  Given ik kies "Zuurdesembrood" en doelmoment zondag 10:00 bij 21 °C
  When ik op "Plan" tik
  Then zie ik elke stap met begintijd, en de laatste stap eindigt zondag om 10:00
  And de bulkrijs duurt 6 u 30 (5 u + 3 × 10%)

Scenario: Nachtelijke stap vermijden
  Given het standaardschema zou een stap om 03:00 plannen
  When de koude rijs binnen haar grenzen kan schuiven
  Then plant de app die stap tussen 07:00 en 23:00
  And toont ze welke koude rijs ze koos

Scenario: Stap loopt uit
  Given ik ben bij de bulkrijs en die duurt 45 minuten langer
  When ik de stap 45 minuten later afvink
  Then schuiven alle volgende stappen 45 minuten op, behalve de koude rijs, die korter wordt zolang ze boven haar minimum blijft

Scenario: Calculator met starter
  Given 1000 g bloem, 75% hydratatie, 2% zout, 20% starter van 100% hydratatie
  Then toont de calculator 900 g bloem, 650 g water, 20 g zout en 200 g starter
```

## 4. Leeslijst (tab Boeken)

**Doel:** al je boeken op één plek, met status, score en notities, en een snelle manier om aanbevelingen te vragen.

### Opslag

- Private repo `northstar-data` met het bestand `books.json` (later ook `recipes.json`).
- De backend leest en schrijft via de GitHub Contents API met een fine-grained token dat alleen toegang heeft tot die repo (env var `GITHUB_DATA_TOKEN`).
- Elke wijziging is een commit, dus je hebt automatisch een geschiedenis en back-up.

### Datamodel (per boek)

| Veld | Type | Verplicht | Opmerking |
| --- | --- | --- | --- |
| id | tekst (uuid) | ja | automatisch |
| titel | tekst | ja | |
| auteur | tekst | ja | |
| status | wil lezen / bezig / gelezen / gestopt | ja | standaard "wil lezen" |
| score | getal 0–10, één decimaal | alleen bij gelezen of gestopt | |
| startdatum, einddatum | datum | nee | |
| genre / tags | lijst | nee | bv. sci-fi, thriller, non-fictie |
| taal | NL / EN / andere | nee | |
| notities | tekst | nee | |
| aanbevolen door | tekst | nee | |
| coverUrl, isbn | tekst | nee | via Open Library |

### Functies

- **Toevoegen:** zoeken op titel via de gratis Open Library-API; titel, auteur, cover en ISBN worden ingevuld. Manueel toevoegen kan ook.
- **Overzicht:** drie lijsten (Bezig, Wil lezen, Gelezen). Gelezen is sorteerbaar op score, einddatum of titel.
- **Filteren:** op genre/tag, taal en jaar.
- **Detail en bewerken:** alle velden, met snelle knoppen "Begonnen" en "Uitgelezen" (zet de datum en vraagt om een score).
- **Statistieken:** boeken per jaar, gemiddelde score, favoriete genres, top 5.
- **Leesprofiel kopiëren:** één knop zet je gelezen boeken met scores in je klembord, met een vraag om aanbevelingen. Die plak je in Claude: €0 extra, geen API-kosten.
- **Widget (optioneel):** "Nu aan het lezen" op de startpagina, met cover en hoelang je al bezig bent.
- **Startdata:** de boeken hieronder worden bij de eerste keer ingeladen.

**Startdata (status gelezen):** Project Hail Mary 9 · De spion en de verrader 8,6 · Dark Matter 8,5 · 1984 8,5 · Atomic Habits 8,3 · Nexus 8,2 · 21 lessen voor de 21e eeuw 8 · 12 Rules for Life 7,8 · Het smelt 7,7 · Recursion 7,6 · Dopamine Nation 7,4 · Factfulness 7,3 · The Stranger 7 · De goede zoon 6,8 · Kijk wat ik heb gedaan 6,8 · The Circle (nog zonder score)

### Business rules

- **BR-BOEK-01:** Een score kan alleen bij de status gelezen of gestopt.
- **BR-BOEK-02:** Bij "Uitgelezen" wordt de einddatum vandaag als ze leeg is. Eén score en één einddatum per boek; opnieuw lezen wordt niet apart bijgehouden (de score mag je wel aanpassen).
- **BR-BOEK-03:** De einddatum mag niet voor de startdatum liggen.
- **BR-BOEK-04:** Duplicaten: bij dezelfde titel en auteur (hoofdletters en spaties genegeerd) vraagt de app of je echt een tweede exemplaar wilt toevoegen.
- **BR-BOEK-05:** Bij het schrijven stuurt de backend de laatst gekende versie (sha) mee. Werd het bestand intussen gewijzigd (bv. vanaf je iPad), dan haalt de backend de nieuwe versie op, past de wijziging opnieuw toe en probeert opnieuw.
- **BR-BOEK-06:** Lukt opslaan niet, dan blijft de wijziging zichtbaar met "niet opgeslagen" en een knop om opnieuw te proberen. Er gaat geen invoer verloren.
- **BR-BOEK-07:** Verwijderen vraagt om bevestiging.

### Acceptatiecriteria

```
Scenario: Boek toevoegen via zoeken
  Given ik zoek "Project Hail Mary"
  When ik het eerste resultaat kies
  Then staat het boek in "Wil lezen" met titel, auteur en cover
  And staat het na herladen op mijn iPhone ook in de lijst

Scenario: Boek uitlezen
  Given een boek met status "bezig"
  When ik op "Uitgelezen" tik en score 8,5 geef
  Then krijgt het boek status "gelezen", einddatum vandaag en score 8,5

Scenario: Ongeldige score
  Given ik geef score 11 of 7,25
  Then weigert de app met "Score tussen 0 en 10, één decimaal"

Scenario: Gelijktijdige wijziging
  Given ik wijzig een boek op mijn iPad en een ander boek op mijn desktop
  When beide wijzigingen opgeslagen worden
  Then staan beide wijzigingen in books.json
```

## 5. Bouwvolgorde en prompts voor Claude Code

Volgorde van eenvoudig naar complex. Elke stap is een eigen branch en PR.

1. **Bakplanner:** geen backend en geen opslag nodig (behalve de browser). Ideaal als eerste.
2. **FPL:** voegt de proxy en caching in de backend toe.
3. **Leeslijst:** voegt de data-repo en schrijven via de GitHub API toe. Daarna kunnen ook je bakrecepten daar bewaard worden.

**Voorbereiding**

- [x] Dit document staat als `docs/northstar-uitbreidingen.md` in de repo.
- [x] FPL-team-ID (6913295) en hoofd-mini-league (PL moatjes) zijn bekend.
- [ ] Voor de leeslijst: private repo `northstar-data`, een fine-grained token met alleen "Contents: read and write" op die repo, en dat token op Render als `GITHUB_DATA_TOKEN`.

**Prompt 1: bakplanner**

```
Lees docs/northstar-uitbreidingen.md, hoofdstuk 3 (Bakplanner).
Maak een branch feature/bakplanner. Werk eerst in plan mode: geef me een plan
met de bestanden die je aanmaakt of wijzigt en hoe je de business rules
BR-BAK-01 t/m 07 test. Wacht op mijn akkoord.
Daarna: bouw de tab "Bakken", mobile-first, met unit tests voor het
terugrekenen en de calculator (gebruik de scenario's uit de spec als testcases).
Open een PR met een korte uitleg in het Nederlands.
```

**Prompt 2: FPL**

```
Lees hoofdstuk 2 (FPL-widget) van docs/northstar-uitbreidingen.md.
Branch feature/fpl. Plan mode eerst.
Bouw een proxy in de Node-backend onder /api/fpl met in-memory caching volgens
BR-FPL-05. Lees FPL_TEAM_ID (6913295) en FPL_MAIN_LEAGUE_NAME ("PL moatjes") uit
env vars en zoek het league-ID op naam volgens BR-FPL-01. Maak de widget op de
startpagina plus de tab "FPL". Schrijf tests voor de kapiteinscore (BR-FPL-03/04).
Voeg de nieuwe env vars toe aan .env.example. Open een PR.
```

**Prompt 3: leeslijst**

```
Lees hoofdstuk 4 (Leeslijst) van docs/northstar-uitbreidingen.md.
Branch feature/leeslijst. Plan mode eerst.
Bouw in de backend een module die books.json leest en schrijft in de private repo
northstar-data via de GitHub Contents API met GITHUB_DATA_TOKEN, met
conflictafhandeling volgens BR-BOEK-05. Bouw daarna de tab "Boeken" en de
optionele widget. Laad de startdata uit de spec in als books.json nog niet bestaat.
Open een PR.
```

Tip: laat Claude Code na elke PR de acceptatiecriteria overlopen en per scenario aangeven of het gedekt is door een test.

## 6. Beslissingen en later

**Beslist op 3 december 2026**

- **FPL:** team-ID 6913295; hoofd-mini-league in de widget is PL moatjes (zie BR-FPL-01).
- **Bakplanner:** de standaardschema's en percentages zijn goed voor nu. De Panasonic-broodmachine wordt niet gebruikt om te kneden, dus er komt geen stap voor.
- **Leeslijst:** één score per boek, geen aparte leesbeurten (zie BR-BOEK-02).

**Later (na de drie onderdelen)**

- **Kimchi-fermentatielogboek** als tweede module in de tab Bakken: per batch startdatum, zoutpercentage, ingrediënten en dagelijkse notities over smaak en zuurte, met een herinnering om te proeven. Wordt later uitgewerkt met eigen business rules en acceptatiecriteria.

## 7. Recepten (tab Recepten)

Beslist op 14 december 2026. De volledige specificatie (opslag, datamodel, business rules BR-REC-01 t.e.m. BR-REC-11 en acceptatiecriteria) staat in een apart document: [`docs/recepten.md`](recepten.md).

- Opslag in `northstar-data/recepten/` (`recepten.json` en `fotos/`), zelfde token als Boeken.
- Bouw in zes fasen, elk een eigen PR: basis, import zonder AI, macro's (NEVO + Open Food Facts), tags en "Wat kan ik maken?", AI-import (Gemini free tier met harde maandlimiet), bulkimport.
- €0 extra kosten; AI blijft optioneel en de app werkt volledig zonder.
