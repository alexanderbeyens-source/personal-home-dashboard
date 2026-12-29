# UX/UI-revisie Northstar: eindcontrole (fase 5)

**Datum:** 17 december 2026 · **Getest op:** `main` b6e4ac2 (alle PR's tot en met 72) · **Vergeleken met:** `main` 49d3f90, de versie waarop de audit gebeurde (`docs/ux-audit-northstar.md`, terug te lezen in de geschiedenis op commit `45e0980`) · **Code aangepast:** nee. Dit verslag bevat alleen resultaten en open punten.

---

## 1. In het kort

- **Alle 27 auditpunten zijn aangepakt.** 24 zijn volledig opgelost. 3 zijn grotendeels opgelost, met een kleine rest (zie §4).
- **Toegankelijkheid (axe-core, WCAG 2.2 AA):** van 21 problemen naar **0**. Gemeten op 24 schermen × 9 breedtes.
- **Kleurcontrast:** in alle 6 thema's haalt alle tekst nu minstens 4,5:1. Er zijn 0 afwijkingen op 25 schermen.
- **Zijwaarts scrollen:** van 20 naar 5 gevallen. De 5 die overblijven komen alleen voor op extreem smalle schermen (260 px) of met 150 % tekst op 320 px. Het gaat om drie formulieren.
- **Verspringen tijdens het laden:** het Overzicht op de iPhone ging van 0,26 naar 0,01. Onder 0,1 geldt als "goed".
- **iPhone-zoom bij invoervelden:** geen enkel veld kleiner dan 16 px meer (vroeger 7).
- **Tekst kleiner dan 13 px:** 0 (vroeger 23 soorten).
- **Opstarten:** de app is bij de eerste keer laden 630 KB → 406 KB. Recepten, Bakken en FPL laden pas als je ze opent. De lettertypes komen uit Northstar zelf: Google ziet je bezoeken niet meer, en ze werken ook offline.
- **4 nieuwe open punten** kwamen bij deze controle boven (§5). Geen enkel punt is blokkerend.

## 2. Hoe ik getest heb

- **Opstelling:** de echte productiebuild en de echte server, lokaal in deze cloudomgeving. Er is niets uitgerold en er zijn geen echte accounts gebruikt.
- **Testsessies:** één testsessie voor de eigenaar en één voor de tweede (Google-)gebruiker. Ze werken alleen lokaal.
- **Data:**
  - weer, nieuws en sport kwamen live van de gewone bronnen;
  - taken, agenda, recepten, nieuwsbrief, FPL, gezondheid en boeken gebruikten testgegevens. Die zijn niet in de code opgenomen.
- **Breedtes:** 260, 320, 375, 390 en 430 px; iPhone liggend (844×390); iPad staand (768) en liggend (1024 en 1180); en 1280, 1440 en 1920 px. Daarbovenop telkens een controle met 150 % tekst.
- **Hulpmiddelen:** Playwright met Chromium en axe-core. Beide zijn gratis en draaien alleen tijdens het testen, niet in de app.
- **Grenzen** (hetzelfde als bij de audit):
  - Er is geen echte Safari en geen echte iPhone. Safari-gedrag is nagebootst met Chromium.
  - VoiceOver, het schermtoetsenbord en de verdwijnende werkbalk van Safari kon ik niet echt testen. Zie de checklist in §6.

## 3. Voor en na

**Overzicht op iPhone (390 px).** De mascottes staan niet meer in de bovenbalk. De tabbalk is nu Overzicht · Taken · Recepten · Sport · Meer. De ↻-knoppen staan alleen nog bij live gegevens, en de meer-links hebben één stijl ("Volledige voorspelling →").

![](ux-eindrapport/01-overzicht-iphone.png)

**Sport op iPhone.** De stand past in de kaart, de competitieknoppen lopen niet meer uit beeld en "Volgend" staat onder de naam.

![](ux-eindrapport/02-sport-iphone.png)

**Overzicht op iPad liggend (1024 px).** Twee kolommen in plaats van één lange kolom. Het Overzicht is daardoor 6.685 → 3.889 px lang.

![](ux-eindrapport/03-overzicht-ipad.png)

**Overzicht op een breed scherm (1920 px).** De inhoud staat links, naast de zijbalk, in plaats van als blok in het midden.

![](ux-eindrapport/04-overzicht-1920.png)

## 4. Elk auditpunt opnieuw gecontroleerd

✅ = opgelost en opnieuw gemeten. ◐ = grotendeels opgelost, met een kleine rest.

| # | Auditpunt | Resultaat | Hoe gecontroleerd |
|---|---|---|---|
| 1 | iPhone zoomt in bij velden | ✅ Alle velden zijn 16 px | Alle schermen gemeten: 0 velden < 16 px (vroeger 7) |
| 2 | Sport past niet op iPhone | ✅ | Geen zijwaarts scrollen meer van 260 tot 1920 px; zie beeld 2 |
| 3 | Grote tekst en smalle schermen | ◐ Tabbladen splitsen nooit meer. Zijwaarts scrollen: 20 → 5 gevallen | De rest staat in §5, punt A |
| 4 | Foutmeldingen spreken zichzelf tegen | ✅ | Alle 25 schermen met een serverfout: per kaart één blok en één knop "Opnieuw proberen", nooit een lege tekst ernaast, geen Engelse foutteksten |
| 5 | Inhoud verspringt tijdens laden | ◐ Overzicht 0,26 → 0,01 (iPhone) en 0,23 → 0,02 (computer); Sport 0,48 → 0,01; Recepten 0,15 → 0 | Alleen Economie zit nog net boven 0,1 (zie §5, punt C) |
| 6 | Overzicht te lang op iPhone (keuze A1) | ◐ 7.326 → 6.008 px: van ±8,7 naar ±7 schermen | Korter, maar minder dan de ±50 % die ik vooraf schatte (zie §5, punt D) |
| 7 | Tabbalk (keuze B2) | ✅ | Sport: 1 tik (was 2). Boodschappen: 2 tikken (was 3); voor de tweede gebruiker 1 tik. Mijn schatting van 1 tik in de audit was te optimistisch: Boodschappen is een onderdeel van Recepten |
| 8 | Leesvolgorde wijkt af van wat je ziet | ✅ | Op alle breedtes volgen VoiceOver en het toetsenbord nu de zichtbare volgorde |
| 9 | Rijen knoppen vallen rechts weg | ✅ | Ze lopen nu over twee regels (zie beeld 2) |
| 10 | ↻ op elke kaart (keuze C1) | ✅ | Alleen nog bij kaarten met live gegevens |
| 11 | Sessie verlopen | ✅ Uitleg + terug naar dezelfde pagina | Volledige aanmeldronde met een nagebootste GitHub-aanmelding: je komt terug op /sport/nba, /recepten/boodschappen en /. Pogingen om je naar een andere site te sturen blijven op Northstar |
| 12 | Dubbele navigatie (tweede gebruiker) | ✅ | De tweede gebruiker komt altijd op Recepten uit en ziet alleen de tabbalk |
| 13 | Elke Recepten-pagina heet "Recepten" | ✅ | Eigen titels: Week, Boodschappen, Instellingen … |
| 14 | Geen gedeelde stijl voor velden en knoppen | ✅ | Eén set velden en knoppen, met een duidelijke uitgeschakelde stand |
| 15 | Geen vaste maten, tekst < 13 px | ✅ | 0 tekstsoorten < 13 px (vroeger 23); behalve tabbalklabels (bewuste uitzondering, minimaal 10 px) |
| 16 | FPL toegankelijkheid | ✅ | axe: 0 problemen |
| 17 | Contrast in thema "Zand" | ✅ | Alle 6 thema's: 0 afwijkingen |
| 18 | Informatie alleen bij muisaanwijzer | ✅ | "Bijgewerkt"-tijd zichtbaar, en een uitleg van de afkortingen onder de tabellen |
| 19 | Traag opstarten, lettertypes via Google | ✅ | 630 → 406 KB bij de eerste keer laden; lettertypes uit Northstar zelf |
| 20 | Vakjargon | ✅ | Gewone taal in de intro's |
| 21 | iPhone liggend | ✅ | Tabbalk blijft, bovenbalk scrolt weg |
| 22 | Brede schermen en iPad liggend | ✅ | Zie beelden 3 en 4 |
| 23 | Weer afgesneden ("Mot…") | ✅ | Op smalle kolommen alleen het icoon, met verborgen tekst voor schermlezers |
| 24 | Grijze tegels met één letter | ✅ | Rustigere tegel met een pot- of boekicoon |
| 25 | Aanmeldscherm | ✅ | `100dvh`, gewoon pijltje |
| 26 | Mascottes in bovenbalk (keuze D1) | ✅ | Alleen nog in het menu |
| 27 | Drie stijlen voor meer-links | ✅ | Eén stijl: "Volledige …" met → binnen Northstar en ↗ naar buiten |

**Ook gecontroleerd:**
- **Offline:** als Northstar onbereikbaar is, toont de app één melding bovenaan en één knop "Opnieuw proberen". Gegevens die je al had, krijgen het label "Verouderd". De melding verdwijnt vanzelf zodra de verbinding terug is. De boodschappenlijst opent offline, ook na herladen, in het juiste lettertype.
- **Tweede gebruiker:** komt altijd op Recepten uit, ook wie /sport/nba probeert te openen.

## 5. Open punten uit deze controle

Geen enkel punt is blokkerend. A, B en C zijn kleine opmaakcorrecties die binnen de goedgekeurde auditpunten vallen. D en E vragen eerst een keuze van jou.

| | Wat | Waar | Voorstel | Moeite |
|---|---|---|---|---|
| A | Op 260 px, of op 320 px met 150 % tekst, schuift een formulier 2 à 20 px uit beeld. Twee gevallen zijn nieuw: vóór de revisie hadden Taken en Instellingen op 260 px dit niet. Vermoedelijk komt dat door de grotere (16 px) velden | Bakken (datumveld), Recepten › Instellingen (regel "Vervang nooit … door"), Taken (taak toevoegen, alleen bij 150 % tekst) | Velden mogen smaller worden dan hun "natuurlijke" breedte (één CSS-regel per formulier) | S |
| B | Drie tikdoelen zijn kleiner dan 44 px. Links midden in een zin (bronnen, spelersnamen) tellen niet mee: die zijn volgens WCAG toegestaan | "← Vorige dag" in Nieuwsbrief (21 px hoog), het label "geschat" bij recepten (24 px), de fotoknop bij een recept (42 px) | Hoger maken tot 44 px | S |
| C | Economie verspringt nog een beetje tijdens het laden: 0,10 (iPhone) en 0,12 (computer). Vroeger was dat 0,43 en 0,19 | Economie | Ruimte vasthouden voor de grafiek van de IMIE-koers | S |
| D | Het Overzicht op de iPhone is ±7 schermen lang, niet de ±4 die ik in de audit schatte | Overzicht | **Smaakkeuze:** zo laten, of meer kaarten standaard ingeklapt. Ik geef opties als je het wilt aanpakken | M |
| E | Als de instellingen van Recepten niet laden (serverfout), toont Instellingen zonder melding de standaard-basisvoorraad (zout, peper, olie …). Je denkt dan dat dat jouw lijst is. Dit was vóór de revisie ook zo | Recepten › Instellingen | Een foutblok met "Opnieuw proberen", zoals op de andere pagina's. Dit raakt het gedrag van het scherm, dus **ik vraag het eerst** | S–M |

Niet nieuw en niet door de revisie: 2 tests in `server/news.test.js` falen, op `main` en op elke branch. Ze gaan over de nieuwsfilters, niet over de opmaak.

## 6. Graag zelf even nakijken op je iPhone

Dit kon ik hier niet echt testen:
1. Tik in "Taak toevoegen" en in het zoekveld van Nieuws: de pagina mag **niet** inzoomen.
2. Open Northstar in Safari en scrol: de tabbalk onderaan blijft netjes boven de Safari-balk.
3. Draai je iPhone liggend: de tabbalk blijft, de bovenbalk scrolt weg.
4. Laat je sessie verlopen (of meld af op een andere pagina dan het Overzicht) en meld opnieuw aan: je komt terug op dezelfde pagina.
5. Zet vliegtuigmodus aan en open de boodschappenlijst: die opent, met één melding bovenaan.
6. Optioneel: zet VoiceOver aan op het Overzicht en veeg door de kaarten: de volgorde is Weer, Agenda, Taken, Nieuwsbrief …

## 7. Wat er in de revisie zit (PR's)

| Fase | PR's |
|---|---|
| 2 Audit | 52 |
| 3 Basis | 53 (maten en kleuren), 54 (velden en knoppen), 55 (laad-, leeg- en foutblok) |
| 4 Verbeteringen | 56 (sport), 57 (verspringen), 58 (navigatie), 59 (Overzicht), 60 (inhaal-PR naar `main`), 61 (↻-knoppen), 62 (mascottes), 63 (toegankelijkheid en contrast), 65 (sneller laden), 66 (gewone taal, meer-links), 67 (liggend en brede schermen), 68 (tegels zonder foto), 69 (offline-melding), 70 (sessie verlopen), 71 (lettertypes), 72 (herstel na samenvoegen) |

Nieuwe bibliotheken: alleen `@fontsource-variable/dm-sans` en `@fontsource/dm-mono`. Ze zijn gratis (OFL-1.1) en worden alleen gebruikt bij het bouwen. Er zijn geen betaalde diensten, geen nieuwe hosting en geen wijzigingen aan gegevens of API's bijgekomen. Aan het aanmelden is alleen de terugkeer naar dezelfde pagina veranderd, met jouw toestemming.
