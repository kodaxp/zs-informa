import { describe, expect, it } from 'vitest';
import type { Nivel } from '../src/domain/types.ts';
import { type AiClient, type AiRequest, RetryLaterError } from './ai/client.ts';
import { ALTO_CASOS, CRITICO_CASOS } from './ai/levels.ts';
import { SYSTEM_INSTRUCTION } from './ai/prompt.ts';
import { SECOND_READING_SYSTEM, validateLevel, type ValidationInput } from './validate.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const TEXTO = 'Senapred declara Alerta Amarilla para la comuna de Puerto Montt por incendio forestal en Alerce.';

function fakeAi(answer: Record<string, unknown> | 'retry') {
  const calls: AiRequest[] = [];
  const client: AiClient = {
    async json(req) {
      calls.push(req);
      if (answer === 'retry') throw new RetryLaterError();
      return answer;
    },
  };
  return { client, calls };
}

const confirms = { nivel_ok: true, lugar_ok: true, hora_ok: true, cita: 'declara Alerta Amarilla para la comuna de Puerto Montt' };

const input = (nivel: Nivel, over: Partial<ValidationInput> = {}): Omit<ValidationInput, 'ai'> => ({
  nivel,
  oficial: true,
  titulo: 'Alerta Amarilla en Puerto Montt por incendio forestal',
  texto: TEXTO,
  resumen: 'Senapred declaró Alerta Amarilla en Puerto Montt por un incendio forestal en Alerce.',
  lugar: 'Puerto Montt',
  publicado_en: ago(1),
  vigente_hasta: null,
  alcance: 'regional',
  now: NOW,
  ...over,
});

describe('validateLevel (double validation for Alto and Crítico)', () => {
  it('does not validate Medio or Informativo', async () => {
    const ai = fakeAi(confirms);
    expect(await validateLevel({ ...input('medio'), ai: ai.client })).toEqual({ nivel: 'medio', validacion: 'no_aplica' });
    expect(ai.calls).toHaveLength(0);
  });

  it('keeps an official Alto when the second reading confirms it with an exact quote', async () => {
    const ai = fakeAi(confirms);
    expect(await validateLevel({ ...input('alto'), ai: ai.client })).toEqual({ nivel: 'alto', validacion: 'aprobada' });
    expect(ai.calls[0]!.prompt).toContain(TEXTO);
    expect(ai.calls[0]!.prompt).toContain('Nivel propuesto: alto');
    expect(ai.calls[0]!.prompt).toContain('Ahora en Chile: viernes, 4 de diciembre de 2026, 12:00.');
    expect(ai.calls[0]!.prompt).toContain('Hora de publicación: 2026-12-04 11:00 (hora de Chile)');
    expect(ai.calls[0]!.system).toContain('corte de agua o de luz no programado que sigue afectando');
    // Same level list as the classification prompt, or the second reading lowers the new cases.
    expect(ai.calls[0]!.system).toContain('un incendio activo de cualquier tipo');
    expect(ai.calls[0]!.system).toContain('tsunami');
    expect(ai.calls[0]!.system).toContain('barcazas del canal de Chacao suspendidas');
    expect(ai.calls[0]!.system).toContain('Ruta 215, Ruta 226, Carretera Austral');
    expect(ai.calls[0]!.system).toContain('corte de agua o de luz programado para hoy');
  });

  it('lowers to Medio when the source does not back the place, level or time', async () => {
    for (const no of ['nivel_ok', 'lugar_ok', 'hora_ok']) {
      const ai = fakeAi({ ...confirms, [no]: false });
      expect(await validateLevel({ ...input('alto'), ai: ai.client })).toEqual({ nivel: 'medio', validacion: 'rebajada' });
    }
  });

  it('lowers to Medio when the quote is not in the original text', async () => {
    const ai = fakeAi({ ...confirms, cita: 'evacuación inmediata del sector Alerce' });
    expect(await validateLevel({ ...input('alto'), ai: ai.client })).toEqual({ nivel: 'medio', validacion: 'rebajada' });
  });

  it('validates national items too, checking the national place', async () => {
    const ai = fakeAi(confirms);
    const nacional = input('alto', { alcance: 'nacional', lugar: 'Todo Chile' });
    expect(await validateLevel({ ...nacional, ai: ai.client })).toEqual({ nivel: 'alto', validacion: 'aprobada' });
    expect(ai.calls[0]!.prompt).toContain('Lugar: Todo Chile (alcance nacional)');
  });

  it('lowers old or expired items without asking the AI', async () => {
    for (const over of [{ publicado_en: ago(13) }, { vigente_hasta: ago(1) }]) {
      const ai = fakeAi(confirms);
      expect(await validateLevel({ ...input('critico', over), ai: ai.client })).toEqual({ nivel: 'medio', validacion: 'rebajada' });
      expect(ai.calls).toHaveLength(0);
    }
  });

  it('publishes a confirmed Crítico that is not official as Alto pending manual approval', async () => {
    const ai = fakeAi(confirms);
    expect(await validateLevel({ ...input('critico', { oficial: false }), ai: ai.client })).toEqual({ nivel: 'alto', validacion: 'pendiente' });
  });

  it('publishes as Medio not verified when the second reading cannot run, to try again in the next run', async () => {
    const ai = fakeAi('retry');
    expect(await validateLevel({ ...input('alto'), ai: ai.client })).toEqual({ nivel: 'medio', validacion: 'sin_verificar' });
  });

  it('tells the verifier that a title-only source is current at its publication time', async () => {
    const ai = fakeAi({ nivel_ok: false, lugar_ok: false, hora_ok: false, cita: '' });
    await validateLevel({ ...input('alto', { texto: '' }), ai: ai.client });
    expect(ai.calls[0]!.prompt).toContain('La fuente es solo un título: el momento de referencia es la hora de publicación.');
    await validateLevel({ ...input('alto'), ai: ai.client });
    expect(ai.calls[1]!.prompt).not.toContain('La fuente es solo un título');
  });

  it('uses the same Crítico and Alto cases as the classification', () => {
    expect(SECOND_READING_SYSTEM).toContain(`critico: ${CRITICO_CASOS}; alto: ${ALTO_CASOS})`);
    expect(SYSTEM_INSTRUCTION).toContain(`critico (${CRITICO_CASOS}), alto (${ALTO_CASOS}),`);
    expect(ALTO_CASOS).toContain('esté o no cerca de zonas pobladas');
  });
});
