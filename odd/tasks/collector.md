# Collector (phase 2)

Objective: read the sources, normalize, and discard without AI (spec section 3, steps 1 to 3, plus the rule part of step 4). The output is a daily file of candidates that phase 3 (Gemini) turns into published news. Branch: `feat/collector` (stacked on `feat/frontend-mvp`). Delivery: work-unit commits, no push without asking. Test runner: Vitest (`npm test`).

## Specs

Source of truth: `../Noticias Zona Sur análisis de viabilidad.md`, sections 2, 3, 4 and 5.

- S1. Sources, as agreed on 4 Dec 2026: Senapred through its public Telegram preview (`https://t.me/s/SenapredChile`), Google News RSS (one query per commune, per province and per topic), Radio Bío-Bío through Google News `site:biobiochile.cl` (its feedburner feed stopped on 11 Nov 2026), municipal `/feed/` where it exists (Puerto Montt), and the `nacional` source. Conaf and SAESA direct readers are out of this phase.
- S2. "Leer cada fuente que toque según su frecuencia. Cada lector devuelve elementos con texto, título, fecha, link y fuente."
- S3. "Normalizar: limpiar el texto, pasar fechas a la hora de Chile y detectar comunas y localidades con un listado fijo de la región (las 30 comunas y sus localidades principales, por ejemplo Entre Lagos en Puyehue)."
- S4. "Descartar sin IA: duplicados (mismo link o mismo texto), lo que no menciona ninguna comuna de Los Lagos, lo de más de 48 horas que no siga vigente y lo que calce con la lista de exclusión. Excepción: lo que viene de la fuente `nacional` no necesita mencionar una comuna; pasa a la IA, que decide si tiene efecto práctico en la región."
- S5. Nacional prefilter: "prefiltrados con palabras clave de efecto práctico (paro, feriado, ley, bono, alza, cambio de horario, elecciones, alerta nacional)".
- S6. Classification by rules (step 4, first part): "categoría (primero por regla de fuente; si no, la IA elige de la lista cerrada) y nivel (primero el oficial, después reglas fijas y al final el puntaje de la IA)". Levels: "Senapred roja es Crítico, amarilla es Alto y preventiva es Medio."
- S7. Test case: "Choque de Carabineros en la Ruta 5, km 22, en Lampa → Se descarta: no es de Los Lagos aunque diga 'Ruta 5'".
- S8. Config files: `config/fuentes.json`, `config/comunas.json` (comunas, localidades, provincia y coordenadas) and `config/exclusiones.json`.
- S9. "Aviso automático al administrador si una fuente deja de traer datos por más de un día." This phase records source health; the Telegram alert itself is phase 6.

Assumptions:

- A1. Output goes to `data/entrada/AAAA-MM-DD.json` (Chile date), not to `data/activos.json`: without the AI summary (phase 3) nothing is published. `data/activos.json` keeps the example data until then.
- A2. "Los Lagos" alone is not a region mention, because Los Lagos is also a commune of the Los Ríos region. Only "Región de Los Lagos" (or "región de Los Lagos") counts as a region-wide mention, with empty `comunas`.
- A3. Commune names that are common words or surnames (Castro, San Pablo, Río Negro, Llanquihue, Palena) only count when the text also has a regional context (another commune, a locality, a province or "Los Lagos"/"Chiloé").
- A4. Run state lives in `data/estado/` (seen items for 7 days, per-source last run and health, last run report with discard counts per reason).

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S3, S8, A2, A3 | inline | pending | |
| T2 | S1, S2 | inline | pending | |
| T3 | S4, S5, S6, S7 | inline | pending | |
| T4 | S1, S2, S9, A1, A4 | inline | pending | |

T1: commune config and place detection. T2: RSS and Telegram readers. T3: discard and rule classification. T4: pipeline, CLI (`npm run collect`), state and outputs.

Route evidence: one sequential feature; each task builds on the previous one; no writer trigger, so all inline. Forecast about 1,100 authored lines (config JSON included).

## Log

- L1 (2026-12-04): "si usala, como lo hariamos con las otras?" then, after the proposal (Senapred via its public Telegram, Google News, Bío-Bío, municipal feeds; Conaf and SAESA direct later): "me parece, dale nomas".
- L2 (2026-12-04): Source probe. Google News RSS and puertomontt.cl/feed/ work. imo.cl and ptovaras.cl have no /feed/. Senapred GraphQL needs Cognito guest credentials and SigV4; the guest call was blocked by the Claude Code auto-mode classifier, so we use the Telegram preview instead. Conaf data is Power BI; SAESA loads data with JS. Bío-Bío feedburner last item is 11 Nov 2026.
