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
| `npm run summarize` | Sends the pending candidates to Gemini and rebuilds the site data (see below) |
| `npm run regroup` | Groups news already published about the same story into one event (see below) |
| `npm run icons` | Regenerates the app icons from `public/logo.svg` |

## Collector

`npm run collect` reads the sources in `config/fuentes.json`, keeps what is about the Los Lagos region and discards the rest without AI:

- Repeated links or titles, items older than 48 hours, excluded topics and sports (`config/exclusiones.json`).
- Items that name no commune, locality or province of the region (`config/comunas.json`). Commune names that are also surnames or common words (Castro, San Pablo, Río Negro, Llanquihue, Palena) need regional context.
- National items without a practical-effect keyword.

Crime news is kept only for the weekly security summary. Each candidate gets a suggested category and, for Senapred, the official level.

Official sources: SEC (customers without power per commune, asked for the current Chile hour; one item per commune and day once 500 customers or more are out), Suralis (active water outages in Los Lagos communes), Armada (Directemar SITPORT port restrictions in Los Lagos bays), and the RSS feeds of the Seremi de Salud Los Lagos and MOP Los Lagos. SEC, Suralis and Directemar are read from the undocumented public JSON endpoints behind their official pages, so they may change without notice; a source that fails only shows up in the report errors.

Article bodies: local WordPress outlets are read through their public REST API (`/wp-json/wp/v2/posts`), which carries the full body. Google News items arrive with the title only, so for the outlets listed in `config/cuerpos.json` the collector looks up the article (WordPress search, or the outlet's public sitemap matched by title) and keeps its body and real link. Bodies are capped at 2000 characters. Outlets without a clean route (SoyChile, El Vacanudo, El Repuertero) stay title-only. The report prints `con texto N/M` to follow the coverage.

Options:

- `npm run collect -- --dry-run`: prints the report and the candidates; writes nothing.
- `npm run collect -- --todas`: reads every source now, ignoring its frequency (`cada_min`).
- `npm run collect -- --horas N`: widens the 48-hour age window, only for a one-off backfill (run `summarize -- --horas N` after it).

Files it writes:

| File | Content |
| --- | --- |
| `data/entrada/AAAA-MM-DD.json` | Candidates of the day (Chile date), for the AI step |
| `data/estado/vistos.json` | Items already processed (kept for 7 days) |
| `data/estado/fuentes.json` | Health of each source: last read, last read with items, last error |
| `data/estado/ultima-ejecucion.json` | Report of the last run, including discards by reason and sources with no items for more than a day |

Sources: Senapred through its public Telegram preview, Google News (one search per commune, per province and per topic), Radio Bío-Bío through Google News, the Puerto Montt municipal feed, and national news. Conaf and SAESA have no readable format yet.

## AI summary

`npm run summarize` sends the collector candidates of the last 48 hours to Gemini, in batches, to classify, summarize and discard (farándula, opinion, repeated stories, national news with no effect in the region, crime news that asks nothing of people). It needs `GEMINI_API_KEY`: put it in a local `.env` file (git-ignored) or in a GitHub Actions secret. `GEMINI_MODEL` changes the model (default `gemini-3.5-flash-lite`, whose free tier allows 500 requests a day; the free quota of `gemini-3.5-flash` ran out after about 40 requests on 4 Dec 2026).

When the Gemini quota runs out, other free providers answer, in this order (`collector/ai/chain.ts`). Each one is optional: without its key it is skipped.

| Provider | Key | Models (default) | Free tier (Dec 2026) |
|---|---|---|---|
| Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL`: `gemini-3.5-flash-lite` | Shown in AI Studio |
| Groq | `GROQ_API_KEY` | `GROQ_MODELS`: `openai/gpt-oss-120b,openai/gpt-oss-20b` | About 1,000 requests a day per model |
| OpenRouter | `OPENROUTER_API_KEY` | `OPENROUTER_MODELS`: `openrouter/free` | 50 requests a day across all free models (1,000 after buying 10 USD of credit once) |

A provider out of quota (429, 5xx or no answer in 60 seconds) is skipped for the rest of the run. Any other failure (a bad answer, a model that rejects the request) moves that call to the next provider; after two failures in a row the provider is skipped for the rest of the run too. The run stops only when every provider is out of quota. The run report (and `ultimo-resumen.json`) shows how many answers each provider gave. Groq and OpenRouter models must support `response_format: json_schema`; the prompt and the answer validation are the same for every provider.

- Official sources go first, then the newest, up to 40 candidates per run (`-- --limite N` changes it). A quota or overload error (429 or 503) stops the run without spending the retries; the rest waits for the next one.
- Every outcome is cached in `data/estado/ia.json`, so nothing is sent twice. Items without a valid answer are retried up to three times; an answer whose title or summary carries a control character where a letter should be (one wrote "le\u0011a" for "leña") is not valid. Entities the model copies (`a&ntilde;o`) are decoded. A title or summary with a word that mixes letters and digits and is not in the source (one answer wrote "Cocham3" for "Cochamó") is not valid either; the combined coverage and the event rewrite keep the previous text in both cases.
- Scores from 1 to 5, kept on each news item to order news of the same level: `urgencia` (5 act now, 4 today, 3 in the next days, 2 in weeks, 1 asks nothing) and `alcance` (5 the whole region, 4 a whole commune or more, 3 several sectors, 2 one sector, street or group, 1 a few people). An Informativo item with both below 3 is discarded as `poco_relevante`.
- Each discard keeps its reason (`motivo`) and the AI's one-line explanation (`porque`) in that file, to review what was left out. It is never published.
- An activity that already happened (a ceremony, a celebration, an inauguration, a parade) is discarded as `aniversario`, unless it leaves something people can do afterwards (an exhibition open until a date, a new service with opening hours). Reach (`alcance`) counts the people something changes for or asks something of: a ceremony gets 1.
- Every AI call runs at temperature 0, so the same news gets the same answer as far as the model allows (Gemini still varies a little between runs).
- A controversy, a political story or an anniversary is published only when it brings something practical (an activity with place and time, a closed street, a deadline), and then the title and summary lead with that practical part.
- Informativo items are published only when the AI gives them at least 3 of 5 in urgency or reach (discard reason `poco_relevante`).
- Levels: the official one (Senapred) wins. Until double validation exists, an Alto or Crítico suggested only by the AI is published as Medio and marked `validacion: pendiente`.
- Titles and summaries follow the same rules in every call that writes them (`collector/ai/writing.ts`). Title: at most 80 characters, leading with what happens to people, where (commune or sector) and until when; no adjectives, exclamations, questions or outlet name. Summary: 2 to 4 sentences, at most 400 characters, completing the title instead of repeating it: who is affected and until when, what to do (only if the source says it), who reported it.
- An Alto or Crítico news that arrived with its title only is searched in Google News (the title, then the title without its first word, usually a verb each outlet words its own way). An article from another outlet with a clean body route (`config/cuerpos.json`), published within 12 hours of the news, with a headline sharing at least 2 words and a text holding 60 % of the title's words, is read (at most 3 per news); the news is classified again with that text and that outlet is listed under it (`collector/detail.ts`). The second reading then quotes a real article. The report shows `urgentes con texto de otro medio N`.
- National news (only those the collector let through with a practical-effect keyword) are published when they change something practical for someone in Los Lagos in the next 7 days, or carry a concrete deadline or date (apply for a bonus until the 31st, a price rise from January); otherwise they are discarded as `sin_efecto_regional`.
- Official instruction (`cita_oficial`, shown as «Instrucción oficial»): what an authority or the affected service (Senapred, Carabineros, Bomberos, Conaf, Seremi, a municipality, Suralis, SAESA, Armada) tells people to do, copied from the source (only the instruction when the source reports it: "Suralis recomendó dejar correr el agua…" gives «Dejar correr el agua…»). It is dropped when the source does not say it word for word (case and accents aside).
- Start and end (`vigente_desde`, `vigente_hasta`) only for something that starts and ends (a cut, an alert, a closed street, a restriction). The AI writes Chile time without a zone (`2026-12-08T09:00`) and the code converts it, because the servers run in UTC. A day without hours is 00:00 to 23:59. The classification and the second reading are told the current Chile date and time, and every publication time is sent in Chile time, so "hoy", "mañana" or "el martes" mean the right day. A news stays on the home page while in force, at most 7 days from its publication or from the start of its effect; without an end it stays 48 hours.
- Google News gives only titles: those items are published with an empty summary (the site shows the title and the source link) instead of the title in other words.
- `-- --dry-run` prints the result and writes nothing.
- `-- --horas N` widens the 48-hour window to send older candidates, only for a one-off backfill. The home page still shows 48 hours; older news appear in **Noticias anteriores** (`/historial/`), grouped by day.

### Live events

News about one incident (a fire, an alert, an unscheduled outage, a closed road) are grouped into an event with a timeline, a state and a level, in `data/eventos/{id}.json`.

- Grouping: an open event of the same type that shares a commune gets the update. The classification call also lists the open events, and the AI settles doubtful cases and attaches follow-ups (for example a complaint about a fire). News that add something to an event are kept as updates, not discarded as repeated.
- New events open only for real incidents of level Medio or higher (a fire, an unscheduled cut, a closed road, an alert declared by an authority, a volcano, a storm with damage); forecasts, preventive measures, arriving resources, plans, inspections, general warnings, scheduled outages and notices stay as news.
- A follow-up that does not say how the incident is (an investigation, compensation, criticism, a complaint) joins the timeline without changing the state; `en_curso` needs the source to say it goes on.
- State: `en_curso`, `seguimiento` (restoring, with restrictions, alert lowered) or `finalizado`. Any source finishes an event when it says explicitly that the incident ended (a fire controlled, put out or extinguished; supply restored; road open; alert cancelled); with no news for 24 hours it is finished automatically, and a water or power cut is finished at its announced end time (a later note with a new time replaces it). A news whose Alto or Crítico the second reading did not confirm can join an event but never opens one, and a news saying the incident ended (a route reopened, water restored) is at most Medio. Finished is final: later notes (an investigation, compensation) join the timeline as post-incident news when the AI points to the event, for 48 hours, and never reopen it. A new incident in the same place is another event. Alto and Crítico events stay pinned on top, En vivo or En seguimiento, until they finish. The card says En vivo for 30 minutes after the last update (night included) and En seguimiento after that; the browser updates the label without reloading.
- Level, in the spec's order: the latest official update's; then fixed rules (an unscheduled water or power cut in progress is Alto, and goes back to its base level in follow-up); then the highest validated level of its updates. Open events are re-leveled on every run.
- The home page does not repeat the news of an open event as separate cards; the archive lists them.

Stories told by several outlets that are not an incident (an announcement, a decision) stay one news item instead of an event: no timeline, because the story does not change. When the AI marks a candidate as repeated, its outlet is added to the published news (`otras_fuentes`, with the outlet's own headline) instead of being lost; the fixed duplicate rule does the same. If any added outlet sent text, one call per run (`collector/ai/coverage.ts`) rewrites the title and summary from what every outlet told, so a detail only one outlet gave is kept. The card shows "N medios", and the news page lists each outlet with its headline.
- When an event opens, the classification call also points out the news already published about the same incident (`relacionadas`); they join the event's timeline.
- One AI call per run rewrites the title and summary of every event that got news, from all its updates. The card shows that summary and lists every source; tapping a step shows that update.
- `npm run regroup` (add `-- --dry-run` to only print) asks the AI which news published in the last 48 hours are about the same story. An incident becomes one event; the same news told by several outlets but not an incident stays as one news card that lists every source, and the copies are hidden from the home page and the archive (their pages still work). Use it after a backfill or for news published before events existed.
- The archive (`/historial/`) shows only what left the home page: news older than 48 hours or no longer in force, and finished events older than 48 hours, each once as its card on the day of its last update. Open events and their news stay on the home page.
- A finished event that gets a later note (the cause, an investigation) comes back to the list, never pinned, as a Finalizado card with its whole thread, where its last note goes by level and time, for 48 hours; the note is not shown twice.
- A news with a start date (`vigente_desde`) comes up on its day: from then it is ordered by its start, not by when it was announced. A scheduled water or power cut is also shown as Alto on its first day (only the first: "cortes el 5, 8 y 11" has no cut in between).
- Inside Medio and Informativo the list goes by the AI urgency score (5 first), then newest; Alto and Crítico go by time. An event takes the urgency of its most urgent news, or of its latest news once finished.
- Home page order: Alto and Crítico events not finished are pinned at the top; below them, the other open events and the news go in one list by level and then newest, so an Informativo never goes above a Medio.
- Timelines show the date under the time for updates from another day.

### Double validation (Alto and Crítico)

Before a news item is published as Alto or Crítico, regional or national: it must be at most 12 hours old and still in force; then a second, independent AI call gets only the source text and the proposal and must confirm level, place (the communes, or the whole country for national news) and time with a quote that is found in the source. If not, it is published as Medio (`validacion: rebajada`). A Crítico that is not official is published as Alto with `validacion: pendiente` until manual approval exists (phase 6). If the check cannot run (quota), the item is published as Medio with `validacion: sin_verificar` and its proposed level; every next run tries the check again while the news is at most 12 hours old, and if it confirms, the news and its event take the checked level (after 12 hours it stays Medio, `rebajada`). For a title-only source the verifier is told that the publication time is the reference. The Crítico and Alto cases are one list shared by the classification and the second reading (`collector/ai/levels.ts`). The same file holds what an event is and its states, shared by the classification and the regrouping (which also gets the current Chile date and Chile times). The event rewrite gets them too, and a finished event keeps saying it ended: later notes (cause, investigation) are written as what came after.

Files it writes: `data/noticias/AAAA-MM-DD.json` (published news), `data/eventos/{id}.json` (events with news or just finished), `data/estado/ia.json`, `data/estado/ultimo-resumen.json` and `data/activos.json`, which the site reads. Running it replaces the example data; `npm run data:sample` restores it.

## Publishing (GitHub Actions)

`.github/workflows/update.yml` runs every 10 minutes (GitHub may delay scheduled runs), on every push to `main` and by hand (Actions > Update and publish > Run workflow). It collects, summarizes, commits new news to `data/noticias/` and publishes the site on GitHub Pages.

- Collector state (`data/estado/`, `data/entrada/`) lives in the Actions cache, not in git. If the cache is lost, news already published are not sent to the AI again.
- `data/activos.json` is rebuilt on every run for the published site but not committed; in the repository it keeps the example data for local work.

One-time setup:

1. Settings > Pages > Build and deployment > Source: **GitHub Actions**.
2. Add the Gemini key as a secret, from the repository folder (reads `.env`, never prints the key):
   ```
   gh secret set GEMINI_API_KEY --body "$(sed -n 's/^GEMINI_API_KEY=//p' .env)"
   ```
   Optional fallbacks, the same way: `GROQ_API_KEY` (console.groq.com) and `OPENROUTER_API_KEY` (openrouter.ai).
