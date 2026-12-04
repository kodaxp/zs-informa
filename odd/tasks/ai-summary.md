# AI summary (phase 3)

Objective: turn the collector candidates (`data/entrada/`) into published news with Gemini: classify, summarize and decide what is discarded; write `data/noticias/AAAA-MM-DD.json` and rebuild `data/activos.json` for the site. Branch: `feat/ai-summary` (stacked on `feat/collector`). Delivery: work-unit commits, no push without asking. Test runner: Vitest (`npm test`).

## Specs

Source of truth: `../Noticias Zona Sur análisis de viabilidad.md`, sections 4, 5 and 6.

- S1. "Todas las llamadas piden respuesta en JSON. Para no pasar los límites de la capa gratuita, la IA solo procesa lo que sobrevive al paso 3, y los resultados se guardan para no repetir llamadas."
- S2. "Clasificar: recibe el texto y la fuente. Devuelve categoría (de la lista cerrada), comunas, nivel sugerido, puntaje de 1 a 5 en urgencia, alcance, cercanía y novedad, y si se descarta, con el motivo. Para la fuente `nacional`, responde además si cambia algo práctico para alguien en Los Lagos esta semana."
- S3. "Resumir: 3 a 4 líneas con qué pasó, dónde, qué hacer y quién lo dijo. Sin adjetivos, sin cifras que no estén en la fuente. Si hay una instrucción oficial, va textual."
- S4. Business rules (section 5): exclusions ("farándula, publicidad, opinión, aniversarios sin novedad, noticias nacionales que no cambian nada en la región y notas repetidas"), crime news ("Nunca se publican nombres de víctimas, detenidos ni menores"), national news ("entra si tiene efecto directo ... se descarta si es una pelea, una declaración o una encuesta"), deporte out of the MVP.
- S5. Levels: "primero el oficial, después reglas fijas y al final el puntaje de la IA".
- S6. "Ninguna noticia se publica sin fuente y link."
- S7. `data/activos.json`: "eventos activos y noticias de las últimas 48 horas (lo que lee la portada)"; news stay while `vigente_hasta` is in the future.
- S8. Secret `GEMINI_API_KEY` from the environment (GitHub Secrets or local `.env`), never in the code.

Assumptions:

- A1. Classify and summarize run in one call per batch of candidates (several items per request), to stay under the free-tier request limits. Validation (step 7) and event grouping (step 5) are phase 4.
- A2. Until double validation exists (phase 4), Alto or Crítico suggested only by the AI is published as Medio with `validacion: pendiente`. Official levels (Senapred) are kept, also with `validacion: pendiente`.
- A3. Repeated stories (the same fact from several outlets) are detected by the AI against the titles already published in the last 48 hours and discarded as `repetida`.
- A4. Crime items marked `resumen_seguridad` by the collector are not sent to the AI in this phase; the weekly security summary is a later task.
- A5. Each run processes at most a configurable number of candidates (default 40), official sources first, then newest. A rate-limit error stops the run and leaves the rest for the next one.
- A6. The model is configurable with `GEMINI_MODEL`; the default is `gemini-3.5-flash`, verified with the user's free-tier key (see L4).
- A7. Google News gives only titles. When an item has no text it is published with an empty summary (title and source link only); 3 to 4 lines need the article text.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S2, S3, S4, S8, A1, A6 | inline | done | dbbfdda |
| T2 | S2, S4, S5, S6, A2, A3, A4, A5 | inline | done | 8e16b09 |
| T3 | S7 | inline | done | 959e7c7 |
| T4 | S1, S8 | inline | done | (this commit) |

T1: AI port, Gemini adapter, prompt and response schema. T2: summarize step (batches, cache, level rules, mapping to `Noticia`). T3: rebuild `data/activos.json`. T4: CLI `npm run summarize`, docs.

Route evidence: one sequential feature; no writer trigger, so all inline.

## Log

- L1 (2026-12-04): "no sigue nomas" (continue without review; next phase after the collector).
- L2 (2026-12-04): `.env` cannot be read in this session (deny rule), so the real Gemini call is not verified; tests use a fake client.
- L3 (2026-12-04): T1-T4 done. Checks: vitest 80/80 (prompt/response validation, summarize, activos, chileDay each RED then GREEN; existing home tests still pass with the exported visibility rule), tsc clean, `npm run summarize` without key exits 1 with the message, `npm run collect -- --dry-run` unchanged after extracting files.ts. Not verified: a real Gemini call (no key in this session) and the default model name on the free tier.
- L4 (2026-12-04): User added GEMINI_API_KEY to .env. Real dry run: gemini-3.8-flash and 3.7-flash answered 503 (high demand); gemini-2.5-flash is 404 for new users; gemini-3.5-flash works. First output invented context from title-only items (for example "ante las condiciones meteorológicas desfavorables" for a CONAF title). Fix: items carry `solo_titulo` and the prompt forbids adding anything beyond the title; 429 and 503 now stop the run without spending item retries (RetryLaterError). Re-run: 6 published, 2 discarded (deporte, irrelevante), summaries only rephrase the titles.
- L5 (2026-12-04): "mmmm que me recomiendas? ahora si no hay descripción dejamos solo titulo no? seria mejor que titulo y repetirlo con otras palabras". Done: title-only items get an empty summary; the card and the news page hide it. Recommended (pending the user's answer): publish Informativo only with urgencia or alcance of at least 3.
- L6 (2026-12-04): "dale si, como puedo verlo? puedes levantarlo?" Informativo now needs urgencia or alcance >= 3 (discard `poco_relevante`).
