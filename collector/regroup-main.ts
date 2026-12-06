// `npm run regroup`: asks the AI which news published in the last 48 hours are about the same
// incident and groups them into one event (new, or an open one). Meant to be run by hand, for
// example after a backfill or for news published before events existed.
// Options: --dry-run (print the groups, write nothing).
import type { Evento, Noticia } from '../src/domain/types.ts';
import { buildActivos } from './activos.ts';
import { createAiChain, providersFromEnv } from './ai/chain.ts';
import { buildRegroupPrompt, parseGroups, REGROUP_SCHEMA, REGROUP_SYSTEM } from './ai/regroup.ts';
import { refreshSummaries } from './ai/rewrite.ts';
import { applyDuplicates, applyGroups, isOpen } from './events.ts';
import { allJsonFiles, DATA, EVENTOS, NOTICIAS, readJson, recentDayFiles, rewriteNews, writeJson } from './files.ts';

const WINDOW_MS = 48 * 3600_000;
const dryRun = process.argv.includes('--dry-run');
const providers = providersFromEnv(process.env);
if (providers.length === 0) {
  console.error('Falta una clave de IA (GEMINI_API_KEY, GROQ_API_KEY u OPENROUTER_API_KEY). Agrégala a un archivo .env (está en .gitignore).');
  process.exit(1);
}

const now = new Date();
const publicadas = recentDayFiles(NOTICIAS, now, 8).flatMap((f) => readJson<Noticia[]>(f, []));
const recientes = publicadas.filter((n) => now.getTime() - new Date(n.publicado_en).getTime() <= WINDOW_MS);
const eventos = allJsonFiles(EVENTOS).map((f) => readJson<Evento>(f, {} as Evento));
const open = eventos.filter((e) => isOpen(e, now));
const sueltas = recientes.filter((n) => n.evento_id === null);

const ai = createAiChain(providers);
const raw = await ai.json({
  system: REGROUP_SYSTEM,
  prompt: buildRegroupPrompt(
    sueltas,
    open.map((e) => ({ id: e.id, tipo: e.tipo, titulo: e.titulo, comunas: e.comunas, estado: e.estado })),
    now,
  ),
  schema: REGROUP_SCHEMA,
});
const groups = parseGroups(raw, new Set(sueltas.map((n) => n.id)), new Set(open.map((e) => e.id)));
const out = applyGroups(eventos, recientes, groups, now);
out.eventos = await refreshSummaries(out.eventos, out.cambiados, ai, now);
// Repeated news that are not an incident: one card with every source; the rest are hidden.
const noticias = applyDuplicates(out.noticias, groups);
const movidas = noticias.filter((n, i) => n !== recientes[i]);
const ocultas = noticias.filter((n) => n.duplicada_de && !recientes.find((r) => r.id === n.id)?.duplicada_de);

console.log(
  `Noticias sueltas revisadas: ${sueltas.length} | grupos: ${groups.length} | ` +
    `sumadas a un evento: ${noticias.filter((n, i) => n.evento_id !== recientes[i]!.evento_id).length} | ` +
    `repetidas ocultas: ${ocultas.length}`,
);
for (const n of ocultas) console.log(`  repetida: ${n.titulo} → se mantiene ${n.duplicada_de}`);
for (const id of out.cambiados) {
  const e = out.eventos.find((x) => x.id === id)!;
  console.log(`  evento ${e.id} [${e.tipo}/${e.nivel}/${e.estado}] ${e.titulo}\n    resumen: ${e.resumen_actual}`);
  for (const u of e.actualizaciones) console.log(`    ${u.hora.slice(11, 16)} ${u.fuente}: ${u.texto.slice(0, 90)}`);
}

if (!dryRun && movidas.length) {
  for (const e of out.eventos.filter((x) => out.cambiados.includes(x.id))) writeJson(new URL(`${e.id}.json`, EVENTOS), e);
  rewriteNews(NOTICIAS, movidas);
  const byId = new Map(noticias.map((n) => [n.id, n]));
  const todas = publicadas.map((n) => byId.get(n.id) ?? n);
  writeJson(new URL('activos.json', DATA), buildActivos({ noticias: todas, eventos: out.eventos, now }));
}
