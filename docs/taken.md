# Taken

De tab Taken is een persoonlijke takenlijst, geïnspireerd op Todoist, die binnen enkele seconden synchroniseert tussen iPhone, iPad en desktop. Ze vervangt de vroegere Markdown-takenlijst (`tasks.md` in een aparte repository).

Beslist op 17 december 2026: opslag in `northstar-data` met server-push (geen Supabase), de oude module en haar code verwijderd, een start met een lege lijst, en het blok Taken in de nieuwsbrief.

## Opslag en sync

- Bestand: `taken/taken.json` in de private data-repository (`GITHUB_DATA_TOKEN`, `GITHUB_DATA_REPO`; ander pad via `GITHUB_DATA_TASKS_PATH`). Het bestand ontstaat bij de eerste wijziging.
- De browser stuurt kleine operaties naar `POST /api/taken/ops`, nooit de hele lijst: hoogstens 50 per verzoek, samen één commit (`server/taken.js`). Elke operatie mag twee keer aankomen.
- Wijzigingen staan meteen op het scherm en wachten op het toestel (localStorage) tot de server ze heeft (`useSyncedOps`, zoals de weekplanning).
- Live: `GET /api/taken/stream` (server-sent events) stuurt na elke schrijfactie de nieuwe lijst naar alle open tabbladen. Een stream begint met de huidige lijst, sluit als het tabblad op de achtergrond gaat en verbindt opnieuw bij terugkeer. Na 30 minuten sluit de server de stream, zodat de sessie opnieuw gecontroleerd wordt.
- Na een tik duurt het meestal 1 à 3 seconden tot andere toestellen de wijziging zien (300 ms wachten op meer tikken plus een GitHub-commit). Slaapt Render (15 minuten zonder verkeer), dan duurt de eerste keer langer.
- Herhaal- en datumregels staan in `shared/taken-herhaling.js`, zodat server en browser exact dezelfde regels gebruiken.

## Datamodel (per taak)

| Veld | Inhoud |
| --- | --- |
| id | uuid, gemaakt door het toestel |
| ouderId | uuid van de hoofdtaak bij een subtaak, anders null |
| titel | max. 500 tekens, één regel |
| beschrijving | notities, max. 10 000 tekens (als tekst getoond) |
| status | `te-doen`, `bezig` of `klaar` |
| datum, tijd | `JJJJ-MM-DD` en `UU:MM`; een tijd alleen met een datum |
| herhaling | `{ tekst, regel }`, regel = `{ freq: dag/werkdag/week/maand/jaar, interval, dagen?, maanddag?, basis: datum/voltooiing }` |
| labels | kleine letters, cijfers en koppeltekens, max. 20 |
| volgorde | getal voor de eigen volgorde |
| voltooid, verwijderd | tijdstippen (server) |
| opvolgerId, subtakenMee | om "Ongedaan maken" na het afvinken mogelijk te maken |
| aangemaakt, gewijzigd, tijdstippen | tijdstippen; `tijdstippen` bewaart per veld de toesteltijd van de laatste wijziging |

## Weergaven

- **Vandaag** (`/taken`): achterstallig (met "N dagen te laat"), dan vandaag: eerst taken met een tijd, op tijd, dan de rest in eigen volgorde.
- **Binnenkort** (`/taken/binnenkort`): de komende 14 dagen per dag, met "+ taak" per dag, en onderaan "Zonder datum".
- **Kalender** (`/taken/kalender`): week en maand; slepen naar een andere dag verplaatst. Op de telefoon toont de maand alleen de dagen met taken.
- **Labels** (`/taken/labels/<naam>`): alle open taken met dat label.
- **Afgewerkt** (`/taken/afgewerkt`): nieuwste eerst, zoeken in titel en notities, terugzetten kan.
- **Blok "Vandaag"** op de startpagina, deel Taken: achterstallig en vandaag, hoogstens 5, afvinken en toevoegen kan.
- **Nieuwsbrief** (`/nieuwsbrief`, alleen de nieuwste editie): achterstallig, vandaag en de komende 3 dagen, live gelezen.

## Business rules

- **BR-TAAK-01:** Klaar zet `voltooid`; terug naar te doen of bezig maakt het leeg. "Klaar" gaat alleen via afvinken.
- **BR-TAAK-02:** Subtaken zijn één niveau diep: een subtaak heeft geen subtaken en een taak met subtaken wordt geen subtaak.
- **BR-TAAK-03:** Een hoofdtaak met open subtaken afvinken vraagt "Ook de N open subtaken afvinken?". "Ja" zet alles klaar; "Annuleren" verandert niets. Alle subtaken klaar laat de hoofdtaak open.
- **BR-TAAK-04:** Een subtaak met een eigen datum staat ook in de lijsten en de kalender; zonder datum alleen onder haar hoofdtaak.
- **BR-TAAK-05:** Een herhalende taak afvinken maakt een nieuwe taak met dezelfde titel, notities, labels, tijd, herhaling en subtaken (weer open).
- **BR-TAAK-06:** Nieuwe datum: bij een vaste herhaling de eerste passende datum na vandaag, geteld vanaf de oude datum; bij "na voltooien" de voltooiingsdatum plus de interval. Een maanddag die niet bestaat, wordt de laatste dag van de maand.
- **BR-TAAK-07:** Een herhaling zonder datum start vandaag als vandaag past, anders op de eerstvolgende passende dag.
- **BR-TAAK-08:** Een herhalende taak verplaatsen verplaatst alleen deze keer.
- **BR-TAAK-09:** Snel toevoegen verliest geen tekst: wat niet herkend wordt, blijft in de titel. Een herkend deel kan je aantikken om het als tekst te houden.
- **BR-TAAK-10:** Een tijd zonder datum is vandaag, of morgen als dat uur voorbij is. "maandag" is de eerstvolgende maandag (vandaag inbegrepen), "volgende maandag" die van volgende week. Een datum zonder jaar die voorbij is, valt volgend jaar.
- **BR-TAAK-11:** Achterstallig = datum vóór vandaag. Een taak van vandaag met een verstreken uur blijft bij vandaag, met het uur gemarkeerd.
- **BR-TAAK-12:** Alle datums gelden in Europe/Brussels.
- **BR-TAAK-13:** Per veld wint de laatste wijziging (toesteltijd). Wijzigingen aan verschillende velden overschrijven elkaar niet.
- **BR-TAAK-14:** Komt een tabblad terug op de voorgrond, dan haalt het eerst de huidige lijst op.
- **BR-TAAK-15:** Lukt opslaan niet, dan blijft de wijziging op het toestel staan met een melding, en wordt ze opnieuw geprobeerd (elke 30 s, bij online komen en bij terugkeer).
- **BR-TAAK-16:** Verwijderen vraagt geen bevestiging: na afvinken, verwijderen of verplaatsen kan je 5 seconden "Ongedaan maken". Verwijderde taken (met hun subtaken) blijven 30 dagen in het bestand en verdwijnen dan.
- **BR-TAAK-17:** Slepen naar een andere dag behoudt het uur. Binnen een dag bepaalt de eigen volgorde alleen de taken zonder uur.
- **BR-TAAK-18:** Afgewerkte taken verdwijnen uit de lijsten en de kalender en blijven in Afgewerkt.
- **BR-TAAK-19:** Het nieuwsbriefblok toont achterstallig (oudste eerst), vandaag (op uur) en de komende 3 dagen; zonder taken "Geen taken gepland".

## Snel toevoegen (Nederlands)

Herkend: vandaag, morgen, overmorgen, weekdagen, volgende week, over N dagen/weken, 24/12, 24 dec, 24 december 2027, 18u, 18u30, 18:30, 20 uur, @label en herhalingen: elke dag/werkdag/week/maand/jaar, dagelijks, wekelijks, elke maandag (en donderdag), elke 2 weken, elke maand op de 15e, elke 15e, en "na voltooien" achter elke herhaling.
