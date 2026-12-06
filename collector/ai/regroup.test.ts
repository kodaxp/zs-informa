import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from '../../src/domain/types.ts';
import type { AiClient } from './client.ts';
import { ESTADO_RULE, INCIDENTE_RULE } from './levels.ts';
import { SYSTEM_INSTRUCTION } from './prompt.ts';
import { buildRegroupPrompt, joinLooseNews, parseGroups, REGROUP_SYSTEM } from './regroup.ts';

const n = (id: string, titulo: string, over: Partial<Noticia> = {}) =>
  ({ id, titulo, resumen: '', comunas: ['osorno'], publicado_en: '2026-12-04T14:00:00.000Z', ...over }) as Noticia;

describe('buildRegroupPrompt', () => {
  it('lists the loose news and the open events', () => {
    const prompt = buildRegroupPrompt(
      [n('a', 'Corte de agua afecta a 60 mil clientes en Osorno', { resumen: 'Essal informa.' })],
      [{ id: 'e-1', tipo: 'corte_agua', titulo: 'Prolongación de corte de agua en Osorno', comunas: ['osorno'], estado: 'en_curso' }],
      new Date('2026-12-04T18:00:00Z'),
    );
    expect(prompt).toContain('Ahora en Chile: viernes, 4 de diciembre de 2026, 15:00.');
    expect(prompt).toContain('a | 2026-12-04 11:00 (hora de Chile) | osorno | Corte de agua afecta a 60 mil clientes en Osorno | Essal informa.');
    expect(prompt).toContain('e-1 [corte_agua, en_curso] Prolongación de corte de agua en Osorno (osorno)');
    expect(REGROUP_SYSTEM).toContain('"ninguno"');
  });

  it('uses the same event type and state rules as the classification', () => {
    for (const system of [REGROUP_SYSTEM, SYSTEM_INSTRUCTION]) {
      expect(system).toContain(INCIDENTE_RULE);
      expect(system).toContain(ESTADO_RULE);
    }
    expect(ESTADO_RULE).toContain('seguimiento (el servicio ya está volviendo, con restricción, alerta rebajada)');
    expect(ESTADO_RULE).toContain('finalizado solo si la fuente dice explícitamente que el incidente terminó (incendio controlado, apagado o extinguido');
  });
});

describe('parseGroups', () => {
  it('keeps valid groups, drops unknown ids, unknown events and invalid types', () => {
    const raw = {
      grupos: [
        { evento_id: null, tipo_evento: 'corte_agua', estado_evento: 'en_curso', ids: ['a', 'b', 'zz'] },
        { evento_id: 'e-1', tipo_evento: 'corte_agua', estado_evento: null, ids: ['c'] },
        { evento_id: 'e-9', tipo_evento: 'corte_agua', estado_evento: null, ids: ['a'] },
        { evento_id: null, tipo_evento: 'raro', estado_evento: null, ids: ['a', 'b'] },
      ],
    };
    expect(parseGroups(raw, new Set(['a', 'b', 'c']), new Set(['e-1']))).toEqual([
      { evento_id: null, tipo: 'corte_agua', estado: 'en_curso', ids: ['a', 'b'] },
      { evento_id: 'e-1', tipo: 'corte_agua', estado: null, ids: ['c'] },
    ]);
    expect(parseGroups('nada', new Set(), new Set())).toEqual([]);
  });
});

describe('joinLooseNews', () => {
  const NOW = new Date('2026-12-04T23:00:00.000Z');
  const evento = {
    id: 'e-1',
    tipo: 'corte_agua',
    titulo: 'Corte de agua en Osorno',
    estado: 'en_curso',
    nivel: 'alto',
    historial_nivel: [{ nivel: 'alto', desde: '2026-12-04T14:00:00.000Z' }],
    comunas: ['osorno'],
    alcance: 'regional',
    actualizaciones: [{ hora: '2026-12-04T14:00:00.000Z', texto: 'Corte de agua.', fuente: 'BioBio', url: 'https://x/1', nivel: 'medio', oficial: false }],
    creado_en: '2026-12-04T14:00:00.000Z',
    actualizado_en: '2026-12-04T22:00:00.000Z',
    fijado: true,
  } as unknown as Evento;
  const rahue = n('r', 'Cortes no programados de agua afectan a sectores de Rahue Alto', {
    publicado_en: '2026-12-04T10:16:00.000Z',
    evento_id: null,
    fuente: { id: 'x', nombre: 'Radio Sago', tipo: 'medio', url: 'https://x/r' },
  });
  const fakeAi = (answer: unknown) => {
    const calls: string[] = [];
    const client: AiClient = { json: async ({ prompt }) => (calls.push(prompt), answer) };
    return { client, calls };
  };

  it('joins a loose news item of the same commune to the event that changed', async () => {
    const ai = fakeAi({ grupos: [{ evento_id: 'e-1', tipo_evento: 'corte_agua', estado_evento: 'en_curso', ids: ['r'] }] });
    const out = await joinLooseNews({ eventos: [evento], noticias: [rahue], cambiados: ['e-1'], ai: ai.client, now: NOW });
    expect(out.movidas.map((x) => [x.id, x.evento_id])).toEqual([['r', 'e-1']]);
    expect(out.eventos[0]!.actualizaciones.map((a) => a.url)).toEqual(['https://x/r', 'https://x/1']);
    expect(out.cambiados).toEqual(['e-1']);
    expect(ai.calls[0]).toContain('Rahue Alto');
  });

  it('does not call the AI when no loose news share a commune with the changed events', async () => {
    const ai = fakeAi({ grupos: [] });
    const lejos = { ...rahue, comunas: ['castro'] };
    const out = await joinLooseNews({ eventos: [evento], noticias: [lejos], cambiados: ['e-1'], ai: ai.client, now: NOW });
    expect([ai.calls.length, out.movidas.length]).toEqual([0, 0]);
  });

  it('only joins existing events: groups that would open a new event are ignored', async () => {
    const ai = fakeAi({ grupos: [{ evento_id: null, tipo_evento: 'corte_agua', estado_evento: 'en_curso', ids: ['r'] }] });
    const out = await joinLooseNews({ eventos: [evento], noticias: [rahue], cambiados: ['e-1'], ai: ai.client, now: NOW });
    expect([out.movidas.length, out.cambiados.length, out.eventos[0]]).toEqual([0, 0, evento]);
  });

  it('leaves everything as it was when the AI fails', async () => {
    const client: AiClient = { json: async () => { throw new Error('503'); } };
    const out = await joinLooseNews({ eventos: [evento], noticias: [rahue], cambiados: ['e-1'], ai: client, now: NOW });
    expect([out.movidas.length, out.eventos[0]]).toEqual([0, evento]);
  });
});
