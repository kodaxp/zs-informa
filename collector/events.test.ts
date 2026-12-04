import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from '../src/domain/types.ts';
import { applyToEvents, closeStale, type EventInput } from './events.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function noticia(id: string, over: Partial<Noticia> = {}): Noticia {
  return {
    id,
    titulo: `Título ${id}`,
    resumen: `Resumen ${id}.`,
    categoria: 'emergencias',
    nivel: 'medio',
    comunas: ['puerto-montt'],
    provincia: 'llanquihue',
    region: 'los-lagos',
    alcance: 'regional',
    fuente: { id: 'google-news', nombre: 'El Llanquihue', tipo: 'medio', url: `https://example.cl/${id}` },
    cita_oficial: null,
    ubicacion: null,
    publicado_en: ago(3),
    detectado_en: ago(3),
    vigente_hasta: null,
    evento_id: null,
    validacion: 'no_aplica',
    ...over,
  };
}

const input = (n: Noticia, over: Partial<EventInput> = {}): EventInput => ({
  noticia: n,
  tipo: 'incendio',
  estado: 'en_curso',
  sugerido: null,
  ...over,
});

function run(inputs: EventInput[], start: Evento[] = []) {
  let eventos = start;
  const ids: (string | null)[] = [];
  for (const i of inputs) {
    const out = applyToEvents(eventos, i, NOW);
    eventos = out.eventos;
    ids.push(out.evento?.id ?? null);
  }
  return { eventos, ids };
}

describe('applyToEvents', () => {
  it('spec case: fire in Alerce in combat, then controlled, then the mayor files a complaint → one event, three updates, unpinned', () => {
    const { eventos, ids } = run([
      input(noticia('a', { titulo: 'Incendio forestal en Alerce', nivel: 'alto', validacion: 'aprobada', publicado_en: ago(5) })),
      input(noticia('b', { titulo: 'Incendio en Alerce está controlado', publicado_en: ago(3) }), { estado: 'seguimiento' }),
      input(noticia('c', { titulo: 'Alcalde presenta querella por incendio', categoria: 'comunidad', nivel: 'informativo', publicado_en: ago(1) }), {
        tipo: 'ninguno',
        estado: null,
        sugerido: 'e-a',
      }),
    ]);
    expect(ids).toEqual(['e-a', 'e-a', 'e-a']);
    expect(eventos).toHaveLength(1);
    const e = eventos[0]!;
    expect([e.tipo, e.categoria, e.estado, e.nivel, e.fijado]).toEqual(['incendio', 'emergencias', 'seguimiento', 'alto', false]);
    expect(e.actualizaciones.map((u) => u.texto)).toEqual(['Resumen a.', 'Resumen b.', 'Resumen c.']);
    expect(e.resumen_actual).toBe('Resumen c.');
    expect(e.actualizado_en).toBe(ago(1));
  });

  it('pins a new Alto or Crítico event in progress', () => {
    const { eventos } = run([input(noticia('a', { nivel: 'alto', validacion: 'aprobada' }))]);
    expect(eventos[0]).toMatchObject({ id: 'e-a', estado: 'en_curso', fijado: true, historial_nivel: [{ nivel: 'alto', desde: ago(3) }] });
  });

  it('creates events only for incidents of level Medio or higher', () => {
    expect(run([input(noticia('a', { nivel: 'informativo' }))]).eventos).toEqual([]);
    expect(run([input(noticia('a'), { tipo: 'ninguno', estado: null })]).eventos).toEqual([]);
  });

  it('opens separate events for another type or another commune, unless the AI says it is the same', () => {
    const first = run([input(noticia('a'))]).eventos;
    expect(run([input(noticia('b'), { tipo: 'corte_luz' })], first).eventos).toHaveLength(2);
    expect(run([input(noticia('b', { comunas: ['osorno'] }))], first).eventos).toHaveLength(2);
    expect(run([input(noticia('b', { comunas: ['osorno'] }), { sugerido: 'e-a' })], first).eventos).toHaveLength(1);
  });

  it('keeps national and region-wide events apart, even without communes', () => {
    const region = run([input(noticia('a', { comunas: [] }))]).eventos;
    const nacional = noticia('b', { comunas: [], provincia: null, alcance: 'nacional' });
    const { eventos } = run([input(nacional, { tipo: 'incendio' })], region);
    expect(eventos.map((e) => [e.id, e.alcance])).toEqual([
      ['e-a', 'regional'],
      ['e-b', 'nacional'],
    ]);
  });

  it('ignores an AI suggestion of another type or of a closed event', () => {
    const first = run([input(noticia('a'))]).eventos;
    expect(run([input(noticia('b', { comunas: ['osorno'] }), { tipo: 'corte_luz', sugerido: 'e-a' })], first).eventos).toHaveLength(2);
    const closed = first.map((e) => ({ ...e, estado: 'finalizado' as const }));
    expect(run([input(noticia('b'))], closed).eventos).toHaveLength(2);
  });

  it('lets only an official source finish an event; others move it to follow-up', () => {
    const first = run([input(noticia('a', { nivel: 'alto', validacion: 'aprobada' }))]).eventos;
    const media = run([input(noticia('b', { publicado_en: ago(1) }), { estado: 'finalizado' })], first).eventos[0]!;
    expect(media.estado).toBe('seguimiento');
    const oficial = noticia('b', { publicado_en: ago(1), fuente: { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'https://t.me/s/1' } });
    expect(run([input(oficial, { estado: 'finalizado' })], first).eventos[0]!.estado).toBe('finalizado');
  });

  it('takes the latest official level, and records level changes', () => {
    const senapred = { id: 'senapred', nombre: 'Senapred', tipo: 'oficial' as const, url: 'https://t.me/s/1' };
    const { eventos } = run([
      input(noticia('a', { nivel: 'critico', validacion: 'aprobada', fuente: senapred, publicado_en: ago(5) })),
      input(noticia('b', { nivel: 'medio', fuente: senapred, publicado_en: ago(2) })),
      input(noticia('c', { nivel: 'alto', validacion: 'aprobada', publicado_en: ago(1) })),
    ]);
    expect(eventos[0]!.nivel).toBe('medio');
    expect(eventos[0]!.historial_nivel).toEqual([
      { nivel: 'critico', desde: ago(5) },
      { nivel: 'medio', desde: ago(2) },
    ]);
  });

  it('does not let a late, older item change the state', () => {
    const first = run([input(noticia('a', { publicado_en: ago(1) }))]).eventos;
    expect(run([input(noticia('b', { publicado_en: ago(4) }), { estado: 'seguimiento' })], first).eventos[0]!.estado).toBe('en_curso');
  });
});

describe('closeStale', () => {
  it('finishes events with no news for 24 hours and leaves the rest untouched', () => {
    const { eventos } = run([input(noticia('a', { nivel: 'alto', validacion: 'aprobada', publicado_en: ago(25) }))]);
    const later = run([input(noticia('b', { comunas: ['osorno'], publicado_en: ago(2) }))], eventos).eventos;
    const { eventos: out, cerrados } = closeStale(later, NOW);
    expect(out.map((e) => [e.id, e.estado, e.fijado])).toEqual([
      ['e-a', 'finalizado', false],
      ['e-b', 'en_curso', false],
    ]);
    expect(cerrados).toEqual(['e-a']);
  });
});
