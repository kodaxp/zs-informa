# Automate and publish (phase 7)

Objective: GitHub Actions runs `collect` and `summarize` every 10 minutes and publishes the site on GitHub Pages at https://kodaxp.github.io/zs-informa/. Branch: `feat/deploy` (stacked on `feat/ai-summary`). Delivery: work-unit commits; push and merge into `main` only with the user's OK. Test runner: Vitest.

## Specs

- S1. Spec section 3: "Flujo cada 10 minutos (GitHub Actions)" ending in "Guardar los JSON en el repositorio y regenerar el sitio".
- S2. Spec section 9: "GEMINI_API_KEY ... El repositorio es público, así que nunca van en el código."
- S3. "El costo mensual es US$ 0." (public repo: Actions and Pages are free).

Assumptions:

- A1. Collector state (`data/estado/`, `data/entrada/`) lives in the Actions cache, not in git, to avoid one commit every 10 minutes. Only `data/noticias/` (the archive behind shared links) is committed, and only when there are new news. `data/activos.json` is regenerated on every run for the deploy but not committed (main keeps the example data for local work).
- A2. If the Actions cache is lost, candidates already published are never sent to the AI again (guard by news id).
- A3. Old files are pruned: `data/entrada/` keeps 3 Chile days, the AI cache keeps 7 days.
- A4. The site is deployed on every run so the "Actualizado hace X min" label stays fresh, also when nothing new was published.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | A2, A3 | inline | done | db15491 |
| T2 | S1, S2, S3, A1, A4 | inline | done | (this commit) |

T1: guard against republishing and pruning. T2: workflow, setup docs.

## Log

- L1 (2026-12-04): "vamos con la 7 entonces".
- L2 (2026-12-04): T1 and T2 done. Checks: vitest 89/89 (republish guard, cache pruning, day-file pruning RED then GREEN), tsc clean, workflow YAML parses. Not verified: the workflow itself (actionlint not installed; first real run needs push, Pages source set to GitHub Actions and the GEMINI_API_KEY secret).
