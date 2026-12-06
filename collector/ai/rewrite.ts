// Event summary (spec, "Reescribir el resumen"): with each update the AI rewrites the event's
// title and its short summary from all its updates. One call per run covers every changed event.
import type { Evento } from '../../src/domain/types.ts';
import type { AiClient } from './client.ts';
import { chileStamp, nowLine } from './prompt.ts';
import { aiText, garbledWords, SUMMARY_RULE, TITLE_RULE } from './writing.ts';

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
- resumen: ${SUMMARY_RULE} Junta lo que dicen todas las actualizaciones; la primera frase es el estado más reciente. Si solo hay títulos, el resumen solo puede juntar lo que dicen esos títulos.
Si el evento está finalizado, el título y la primera frase dicen que terminó (controlado, extinguido, repuesto, habilitada); las notas posteriores (causas, investigación, compensaciones) van después como información posterior, sin presentar el incidente como activo.
Respondes solo con el JSON pedido, un resultado por evento.`;

export function buildRewritePrompt(eventos: Evento[], now = new Date()): string {
  return `${nowLine(now)}\n\n` + eventos
    .map((e) => {
      const updates = [...e.actualizaciones]
        .sort((a, b) => a.hora.localeCompare(b.hora))
        .map((u) => `  ${chileStamp(u.hora)} ${u.fuente}: ${u.texto}`);
      return `${e.id} (${e.tipo}, ${e.estado})\n${updates.join('\n')}`;
    })
    .join('\n\n');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = aiText;

/** Rewrites title and summary of the events in `ids`. On any failure the events stay as they are. */
export async function refreshSummaries(eventos: Evento[], ids: string[], ai: AiClient, now = new Date()): Promise<Evento[]> {
  const changed = eventos.filter((e) => ids.includes(e.id));
  if (!changed.length) return eventos;
  let raw: unknown;
  try {
    raw = await ai.json({ system: REWRITE_SYSTEM, prompt: buildRewritePrompt(changed, now), schema: REWRITE_SCHEMA });
  } catch {
    return eventos;
  }
  const answers = new Map<string, { titulo: string; resumen: string }>();
  for (const r of isObj(raw) && Array.isArray(raw.eventos) ? raw.eventos : []) {
    if (!isObj(r) || typeof r.id !== 'string') continue;
    const titulo = text(r.titulo);
    const resumen = text(r.resumen);
    const e = changed.find((x) => x.id === r.id);
    const source = e ? [e.titulo, ...e.actualizaciones.map((a) => a.texto)].join(' ') : '';
    if (titulo && resumen && !garbledWords(`${titulo} ${resumen}`, source).length) answers.set(r.id, { titulo, resumen });
  }
  return eventos.map((e) => {
    const a = ids.includes(e.id) ? answers.get(e.id) : undefined;
    return a ? { ...e, titulo: a.titulo, resumen_actual: a.resumen } : e;
  });
}
