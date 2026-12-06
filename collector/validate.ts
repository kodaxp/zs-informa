// Double validation for Alto and Crítico (spec, "Doble validación para Alto y Crítico").
// Control 1 (the official level is read from the data) happens before: the caller passes the
// official level when there is one. This module runs controls 2 and 3, and the interim rule for
// controls 4 and 5 until manual approval by Telegram exists (phase 6).
import type { Alcance, Nivel, Noticia } from '../src/domain/types.ts';
import { chileStamp, nowLine } from './ai/prompt.ts';
import type { AiClient } from './ai/client.ts';
import { fold } from './text.ts';

/** An Alto or Crítico older than this is not pinned or notified: it may be an old alert. */
const MAX_AGE_MS = 12 * 3600_000;

export interface ValidationInput {
  nivel: Nivel;
  /** Comes from an official source (Senapred, Conaf, a municipality). */
  oficial: boolean;
  titulo: string;
  texto: string;
  resumen: string;
  /** Place proposed for the news, in words ("Puerto Montt", "Región de Los Lagos", "Todo Chile"). */
  lugar: string;
  publicado_en: string;
  vigente_hasta: string | null;
  alcance: Alcance;
  now: Date;
  ai: AiClient;
}

export interface Validation {
  nivel: Nivel;
  validacion: Noticia['validacion'];
}

export const SECOND_READING_SCHEMA = {
  type: 'object',
  properties: {
    nivel_ok: { type: 'boolean' },
    lugar_ok: { type: 'boolean' },
    hora_ok: { type: 'boolean' },
    cita: { type: 'string' },
  },
  required: ['nivel_ok', 'lugar_ok', 'hora_ok', 'cita'],
} as const;

const SECOND_READING_SYSTEM = `Eres un verificador. Recibes el texto original de una fuente y lo que se va a publicar.
Respondes solo con el JSON pedido. Responde true solo si el texto original lo dice de forma explícita:
- nivel_ok: ¿la fuente respalda ese nivel de urgencia? (critico: alerta roja, evacuación, alerta o evacuación por tsunami, volcán en alerta EAV 3 o más; alto: alerta amarilla, un incendio activo de cualquier tipo (un fuego concreto en un lugar, no refuerzos, prohibiciones de quemas ni prevención), Ruta 5, Ruta 215, Ruta 226 o Carretera Austral o paso Cardenal Samoré cortados, barcazas del canal de Chacao suspendidas, un corte de agua o de luz no programado que sigue afectando a un sector o una comuna, un corte de agua o de luz programado para hoy)
- lugar_ok: ¿la fuente dice ese lugar?
- hora_ok: ¿la fuente habla de algo actual a esa hora, no de un aviso antiguo?
- cita: la frase exacta del texto original que lo respalda, copiada sin cambios. Si no hay, "".`;

const HIGH: Nivel[] = ['critico', 'alto'];

function secondReadingPrompt(v: ValidationInput): string {
  return [
    'Texto original de la fuente:',
    v.titulo,
    v.texto,
    '',
    'Lo que se va a publicar:',
    `Resumen: ${v.resumen || v.titulo}`,
    `Nivel propuesto: ${v.nivel}`,
    `Lugar: ${v.lugar} (alcance ${v.alcance})`,
    `Hora de publicación: ${chileStamp(v.publicado_en)}`,
    nowLine(v.now),
  ].join('\n');
}

function confirmed(raw: unknown, original: string): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (r.nivel_ok !== true || r.lugar_ok !== true || r.hora_ok !== true) return false;
  const cita = typeof r.cita === 'string' ? fold(r.cita).trim() : '';
  // The quote must be in the source: a quote the model wrote itself proves nothing.
  return cita !== '' && fold(original).includes(` ${cita} `);
}

export async function validateLevel(v: ValidationInput): Promise<Validation> {
  if (!HIGH.includes(v.nivel)) return { nivel: v.nivel, validacion: 'no_aplica' };

  // Control 2: recent and still in force. The place (a commune of the region, or the whole country
  // for national news with an effect here) is checked by the second reading.
  const now = v.now.getTime();
  const old = now - new Date(v.publicado_en).getTime() > MAX_AGE_MS;
  const expired = v.vigente_hasta !== null && new Date(v.vigente_hasta).getTime() <= now;
  if (old || expired) return { nivel: 'medio', validacion: 'rebajada' };

  // Control 3: independent second reading with only the original text and the proposal.
  let raw: unknown;
  try {
    raw = await v.ai.json({ system: SECOND_READING_SYSTEM, prompt: secondReadingPrompt(v), schema: SECOND_READING_SCHEMA });
  } catch {
    // Quota, overload or a bad answer: never publish a high level that was not checked.
    return { nivel: 'medio', validacion: 'pendiente' };
  }
  if (!confirmed(raw, `${v.titulo} ${v.texto}`)) return { nivel: 'medio', validacion: 'rebajada' };

  // Controls 4 and 5: a Crítico that is not official needs a second source and manual approval
  // (phase 6). Until then it is published as Alto and stays pending.
  if (v.nivel === 'critico' && !v.oficial) return { nivel: 'alto', validacion: 'pendiente' };
  return { nivel: v.nivel, validacion: 'aprobada' };
}
