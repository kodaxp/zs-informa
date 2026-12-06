// Collector entry point: `npm run collect` (add `-- --todas` to ignore source
// frequencies, `-- --dry-run` to print the report without writing files, `-- --horas N` to widen
// the 48-hour age window for a one-off backfill).
//
// Reads config/*.json and data/estado/, writes the day's candidates to
// data/entrada/AAAA-MM-DD.json (Chile date) and updates data/estado/.
import { positiveIntArg } from './cli.ts';
import { chileDay, ENTRADA, ESTADO, pruneDayFiles, readJson, writeJson } from './files.ts';
import { createBodyFinder } from './bodies.ts';
import { loadComunas, loadCuerpos, loadExclusiones, loadFuentes } from './config.ts';
import type { Candidato } from './filter.ts';
import { emptyState, runCollector, type Estado } from './pipeline.ts';
import { createPlaceDetector } from './places.ts';
import { fetchText } from './readers/fetch.ts';

const argv = process.argv.slice(2);
const args = new Set(argv);
const ventanaHoras = positiveIntArg(argv, '--horas');
const dryRun = args.has('--dry-run');
const now = new Date();

const estado: Estado = {
  ...emptyState(),
  vistos: readJson(new URL('vistos.json', ESTADO), {}),
  fuentes: readJson(new URL('fuentes.json', ESTADO), {}),
};

const result = await runCollector({
  fuentes: loadFuentes(),
  fetchText,
  now,
  estado,
  detectPlaces: createPlaceDetector(loadComunas()),
  exclusiones: loadExclusiones(),
  todas: args.has('--todas'),
  ventanaHoras,
  buscarCuerpo: createBodyFinder(loadCuerpos(), fetchText),
});

const day = chileDay(now);
const r = result.reporte;
console.log(
  `Fuentes leídas: ${r.fuentes_leidas.join(', ') || 'ninguna'} | leídos ${r.leidos} | candidatos ${r.candidatos} | ` +
    `descartes ${JSON.stringify(r.descartes)} | errores ${r.errores.length}`,
);
console.log(
  `  con texto ${r.con_texto}/${r.candidatos} | cuerpos encontrados ${r.cuerpos.encontrados}/${r.cuerpos.buscados}`,
);
for (const e of r.errores) console.log(`  error ${e.fuente}: ${e.feed} → ${e.mensaje}`);
if (r.sin_datos_24h.length) console.log(`  sin datos hace más de 24 h: ${r.sin_datos_24h.join(', ')}`);

if (dryRun) {
  for (const c of result.candidatos) console.log(`  + [${c.categoria_sugerida ?? '?'}] ${c.titulo} (${c.comunas.join(', ') || c.alcance})`);
} else {
  const dayFile = new URL(`${day}.json`, ENTRADA);
  const existing = readJson<Candidato[]>(dayFile, []);
  if (result.candidatos.length) writeJson(dayFile, [...existing, ...result.candidatos]);
  writeJson(new URL('vistos.json', ESTADO), result.estado.vistos);
  writeJson(new URL('fuentes.json', ESTADO), result.estado.fuentes);
  writeJson(new URL('ultima-ejecucion.json', ESTADO), r);
  // The AI step reads only the last 48 hours; three Chile days cover it across midnight.
  pruneDayFiles(ENTRADA, now, 3);
}
