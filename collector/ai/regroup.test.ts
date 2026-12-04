import { describe, expect, it } from 'vitest';
import type { Noticia } from '../../src/domain/types.ts';
import { buildRegroupPrompt, parseGroups, REGROUP_SYSTEM } from './regroup.ts';

const n = (id: string, titulo: string, over: Partial<Noticia> = {}) =>
  ({ id, titulo, resumen: '', comunas: ['osorno'], publicado_en: '2026-12-04T14:00:00.000Z', ...over }) as Noticia;

describe('buildRegroupPrompt', () => {
  it('lists the loose news and the open events', () => {
    const prompt = buildRegroupPrompt(
      [n('a', 'Corte de agua afecta a 60 mil clientes en Osorno', { resumen: 'Essal informa.' })],
      [{ id: 'e-1', tipo: 'corte_agua', titulo: 'Prolongación de corte de agua en Osorno', comunas: ['osorno'], estado: 'en_curso' }],
    );
    expect(prompt).toContain('a | 2026-12-04T14:00:00.000Z | osorno | Corte de agua afecta a 60 mil clientes en Osorno | Essal informa.');
    expect(prompt).toContain('e-1 [corte_agua, en_curso] Prolongación de corte de agua en Osorno (osorno)');
    expect(REGROUP_SYSTEM).toContain('"ninguno"');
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
