// Event summary (spec, "Reescribir el resumen"): with each update the AI rewrites the event's
// title and its 3 or 4 lines from all its updates. One call per run covers every changed event.
import type { Evento } from '../../src/domain/types.ts';
import type { AiClient } from './client.ts';
import { TITLE_RULE } from './title.ts';

export const REWRITE_SCHEMA = {
  type: 'object',
  properties: {
    eventos: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, titulo: { type: 'string' }, resumen: { type: 'string' } },
        required: ['id', 'titulo', 'resumen'],
      },
    },
  },
  required: ['eventos'],
} as const;

export const REWRITE_SYSTEM = `Eres el editor de ZS Informa (Región de Los Lagos, Chile). Cada evento junta varias noticias sobre el mismo hecho.
Para cada evento escribe, en español de Chile neutro:
- titulo: ${TITLE_RULE} Incluye el estado más reciente (controlado, repuesto, alerta rebajada).
- resumen: 3 a 4 líneas que junten lo que dicen todas las actualizaciones: primero el estado más reciente, después qué pasó, dónde, a quiénes afecta, qué hacer y quién lo informó. Sin adjetivos. Usa solo lo que dicen las actualizaciones: no inventes cifras, horas, lugares, causas ni recomendaciones. Si solo hay títulos, el resumen solo puede juntar lo que dicen esos títulos.
Respondes solo con el JSON pedido, un resultado por evento.`;

export function buildRewritePrompt(eventos: Evento[]): string {
  return eventos
    .map((e) => {
      const updates = [...e.actualizaciones]
        .sort((a, b) => a.hora.localeCompare(b.hora))
        .map((u) => `  ${u.hora} ${u.fuente}: ${u.texto}`);
      return `${e.id} (${e.tipo}, ${e.estado})\n${updates.join('\n')}`;
    })
    .join('\n\n');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Rewrites title and summary of the events in `ids`. On any failure the events stay as they are. */
export async function refreshSummaries(eventos: Evento[], ids: string[], ai: AiClient): Promise<Evento[]> {
  const changed = eventos.filter((e) => ids.includes(e.id));
  if (!changed.length) return eventos;
  let raw: unknown;
  try {
    raw = await ai.json({ system: REWRITE_SYSTEM, prompt: buildRewritePrompt(changed), schema: REWRITE_SCHEMA });
  } catch {
    return eventos;
  }
  const answers = new Map<string, { titulo: string; resumen: string }>();
  for (const r of isObj(raw) && Array.isArray(raw.eventos) ? raw.eventos : []) {
    if (!isObj(r) || typeof r.id !== 'string') continue;
    const titulo = text(r.titulo);
    const resumen = text(r.resumen);
    if (titulo && resumen) answers.set(r.id, { titulo, resumen });
  }
  return eventos.map((e) => {
    const a = ids.includes(e.id) ? answers.get(e.id) : undefined;
    return a ? { ...e, titulo: a.titulo, resumen_actual: a.resumen } : e;
  });
}
