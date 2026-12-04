// Collector entry point: `npm run collect` (add `-- --todas` to ignore source
// frequencies, `-- --dry-run` to print the report without writing files).
//
// Reads config/*.json and data/estado/, writes the day's candidates to
// data/entrada/AAAA-MM-DD.json (Chile date) and updates data/estado/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { TIME_ZONE } from '../src/domain/feed.ts';
import { loadComunas, loadExclusiones, loadFuentes } from './config.ts';
import type { Candidato } from './filter.ts';
import { emptyState, runCollector, type Estado } from './pipeline.ts';
import { createPlaceDetector } from './places.ts';
import { fetchText } from './readers/fetch.ts';

const DATA = new URL('../data/', import.meta.url);
const ESTADO = new URL('estado/', DATA);
const ENTRADA = new URL('entrada/', DATA);

const readJson = <T>(url: URL, fallback: T): T => (existsSync(url) ? (JSON.parse(readFileSync(url, 'utf8')) as T) : fallback);
const writeJson = (url: URL, value: unknown): void => writeFileSync(url, JSON.stringify(value, null, 2) + '\n');

const args = new Set(process.argv.slice(2));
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
});

const day = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now);
const r = result.reporte;
console.log(
  `Fuentes leídas: ${r.fuentes_leidas.join(', ') || 'ninguna'} | leídos ${r.leidos} | candidatos ${r.candidatos} | ` +
    `descartes ${JSON.stringify(r.descartes)} | errores ${r.errores.length}`,
);
for (const e of r.errores) console.log(`  error ${e.fuente}: ${e.feed} → ${e.mensaje}`);
if (r.sin_datos_24h.length) console.log(`  sin datos hace más de 24 h: ${r.sin_datos_24h.join(', ')}`);

if (dryRun) {
  for (const c of result.candidatos) console.log(`  + [${c.categoria_sugerida ?? '?'}] ${c.titulo} (${c.comunas.join(', ') || c.alcance})`);
} else {
  mkdirSync(ESTADO, { recursive: true });
  mkdirSync(ENTRADA, { recursive: true });
  const dayFile = new URL(`${day}.json`, ENTRADA);
  const existing = readJson<Candidato[]>(dayFile, []);
  if (result.candidatos.length) writeJson(dayFile, [...existing, ...result.candidatos]);
  writeJson(new URL('vistos.json', ESTADO), result.estado.vistos);
  writeJson(new URL('fuentes.json', ESTADO), result.estado.fuentes);
  writeJson(new URL('ultima-ejecucion.json', ESTADO), r);
}
