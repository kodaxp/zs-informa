# Article bodies

Objective: give the AI the body of each news item, not only its title, through clean routes (official APIs, public sitemaps, plain article HTML). Branch: `feat/article-bodies` (from `origin/main`). Delivery: work-unit commits, no push without asking. Test runner: Vitest (`npm test`).

## Specs

- S1. "Necesitamos una forma limpia de acceder a los cuerpos, ya sea para mejora el cómo se muestra, sacar la importante y mostrar el resumen"
- S2. Target: "Yo creería que con un 70% que logremos sacar de lo que mostramos es genial no?" Agreed plan (6 Dec 2026): first the clean routes, measured at about 56 % of the 85 news published on 4-6 Dec; SoyChile is investigated afterwards. The undocumented Google News link decoding is out unless the user authorizes it explicitly.
- S3. Local outlets that run WordPress (MiradaSurTV, El Insular, Soy de Osorno, CLG Medios) are read through the public WordPress REST API (`/wp-json/wp/v2/posts`), which carries the full body instead of the RSS excerpt.
- S4. A candidate without text whose outlet has a clean route gets its body before the AI step: WordPress outlets through the REST API search; Radio Sago, Diario de Osorno, Diario de Puerto Montt and BioBio through their public sitemap (title matched to the article URL) and the article HTML.
- S5. A failed lookup never drops the item or stops the run: it keeps its title-only text.
- S6. The run report says how many candidates carry text, so the S2 target can be measured.

Assumptions:

- A1. The body sent to the AI is capped (first paragraphs, about 2000 characters): the lead carries what, where and when, and the Gemini quota is already the limit of each run.
- A2. WordPress RSS boilerplate ("La entrada … se publicó primero en …") is removed.

## Tasks

- [x] T1 (S3, S5, A1, A2) WordPress REST reader for the local outlets. Route: inline. Evidence: RED/GREEN in readers and pipeline tests; live run 76/76 local candidates with body (1055-1996 chars avg). Commit: see L4.
- [x] T2 (S1, S4, S5, A1) Body lookup for title-only candidates (WordPress search, sitemap + article HTML). Route: inline. Evidence: bodies and pipeline tests; live lookups Diario de Osorno 15/15, Radio Sago 7/7, BioBio 4/4. Commit: see L5.
- [x] T3 (S2, S6) Text coverage in the run report, live measurement against the target. Route: inline. Evidence: report `con_texto` and `cuerpos`; measurement in L5.

## Log

- L1 (2026-12-06, user): "Necesitamos una forma limpia de acceder a los cuerpos, ya sea para mejora el cómo se muestra, sacar la importante y mostrar el resumen / Yo creería que con un 70% que logremos sacar de lo que mostramos es genial no?" Then "Dale" to the plan: clean routes first (~56 %), SoyChile later.
- L2 (2026-12-06): probe evidence in memory note `source-probe-2026-12-04` (WordPress REST works for 4 local outlets; Radio Sago, Diario de Osorno, Diario de Puerto Montt and BioBio have sitemaps and server-rendered articles; SoyChile, El Vacanudo, El Repuertero and Paislobo have no clean route). Commit f264a8d holds the earlier focus work on this branch.
- L3: routes are inline: one behavior chain, no parallel units.
- L4 (2026-12-06): T1 done. Also fixed `decodeEntities` for named accented entities (`re&uacute;ne` reached a published title).
- L5 (2026-12-06): T2 and T3 done. Article text = largest run of consecutive paragraphs (gap measured in visible text), promotion cut ("Recibe nuestras noticias", "Suscríbete", ©). BioBio uses `static/google-news-sitemap.xml` (its `news-sitemap.xml` is stale). Measurement on the 45 news published on 4 Dec that have their candidate locally: with text 8 (18 %) before, 19 (42 %) now; retroactive lookups undercount BioBio and Radio Sago, whose sitemaps keep only recent days. Below S2: SoyChile alone is 10 of 45 (22 %). Next: investigate SoyChile (S2).
- L6 (2026-12-06): Gentle AI review (reliability lens) approved and acknowledged. Fixed from its advisories: body lookup needs a close date (3 days) and a two-way title match; lookups go emergencies first; body cap without spaces. Not changed, with reason: Enfoque Digital removal (Huasco outlet), El Calbucano hint (a hint has no default location), road prefixes (whole-word match, now tested), informativo to comunidad (user request).
