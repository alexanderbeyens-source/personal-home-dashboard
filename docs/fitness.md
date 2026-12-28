# Fitness

De tab Fitness (`/fitness`) is een trainingslogboek voor in de fitness, gemaakt voor de iPhone tussen twee sets door: een sessie starten, een oefening kiezen, per set gewicht en reps loggen, met een rusttimer, persoonlijke records, historiek en een grafiek per oefening. Op desktop werkt alles ook.

Beslist op 20 december 2026: geen extra kosten. Opslag als JSON in `northstar-data`, op dezelfde manier als Taken; geen nieuwe library (de grafiek is eigen SVG, zoals de IMIE-grafiek).

## Weergaven

| Pad | Inhoud |
| --- | --- |
| `/fitness` | Training: "Sessie starten", daarna oefening kiezen en sets loggen, rusttimer, "Sessie afsluiten" |
| `/fitness/historiek` | Vorige sessies (nieuwste eerst), open te klikken; sets aanpassen of verwijderen, sessie hervatten of verwijderen |
| `/fitness/progressie` | Tellers, grafiek per oefening (zwaarste gewicht per sessie; reps bij oefeningen zonder gewicht), tabel en alle records |
| `/fitness/oefeningen` | Rusttijd instellen, oefeningen toevoegen, hernoemen, van spiergroep veranderen, verbergen en terugzetten |

Fitness staat ook in de tabbalk op de telefoon.

## Opslag en sync

- Bestand: `fitness/fitness.json` in de private data-repository (`GITHUB_DATA_TOKEN`, `GITHUB_DATA_REPO`; ander pad via `GITHUB_DATA_FITNESS_PATH`). Het bestand ontstaat bij de eerste wijziging; tot dan toont de app de startlijst.
- `GET /api/fitness` geeft `{ fitness: { oefeningen, sessies, instellingen }, today, stale, updatedAt }`. De browser stuurt kleine operaties naar `POST /api/fitness/ops` (hoogstens 50, samen één commit, `server/fitness.js`). Elke operatie mag twee keer aankomen.
- Wijzigingen staan meteen op het scherm en wachten op het toestel (localStorage) tot de server ze heeft (`useSyncedOps`, zoals Taken). Na 1,5 s zonder nieuwe tik gaan ze samen naar GitHub. Zonder bereik in de fitness blijven ze op het toestel en gaan ze later mee. `/fitness` (en `/taken`) opent dan ook vanaf het toestel, als je er eerder aangemeld was en Fitness er al eens geopend hebt (`src/offline.ts`).
- Een lopende sessie is gewoon een sessie zonder `einde`: ze blijft bewaard als je de app sluit of de telefoon vergrendelt. De gekozen oefening staat in localStorage (`northstar:fitness-keuze`).
- Het bestand is compact (één regel per sessie). Wordt het groter dan 1 MB, dan leest de server het als git-blob, zoals bij Recepten.
- Alleen de eigenaar (GitHub) heeft toegang; de tweede gebruiker krijgt 403 (`server/access.js`).

## Datamodel

| Deel | Velden |
| --- | --- |
| oefening | `id` (uuid), `naam` (max. 60 tekens), `groep` (spiergroep), `verborgen`, `tijdstip` |
| sessie | `id`, `datum` (dag van de start in Belgische tijd), `start`, `einde` (null = bezig), `sets` |
| set | `id`, `oefeningId`, `reps` (geheel getal 1–1000), `kg` (0–1000, max. 2 decimalen; 0 = lichaamsgewicht), `tijd`, `tijdstip` |
| instellingen | `rustSeconden` (15–600, standaard 90), `tijdstip` |

Operaties: `oefening-add`, `oefening-update`, `sessie-start`, `sessie-end`, `sessie-reopen`, `sessie-delete`, `set-add`, `set-update`, `set-delete`, `instellingen`. Bij een wijziging van hetzelfde veld wint de laatste toesteltijd (`tijdstip`). Oefeningen worden nooit verwijderd, alleen verborgen, zodat de historiek klopt.

De startlijst (vaste ids, alles aanpasbaar): Chest press, Pec fly, Lat pulldown, Seated row, Leg press, Leg extension, Leg curl, Shoulder press, Biceps curl, Triceps pushdown, Abdominal crunch.

## Regels

- **Invullen:** een nieuwe set krijgt het gewicht en de reps van je vorige set van die oefening in deze sessie, anders van de laatste keer dat je ze deed. Meestal volstaat dus "Set opslaan".
- **Record:** het zwaarste gewicht ooit voor een oefening (bij gelijk gewicht: de meeste reps). Een set is een record als ze zwaarder is dan elke eerdere set van die oefening; de allereerste keer telt niet (er is nog niets te kloppen). Sets met 0 kg zijn nooit een record. Direct na het opslaan verschijnt "Nieuw record!"; in de set-lijst, de historiek en de grafiek staat een badge of grotere ring.
- **Tellers:** sessies deze week (vanaf maandag) en deze maand, in Belgische tijd. Een afgesloten sessie zonder sets telt niet mee (en wordt bij het afsluiten niet bewaard).
- **Rusttimer:** start vanzelf na elke opgeslagen set, met de ingestelde rusttijd. Pauze, +30 s en Overslaan. De timer bewaart het eindmoment (niet een aftelling) in localStorage, dus hij loopt correct verder als het scherm vergrendeld was of de app gesloten.
- **Signaal:** bij het einde een korte pieptoon (Web Audio, ontgrendeld door de tik op "opslaan") en trillen waar de browser dat kan. Tijdens de rust blijft het scherm aan (Screen Wake Lock), zodat het signaal ook echt klinkt. Beperkingen van iPhone/Safari: trillen kan niet vanuit een webpagina; geluid speelt niet als de telefoon op stil staat of vergrendeld is (een vergrendelde pagina draait niet). Kom je binnen 15 s na het einde terug, dan klinkt het signaal alsnog; daarna zie je "Rust voorbij".
