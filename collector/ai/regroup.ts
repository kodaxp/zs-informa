// One-off (or occasional) regrouping of news already published: the AI points out the news that
// are about the same incident, so they end up in one event instead of several loose cards.
import type { Noticia } from '../../src/domain/types.ts';
import type { Group } from '../events.ts';
import { type OpenEvent, TIPOS_EVENTO } from './prompt.ts';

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
- tipo_evento: si el grupo es un incidente que está pasando o acaba de pasar (incendio, alerta, corte de luz o de agua no programado, ruta cortada, volcán, temporal): incendio, alerta, corte_luz, corte_agua, ruta, volcan, clima u otro. Si son la misma noticia contada por varios medios pero no es un incidente (una decisión, un anuncio, una obra, un trámite): "ninguno".
- estado_evento: lo que dice la noticia más reciente del grupo: en_curso, seguimiento o finalizado.
- ids: los ids de las noticias del grupo.
No agrupes hechos distintos solo porque son del mismo tipo o de la misma comuna (dos cortes de luz programados en días distintos son dos hechos). Una noticia que no se parece a ninguna otra no va en ningún grupo.`;

export function buildRegroupPrompt(noticias: Noticia[], open: OpenEvent[]): string {
  const events = open.length
    ? `Eventos abiertos:\n${open.map((e) => `${e.id} [${e.tipo}, ${e.estado}] ${e.titulo} (${e.comunas.join(', ') || 'región'})`).join('\n')}`
    : 'No hay eventos abiertos.';
  const lines = noticias.map((x) => `${x.id} | ${x.publicado_en} | ${x.comunas.join(', ') || 'región'} | ${x.titulo} | ${x.resumen}`);
  return `${events}\n\nNoticias publicadas (id | publicada | comunas | título | resumen):\n${lines.join('\n')}`;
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
