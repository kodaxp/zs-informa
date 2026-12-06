// Repeated stories that are not an incident (the same announcement told by several outlets) stay
// one news item. Each outlet is listed on it, and its summary is rewritten from what every outlet
// told, so a detail that only one outlet gave (a schedule, who it applies to) is not lost.
import type { Noticia } from '../../src/domain/types.ts';
import type { AiClient } from './client.ts';

/** What another outlet told about a published news item. */
export interface Aporte {
  medio: string;
  titulo: string;
  /** Its text; empty when the outlet sent only the headline. */
  texto: string;
}

export type Coberturas = Record<string, Aporte[]>;

/** Adds `aportes` to `into`, per news id. */
export function mergeCoverage(into: Coberturas, more: Coberturas): Coberturas {
  const out: Coberturas = { ...into };
  for (const [id, list] of Object.entries(more)) out[id] = [...(out[id] ?? []), ...list];
  return out;
}

/** For each kept news item, what the news newly marked as its duplicates told. */
export function coverageFromDuplicates(before: Noticia[], after: Noticia[]): Coberturas {
  const was = new Map(before.map((n) => [n.id, n.duplicada_de]));
  const out: Coberturas = {};
  for (const n of after) {
    if (!n.duplicada_de || was.get(n.id) === n.duplicada_de) continue;
    (out[n.duplicada_de] ??= []).push({ medio: n.fuente.nombre, titulo: n.titulo, texto: n.resumen });
  }
  return out;
}

export const COVERAGE_SCHEMA = {
  type: 'object',
  properties: {
    noticias: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, titulo: { type: 'string' }, resumen: { type: 'string' } },
        required: ['id', 'titulo', 'resumen'],
      },
    },
  },
  required: ['noticias'],
} as const;

export const COVERAGE_SYSTEM = `Eres el editor de ZS Informa (Región de Los Lagos, Chile). Cada noticia fue contada por varios medios.
Para cada noticia escribe, en español de Chile neutro:
- titulo: corto, informativo, sin adjetivos ni signos de exclamación.
- resumen: 3 a 4 líneas que junten lo que dicen todos los medios: qué pasó, dónde, a quiénes afecta, qué hacer y quién lo informó. Si un medio trae un dato que los otros no traen (un horario, un plazo, a quiénes aplica), inclúyelo. Sin adjetivos. Usa solo lo que dicen los medios: no inventes cifras, horas, lugares, causas ni recomendaciones.
Respondes solo con el JSON pedido, un resultado por noticia.`;

const line = (medio: string, titulo: string, texto: string) => `  ${medio}: ${titulo}.${texto.trim() ? ` ${texto.trim()}` : ''}`;

export function buildCoveragePrompt(noticias: Noticia[], aportes: Coberturas): string {
  return noticias
    .map((n) =>
      [n.id, line(n.fuente.nombre, n.titulo, n.resumen), ...(aportes[n.id] ?? []).map((a) => line(a.medio, a.titulo, a.texto))].join('\n'),
    )
    .join('\n\n');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Rewrites title and summary of the news that got other outlets with text, in one call. News in an
 * event are left out (the event has its own summary), and so are outlets that sent only a headline:
 * there is nothing to add. On any failure the news stay as they are.
 */
export async function combineCoverage(noticias: Noticia[], aportes: Coberturas, ai: AiClient): Promise<Noticia[]> {
  const due = noticias.filter((n) => n.evento_id === null && (aportes[n.id] ?? []).some((a) => a.texto.trim()));
  if (!due.length) return noticias;
  let raw: unknown;
  try {
    raw = await ai.json({ system: COVERAGE_SYSTEM, prompt: buildCoveragePrompt(due, aportes), schema: COVERAGE_SCHEMA });
  } catch {
    return noticias;
  }
  const answers = new Map<string, { titulo: string; resumen: string }>();
  for (const r of isObj(raw) && Array.isArray(raw.noticias) ? raw.noticias : []) {
    if (!isObj(r) || typeof r.id !== 'string') continue;
    const titulo = text(r.titulo);
    const resumen = text(r.resumen);
    if (titulo && resumen) answers.set(r.id, { titulo, resumen });
  }
  return noticias.map((n) => {
    const a = due.includes(n) ? answers.get(n.id) : undefined;
    return a ? { ...n, ...a } : n;
  });
}
