# Dagelijkse nieuwsbrief in Northstar

De dagelijkse nieuwsbrief vervangt de vroegere automatische "Dagelijkse briefing". Een geplande Claude Code-taak stelt ze elke ochtend samen in de private data-repository `northstar-data`. De redactionele instructies, voorkeuren, lopende dossiers en het archief (markdown) staan daar in `redactie/` (zie `redactie/TAAK.md` en `redactie/masterprompt.md`). De taak schrijft de editie als markdown, zet ze met `redactie/md_naar_json.py` om naar het JSON-formaat hieronder, controleert ze met `validateNewsletter` uit `server/newsletter.js` en pusht naar `main`:

```
nieuwsbrief/latest.json        de nieuwste editie (wordt elke dag overschreven)
nieuwsbrief/JJJJ-MM-DD.json    archief, één bestand per dag (een update overschrijft dat van dezelfde dag)
```

Northstar leest die bestanden alleen, via de GitHub Contents API, met dezelfde `GITHUB_DATA_TOKEN` en `GITHUB_DATA_REPO` als de leeslijst. Er is geen extra dienst, geen extra kost en geen redeploy nodig. De server genereert of herschrijft niets; hij valideert het bestand en toont het.

## Routes

- `GET /api/newsletter`: de nieuwste editie (`latest.json`)
- `GET /api/newsletter?date=JJJJ-MM-DD`: een editie uit het archief
- `?refresh=1`: slaat de cache van 5 minuten over

Antwoord: `{ newsletter, today, isToday, stale, updatedAt }`. `isToday` vergelijkt de datum van de editie met de datum van vandaag in Europe/Brussels; het dashboard meldt het duidelijk als de editie van vandaag nog niet verschenen is. Als GitHub faalt, toont de server de laatst gelukte versie met `stale: true`.

Frontend: paneel "Dagelijkse nieuwsbrief" op het overzicht (de drie punten uit "In 30 seconden" + de koppen) en de pagina `/nieuwsbrief` (`/briefing` blijft werken als alias), met `?datum=JJJJ-MM-DD` voor het archief.

## JSON-formaat (versie 1)

```json
{
  "version": 1,
  "date": "2026-12-04",
  "title": "Dagelijkse nieuwsbrief – vrijdag 4 december 2026",
  "edition": "vrijdag",
  "publishedAt": "2026-12-04T08:30:00Z",
  "docUrl": "https://claude.ai/artifact/…",
  "summary": ["Punt 1 met **vet**", "Punt 2", "Punt 3"],
  "sections": [
    {
      "title": "België en Vlaanderen",
      "paragraphs": ["Optionele inleidende tekst van de rubriek."],
      "items": [
        {
          "title": "1. Kop van het verhaal",
          "verification": "Bevestigd (2+ bronnen)",
          "body": "Lopende tekst. Een lege regel (\n\n) start een nieuwe alinea.",
          "bullets": ["Optionele opsomming"],
          "why": "Waarom dit belangrijk is.",
          "table": { "columns": ["Wedstrijd", "Uitslag"], "rows": [["Tottenham – Arsenal", "1-1"]] },
          "sources": [{ "name": "VRT NWS", "url": "https://www.vrt.be/…" }]
        }
      ],
      "tableTitle": "Belgen in de NBA",
      "table": { "columns": ["Speler", "MIN", "PTS"], "rows": [["Toumani Camara (POR)", "34", "18"]] },
      "bullets": ["Optionele opsomming op rubrieksniveau"],
      "sources": [{ "name": "NBA.com", "url": "https://…" }]
    }
  ],
  "watchlist": [{ "when": "Za 5/12, 12.00", "what": "FPL-deadline GW14" }],
  "notIncluded": "Wat bewust niet is opgenomen en waarom.",
  "editorialNotes": "Redactionele beslissingen van de automatische run."
}
```

Regels:

- Verplicht: `version` (= 1), `date` (JJJJ-MM-DD, Belgische datum van de editie), `title` en minstens `summary` of één rubriek met inhoud. Al de rest is optioneel.
- `edition` is `weekdag`, `maandag`, `vrijdag`, `weekend` of `update`; andere waarden worden genegeerd.
- Een item kan een eigen `table` hebben (bv. uitslagen); de tabel staat onder de tekst van het item.
- Een rubriek heeft minstens een van `paragraphs`, `items`, `table` of `bullets`; lege rubrieken worden weggelaten.
- Links (`url`, `docUrl`) moeten `https://` zijn; andere links en bronnen zonder link worden weggelaten. Elke bron die de nieuwsbrief linkt, is echt geopend (masterprompt).
- Opmaak: alleen `**vet**` (ook in tabelcellen). Er wordt nooit HTML weergegeven.
- Teksten worden ingekort tot redelijke lengtes (titel 200, tekst van een item 3000 tekens) en lijsten tot redelijke aantallen.
- `latest.json` en het archiefbestand van dezelfde dag hebben dezelfde inhoud. Bij een update op dezelfde dag worden beide overschreven.
