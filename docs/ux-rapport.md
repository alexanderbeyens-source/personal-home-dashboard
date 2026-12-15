# UX-rapport tab Recepten (UC01–UC31)

**Datum:** 15 december 2026. **Getest op:** `main` f22654f (v2 fase 1a, 1b, 2 en 3 gemerged).
**Opdracht:** `docs/usecases-recepten.md` §0. **Code aangepast:** nee. Dit rapport bevat alleen bevindingen en voorstellen.

**Ernst**
- 🔴 blokkerend
- 🟠 storend
- 🟡 cosmetisch
- 💡 verbeteridee

**Status per use case**
- **OK**: werkt zoals verwacht, hooguit met 🟡 of 💡.
- **Problemen**: minstens één 🟠 of 🔴.
- **Niet beschikbaar**: de functie bestaat niet.

**Screenshots**
- Ze staan in `docs/ux-rapport/`. Er staan alleen testdata op.
- De bestandsnaam is `UCnn-<viewport>-<stap>.png`.
- Alle 475 screenshots (elke stap, elk schermformaat) bleven in de testmap. Hier staat alleen een selectie bij de bevindingen.

---

## 1. Samenvatting

Het hele v2-pakket is aanwezig: er is geen enkele use case die volledig "niet beschikbaar" is. Wel zijn er twee deelfuncties niet beschikbaar:
- een apart instellingenscherm voor de basisvoorraad (UC23);
- een schakelaar per portie ↔ per 100 g (UC08).

De kern werkt goed en voorspelbaar:
- importeren met AI, inclusief omrekenen, vertalen en herkomstlabels;
- schalen;
- kookmodus;
- week → boodschappenlijst, met correct optellen ("ui 2½ stuks + 150 g");
- de gezondere variant, met de verboden ruiling en de portiedrempel correct toegepast;
- het opnieuw proberen bij een fout bij het opslaan.

De grootste winst zit in drie dingen:
- de offline/opstart-momenten;
- het eenvoudiger maken van lange schermen;
- het consistent maken van feedback, tikdoelen en woorden.

### Top 5

| # | Bevinding | Ernst | UC |
|---|---|---|---|
| 1 | **Offline afvinkingen worden niet gesynchroniseerd na herladen.** Herlaad je de boodschappenlijst terwijl je offline bent, dan stuurt de app niets meer door zodra het netwerk terug is, ook niet met "Opnieuw proberen". Pas na nóg eens handmatig herladen gaat het door. Intussen ziet de andere gebruiker een verouderde lijst. | 🔴 | UC21 |
| 2 | **Koude start op Render:** 45 s lang alleen "Aanmelding controleren…", zonder uitleg. Geeft de server tijdens het wekken een fout, dan staat er "Controleer de authenticatie-instellingen van de server", zonder knop om opnieuw te proberen. | 🟠 | UC29 |
| 3 | **De importreview is overladen.** De pagina is 3903 px hoog op een iPhone (4,6 schermen) en elke Engelse regel heeft 2 labels. Bovendien: **past je één hoeveelheid aan in het tekstvak, dan valt de vertaling weg.** Het ingrediënt wordt dan bewaard als "spinach". | 🟠 | UC03, UC08 |
| 4 | **Synoniemen werken niet overal.** "kippenborst" wordt gevonden bij zoeken, bij "Wat kan ik maken?" en op de boodschappenlijst. In de macro's telt het niet mee: de kippenwok krijgt 27 % dekking en 6,5 g eiwit per portie. | 🟠 | UC08, UC19 |
| 5 | **Verwijderen en bevestigen is inconsistent.** Een gerecht uit de week verwijderen gebeurt meteen, zonder ongedaan maken. Bij "Lijst leegmaken" krijg je een venster én een ongedaan-knop. Na opslaan, inplannen of een eigen recept maken krijg je meestal geen bevestiging. | 🟠 | UC17, UC22, UC03, UC27 |

Andere 🟠-punten die de moeite waard zijn:
- **UC16:** het invoerveld van "Wat kan ik maken?" is 21 px hoog en onopgemaakt. Het "beste" recept staat bovenaan, terwijl daar 18 ingrediënten van ontbreken.
- **UC31:** bij 150 % zoom krijg je overal horizontale scroll (`min-width: 320px`) en groeit de tekst niet mee.
- **UC02:** op de iPhone zie je het eerste recept pas op ±650 px, en de kaarten tonen geen kcal.
- **UC07:** de terugknop van de browser verlaat de review zonder te vragen.
- **UC19:** elke lijn op de boodschappenlijst herhaalt alle receptnamen.
- **UC23:** er is geen instellingenscherm.

---

## 2. Testopzet (kort)

**Viewports**
- iPhone 390×844 (de focus)
- iPad 820×1180
- desktop 1440×900
- voor UC31 ook 320×640, 150 % lettergrootte en een zoom van 150 % (260 css-px breed)

**Browser.** Chromium via Playwright, met locale nl-BE en tijdzone Europe/Brussels. Thema "gloed"; het contrast is ook gecontroleerd in "zand" en "porselein".

**Server.** De echte servermodules (`recipes.js`, `planning.js`, `shopping.js`, `healthier.js`, `ai.js`, `recipe-import.js`, `nutrition.js`) draaiden op een nagebootste GitHub-opslag in het geheugen.
- AI gaf vaste testantwoorden. Echte AI-aanroepen: **0**.
- Externe sites waren nagebootst. Echte externe fetches: **0**.

**Testdata.** 14 testrecepten met verzonnen testwaarden, geen NEVO-data:
- Mexicaanse taco's met "1 ui" en kipfilet;
- Italiaanse spaghetti met romige gehaktsaus, 1158 kcal per portie;
- Aziatische kippenwok met "150 g ui" en kippenborst;
- Vlaamse stoofvlees, 1053 kcal;
- stoemp zonder foto;
- 2 Engelse/imperiale recepten (pancakes, banana bread);
- 2 recepten met ontbrekende info (restjessoep, salade);
- een titel van 108 tekens;
- een curry met 26 ingrediënten;
- overnight oats, shakshuka en mousse.

**Bijzondere tests**
- **UC21 en UC29:** op een productiebuild (`npm run build` + `npm run preview`) met de service worker.
- **UC12:** de klok 2 minuten vooruitgezet.
- **UC22:** `navigator.share` en het klembord nagebootst.

**Automatische controles bij elke stap**
- horizontale scroll;
- tikdoelen < 44 px;
- tekst < 13 px;
- afgekapte tekst zonder "…";
- bedekte knoppen;
- Engelse of technische woorden;
- contrast ≥ 4,5:1.

**Beperkingen:** zie §5.

---

## 3. Bevindingen per use case

### UC01: Eerste bezoek (lege app) — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | De lege staat zit ín het lijstpaneel. Zoekveld, sortering, "Alles 0 · Gegeten 0 · Nog te proberen 0", Favorieten en Filters staan er gewoon bij. Het voelt als een lege tabel, niet als een uitnodiging. ![](ux-rapport/UC01-iphone-1-2-leeg.png) | 🟠 | Bij 0 recepten zoeken en filters verbergen. Toon één icoon, één zin en één grote knop "Eerste recept toevoegen". |
| 2 | 1 · alle | De intro "Je recepten staan in je privé data-repository op GitHub; elke wijziging is een commit." is technisch jargon. | 🟡 | "Bewaar, plan en kook je recepten." |
| 3 | 2 · alle | "Importeren" en "Nieuw recept" staan zowel bovenaan als in de lege staat. Er is geen knop "Recept toevoegen" (de use case verwacht die naam). | 🟡 | Eén knop "Recept toevoegen" met de keuzes link, tekst, screenshot of zelf typen. |

"Importeren" opent `/recepten/importeren` correct. ![](ux-rapport/UC01-iphone-3-na-klik.png)

### UC02: Door de receptenlijst bladeren — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · iPhone | Het eerste recept begint pas op ±650 px. Daarboven staan de intro, 3 knoppen, het segment, de paneelkop, zoeken, sorteren, status en favorieten/filters. ![](ux-rapport/UC02-iphone-1-lijst-top.png) | 🟠 | Actieknoppen samen in één rij of in een "+"-knop. Zet sorteren en filters op één regel, en de status in het filterpaneel. |
| 2 | 1 · alle | Kaarten tonen tijd, tags en status, maar **geen kcal per portie** (de use case verwacht die wel). | 🟠 | Toon "≈ 450 kcal/portie" in de metaregel, met "~" als het geschat is. |
| 3 | 2 · iPhone | Een lange titel (108 tekens) loopt over 6 regels. De kaarten zijn daardoor 90–204 px hoog. ![](ux-rapport/UC02-iphone-2-lange-titel-kaart.png) | 🟡 | Titel maximaal 2 regels met "…". De volledige titel staat in het detail. |
| 4 | 2 · desktop | Kaarten in één rij zijn ongelijk hoog (320 vs 395 px). ![](ux-rapport/UC02-desktop-2-lange-titel-kaart.png) | 🟡 | Titel maximaal 2 regels, en de kaarten even hoog maken (`align-items: stretch`). |
| 5 | 3 · iPhone | Recept zonder foto: een nette letter-placeholder op de kaart. In het detail neemt de lege placeholder ±150 px in. ![](ux-rapport/UC02-iphone-3-zonder-foto.png) | 🟡 | In het detail zonder foto de placeholder weglaten of klein maken. |
| 6 | 3 · iPhone | In het detail staan 6 knoppen vóór de ingrediënten: Kookmodus, Plan in, Op boodschappenlijst, Maak favoriet, Bewerken en Vandaag gemaakt. | 🟡 | Eén primaire knop (Kookmodus) met daarnaast "Plan in". De rest in een "⋯"-menu, met de ster als icoon bij de titel. |
| 7 | alle · iPhone | De labels van de onderste tabbalk zijn 11 px. De menuknop is 36 px en de panda- en varkenicoontjes zijn 32–34 px breed. | 🟡 | Labels ≥ 13 px en tikdoelen ≥ 44 px. |

OK: na "terug" blijft de scrollpositie bewaard, op alle viewports. ![](ux-rapport/UC02-iphone-4-terug.png)

### UC03: Import door een Instagram-caption te plakken — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 4 · iPhone | De review is één lange muur van 3903 px. ![](ux-rapport/UC03-iphone-4-review-volledig.png) | 🟠 | Inklapbare blokken (Basis / Ingrediënten / Voedingswaarden / Extra) of stappen, met "Goedkeuren" altijd zichtbaar onderaan. |
| 2 | 5 · alle | **Bug.** Na het aanpassen van alleen een hoeveelheid ("1 cup spinach" → "2 cups spinach") verdwijnt de vertaling. Het ingrediënt wordt bewaard als "spinach" met herkomst handmatig. ![](ux-rapport/UC03-iphone-5-detail-ingredienten.png) | 🟠 | Bij een regel waarvan alleen de hoeveelheid verandert, de AI-naam en de herkomst behouden. Of ingrediënten per regel laten bewerken in plaats van in één tekstvak. |
| 3 | 4 · iPhone | Het tekstvak toont de Engelse regels, de voorvertoning toont 2 labels per regel ("vertaald (heavy cream)" en "omgerekend (1 cup)"). Dat is erg druk. ![](ux-rapport/UC03-iphone-4-review-ingredienten.png) | 🟡 | Eén label per regel ("omgerekend · vertaald"). Het origineel pas tonen als je erop tikt. |
| 4 | 4 · alle | "½ cup grated parmesan" wordt "120 ml Parmezaanse kaas": kaas in ml. | 🟡 | Vaste stoffen in cups omzetten naar gram (geschat), of de cup laten staan. |
| 5 | 5 · alle | "Al gegeten?" is verplicht, maar de fout komt pas onderaan, na "Goedkeuren". ![](ux-rapport/UC03-iphone-5-fout-gegeten-vergeten.png) | 🟡 | Bij import standaard "Nog te proberen" kiezen. |
| 6 | 5 · alle | Na "Goedkeuren" ga je meteen naar het detail, zonder bevestiging. | 🟡 | Korte melding "Recept bewaard". |
| 7 | 3 · iPhone | Tijdens het AI-werk verandert enkel de knoptekst ("AI leest…"). De knop staat onder de vouw. ![](ux-rapport/UC03-iphone-3-ai-bezig.png) | 🟡 | Een duidelijke laadbalk bovenaan het formulier: "AI leest je recept… (±10 s)". |
| 8 | 4 · alle | De bereiding blijft Engels. | 💡 | De stappen laten vertalen in dezelfde AI-aanroep (geen extra kost). |

OK:
- Emoji, hashtags en "link in bio" zijn weg.
- Cups, tbsp en lbs zijn omgezet naar g en ml.
- Porties en tijd zijn gemarkeerd als "geschat · midden/laag".
- AI-teller +1.

### UC04: Import via screenshots — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 4 · alle | Tijdens het verwerken alleen "AI leest…", zonder voortgang per beeld. ![](ux-rapport/UC04-iphone-4-verwerken-bezig.png) | 🟡 | "Beeld 2 van 3 lezen…" of een balk. |
| 2 | 1 · alle | Screenshots staan onder het tekstvak als "Screenshots (alleen met AI, hoogstens 4)". Als bron zijn ze moeilijk te vinden. | 🟡 | Bovenaan drie gelijkwaardige keuzes: Link · Tekst · Screenshots. |

OK: 3 thumbnails, met × om één te verwijderen (3 → 2). ![](ux-rapport/UC04-iphone-3-een-weg.png)

### UC05: Import via een link van Dagelijkse Kost — **OK**

OK:
- Titel, 4 porties ("bron"), tijden, auteur en bronlink zijn overgenomen.
- In het detail staat een klikbare "Dagelijkse Kost ↗".

![](ux-rapport/UC05-iphone-3-detail-bron.png)

### UC06: Instagram- of TikTok-link die mislukt — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | De melding is vriendelijk en zonder codes. Het tekstvak krijgt focus en de link blijft bewaard als bron. Maar de knop voor screenshots staat niet in de melding zelf. ![](ux-rapport/UC06-iphone-2-instagram-melding.png) | 🟡 | Knoppen in de melding: "Plak de tekst" en "Kies screenshots". |

### UC07: Import annuleren — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | De terugknop van de browser (op iOS: terugvegen) verlaat de review zonder te vragen. De review is dan weg. ![](ux-rapport/UC07-iphone-2-terugknop-browser.png) | 🟠 | Een bevestiging bij terug, of de review automatisch als concept bewaren ("Later beoordelen"). |
| 2 | 2 · alle | "Annuleren" toont het native venster `confirm()`: "Dit recept is nog niet bewaard. Toch sluiten?". Dat gebeurt ook zonder wijzigingen. | 🟡 | Een eigen dialoog met "Weggooien" en "Verder controleren", in de app-stijl. |

OK: na annuleren is er niets half bewaard (14 → 14 recepten, 0 → 0 concepten).

### UC08: Receptdetail met herkomstlabels — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | Kippenwok: "kippenborst" is niet gekoppeld (de bibliotheek kent "kipfilet"). Dat geeft 27 % dekking en 6,5 g eiwit per portie. Het staat er wel ("geschat · laag", "Berekend op 27 %"), maar het misleidt. ![](ux-rapport/UC08-iphone-2-wok-macros.png) | 🟠 | De synoniemen uit `pantry.ts` ook gebruiken bij het koppelen van voedingswaarden. |
| 2 | 1 · iPhone | Pancakes: 12 labels voor 6 regels. ![](ux-rapport/UC08-iphone-1-2-pancakes-ingredienten.png) | 🟠 | Eén compact label per regel. Zie UC03-3. |
| 3 | 3 · iPhone | De labels zijn niet tikbaar (alleen een tooltip, wat op gsm niets doet). De uitleg "Wat betekenen de labels?" staat helemaal onderaan. ![](ux-rapport/UC08-iphone-3-tik-op-geschat.png) | 🟠 | Een tik op een label opent een kleine popover met één zin en de betrouwbaarheid. |
| 4 | 2 · alle | "geschat · laag", "midden" en "hoog" zien er hetzelfde uit; alleen het woord verschilt. | 🟡 | 1–3 bolletjes, of een stippelrand bij "laag". |
| 5 | 2 · alle | Er is geen schakelaar per portie ↔ per 100 g; de tabel toont drie kolommen naast elkaar. Op de iPhone krap: de kolomkoppen staan op 2 regels. **Deelfunctie niet beschikbaar.** | 💡 | Een segmentknop "Per portie \| Per 100 g \| Totaal". |

OK:
- Restjessoep (zonder porties of hoeveelheden) heeft duidelijke lege staten: "Nog geen macro's…" en "Vul het aantal porties in…". ![](ux-rapport/UC08-iphone-2-restjessoep-macros.png)
- Contrast: geen fouten gevonden in 3 paletten.

### UC09: Waarde overschrijven — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Een waarde aanpassen kan alleen via "Bewerken" (het hele formulier). ![](ux-rapport/UC09b-iphone-1-porties-en-melk-aangepast.png) | 🟡 | Tik op porties of op een hoeveelheid om die snel aan te passen. |
| 2 | 2 · alle | Na "Opslaan" ga je terug zonder melding. | 🟡 | Melding "Bewaard". |
| 3 | 2 · alle | Het label "handmatig" wordt nergens getoond (bewust), maar de legende zegt dat ook niet. | 💡 | Eén zin in de legende: "Wat je zelf invult, krijgt geen label." |

OK: porties geschat 4 → 2 wordt "handmatig". De macro's per portie worden meteen herberekend (323 → 646 kcal). ![](ux-rapport/UC09b-iphone-2-na-opslaan.png)

### UC10: Porties schalen — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Het meervoud wordt niet aangepast: "½ tomaten", "½ rode pepers", "½ kruidnagels". ![](ux-rapport/UC10-iphone-1-curry-een-portie.png) | 🟡 | Bij ≤ 1 het enkelvoud gebruiken (een kleine woordenlijst), of "½ van de tomaten". |
| 2 | 1 · alle | "0,1 tl kaneel". | 🟡 | Afronden naar ⅛ tl, of "snufje". |

OK: live herberekening, "¼ ui" en "1½", "Terug naar 4", en −/+ van 44 px.

### UC11: Score, notities en favoriet — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Een score geef je alleen via "Bewerken" of "Vandaag gemaakt". | 🟡 | Sterren of een 0–10-schuif rechtstreeks op het detail. |
| 2 | 1 · alle | De ×-knop op tags in de editor is 32 px. | 🟡 | 44 px. |

OK: favoriet wisselt meteen, en score 9 en de notitie zijn bewaard en zichtbaar op de kaart. ![](ux-rapport/UC11-iphone-4-lijst.png)

### UC12: Kookmodus — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · iPhone | De stapbolletjes zijn 32 px en de tabs 40 px hoog. ![](ux-rapport/UC12-iphone-2-stap-1.png) | 🟡 | 44 px. |
| 2 | 2 · iPhone | "½" in het monospace-lettertype oogt heel klein. | 🟡 | Breuken in het gewone lettertype. |

OK:
- Grote tekst en rijen van 56 px.
- De afvinkingen blijven bewaard bij het wisselen van tab en na sluiten en heropenen (3/25). ![](ux-rapport/UC12-iphone-3-afvinkingen-behouden.png)
- ✕ om te sluiten.
- Na 2 min staat het scherm nog open.
- De wake lock is niet ondersteund in de testbrowser. Daardoor verscheen een duidelijke oranje melding. Op een echte iPhone niet getest.

### UC13: Zoeken op ingrediënt — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 3 · alle | Bij "durian": "Geen recepten die hierbij passen." met de knop **"Wis filters"**, terwijl het om een zoekterm gaat. De tellers springen naar "Alles 0 · Gegeten 0", wat lijkt alsof je geen recepten hebt. ![](ux-rapport/UC13-iphone-3-durian.png) | 🟡 | "Geen recept met 'durian'. Wis zoekterm". De tellers niet laten meespringen met de zoekterm. |

OK: "kip" en "kippenborst" geven allebei taco, wok en curry (de synoniemen werken).

### UC14: Filteren op tags en favorieten — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | De tellers op de chips (Italiaans 1, Eiwitrijk 1) houden geen rekening met andere gekozen filters. Pas onderaan zie je "Toon 0 recepten", zonder hint. ![](ux-rapport/UC14-iphone-2-italiaans-eiwitrijk-paneel.png) | 🟡 | De tellers live per combinatie laten meetellen, en chips die tot 0 leiden dimmen. |
| 2 | 2 · iPhone | Bij scrollen in het blad schijnt de kop "Maaltijd" door boven de kop "Filters/Sluiten". | 🟡 | De kop van het blad ondoorzichtig maken. |
| 3 | 3 · alle | Drie verschillende wisknoppen: "Wis alles", "Wis filters" en "Wis tags". | 🟡 | Overal "Wis filters". |
| 4 | 1 · alle | De chips zijn 40 px hoog en "Sluiten" is 38 px. | 🟡 | 44 px. |

OK: de actieve filters staan als chips boven de lijst, met ×. Na wissen zijn er weer 14 recepten.

### UC15: Auto-tags controleren en aanpassen — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Op het detail kun je auto-tags en eigen tags niet van elkaar onderscheiden. Het label "auto" staat alleen in "Bewerken". ![](ux-rapport/UC15-iphone-1-taco-tags.png) | 🟠 | Auto-tags met een stippelrand of een klein ✦, ook op het detail. |
| 2 | 2 · alle | Tags wijzigen kan alleen in het lange formulier. ![](ux-rapport/UC15-iphone-2-na-aanpassen.png) | 🟡 | Een tik op de tagrij in het detail opent een klein tagblad. |

OK: een auto-tag weghalen geeft "Weggehaald (1)" en die tag komt niet terug na opslaan en herladen. Een eigen tag "feestje" toegevoegd.

### UC16: "Wat kan ik maken?" — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | Het invoerveld "Wat heb je in huis?" is een onopgemaakt browserveld: 21 px hoog, met tekst van 13,3 px. Op een iPhone zoomt Safari in bij focus (< 16 px). ![](ux-rapport/UC16-iphone-3-resultaten-volledig.png) | 🟠 | Dezelfde stijl als de andere velden: 48 px hoog, 16 px tekst. |
| 2 | 3 · alle | De volgorde: de curry (3 ✓, 2 bijna, **18 ontbreken**) staat boven de taco (5 ontbreken) en de wok (6). | 🟠 | Sorteren op het minst aantal ontbrekende ingrediënten, of op het % dat je hebt. |
| 3 | 3 · alle | Elke kaart toont álle ontbrekende ingrediënten (bij de curry 18). | 🟡 | De eerste 5 tonen, met "+13 meer". |
| 4 | 2 · alle | "kipp" geeft als suggestie alleen "kippenbouillon". Kies je kippenborst, dan wordt de chip "kipfilet". | 🟡 | Ook synoniemen voorstellen, en de chip tonen zoals de gebruiker het typte. |
| 5 | 4 · alle | De drempel telt "bijna" mee (bij min. 5 staat de curry met 3 ✓ er nog), zonder uitleg. | 🟡 | "Minstens 5 (✓ of ≈)". |

OK: "kippenborst" matcht de wok; ✓ / ≈ / × zijn duidelijk; "Ontbrekende op lijst" werkt; de drempel werkt (2 → 5 resultaten, 5 → 1).

### UC17: Een week plannen — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 5 · alle | Verwijderen (via Wijzig → Verwijderen) gebeurt meteen, zonder bevestiging en zonder "Ongedaan maken". De boodschappenlijst heeft wel 5 s ongedaan maken. ![](ux-rapport/UC17-iphone-5-verwijderd.png) | 🟠 | Dezelfde balk als bij de lijst: "Gerecht verwijderd · Ongedaan maken". |
| 2 | 5 · alle | Verwijderen zit verstopt in "Wijzig" (2 tikken). | 🟡 | Ook vegen of een ×-icoon op het item. |
| 3 | 2 · alle | Na "Inplannen" vanuit de week verschijnt alleen klein "Bewaren…". Vanuit het detail krijg je wél "Ingepland: …". | 🟡 | Overal dezelfde bevestiging. |
| 4 | 1 · iPhone | Een lege week bestaat uit 7 kaarten met elk "+ Toevoegen": een lange scroll. ![](ux-rapport/UC17-iphone-1-week-leeg-volledig.png) | 🟡 | Lege dagen als één compacte regel ("Wo 16 dec · + Toevoegen"). |
| 5 | 2 · alle | Porties −/+ zijn 38 px, het moment-segment 40 px en "Sluiten" 38 px. ![](ux-rapport/UC17-iphone-2b-ingevuld.png) | 🟡 | 44 px. |

OK: een verticale daglijst met "vandaag" gemarkeerd. Plan in vanuit het detail (wo, lunch). Verplaatsen via Wijzig.

### UC18: Week kopiëren en navigeren — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | De volgende week toont "Week 52 · 21–27 dec". Een knop "Deze week" verschijnt pas als je weg bent, en dan schuift de layout. Nergens staat "volgende week". ![](ux-rapport/UC18-iphone-2a-volgende-week.png) | 🟡 | "Volgende week · 21–27 dec". "Deze week" vast naast de pijlen. |

OK: "1 gerecht gekopieerd naar volgende week."

### UC19: Boodschappenlijst genereren uit de week — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 3 · alle | Elke lijn herhaalt de volledige receptnamen met dag, bijvoorbeeld bij ui: "Taco's met kip en pico de gallo (ma) · Kippenwok met groenten en rijst (di) · Taco's … (di) · Shakshuka (wo) · omgerekend". Dat zijn tot 4 regels kleine tekst per item. ![](ux-rapport/UC19-iphone-3-lijst-volledig.png) | 🟠 | Kort: "3 recepten · ma–wo". De details staan al in het itemblad. |
| 2 | 3 · alle | "omgerekend" staat er ook bij gewoon geschaalde porties. | 🟡 | Alleen bij echte eenheidsomrekening. |
| 3 | 3 · alle | Verschillende namen: "look" op de lijst en "knoflook" in het recept, "stukje gember 1 stuk", "tomaten uit blik" voor tomatenblokjes. | 🟡 | De naam uit het recept gebruiken, of de woordenlijst nakijken. |
| 4 | 3 · alle | Wie binnen ±2 s na "Voeg toe" herlaadt, ziet de lijst even leeg. Het bewaren wacht ±2 s, maar in de app zelf ("Naar de lijst") is alles meteen zichtbaar. | 🟡 | De wachtende wijzigingen meteen in de toestelcopy zetten. |

OK:
- De dagen kiezen kan, met "niets gepland" uitgeschakeld.
- "Voeg 31 ingrediënten toe (17 nieuwe lijnen)".
- **"ui 2½ stuks + 150 g" staat op één lijn.**
- Gelijke eenheden worden opgeteld (kipfilet 1,15 kg).
- De vaste categorieën kloppen.
- Olijfolie (basisvoorraad) staat er niet op.

### UC20: Handmatig item toevoegen en categorie corrigeren — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Het veld "Iets toevoegen" heeft een grijze, afwijkende stijl. ![](ux-rapport/UC20-iphone-1b-wc-papier.png) | 🟡 | De standaard veldstijl. |
| 2 | 1 · alle | "wc-papier" komt in "Overige": er is geen categorie voor huishouden. | 🟡 | Een categorie "Huishouden & verzorging". |
| 3 | 2 · alle | Een categorie wijzigen kost 4 stappen: tik → blad → keuzelijst → Bewaren. ![](ux-rapport/UC20-iphone-2a-item-blad.png) | 🟡 | Categorieën als chips in het blad, die meteen bewaren. |

OK: "Je keuze wordt onthouden voor sojasaus." De melding "sojasaus staat nu bij Conserven." Na opnieuw genereren staat sojasaus nog altijd in Conserven. ![](ux-rapport/UC20-iphone-3-opnieuw.png)

### UC21: In de winkel (offline) — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 3–4 · alle | **Herladen terwijl je offline bent, en daarna weer online**: in 65 s gaat er geen enkel verzoek naar de server. De banner "Geen verbinding met de server" blijft staan en "Opnieuw proberen" doet niets. Pas na een tweede herlaadbeurt wordt gesynchroniseerd (dan 5 afgevinkt en 0 dubbels). ![](ux-rapport/UC21-iphone-4-herladen-offline.png) ![](ux-rapport/UC21-iphone-5-weer-online.png) | 🔴 | De sessie opnieuw controleren bij het `online`-event, bij "Opnieuw proberen" en elke 30 s. (In de code gelezen: `App.tsx` controleert de sessie maar één keer.) |
| 2 | 2–3 · alle | **Zonder herladen** offline gaan: er is geen offline-indicator, alleen "Bewaren…" dat blijft staan. ![](ux-rapport/UC21b-iphone-3-5-afgevinkt.png) | 🟠 | Een vaste kleine status: "Offline · 5 wijzigingen wachten" en daarna "Alles bewaard". |
| 3 | 3 · iPhone | Een afgevinkte lijn verdwijnt meteen naar de ingeklapte "In je kar". De volgende lijn springt 25–100 px omhoog, onder je duim. | 🟡 | 1 s doorstreept laten staan en dan zacht naar onder laten schuiven. |

OK:
- De service worker is actief en de lijst opent offline uit de toestelcopy.
- De 5 afvinkingen blijven bewaard na herladen.
- Zonder herladen: zodra het netwerk terug is, volgt meteen 1 commit, zonder dubbels.
- De rijen zijn 56 px hoog, goed te bedienen met één hand.

### UC22: Lijst delen en opruimen — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | "Lijst leegmaken" vraagt een native `confirm()` **én** geeft daarna 5 s "Ongedaan maken". ![](ux-rapport/UC22-iphone-2c-leeggemaakt.png) | 🟡 | Alleen ongedaan maken: dat is sneller en even veilig. |
| 2 | 2 · alle | "Afgevinkte verwijderen" zit binnen het ingeklapte "In je kar (3)". | 🟡 | Ook zichtbaar als de kar ingeklapt is. |
| 3 | 1 · alle | De gedeelde tekst laat de afgevinkte items weg, zonder dat te zeggen. | 💡 | "(3 items al in je kar, niet gedeeld)". |

OK: de gedeelde tekst is netjes opgemaakt per categorie ("Groenten & fruit / - ui 3½ stuks + 150 g …"). Zonder delen wordt de lijst naar het klembord gekopieerd, met "Gekopieerd: plak de lijst waar je wilt." Ongedaan maken werkt.

### UC23: Basisvoorraad instellen — **problemen** (instellingenscherm niet beschikbaar)

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | Er is **geen instellingenscherm**. De basisvoorraad zit in "Wat kan ik maken?", in een ingeklapt blok "Basisvoorraad (7): telt niet mee". Vanaf de boodschappenlijst kun je het niet vinden. ![](ux-rapport/UC23-iphone-1-basisvoorraad.png) | 🟠 | Een tandwiel op de boodschappenlijst met "Heb ik altijd" (dezelfde lijst), plus een link vanuit het blad "Maak boodschappenlijst". |
| 2 | 2 · alle | Op de lijst zelf zie je achteraf niet dat er iets is weggelaten. | 🟡 | Onderaan: "Niet op de lijst: olijfolie (basisvoorraad)". |

OK: olijfolie staat standaard in de basisvoorraad. In "Maak boodschappenlijst" staat subtiel "Niet op de lijst (basisvoorraad): olijfolie", met een tik om het toch toe te voegen. ![](ux-rapport/UC23-iphone-2-weggelaten-zichtbaar.png)

### UC24: Gezondere variant opvragen — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · iPhone | "Gezonder maken" is een tekstlink van 123×31 px helemaal onderaan (y = 2062 van 2297 px). Hij is discreet, maar je moet de hele pagina door. ![](ux-rapport/UC24-iphone-1b-knop.png) | 🟡 | Ook opnemen in het "⋯"-menu bovenaan (zie UC02-6), en 44 px hoog maken. |
| 2 | 3 · iPhone | De vaste voet (3 knoppen) neemt ±170 px in. Samen met de tabel zie je maar 1 ruiling. ![](ux-rapport/UC24-iphone-3b-voorstel.png) | 🟡 | Eén primaire knop, met de rest in een "⋯". |
| 3 | 3 · alle | Nieuwe ingrediënten (magere kwark, mager rundsgehakt) tonen "effect onbekend" en de tabel "onvolledig". Daardoor ontbreekt bij de pasta net het grootste effect. ![](ux-rapport/UC26-iphone-1-pasta.png) | 🟡 | Nieuwe ingrediënten automatisch koppelen via de bibliotheek of NEVO, of een knop "Koppel nu". |

OK:
- Het receptscherm zelf is onveranderd.
- Het blad toont "1 aanroep (nog 50 deze maand)".
- "Voorstel maken…" verschijnt als laadstaat.
- De tabel toont Origineel / Aangepast / Verschil per portie, en de ruilingen tonen origineel → nieuw, met effect en uitleg.

### UC25: Ruilingen aan- en uitzetten — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · iPhone | De tabel staat boven de ruilingen. Als je een schakelaar omzet, zie je de tabel niet (je moet scrollen). De schakelaar is een checkbox van 24 px; de hele rij is wel tikbaar. ![](ux-rapport/UC25-iphone-1-twee-uit.png) | 🟡 | Een vaste samenvattingsregel ("−74 kcal · +0 g eiwit per portie") boven de ruilingen. |
| 2 | 1 · alle | "Kleinere portie" staat standaard uit, zonder uitleg waarom. | 🟡 | "(optioneel)" bij de titel. |

OK: de waarden rekenen live mee (979 → 1.053 kcal, "± 0 kcal"). De verschillen staan in een neutrale tekstkleur, met een −-teken.

### UC26: Verboden ruiling en portiedrempel — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · alle | "1 voorstel weggelaten: verboden ruiling." zegt niet welke ruiling. | 💡 | "spaghetti → courgetti weggelaten (pasta blijft pasta)". |

OK:
- Pasta wordt **nooit** courgetti.
- Een kleinere portie wordt voorgesteld bij de pasta (1158 kcal) en het stoofvlees (1053 kcal). ![](ux-rapport/UC26-iphone-2-groot.png)
- Niet bij de wok (299 kcal). ![](ux-rapport/UC26-iphone-3-normaal.png)

### UC27: Variant opnieuw raadplegen, opslaan en inplannen — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | "Opslaan als eigen recept" springt naar het nieuwe recept zonder melding. De foto van het origineel wordt niet meegenomen. ![](ux-rapport/UC27-iphone-2-eigen-recept.png) | 🟡 | De melding "Opgeslagen als 'Spaghetti… (gezonder)'", en de foto meenemen. |
| 2 | 2 · alle | De verwijzing naar het origineel staat alleen als tekst in de notities. | 🟡 | Een klikbare regel "Gebaseerd op: Spaghetti met romige gehaktsaus" onder de titel. |

OK:
- Bij heropenen verschijnt het bewaarde voorstel meteen, **zonder nieuwe AI-aanroep** (+0).
- Het nieuwe recept heeft de tag "Gezondere variant" en aangepaste ingrediënten.
- "Plan deze versie in" kiest vooraf "Gezondere versie", en de week toont "2 porties · gezonder".
- De boodschappenlijst bevat magere kwark en mager rundsgehakt, en geen room. ![](ux-rapport/UC27-iphone-3c-lijst.png)

### UC28: AI-limiet bereikt — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1–2 · alle | "De AI-limiet van deze maand is bereikt (3 van 3)", zonder datum. In het blad staat "AI niet beschikbaar: …", wat als een fout klinkt. ![](ux-rapport/UC28-iphone-2-gezonder.png) | 🟡 | "Je AI-tegoed is op tot 1 januari. Handmatig werkt gewoon." |
| 2 | 1 · alle | "Screenshots kiezen" blijft actief, terwijl screenshots alleen met AI kunnen. ![](ux-rapport/UC28-iphone-1a-import.png) | 🟡 | Uitschakelen, met de uitleg erbij. |

OK: de knop wordt "Verwerken" (zonder AI), dus handmatig importeren blijft mogelijk. De rest van de app werkt zonder fouten.

### UC29: Server slaapt (koude start) — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | 45 s lang alleen "Aanmelding controleren…" met een kleine spinner (na 1, 10 en 40 s hetzelfde). ![](ux-rapport/UC29-iphone-a-10s.png) | 🟠 | Na 3 s: "De server wordt gewekt; dit kan tot een minuut duren." |
| 2 | 2 · alle | Geeft de server een fout tijdens het wekken (502), dan staat er "Aanmelden niet beschikbaar. Controleer de authenticatie-instellingen van de server.". Dat is misleidend, en er is geen knop om opnieuw te proberen. ![](ux-rapport/UC29-iphone-b-502.png) | 🟠 | Een 5xx-fout vriendelijk tonen ("De server start nog op") en automatisch opnieuw proberen, met een knop "Opnieuw proberen". |
| 3 | 2 · alle | Tijdens het laden toont de boodschappenlijst al "Niets te halen" en "De lijst is leeg". De andere pagina's tonen "Live gegevens laden…" (dashboardtaal). ![](ux-rapport/LAAD-iphone-boodschappen-600ms.png) | 🟡 | "Lijst laden…" en "Recepten laden…". |

OK: een eerder bewaarde boodschappenlijst opent meteen uit de toestelcopy: "Bewaard op dit toestel · … De server wordt gewekt…". ![](ux-rapport/UC29-iphone-c-lijst-1s.png)

### UC30: Netwerkfout bij opslaan — **OK**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 2 · alle | De tekst is technisch en lang: "Verwerp "Gewijzigd: Salade zoals bij oma (aangepast)"". Zonder netwerk staat er alleen "Opslaan mislukt.". ![](ux-rapport/UC30-iphone-1-fout-503.png) | 🟡 | "Niet bewaard: je bent offline." met de knoppen "Opnieuw proberen" en "Wijziging weggooien". |
| 2 | 2 · alle | Er is geen automatische nieuwe poging (de week en de lijst doen dat wel). | 💡 | Opnieuw proberen bij het `online`-event. |

OK: je wijzigingen blijven zichtbaar en bewaard, ook na herladen. "Opnieuw proberen" bewaart de titel en de notitie.

### UC31: Grote tekst en smalle schermen — **problemen**

| # | Stap · viewport | Wat ik zag | Ernst | Voorstel |
|---|---|---|---|---|
| 1 | 1 · zoom 150 % | Bij 150 % zoom op een iPhone (260 css-px breed) zorgt `body { min-width: 320px }` overal voor horizontale scroll. De rechterkant is afgesneden: "Sluiten", de tab "Boodschappen", de +-knop en de receptnamen. In het blad "Maak boodschappenlijst" valt de inhoud over de knop. ![](ux-rapport/UC31z-zoom150-uc21-lijst.png) ![](ux-rapport/UC31z-zoom150-lijst-maken-blad.png) | 🟠 | De `min-width` verlagen of weghalen, en de schermen testen op 260 px. |
| 2 | 1 · 150 % tekst | Een grotere lettergrootte van de browser doet niets: alle tekst staat in vaste px (h1 26 px, h3 18 px, small 13 px). ![](ux-rapport/UC31-iphone-150-uc02-lijst.png) | 🟠 | Lettergroottes in `rem`. |
| 3 | 2 · 320 px | Geen horizontale scroll en geen overlap. ![](ux-rapport/UC31-smal-uc21-lijst.png) Wel blijven dezelfde kleine tikdoelen terugkomen: tabs 40 px, "Wat kan ik maken?" 38 px, "Delen" en "Lijst leegmaken" 38 px. | 🟡 | Zie §4.2. |

---

## 4. Overkoepelende UX-verbeteringen

1. **Eén patroon voor feedback en verwijderen.**
   - Na elke bewaaractie een korte melding ("Bewaard", "Ingepland", "Opgeslagen als …").
   - Bij elke destructieve actie een balk "… · Ongedaan maken" (5 s), zoals nu al op de boodschappenlijst.
   - Alle native `confirm()`-vensters vervangen door een eigen dialoog.
   - Gaat over: UC03, UC07, UC09, UC17, UC22 en UC27.
2. **Tikdoelen en kleine tekst: één norm van 44 px.**
   - Deze elementen komen steeds terug:
     - segmentknoppen en tabs (40 px);
     - chips (40 px);
     - "Sluiten" in bladen (38 px);
     - −/+ in de weekplanning (38 px);
     - "Delen" en "Lijst leegmaken" (38 px);
     - stapbolletjes en tag-× (32 px);
     - de topbar (32–36 px);
     - de link "Gezonder maken" (31 px);
     - de labels van de tabbalk (11 px).
   - Eén gedeelde minimale hoogte in de CSS lost het merendeel op.
3. **Synoniemen en namen overal hetzelfde.**
   - Zoeken, "Wat kan ik maken?" en de boodschappenlijst kennen "kippenborst = kipfilet"; de macro's niet.
   - De boodschappenlijst gebruikt andere namen dan het recept ("look" en "knoflook").
   - Eén gedeelde naam- en synoniemenlaag maakt de macro's betrouwbaarder.
4. **Eén statuscomponent voor verbinding.**
   - "Offline · n wijzigingen wachten", "Server wordt gewekt…", "Alles bewaard ✓".
   - Overal dezelfde plaats en dezelfde woorden.
   - De sessie opnieuw controleren zodra de verbinding terug is (UC21, UC29, UC30).
5. **Lange schermen opdelen.**
   - De importreview, de editor en het detail zijn lange muren met veel knoppen.
   - Inklapbare blokken, een vaste actiebalk onderaan, en minder knoppen bovenaan ("⋯"-menu).
6. **Herkomstlabels rustiger en uitlegbaar.**
   - Maximaal één label per regel, dat je kunt aantikken voor uitleg.
   - Een visueel verschil tussen laag, midden en hoog.
7. **Schaalbare typografie.** Lettergroottes in `rem` en geen `min-width: 320px`, zodat zoom en grote tekst werken (UC31).
8. **Woordkeuze.** Technische of generieke teksten vervangen:
   - "data-repository op GitHub; elke wijziging is een commit";
   - "Live gegevens laden…";
   - "Controleer de authenticatie-instellingen";
   - "Verwerp "Gewijzigd: …"".

   En de wisknoppen gelijktrekken: "Wis filters", "Wis alles" en "Wis tags".

---

## 5. Beperkingen van deze test

**Browser.** Chromium, geen echte Safari op iOS. Deze dingen kon ik daardoor niet echt testen:
- het iOS-toetsenbord: benaderd door het venster te verkleinen tot 450 px hoogte;
- de wake lock in de kookmodus;
- het in- en uitzoomen bij focus in velden < 16 px;
- het "terugvegen".

**Zoom.** 150 % zoom is nagebootst als een schermbreedte van 260 css-px. 150 % tekst is nagebootst via de lettergrootte van `html`.

**Server.** Geen echte AI en geen echte Render-server. Dit was nagebootst met dezelfde servermodules:
- de AI-antwoorden;
- de site van Dagelijkse Kost;
- de koude start (45 s vertraging, of een 502-fout).

De kwaliteit van echte Gemini-antwoorden en echte Render-wektijden zijn dus niet getest.

**Testdata.** Alle macro's zijn verzonnen testwaarden; de getallen in de screenshots zijn geen echte voedingswaarden.

**Contrast.** De controle was automatisch, op een steekproef (lijst, detail en week in 3 van de 6 paletten).

---

## 6. Opgelost (branch `claude/recepten-ux-fixes`)

Alle bevindingen hieronder zijn aangepakt; de regels staan in `docs/recepten.md` §18 (BR-REC-95 tot 105). Hertest met dezelfde Playwright-scripts en dezelfde testdata:

| Use case | Was | Nu (hertest) |
|---|---|---|
| UC21 🔴 offline in de winkel | Na herladen zonder netwerk en weer online bleven de vinkjes op het toestel; pas herladen hielp. | 5 vinkjes offline → herladen → online: na enkele seconden 5 afgevinkt op de server, 1 bewaring, geen dubbele lijnen, zonder herladen. |
| UC29 koude start | 40 s "Aanmelding controleren…"; een 502 gaf "Controleer de authenticatie-instellingen". | Na 3 s "De server wordt gewekt…"; een 502 toont "Even geduld" met "Opnieuw proberen" en probeert het zelf opnieuw. |
| UC08 kippenwok | Kippenborst telde niet mee: 27 %, 6,5 g eiwit per portie. | Kippenborst → kipfilet (synoniem). Een bewaard recept biedt "Macro's bijwerken": 62 %, 52,5 g eiwit (de rest kent de testbibliotheek niet). |
| UC03 hoeveelheid aanpassen | "spinazie" werd "spinach" (handmatig). | Naam, vertaling en koppeling blijven; kaas in cups wordt gram (geschat). Unit-tests. |
| UC17 week | Verwijderen zonder ongedaan maken, alleen via "Wijzig". | × op elk gerecht, melding met "Ongedaan maken"; na ongedaan maken 2 gerechten op de server, anders na 5 s verwijderd. |
| UC31 smal scherm / grote tekst | Horizontale scroll op 260 px, tikdoelen 24–38 px, tabbalk 11 px, px-lettergroottes. | Geen horizontale scroll op 260/320/390 px en bij 150 % tekst; knoppen ≥ 44 px; tabbalk 13 px; rem. |
| UC01–02, UC07, UC14–16, UC19–20, UC22–24, UC27 | Zie §3. | Eén knop "Recept toevoegen", lege staat, compacte lijst met kcal, detail met "⋯", één herkomstlabel met uitleg bij tik, inklapbare review, eigen dialogen, Instellingen-scherm, kortere bronregels, "Huishouden & verzorging", vertaalde stappen (AI), eigen recept met foto en "Gebaseerd op". |

Nog steeds niet getest (zie §5): echte Safari op iOS, echte Gemini-antwoorden en een echte Render-wektijd.
