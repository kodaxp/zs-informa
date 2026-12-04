# Frontend MVP (phase 1)

Objective: Astro + PWA site with the screens validated in the mockup, fed by example JSON data. Branch: `feat/frontend-mvp`. Delivery: ask-on-risk; work-unit commits, no push without asking. Test runner: Vitest (`npm test`), plus `npm run check` (astro check) and `npm run build`.

## Specs

Source of truth: `../Noticias Zona Sur análisis de viabilidad.md` (outside the repo), section "Especificación para el desarrollo", especially 4 (data model), 5 (business rules) and 7 (site and app + "Decisiones de UX/UI"). Visual reference: https://claude.ai/artifact/FmBHzSRKeqpoD3zcQojtAF

- S1. Astro static site, TypeScript, deployable to GitHub Pages at `https://kodaxp.github.io/zs-informa/` (base path `/zs-informa`). Mobile first.
- S2. Domain types follow spec section 4, with the decisions of 4 Dec 2026: `region`, `alcance: regional | nacional`, event `estado: en_curso | seguimiento | finalizado`. Example data in `data/activos.json` uses the real cases of 4 Dec 2026 from the analysis; anything not in a source is a `[placeholder]`.
- S3. Home: header (logo, "ZS Informa", "Región de Los Lagos", settings icon); category chips with icon, the active one also shows its name; status strip "Sin alertas críticas en Los Lagos" + update time, hidden when there is a Crítico; live events pinned first by level; news of the last 48 hours below; weekly security summary card (Seguridad, Informativo, visible until the next one); "Nacional" tag; color = level only.
- S4. Live event card: short text with latest state; horizontal step line (max 5 most recent), tapping a step changes the text; times centered under each dot; no line with a single update; "Ver evento ›". Crítico card: thick red border, pink background, solid red badge, official instruction inside. Thin red strip under the header when the Crítico card scrolls out of view; tapping it scrolls back.
- S5. Event page: level, state label (En curso / En seguimiento / Finalizado), summary, official instruction, collapsed map (Leaflet loaded only when opened), vertical timeline with the same dots, Share.
- S6. News page `/noticia/{id}` for every news item: summary, key facts, source link, Share. Map only if it has a location.
- S7. Share on every card and page: Web Share API, fallback copies the link ("Enlace copiado"). Each page has Open Graph metadata.
- S8. Settings: region (Los Lagos only, "Más regiones próximamente"), "Noticias nacionales" toggle (on by default, persisted locally and applied to the home), notifications (Crítico always, Alto optional, off by default; activation wired in phase 5), iPhone install hint, about links.
- S9. Welcome: 3 steps, once per device (localStorage); iPhone shows install steps; not shown when arriving from a notification or shared link.
- S10. Freshness: always "Actualizado hace X min"; warning when data is older than 30 minutes. Home re-checks data every minute.
- S11. PWA: manifest, icons from logo A (192, 512, maskable, apple-touch-icon), service worker with offline fallback to last cached data.
- S12. No Deporte, no daily summary, no public Telegram channel in the UI.

Assumption (A1): events also carry `categoria`, `alcance`, `region` and optional `cita_oficial`, needed by the UI; the spec's event model does not list them.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1 | inline | done | 6051137 |
| T2 | S2, S10 | inline | done | 7693e22 |
| T3 | S3, S4, S7 | inline | done | 48c83f3 |
| T4 | S5, S6, S7 | inline | done | fc0dddd |
| T5 | S8, S9 | inline | done | a9beddf |
| T6 | S11, S12 | inline | done | 093d9c4 |

Route evidence: one sequential feature in a single repo; no writer trigger (no parallel independent units), so all tasks run inline.

## Log

- L1 (2026-12-04, user): "te parece si partimos con el desarrollo?, que necesitas?" then "dale nomas comienza".
- L2: Phase 0 done: spec doc updated with the UX/UI decisions (backup in scratchpad).
- L3: Engram mirror pending: memory writes were blocked by the auto-mode classifier earlier in this session.
- L4 (2026-12-04): T1-T6 done. Checks: vitest 24/24 (feed RED->GREEN, geo RED->GREEN), astro check 0 errors/0 warnings, build 10 pages, local preview smoke test 200 on /, evento, noticia, ajustes, bienvenida, manifest, sw.js, og.png, data/activos.json. Not verified on a real phone yet (install, iOS push hint, offline). Push permission only; FCM delivery is phase 5. Engram mirror still pending.
