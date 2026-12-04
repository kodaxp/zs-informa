# ZS Informa

What matters in the Los Lagos region of Chile, in three or four lines, always with its source. A static site and installable app (PWA) published on GitHub Pages: https://kodaxp.github.io/zs-informa/

## Requirements

Node 22.23 or newer (Node runs the TypeScript scripts directly) and npm.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local site at `http://localhost:4321/zs-informa/` |
| `npm run build` | Static site in `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run check` | Type and template checks (`astro check`) |
| `npm run data:sample` | Writes example data to `data/activos.json` (`data:sample:critico` adds a Crítico event) |
| `npm run collect` | Runs the collector once (see below) |
| `npm run icons` | Regenerates the app icons from `public/logo.svg` |

## Collector

`npm run collect` reads the sources in `config/fuentes.json`, keeps what is about the Los Lagos region and discards the rest without AI:

- Repeated links or titles, items older than 48 hours, excluded topics and sports (`config/exclusiones.json`).
- Items that name no commune, locality or province of the region (`config/comunas.json`). Commune names that are also surnames or common words (Castro, San Pablo, Río Negro, Llanquihue, Palena) need regional context.
- National items without a practical-effect keyword.

Crime news is kept only for the weekly security summary. Each candidate gets a suggested category and, for Senapred, the official level.

Options:

- `npm run collect -- --dry-run`: prints the report and the candidates; writes nothing.
- `npm run collect -- --todas`: reads every source now, ignoring its frequency (`cada_min`).

Files it writes:

| File | Content |
| --- | --- |
| `data/entrada/AAAA-MM-DD.json` | Candidates of the day (Chile date), for the AI step |
| `data/estado/vistos.json` | Items already processed (kept for 7 days) |
| `data/estado/fuentes.json` | Health of each source: last read, last read with items, last error |
| `data/estado/ultima-ejecucion.json` | Report of the last run, including discards by reason and sources with no items for more than a day |

Sources: Senapred through its public Telegram preview, Google News (one search per commune, per province and per topic), Radio Bío-Bío through Google News, the Puerto Montt municipal feed, and national news. Conaf and SAESA have no readable format yet.

The AI summary (phase 3) is not built yet, so the site still shows the example data in `data/activos.json`.
