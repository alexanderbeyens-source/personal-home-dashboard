# Use cases Recepten (Northstar): UX/UI-testscenario's

Dit bestand beschrijft hoe ik (Alexander) de tab "Recepten" gebruik.
Claude Code doorloopt elke use case stap voor stap als gebruiker en rapporteert visuele bugs en verbeterpunten voor de UX/UI.

---

## 0. Instructies voor Claude Code

### Werkwijze
1. Lees dit hele bestand eerst. Bevat de app een functie nog niet (bv. v2 nog niet gebouwd), markeer de use case dan als **"Niet beschikbaar"** en ga door.
2. Start de app lokaal en doorloop elke use case met **Playwright**. Neem bij elke stap een screenshot.
3. Test elke use case in deze viewports:
   - **iPhone**: 390 × 844 (primair; hier ligt de focus)
   - **iPad**: 820 × 1180
   - **Desktop**: 1440 × 900
4. Gebruik **testdata** (zie §0.3), niet mijn echte recepten.
5. **Mock alle AI-calls** met realistische vaste antwoorden. Deze tests mogen geen AI-kosten maken.
6. **Pas nog niets aan.** Lever eerst het rapport op (§0.4). Na mijn goedkeuring werk je de fixes uit in een aparte branch + PR.

### Checklist bij elke stap
- **Layout**: geen horizontale scroll op gsm, niets dat overlapt of buiten beeld valt, geen afgekapte tekst zonder "…".
- **Tikdoelen**: knoppen en checkboxen minstens 44 × 44 px, en niet te dicht bij elkaar.
- **Toetsenbord (gsm)**: het toetsenbord bedekt het actieve invoerveld of de bevestigingsknop niet.
- **Staten**: elke lijst of elk scherm heeft een duidelijke lege staat, laadstaat en foutstaat. Nergens een leeg wit scherm.
- **Feedback**: na elke actie zie je wat er gebeurde (opgeslagen, verwijderd, mislukt). Destructieve acties zijn ongedaan te maken of vragen bevestiging.
- **Herkomstlabels** (bron / omgerekend / geschat + betrouwbaarheid / handmatig): zichtbaar en begrijpelijk, maar ze maken het scherm niet druk.
- **Taal**: alles in correct Nederlands, overal dezelfde termen (bv. niet "portie" en "persoon" door elkaar), geen Engelse resten.
- **Consistentie**: dezelfde actie ziet er overal hetzelfde uit (kleur, plaats, icoon).
- **Toegankelijkheid**: voldoende contrast, en de app blijft bruikbaar met 150 % tekstgrootte.
- **Snelheid**: merkbare wachttijd (> 300 ms) toont een laadindicator.

### 0.3 Testdata
Maak een fixture-set van minstens 12 recepten, met:
- 2 recepten met **imperiale eenheden** (cups, oz, tbsp, °F)
- 2 recepten met **ontbrekende info** (geen porties, geen hoeveelheden), dus met veel "geschat"-velden
- 1 recept met een **heel lange titel** (> 80 tekens) en 1 met **25+ ingrediënten**
- 1 recept **zonder foto**
- recepten uit verschillende keukens (Mexicaans, Italiaans, Aziatisch, Belgisch) en maaltijdmomenten
- 2 recepten die **hetzelfde ingrediënt in andere eenheden** gebruiken (bv. "1 ui" en "150 g ui")
- 1 recept met een **grote portie** (> 900 kcal per portie)
- 1 pastagerecht (om de verboden ruiling te testen)
- synoniemen: "kipfilet" in het ene recept en "kippenborst" in het andere

### 0.4 Rapportformaat
Lever één rapport op (`docs/ux-rapport.md`) met:
1. **Samenvatting**: top 5 belangrijkste bevindingen.
2. **Per use case**: status (OK / problemen / niet beschikbaar), en per bevinding:
   - stap + viewport
   - wat je zag (met screenshotpad)
   - ernst: 🔴 blokkerend / 🟠 storend / 🟡 cosmetisch / 💡 verbeteridee
   - concreet voorstel om het op te lossen
3. **Overkoepelende UX-verbeteringen**: patronen die in meerdere use cases terugkomen.

---

## 1. Basis en navigatie

### UC01: Eerste bezoek (lege app)
**Voorwaarde:** geen recepten in de app.
1. Log in en open de tab "Recepten".
2. Bekijk de lege staat.
3. Tik op de belangrijkste actie in de lege staat.

**Verwacht:** de lege staat legt kort uit wat de tab doet en heeft één duidelijke knop "Recept toevoegen".
**Let op:** voelt het als een uitnodiging, niet als een fout?

### UC02: Door de receptenlijst bladeren
**Voorwaarde:** testdata geladen.
1. Open "Recepten" en scroll door de hele lijst.
2. Bekijk de receptkaarten: foto, titel, tags, kcal per portie.
3. Open het recept zonder foto en daarna het recept met de lange titel.
4. Ga terug naar de lijst.

**Verwacht:** de kaarten zijn even hoog en netjes uitgelijnd, er is een nette placeholder zonder foto, en de lange titel wordt mooi afgekapt. Na "terug" sta je op dezelfde scrollpositie.

---

## 2. Importeren

### UC03: Import door een Instagram-caption te plakken
1. Tik op "Recept toevoegen" en kies "Tekst plakken".
2. Plak een caption met emoji's, hashtags en imperiale eenheden (cups, tbsp).
3. Start de import (AI gemockt).
4. Bekijk de reviewstap.
5. Pas één hoeveelheid aan en sla op.

**Verwacht:** emoji's en hashtags zijn weg, cups/tbsp zijn omgerekend naar g/ml met het label "omgerekend", ontbrekende info heeft het label "geschat" met een betrouwbaarheidsniveau, en het aangepaste veld krijgt "handmatig". Na het opslaan zie je een bevestiging en kom je op het receptdetail.
**Let op:** is de reviewstap op gsm overzichtelijk, of is het één lange muur van velden?

### UC04: Import via screenshots (meerdere)
1. Kies "Screenshot uploaden".
2. Selecteer 3 screenshots.
3. Verwijder er één vóór de import.
4. Start de import en doorloop de reviewstap.

**Verwacht:** je ziet thumbnails van de gekozen beelden, verwijderen is makkelijk, en de upload- en verwerkingsvoortgang is zichtbaar.

### UC05: Import via een link van Dagelijkse Kost
1. Kies "Link plakken" en plak een receptlink van Dagelijkse Kost.
2. Start de import en review het resultaat.

**Verwacht:** de bron/link is opgeslagen en aanklikbaar op het receptdetail.

### UC06: Import via een Instagram- of TikTok-link die mislukt
1. Plak een Instagram- of TikTok-link waarvan de inhoud niet op te halen is.
2. Bekijk de foutmelding.
3. Volg de voorgestelde alternatieve route.

**Verwacht:** een vriendelijke, begrijpelijke melding, met een directe knop naar "Tekst plakken" of "Screenshot uploaden". De link blijft bewaard als bron.
**Let op:** geen technische foutcodes, en de gebruiker hoeft niets opnieuw in te geven.

### UC07: Import annuleren
1. Begin een import en ga tot de reviewstap.
2. Tik op "Terug" of "Annuleren".

**Verwacht:** de app vraagt of je je wijzigingen wil verwerpen, en er wordt niets half opgeslagen.

---

## 3. Recept bekijken en gebruiken

### UC08: Receptdetail met herkomstlabels
1. Open een recept met veel geschatte velden.
2. Bekijk de ingrediënten, stappen en macro's.
3. Tik op een label "geschat" voor uitleg.
4. Wissel tussen macro's per portie en per 100 g.

**Verwacht:** de labels zijn duidelijk maar subtiel, de uitleg is kort, en de macroweergave is in één oogopslag te begrijpen.
**Let op:** domineren de labels het scherm? Is het verschil tussen "geschat (laag)" en "geschat (hoog)" visueel duidelijk?

### UC09: Waarde overschrijven
1. Pas op het receptdetail een geschatte hoeveelheid aan.
2. Sla op.

**Verwacht:** het label wordt "handmatig" en de macro's worden direct herberekend.

### UC10: Porties schalen
1. Zet een recept van 4 naar 1 portie en daarna naar 6 porties.
2. Bekijk de hoeveelheden en macro's.

**Verwacht:** live herberekening, logische afronding (geen "0,333 ui" of "2,6667 g"), en stuks die leesbaar blijven (bv. "½ ui").

### UC11: Score, notities en favoriet
1. Geef een recept een score.
2. Voeg een notitie toe.
3. Markeer het als favoriet.
4. Ga terug naar de lijst en controleer.

**Verwacht:** alles wordt bewaard en de favoriet is zichtbaar in de lijst.

### UC12: Kookmodus
1. Open de kookmodus vanuit een recept.
2. Vink 3 ingrediënten af en loop door de stappen.
3. Wacht 2 minuten zonder iets aan te raken.
4. Verlaat de kookmodus.

**Verwacht:** grote leesbare tekst, het scherm blijft aan, en afgevinkte items blijven afgevinkt tijdens de kookmodus. Er is een duidelijke uitweg.
**Let op:** is dit met natte of vuile handen bruikbaar (grote tikzones)?

---

## 4. Terugvinden

### UC13: Zoeken op ingrediënt
1. Zoek op "kip".
2. Zoek op "kippenborst" (synoniem van kipfilet).
3. Zoek op iets dat niet bestaat ("durian").

**Verwacht:** beide zoekopdrachten vinden kiprecepten, en zonder resultaten verschijnt een duidelijke lege staat met een voorstel.

### UC14: Filteren op tags en favorieten
1. Filter op "Italiaans".
2. Voeg de filter "eiwitrijk" toe.
3. Zet "enkel favorieten" aan.
4. Wis alle filters.

**Verwacht:** de actieve filters zijn zichtbaar en elk apart te verwijderen, je ziet het aantal resultaten, en "alles wissen" werkt.
**Let op:** neemt de filterbalk op gsm te veel schermruimte in?

### UC15: Auto-tags controleren en aanpassen
1. Open het tacorecept en controleer de tag "Mexicaans" met het label "auto".
2. Verwijder een auto-tag en voeg zelf een tag toe.

**Verwacht:** je ziet duidelijk het verschil tussen auto-tags en eigen tags, en een verwijderde auto-tag komt niet terug.

### UC16: "Wat kan ik maken?"
1. Open "Wat kan ik maken?".
2. Duid 5 ingrediënten aan via zoeken (o.a. "kippenborst").
3. Bekijk de resultaten (minimum 3 matches).
4. Zet de drempel op 2 en daarna op 5.
5. Open het best scorende recept.

**Verwacht:** de resultaten zijn gesorteerd op beste match, en per recept zie je welke ingrediënten je hebt en welke ontbreken. De synoniemen werken. Bij 0 resultaten krijg je een duidelijke melding en een voorstel om de drempel te verlagen.
**Let op:** is ingrediënten selecteren op gsm snel, of moet je te veel tikken en scrollen?

---

## 5. Weekplanning en boodschappenlijst (v2, fase 1)

### UC17: Een week plannen
1. Open de weekplanning (huidige week).
2. Voeg een recept toe op maandag, diner, 2 porties.
3. Plan vanuit een receptdetail via "Plan in" een recept op woensdag, lunch.
4. Verplaats het maandagrecept naar dinsdag.
5. Verwijder één item.

**Verwacht:** de weekplanning is overzichtelijk op gsm (verticale daglijst), elke actie geeft feedback, en het verwijderen is ongedaan te maken.

### UC18: Week kopiëren en navigeren
1. Kopieer de huidige week naar de volgende week.
2. Navigeer naar de volgende week en terug.

**Verwacht:** het is duidelijk welke week je bekijkt, en er is een snelle weg terug naar "deze week".

### UC19: Boodschappenlijst genereren uit de week
1. Tik in de weekplanning op "Maak boodschappenlijst".
2. Kies enkel maandag tot woensdag.
3. Bekijk de lijst.

**Verwacht:**
- "1 ui" en "150 g ui" staan op één lijn met beide hoeveelheden.
- Identieke eenheden zijn opgeteld.
- De items zijn gegroepeerd per vaste categorie.
- Per lijn zie je voor welke recepten of dagen het item nodig is, zonder dat het druk wordt.
- Items uit de basisvoorraad staan er niet op.

### UC20: Handmatig item toevoegen en categorie corrigeren
1. Voeg "wc-papier" toe.
2. Verplaats een verkeerd gecategoriseerd ingrediënt naar de juiste categorie.
3. Genereer de lijst opnieuw.

**Verwacht:** de categoriecorrectie wordt onthouden.

### UC21: In de winkel (offline)
1. Open de boodschappenlijst.
2. Zet het netwerk uit (Playwright offline-modus).
3. Vink 5 items af en herlaad de pagina.
4. Zet het netwerk weer aan.

**Verwacht:** de lijst werkt volledig offline, de afvinkingen blijven bewaard na het herladen, en synchroniseren gebeurt zonder fouten of dubbele items. Een kleine indicator toont "offline" of "gesynchroniseerd".
**Let op:** zakken afgevinkte items vlot naar onderen zonder te verspringen? Zijn de tikdoelen groot genoeg om in de winkel met één hand te gebruiken?

### UC22: Lijst delen en opruimen
1. Tik op "Delen" (en test ook de fallback "Kopiëren").
2. Tik op "Afgevinkte verwijderen" en daarna op "Lijst leegmaken".

**Verwacht:** de gedeelde tekst is netjes opgemaakt per categorie. "Lijst leegmaken" vraagt bevestiging of is ongedaan te maken.

### UC23: Basisvoorraad instellen
1. Open de instellingen en voeg "olijfolie" toe aan "heb ik altijd".
2. Genereer een boodschappenlijst met een recept met olijfolie.

**Verwacht:** olijfolie staat niet op de lijst, en het is ergens subtiel zichtbaar dat er items zijn weggelaten.

---

## 6. Gezondere variant (v2, fase 2)

### UC24: Gezondere variant opvragen
1. Open een recept en controleer dat het receptscherm zelf niet veranderd is (geen badge, geen extra blok).
2. Tik op de discrete knop "Gezonder maken".
3. Bekijk het paneel.

**Verwacht:** het paneel of de bottom sheet opent vlot, met een lijst van ruilingen (origineel → alternatief, uitleg en effect) en een vergelijking van de macro's per portie.
**Let op:** is de knop vindbaar, maar niet opdringerig? Is het paneel op gsm goed scrollbaar en makkelijk te sluiten?

### UC25: Ruilingen aan- en uitzetten
1. Zet 2 ruilingen uit.
2. Bekijk de vergelijking.

**Verwacht:** de vergelijking rekent live mee, en de verschillen (bv. −120 kcal) zijn duidelijk en kleurneutraal.

### UC26: Verboden ruiling en portiedrempel
1. Vraag een variant op voor het pastagerecht.
2. Vraag een variant op voor het recept met de grote portie (> 900 kcal).
3. Vraag een variant op voor een recept met een normale portie.

**Verwacht:** de pasta wordt nooit vervangen door groentepasta. Een kleinere portie wordt enkel voorgesteld bij het grote recept, niet bij het normale.

### UC27: Variant opnieuw raadplegen, opslaan en inplannen
1. Sluit het paneel en open het opnieuw.
2. Tik op "Opslaan als eigen recept".
3. Plan de aangepaste versie in de weekplanning in en genereer de boodschappenlijst.

**Verwacht:** het bewaarde voorstel verschijnt direct (geen nieuwe AI-call). Het opgeslagen recept heeft de tag "gezondere variant" en verwijst naar het origineel. De boodschappenlijst gebruikt de aangepaste ingrediënten.

---

## 7. Randgevallen en fouten

### UC28: AI-limiet bereikt
**Voorwaarde:** simuleer een bereikte maandlimiet.
1. Probeer een import via een screenshot.
2. Probeer een gezondere variant op te vragen.
3. Gebruik de rest van de app.

**Verwacht:** een duidelijke, niet-alarmerende melding met uitleg ("limiet bereikt tot [datum]"). Handmatig invoeren blijft mogelijk en alle andere functies werken.

### UC29: Server slaapt (cold start op Render)
1. Simuleer een trage eerste respons (30-60 s).
2. Open de app.

**Verwacht:** een laadstaat met een geruststellende tekst. Er staat geen leeg scherm en er komt geen timeout-fout. Waar mogelijk zie je al lokaal bewaarde data (vooral de boodschappenlijst).

### UC30: Netwerkfout bij opslaan
1. Bewerk een recept.
2. Zet het netwerk uit en sla op.

**Verwacht:** een duidelijke melding, je wijzigingen gaan niet verloren, en er is een knop om opnieuw te proberen.

### UC31: Grote tekst en smalle schermen
1. Herhaal UC02, UC08 en UC21 met 150 % tekstgrootte.
2. Herhaal ze op een viewport van 320 px breed.

**Verwacht:** alles blijft leesbaar en bruikbaar, zonder overlappende knoppen of afgekapte labels.
