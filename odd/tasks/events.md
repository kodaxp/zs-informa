# Live events and double validation (phase 4)

Objective: group the news of one incident into an event with a timeline, state and level, and publish Alto and Crítico only after the double validation. Branch: `feat/events` (from `main`). Delivery: work-unit commits; push to `main` only with the user's OK. Test runner: Vitest.

## Specs

Source of truth: `../Noticias Zona Sur análisis de viabilidad.md`, sections 3, 4, 6 and "Eventos en vivo".

- S1. "Agrupar en eventos: mismo tipo, misma zona y últimas horas se suma al evento abierto; los casos dudosos los decide la IA."
- S2. Event model (section 4): `id, tipo (incendio | alerta | corte_luz | corte_agua | ruta | volcan | clima | otro), titulo, estado, nivel, historial_nivel, comunas, ubicacion, resumen_actual, actualizaciones [{hora, texto, fuente, url}], creado_en, actualizado_en, fijado`; one file per event in `data/eventos/{id}.json`; news carry `evento_id`.
- S3. States: "En curso (`en_curso`): la emergencia sigue. En seguimiento (`seguimiento`): ya no avanza pero no termina (incendio controlado, servicio reponiéndose, ruta con restricción, alerta rebajada); deja de estar fijado. Finalizado (`finalizado`): terminó según la fuente oficial o tras 24 horas sin novedades."
- S4. "Las novedades de un evento sí entran como actualización" (not discarded as repeated).
- S5. Test case: "Incendio forestal en Alerce, Puerto Montt: en combate, luego controlado, luego querella del alcalde → Un solo evento en Emergencias, con tres actualizaciones; deja de estar fijado al controlarse".
- S6. Double validation for Alto and Crítico: "1. Nivel leído del dato, no interpretado. 2. Vigencia y lugar. 3. Segunda lectura independiente ... responde sí o no a tres preguntas: ¿la fuente dice ese nivel?, ¿ese lugar?, ¿esa hora? Debe citar la frase exacta que lo respalda. Si no coincide, el evento baja a Medio y no notifica. 4. Segunda fuente cuando no es oficial. Un Crítico que no viene de Senapred o Conaf necesita confirmación de otra fuente distinta. 5. Aprobación manual para los casos dudosos."
- S7. "Una alerta antigua, una de otra región o una con la comuna equivocada no se publican ni notifican."

Assumptions:

- A1. Grouping runs in the same AI call as classification (no extra request): the prompt lists the open events and the AI returns `tipo_evento`, `estado_evento` and `evento_id`. Rules decide first; the AI suggestion is used only among open events of the same type.
- A2. A new event is created only for an incident (`tipo_evento` other than `ninguno`) of level Medio or higher. Scheduled cuts and notices stay as news (spec test case "Corte de luz programado ... Servicios, Medio").
- A3. (Replaced by S8, L5.) `resumen_actual` was the latest update's text; now one AI call per run rewrites the title and summary of every changed event.
- A4. Event level: the latest official update's level if there is one, otherwise the highest validated level of its updates. `finalizado` from a source counts only for official sources; any source can move it to `seguimiento`.
- A5. Control 2: an Alto or Crítico older than 12 hours or already expired (`vigente_hasta`) is lowered to Medio (`rebajada`). The place is checked by the second reading, for regional and national news alike (L3).
- A6. Control 5 (manual approval by Telegram) is phase 6. Until then a Crítico that is not official, even with a second source, is published as Alto with `validacion: pendiente`.
- A7. If the second reading cannot run (quota), the item is published as Medio with `validacion: pendiente`.
- A8. News that belong to an open event are not repeated as separate cards on the home page; the archive still lists them.

- S8. "Reescribir el resumen. Con cada actualización, la IA rehace las 3 o 4 líneas de arriba con lo último." User (L5): "reagrupar me refiero a que solo se vea una card, un resumen de la descripción de todas las noticias y eventos si aplica".
- S9. User (L4): "tengo una duda por noticias repetidas ... son lo mismo no? como podemos hacer que la IA los identifique?" and "si, revisa lo que tenemos y que se identifiquen las que son iguales y se agrupen solo en una".
- S10. User (L5): "si se agrupan varias noticias en una sola card que en fuente se coloquen todos los lados de donde sale"; "sale que ese evento esta en curso, pero no sale diferenciado ni con el tag de en vivo".

- S11. User (L7): "el borde no me gusta"; the non-incident groups "no las veo lo suficiente importantes como para estar aqui"; "las horas estan como al reves no?"; "un informativo no puede ser mas importante que un medio no? no deberia quedar arriba".

- S12. User (L8): "fijo para todos, darle un mejor seguimiento a eso, tipo que este corte de agua que estamos viendo no sea medio si no alto, me explico? cortes de luz igual". Spec levels table: Alto includes "corte de luz masivo"; Medio "Corte programado".

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S4, A1, A2 | inline | done | 2ede09e |
| T2 | S6, S7, A5, A6, A7 | inline | done | 47650e4 |
| T3 | S1, S2, S3, S5, A3, A4 | inline | done | 8b722ee |
| T4 | S2, S3, A8 | inline | done | 48b1d06 |
| T5 | S10 | inline | done | 5c7316d |
| T6 | S8, S9 | inline | done | 5e01f6a |
| T7 | S11 | inline | done | b459bbd |
| T8 | S12 | inline | done | (this commit) |

T1: AI fields for events (schema, prompt, parser). T2: double validation (second reading, controls 2 to 4). T3: grouping and event updates. T4: wiring in summarize (load, close stale, write files), home without duplicates, docs.

Route evidence: one sequential feature, each task builds on the previous one; no writer trigger, so all inline. Forecast about 600 authored lines.

## Log

- L1 (2026-12-04): "si subelo, luego sigue con lo de los eventos".
- L2 (2026-12-04): T1-T4 done. Checks: vitest 115/115 (prompt event fields, validation controls 2 to 5, grouping including the spec's Alerce case, summarize wiring, home without duplicates; each RED then GREEN), tsc and astro check clean, build ok. Real dry run with gemini-3.5-flash-lite: 40 sent, 5 published, one event opened (structural fire in Osorno). Not verified with real data: an update joining an existing event and a real Alto/Crítico second reading (none in today's candidates).
- L3 (2026-12-04): "si, esa doble validación aplica para region y nacional no? recuerda que ahora nos regimos por hambas". Fixed: national news were lowered to Medio without a check; now they go through the second reading with the place "Todo Chile". National and region-wide events no longer merge. vitest 117/117.

- L4 (2026-12-04): "tengo una duda por noticias repetidas, quizas de lugares diferentes ... son lo mismo no? como podemos hacer que la IA los identifique?" then "si, revisa lo que tenemos y que se identifiquen las que son iguales y se agrupen solo en una".
- L5 (2026-12-04): "ademas sale que ese evento esta en curso, pero no sale diferenciado ni con el tag de en vivo"; "si se agrupan varias noticias en una sola card que en fuente se coloquen todos los lados de donde sale"; "reagrupar me refiero a que solo se vea una card, un resumen de la descripción de todas las noticias y eventos si aplica se entiende? como lo habiamos definido".
- L6 (2026-12-04): T5 and T6 done. Event cards show the state tag, a side border for ongoing Medio events and every source. The classification call returns `relacionadas` (published news of the same incident) and they join the event; `npm run regroup` groups what is already published; one call per run rewrites the title and summary of changed events, and the card opens on that summary. vitest 131/131, astro check clean. RED observed for absorb/applyGroups, relacionadas, rewriteNews, eventSources; the rewrite module tests were written together with the code. Real regroup dry run: 3 groups (Osorno water cut with 3 news, Quellón hyperbaric chamber, Chiloé teacher). Missed: "Cortes no programados de agua afectan a sectores de Rahue Alto" was not put in the water group.
- L7 (2026-12-04): "antes de [imagen] el borde no me gusta.... y estas [imagen] no las veo lo suficiente importantes como para estar aqui... ademas las horas estan como al reves no? por que quedaron ahi?" and "de todas formas un informativo no puede ser mas importante que un medio no? no deberia quedar arriba...". Done: side border removed; timeline steps from another day show the date (times crossed midnight); repeated news that are not an incident become one news card with every source (`duplicada_de`, `otras_fuentes`) instead of an event of type otro, and the two existing ones were converted without an AI call; follow-up events and news are ordered together by level then newest. vitest 137/137, astro check clean, build ok.
- L8 (2026-12-04): "se puede añadir algo tipo personalizado? tipo cortes de luz, cortes de agua, aumentar un poco la importancia?" then "fijo para todos, darle un mejor seguimiento a eso, tipo que este corte de agua que estamos viendo no sea medio si no alto, me explico? cortes de luz igual". Done: fixed rule in the event level (ongoing corte_agua/corte_luz is at least Alto, official level still wins, back to base in seguimiento); classification and second-reading prompts count an unscheduled ongoing cut as Alto; summarize re-levels open events each run. vitest 141/141.
- L9 (2026-12-04): "igual Autoridades evalúan homologación de cámara hiperbárica en Quellón esto como se definio? lo veo mas informativo que nada". The visible copy (MiradaSurTV) was Medio from the AI. Fixed: the prompt's Medio needs a concrete effect in the coming days; plans, evaluations, projects and administrative steps are Informativo. The published item was set to Informativo by hand.
- L10 (2026-12-04): "que pasa con las noticias del día anterior por ejemplo a la del agua? si mañana sale algo? como se ven las horas?" then "si, dale lo subes de una". Fixed: the event card and page showed only the clock time of the last update; now "ayer 17:11" or "1 dic 09:05" when it is not today, refreshed every minute on the home page. vitest 144/144.
- L11 (2026-12-04): "en las noticias anteriores me sale esta Prolongacion de corte de agua potable en Osorno no esta dentro del evento?" It was in the event; the archive listed every news item. Fixed: the archive shows each event once, as its card, on the day of its last update, and leaves out its news. vitest 145/145.
- L12 (2026-12-04): "las anteriores no deberian ser pasado las 48 horas y que no esten en un evento activo no?, por que sale esa?" Fixed: the archive keeps only what left the home page (news older than 48 hours or no longer in force; finished events older than 48 hours, as one card). Open events and their news are not in the archive.
- L13 (2026-12-04): "y lo de luz y agua a lo mejor deberiamos dejarlas como criticas, por que para mi no lo es pero para alguien de osorno si" then "ok, dejalo en alto pero el banner de que no hay criticos quitalo". Water and power cuts stay Alto. Removed the "Sin alertas críticas en Los Lagos" banner; the Crítico banner and the stale-data warning stay.
