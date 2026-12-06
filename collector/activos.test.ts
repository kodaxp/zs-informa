import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from '../src/domain/types.ts';
import { buildActivos } from './activos.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

const n = (id: string, publicado: string, vigente: string | null = null) =>
  ({ id, publicado_en: publicado, vigente_hasta: vigente }) as Noticia;
const e = (id: string, estado: Evento['estado']) => ({ id, estado }) as Evento;

describe('buildActivos', () => {
  it('keeps a finished event that got a later note, for the home page list', () => {
    const later = { ...e('f', 'finalizado'), finalizado_en: ago(6), actualizado_en: ago(2) } as Evento;
    const quiet = { ...e('q', 'finalizado'), finalizado_en: ago(6), actualizado_en: ago(6) } as Evento;
    expect(buildActivos({ noticias: [], eventos: [later, quiet], now: NOW }).eventos.map((x) => x.id)).toEqual(['f']);
  });

  it('keeps news of the last 48 hours or still in force, newest first', () => {
    const activos = buildActivos({
      noticias: [n('old', ago(50)), n('recent', ago(2)), n('weekly', ago(96), ago(-72)), n('expired', ago(3), ago(1)), n('mid', ago(20))],
      eventos: [],
      now: NOW,
    });
    expect(activos.noticias.map((x) => x.id)).toEqual(['recent', 'mid', 'weekly']);
  });

  it('keeps events that are not finished, and stamps the generation time and region', () => {
    const activos = buildActivos({ noticias: [], eventos: [e('a', 'en_curso'), e('b', 'finalizado'), e('c', 'seguimiento')], now: NOW });
    expect(activos).toEqual({ generado_en: NOW.toISOString(), region: 'los-lagos', eventos: [e('a', 'en_curso'), e('c', 'seguimiento')], noticias: [] });
  });

  it('keeps one copy of each news id, the latest one', () => {
    const activos = buildActivos({ noticias: [{ ...n('x', ago(5)), titulo: 'v1' }, { ...n('x', ago(5)), titulo: 'v2' }], eventos: [], now: NOW });
    expect(activos.noticias.map((x) => x.titulo)).toEqual(['v2']);
  });
});
