import { describe, expect, it } from 'vitest';
import type { Evento } from '../../src/domain/types.ts';
import { type AiClient, type AiRequest, RetryLaterError } from './client.ts';
import { buildRewritePrompt, refreshSummaries, REWRITE_SYSTEM } from './rewrite.ts';

const evento = (id: string, over: Partial<Evento> = {}): Evento => ({
  id,
  tipo: 'corte_agua',
  categoria: 'servicios',
  titulo: 'Prolongación de corte de agua en Osorno',
  estado: 'en_curso',
  nivel: 'medio',
  historial_nivel: [],
  comunas: ['osorno'],
  region: 'los-lagos',
  alcance: 'regional',
  ubicacion: null,
  resumen_actual: 'Último texto.',
  cita_oficial: null,
  actualizaciones: [
    { hora: '2026-12-04T14:08:00Z', texto: 'Corte de agua afecta a 60 mil clientes en Osorno', fuente: 'BioBioChile', url: 'https://a' },
    { hora: '2026-12-04T19:46:00Z', texto: 'Essal extiende la reposición en Rahue hasta las 23:00.', fuente: 'Radio Sago', url: 'https://b' },
  ],
  creado_en: '2026-12-04T14:08:00Z',
  actualizado_en: '2026-12-04T19:46:00Z',
  fijado: false,
  ...over,
});

function fakeAi(answer: unknown) {
  const calls: AiRequest[] = [];
  const client: AiClient = {
    async json(req) {
      calls.push(req);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { client, calls };
}

describe('buildRewritePrompt', () => {
  it('sends every update of each event, oldest first, with its time and source', () => {
    const prompt = buildRewritePrompt([evento('e-1')], new Date('2026-12-04T18:00:00Z'));
    expect(prompt).toContain('Ahora en Chile: viernes, 4 de diciembre de 2026, 15:00.');
    expect(prompt).toContain('e-1 (corte_agua, en_curso)');
    expect(prompt).toContain('2026-12-04 11:08 (hora de Chile) BioBioChile: Corte de agua afecta a 60 mil clientes en Osorno');
    expect(prompt.indexOf('BioBioChile')).toBeLessThan(prompt.indexOf('Radio Sago'));
  });

  it('tells that a finished event stays finished and its later notes come after the incident', () => {
    expect(REWRITE_SYSTEM).toContain('Si el evento está finalizado, el título y la primera frase dicen que terminó');
  });
});

describe('refreshSummaries', () => {
  it('rewrites the title and summary of the changed events with one AI call', async () => {
    const ai = fakeAi({ eventos: [{ id: 'e-1', titulo: 'Corte de agua en Osorno', resumen: 'Resumen de todo.' }] });
    const out = await refreshSummaries([evento('e-1'), evento('e-2')], ['e-1'], ai.client);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.prompt).not.toContain('e-2');
    expect(out.map((e) => [e.id, e.titulo, e.resumen_actual])).toEqual([
      ['e-1', 'Corte de agua en Osorno', 'Resumen de todo.'],
      ['e-2', 'Prolongación de corte de agua en Osorno', 'Último texto.'],
    ]);
  });

  it('keeps the events as they are when the AI fails or answers badly', async () => {
    for (const answer of [
      new RetryLaterError(),
      { eventos: [{ id: 'e-1', titulo: '', resumen: '' }] },
      { eventos: [{ id: 'e-1', titulo: 'Acopio de le\u0011a', resumen: 'Texto.' }] },
      { eventos: [{ id: 'e-1', titulo: 'Corte en Osorn0', resumen: 'Texto.' }] },
    ]) {
      const out = await refreshSummaries([evento('e-1')], ['e-1'], fakeAi(answer).client);
      expect([out[0]!.titulo, out[0]!.resumen_actual]).toEqual(['Prolongación de corte de agua en Osorno', 'Último texto.']);
    }
  });

  it('does not call the AI when no event changed', async () => {
    const ai = fakeAi({ eventos: [] });
    await refreshSummaries([evento('e-1')], [], ai.client);
    expect(ai.calls).toHaveLength(0);
  });
});
