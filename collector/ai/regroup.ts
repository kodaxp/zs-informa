// One-off (or occasional) regrouping of news already published: the AI points out the news that
// are about the same incident, so they end up in one event instead of several loose cards.
import type { Evento, Noticia } from '../../src/domain/types.ts';
import { applyGroups, type Group, isOpen } from '../events.ts';
import type { AiClient } from './client.ts';
import { ESTADO_RULE, INCIDENTE_RULE } from './levels.ts';
import { chileStamp, nowLine, type OpenEvent, TIPOS_EVENTO } from './prompt.ts';

const ESTADOS = ['en_curso', 'seguimiento', 'finalizado'] as const;

export const REGROUP_SCHEMA = {
  type: 'object',
  properties: {
    grupos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          evento_id: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          tipo_evento: { type: 'string', enum: [...TIPOS_EVENTO, 'ninguno'] },
          estado_evento: { anyOf: [{ type: 'string', enum: [...ESTADOS] }, { type: 'null' }] },
          ids: { type: 'array', items: { type: 'string' } },
        },
        required: ['evento_id', 'tipo_evento', 'estado_evento', 'ids'],
      },
    },
  },
  required: ['grupos'],
} as const;

export const REGROUP_SYSTEM = `Eres el editor de ZS Informa (Región de Los Lagos, Chile). Recibes noticias ya publicadas y los eventos abiertos.
Agrupa las noticias que tratan del mismo incidente: el mismo hecho en el mismo lugar, aunque cada una cuente otro aspecto (la cifra de afectados, un sector, una extensión del plazo, una reacción de una autoridad).
Respondes solo con el JSON pedido:
- grupos: uno por incidente con al menos dos noticias, o con una noticia que pertenece a un evento abierto.
- evento_id: el id del evento abierto si el grupo es de ese incidente; si no, null.
- tipo_evento: si el grupo es sobre ${INCIDENTE_RULE} Si son la misma noticia contada por varios medios pero no es un incidente (una decisión, un anuncio, una obra, un trámite): "ninguno".
- estado_evento: lo que dice la noticia más reciente del grupo que habla de cómo está el incidente: ${ESTADO_RULE} Si tipo_evento es "ninguno", null.
- ids: los ids de las noticias del grupo.
No agrupes hechos distintos solo porque son del mismo tipo o de la misma comuna (dos cortes de luz programados en días distintos son dos hechos). Una noticia que no se parece a ninguna otra no va en ningún grupo.`;

export function buildRegroupPrompt(noticias: Noticia[], open: OpenEvent[], now = new Date()): string {
  const events = open.length
    ? `Eventos abiertos:\n${open.map((e) => `${e.id} [${e.tipo}, ${e.estado}] ${e.titulo} (${e.comunas.join(', ') || 'región'})`).join('\n')}`
    : 'No hay eventos abiertos.';
  const lines = noticias.map((x) => `${x.id} | ${chileStamp(x.publicado_en)} | ${x.comunas.join(', ') || 'región'} | ${x.titulo} | ${x.resumen}`);
  return `${nowLine(now)}\n${events}\n\nNoticias publicadas (id | publicada | comunas | título | resumen):\n${lines.join('\n')}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseGroups(raw: unknown, newsIds: Set<string>, eventIds: Set<string>): Group[] {
  if (!isObj(raw) || !Array.isArray(raw.grupos)) return [];
  const out: Group[] = [];
  for (const g of raw.grupos) {
    if (!isObj(g) || !Array.isArray(g.ids)) continue;
    const tipo = g.tipo_evento;
    if (typeof tipo !== 'string' || !([...TIPOS_EVENTO, 'ninguno'] as string[]).includes(tipo)) continue;
    const evento_id = typeof g.evento_id === 'string' && g.evento_id ? g.evento_id : null;
    if (evento_id !== null && !eventIds.has(evento_id)) continue;
    const ids = g.ids.filter((x): x is string => typeof x === 'string' && newsIds.has(x));
    if (!ids.length) continue;
    const estado = (ESTADOS as readonly unknown[]).includes(g.estado_evento) ? (g.estado_evento as Group['estado']) : null;
    out.push({ evento_id, tipo: tipo as Group['tipo'], estado, ids });
  }
  return out;
}

const WINDOW_MS = 48 * 3600_000;

export interface JoinInput {
  eventos: Evento[];
  /** Published news (the ones already in an event are skipped). */
  noticias: Noticia[];
  /** Events created or updated in this run. */
  cambiados: string[];
  ai: AiClient;
  now: Date;
}

/**
 * Runs after events change: news published before their event existed (for example the first
 * report of a water cut, hours before the event opened) join it. Only loose news of the last 48
 * hours that share a commune with a changed event are checked, and they only join existing events.
 * When the AI fails nothing changes; the next update of the event tries again.
 */
export async function joinLooseNews(input: JoinInput): Promise<{ eventos: Evento[]; movidas: Noticia[]; cambiados: string[] }> {
  const unchanged = { eventos: input.eventos, movidas: [], cambiados: [] };
  const targets = input.eventos.filter((e) => input.cambiados.includes(e.id) && isOpen(e, input.now));
  const comunas = new Set(targets.flatMap((e) => e.comunas));
  const loose = input.noticias.filter(
    (n) =>
      n.evento_id === null &&
      !n.duplicada_de &&
      input.now.getTime() - new Date(n.publicado_en).getTime() <= WINDOW_MS &&
      n.comunas.some((c) => comunas.has(c)),
  );
  if (!loose.length) return unchanged;
  let raw: unknown;
  try {
    raw = await input.ai.json({
      system: REGROUP_SYSTEM,
      prompt: buildRegroupPrompt(
        loose,
        targets.map((e) => ({ id: e.id, tipo: e.tipo, titulo: e.titulo, comunas: e.comunas, estado: e.estado })),
        input.now,
      ),
      schema: REGROUP_SCHEMA,
    });
  } catch {
    return unchanged;
  }
  const groups = parseGroups(raw, new Set(loose.map((n) => n.id)), new Set(targets.map((e) => e.id))).filter(
    (g) => g.evento_id !== null,
  );
  const out = applyGroups(input.eventos, loose, groups, input.now);
  return { eventos: out.eventos, movidas: out.noticias.filter((n) => n.evento_id !== null), cambiados: out.cambiados };
}
