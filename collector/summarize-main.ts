// `npm run summarize`: sends the pending candidates to Gemini, appends the published news to
// data/noticias/AAAA-MM-DD.json and rebuilds data/activos.json for the site.
//
// Needs GEMINI_API_KEY (GitHub Secret, or a local .env file that is git-ignored).
// Options: --dry-run (print, write nothing), --limite N (max candidates sent this run),
// --horas N (age window, default 48; only for a one-off backfill together with `collect -- --horas N`).
import type { Evento, Noticia } from '../src/domain/types.ts';
import { buildActivos } from './activos.ts';
import { positiveIntArg } from './cli.ts';
import { createAiChain, providersFromEnv } from './ai/chain.ts';
import { combineCoverage, coverageFromDuplicates, mergeCoverage } from './ai/coverage.ts';
import { joinLooseNews } from './ai/regroup.ts';
import { refreshSummaries } from './ai/rewrite.ts';
import { createBodyFinder } from './bodies.ts';
import { loadCuerpos } from './config.ts';
import { createDetailSearch } from './detail.ts';
import { applyFixedRules, closeStale, relevel } from './events.ts';
import {
  allJsonFiles,
  chileDay,
  DATA,
  ENTRADA,
  ESTADO,
  EVENTOS,
  NOTICIAS,
  readJson,
  recentDayFiles,
  recordMerges,
  removeEvents,
  rewriteNews,
  writeJson,
} from './files.ts';
import type { Candidato } from './filter.ts';
import { fetchText } from './readers/fetch.ts';
import { type CacheEntry, pruneCache, runSummarize } from './summarize.ts';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const limite = positiveIntArg(argv, '--limite');
const ventanaHoras = positiveIntArg(argv, '--horas');

const providers = providersFromEnv(process.env);
if (providers.length === 0) {
  console.error(
    'Falta una clave de IA (GEMINI_API_KEY, GROQ_API_KEY u OPENROUTER_API_KEY). ' +
      'Agrégala a un archivo .env (está en .gitignore) o como secreto de GitHub Actions.',
  );
  process.exit(1);
}

const now = new Date();
// One Chile day more than the window covers it across midnight (three days for 48 hours).
const candidatos = recentDayFiles(ENTRADA, now, Math.ceil((ventanaHoras ?? 48) / 24) + 1).flatMap((f) => readJson<Candidato[]>(f, []));
const noticiaFiles = recentDayFiles(NOTICIAS, now, 8);
const publicadas = noticiaFiles.flatMap((f) => readJson<Noticia[]>(f, []));
const cacheFile = new URL('ia.json', ESTADO);
// Events with no news for 24 hours are finished before the new news are grouped.
const closed = closeStale(
  allJsonFiles(EVENTOS).map((f) => readJson<Evento>(f, {} as Evento)),
  now,
);
// Fixed level rules apply to open events too (for example an ongoing water cut is Alto).
const leveled = relevel(closed.eventos, now);
const stale = { eventos: leveled.eventos, cerrados: closed.cerrados, renivelados: leveled.cambiados };

const ai = createAiChain(providers);
const cuerpos = loadCuerpos();
const run = await runSummarize({
  candidatos,
  cache: readJson<Record<string, CacheEntry>>(cacheFile, {}),
  publicadas,
  ai,
  now,
  limite,
  ventanaHoras,
  eventos: stale.eventos,
  // Alto or Crítico title-only news get their text from another outlet with a clean route.
  buscarDetalle: createDetailSearch(cuerpos, fetchText, createBodyFinder(cuerpos, fetchText)),
});
const { nuevas, cache, reporte } = run;
// News published before their event existed join it once the event changes (one AI call, only when needed).
const antes = new Map(run.reagrupadas.map((n) => [n.id, n]));
const joined = await joinLooseNews({
  eventos: run.eventos,
  noticias: publicadas.map((n) => antes.get(n.id) ?? n),
  cambiados: run.cambiados,
  ai,
  now,
});
const movidas = new Map([...run.reagrupadas, ...joined.movidas].map((n) => [n.id, n]));
// Fixed rules (no AI): same place, type and name is the same incident; repeated stories become one card.
const pool = [...publicadas.map((n) => movidas.get(n.id) ?? n), ...nuevas];
const fixed = applyFixedRules(joined.eventos, pool, now);
const cambiados = [...new Set([...run.cambiados, ...joined.cambiados, ...fixed.cambiados])];
// A story told by several outlets: one call rewrites its summary from what every outlet told.
const coberturas = mergeCoverage(run.coberturas, coverageFromDuplicates(pool, fixed.noticias));
const combined = await combineCoverage(fixed.noticias, coberturas, ai);
const nuevasFinal = combined.slice(publicadas.length);
const reagrupadas = combined.slice(0, publicadas.length).filter((n, i) => n !== publicadas[i]);
// One call rewrites the title and summary of every event that got news, from all its updates.
const eventos = await refreshSummaries(fixed.eventos, cambiados, ai, now);

console.log(
  `IA ${JSON.stringify(ai.uso())}` +
    (ai.agotados().length ? ` | sin cuota: ${ai.agotados().join(', ')}` : '') +
    ` | enviados ${reporte.enviados} | publicadas ${reporte.publicadas} | ` +
    `descartes ${JSON.stringify(reporte.descartes)} | sin respuesta ${reporte.sin_respuesta}` +
    (reporte.con_detalle ? ` | urgentes con texto de otro medio ${reporte.con_detalle}` : '') +
    (reporte.detenido_por_limite ? ' | detenido por límite de la API' : ''),
);
for (const e of reporte.errores) console.log(`  error: ${e}`);
const sumados = Object.values(coberturas).reduce((n, list) => n + list.length, 0);
if (sumados) console.log(`Medios sumados a noticias publicadas: ${sumados}, en ${Object.keys(coberturas).length} noticias`);
if (cambiados.length || stale.cerrados.length || stale.renivelados.length || reagrupadas.length) {
  console.log(
    `Eventos: ${cambiados.length} con novedades, ${stale.cerrados.length} finalizados por 24 h sin novedades, ` +
      `${stale.renivelados.length} con nivel recalculado, ${reagrupadas.length} noticias anteriores reagrupadas, ` +
      `${Object.keys(fixed.fusiones).length} eventos fusionados`,
  );
}

if (dryRun) {
  for (const n of nuevas) {
    console.log(`  + [${n.categoria}/${n.nivel}${n.evento_id ? ` ${n.evento_id}` : ''}] ${n.titulo}\n    ${n.resumen}`);
    if (n.cita_oficial) console.log(`    Instrucción oficial: «${n.cita_oficial}»`);
    for (const f of n.otras_fuentes ?? []) console.log(`    También en ${f.nombre}${f.titulo ? `: ${f.titulo}` : ''}`);
  }
  for (const e of eventos.filter((x) => cambiados.includes(x.id))) {
    console.log(`  evento ${e.id} [${e.tipo}/${e.nivel}/${e.estado}] ${e.titulo} (${e.actualizaciones.length} actualizaciones)`);
  }
} else {
  if (nuevasFinal.length) {
    const dayFile = new URL(`${chileDay(now)}.json`, NOTICIAS);
    writeJson(dayFile, [...readJson<Noticia[]>(dayFile, []), ...nuevasFinal]);
  }
  rewriteNews(NOTICIAS, reagrupadas);
  writeJson(cacheFile, pruneCache(cache, now));
  writeJson(new URL('ultimo-resumen.json', ESTADO), { en: now.toISOString(), ia: ai.uso(), sin_cuota: ai.agotados(), ...reporte });
  for (const e of eventos.filter((x) => cambiados.includes(x.id) || stale.cerrados.includes(x.id) || stale.renivelados.includes(x.id))) {
    writeJson(new URL(`${e.id}.json`, EVENTOS), e);
  }
  // Merged events are removed; their old links redirect to the kept event.
  removeEvents(EVENTOS, Object.keys(fixed.fusiones));
  recordMerges(new URL('fusiones.json', DATA), fixed.fusiones);
  writeJson(new URL('activos.json', DATA), buildActivos({ noticias: fixed.noticias, eventos, now }));
}
