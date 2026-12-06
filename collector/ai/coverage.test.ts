import { describe, expect, it } from 'vitest';
import type { Noticia } from '../../src/domain/types.ts';
import type { AiClient, AiRequest } from './client.ts';
import { combineCoverage, coverageFromDuplicates } from './coverage.ts';

const noticia = (id: string, over: Partial<Noticia> = {}): Noticia =>
  ({
    id, titulo: `Título ${id}`, resumen: `Resumen ${id}.`, evento_id: null, publicado_en: '2026-12-05T12:00:00.000Z',
    fuente: { id: 'google-news', nombre: 'CLG Medios', tipo: 'medio', url: `https://x.cl/${id}` }, ...over,
  }) as Noticia;

function ai(answer: unknown) {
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

describe('combineCoverage', () => {
  const fonasa = noticia('p1', { titulo: 'Fonasa habilita hora silenciosa', resumen: 'Fonasa Osorno habilita una hora silenciosa.' });
  const aportes = { p1: [{ medio: 'MiradaSurTV', titulo: 'Hora silenciosa en Fonasa', texto: 'Atiende de 8 a 10 horas.' }] };

  it('rewrites title and summary from what every outlet told, in one call', async () => {
    const fake = ai({ noticias: [{ id: 'p1', titulo: 'Fonasa Osorno atiende con hora silenciosa', resumen: 'Fonasa Osorno atiende con menos estímulos de 8 a 10 horas.' }] });
    const out = await combineCoverage([fonasa, noticia('other')], aportes, fake.client);
    expect(out.map((n) => [n.id, n.titulo, n.resumen])).toEqual([
      ['p1', 'Fonasa Osorno atiende con hora silenciosa', 'Fonasa Osorno atiende con menos estímulos de 8 a 10 horas.'],
      ['other', 'Título other', 'Resumen other.'],
    ]);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.prompt).toContain('CLG Medios: Fonasa habilita hora silenciosa. Fonasa Osorno habilita una hora silenciosa.');
    expect(fake.calls[0]!.prompt).toContain('MiradaSurTV: Hora silenciosa en Fonasa. Atiende de 8 a 10 horas.');
  });

  it('does not call the AI when the other outlets only sent titles, or when the news is part of an event', async () => {
    const fake = ai({ noticias: [] });
    const titles = { p1: [{ medio: 'MiradaSurTV', titulo: 'Hora silenciosa en Fonasa', texto: '' }] };
    expect(await combineCoverage([fonasa], titles, fake.client)).toEqual([fonasa]);
    expect(await combineCoverage([{ ...fonasa, evento_id: 'e-1' }], aportes, fake.client)).toEqual([{ ...fonasa, evento_id: 'e-1' }]);
    expect(fake.calls).toHaveLength(0);
  });

  it('keeps the news as they are when the AI fails or leaves out the summary', async () => {
    expect(await combineCoverage([fonasa], aportes, ai(new Error('quota')).client)).toEqual([fonasa]);
    expect(await combineCoverage([fonasa], aportes, ai({ noticias: [{ id: 'p1', titulo: 'X', resumen: '' }] }).client)).toEqual([fonasa]);
    expect(await combineCoverage([fonasa], aportes, ai({ noticias: [{ id: 'p1', titulo: 'Le\u0011a', resumen: 'Texto.' }] }).client)).toEqual([fonasa]);
    expect(await combineCoverage([fonasa], aportes, ai({ noticias: [{ id: 'p1', titulo: 'Fonasa Osorn0', resumen: 'Texto.' }] }).client)).toEqual([fonasa]);
  });
});

describe('coverageFromDuplicates', () => {
  it('returns, for each kept news, what the news newly hidden behind it told', () => {
    const before = [noticia('a'), noticia('b', { fuente: { id: 'g', nombre: 'MiradaSurTV', tipo: 'medio', url: 'https://m' } }), noticia('c', { duplicada_de: 'a' })];
    const after = [before[0]!, { ...before[1]!, duplicada_de: 'a' }, before[2]!];
    expect(coverageFromDuplicates(before, after)).toEqual({ a: [{ medio: 'MiradaSurTV', titulo: 'Título b', texto: 'Resumen b.' }] });
  });
});
