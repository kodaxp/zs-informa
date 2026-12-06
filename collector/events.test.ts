import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from '../src/domain/types.ts';
import { absorb, applyDuplicates, applyGroups, applyToEvents, closeStale, type EventInput, applyFixedRules, findDuplicates, joinLooseByRule, mergeEvents, relevel } from './events.ts';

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
  it('spec case: fire in Alerce in combat, then controlled, then the mayor files a complaint → one event, three updates, pinned until it finishes', () => {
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
    expect([e.tipo, e.categoria, e.estado, e.nivel, e.fijado]).toEqual(['incendio', 'emergencias', 'seguimiento', 'alto', true]);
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

  it('lets any source finish an event when it says the incident ended', () => {
    const first = run([input(noticia('a', { nivel: 'alto', validacion: 'aprobada' }))]).eventos;
    const media = run([input(noticia('b', { publicado_en: ago(1) }), { estado: 'finalizado' })], first).eventos[0]!;
    expect([media.estado, media.fijado]).toEqual(['finalizado', false]);
    const oficial = noticia('b', { publicado_en: ago(1), fuente: { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'https://t.me/s/1' } });
    expect(run([input(oficial, { estado: 'finalizado' })], first).eventos[0]!.estado).toBe('finalizado');
  });

  it('records when an event finished: by a source, or after 24 hours without news', () => {
    const first = run([input(noticia('a', { publicado_en: ago(5) })), input(noticia('b', { publicado_en: ago(4) }), { estado: 'finalizado' })]).eventos;
    expect(first[0]!.finalizado_en).toBe(ago(4));
    const after = run([input(noticia('c', { publicado_en: ago(1) }), { estado: null, sugerido: 'e-a' })], first).eventos;
    expect(after[0]!.finalizado_en).toBe(ago(4));
    const stale = closeStale(run([input(noticia('d', { publicado_en: ago(30) }))]).eventos, NOW).eventos;
    expect(stale[0]!.finalizado_en).toBe(NOW.toISOString());
  });

  it('keeps a finished event finished: later news join its timeline when the AI points to it', () => {
    const first = run([input(noticia('a', { publicado_en: ago(5) })), input(noticia('b', { publicado_en: ago(4) }), { estado: 'finalizado' })]).eventos;
    const after = run([input(noticia('c', { titulo: 'Inician investigación', publicado_en: ago(1) }), { estado: 'en_curso', sugerido: 'e-a' })], first).eventos;
    expect(after).toHaveLength(1);
    expect([after[0]!.estado, after[0]!.actualizaciones.length, after[0]!.actualizado_en]).toEqual(['finalizado', 3, ago(1)]);
  });

  it('does not join a finished event by rule, nor one finished more than 48 hours ago', () => {
    const first = run([input(noticia('a', { publicado_en: ago(5) })), input(noticia('b', { publicado_en: ago(4) }), { estado: 'finalizado' })]).eventos;
    expect(run([input(noticia('c', { publicado_en: ago(1) }))], first).eventos).toHaveLength(2);
    const old = first.map((e) => ({ ...e, actualizado_en: ago(49) }));
    expect(run([input(noticia('c', { publicado_en: ago(1) }), { sugerido: 'e-a' })], old).eventos).toHaveLength(2);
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

  it('does not open an event for a news without a state (a forecast the AI typed as clima)', () => {
    expect(run([input(noticia('a'), { tipo: 'clima', estado: null })]).eventos).toEqual([]);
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

  it('finishes a water or power cut once the time it was announced to end has passed, at that time', () => {
    const corte = (id: string, hasta: string, comunas = ['osorno']) =>
      input(noticia(id, { comunas, vigente_hasta: hasta, publicado_en: ago(5) }), { tipo: 'corte_agua' });
    const { eventos } = run([corte('a', ago(1)), corte('b', ago(-2), ['frutillar'])]);
    const { eventos: out, cerrados } = closeStale(eventos, NOW);
    expect(out.map((e) => [e.id, e.estado, e.finalizado_en ?? null])).toEqual([
      ['e-a', 'finalizado', ago(1)],
      ['e-b', 'en_curso', null],
    ]);
    expect(cerrados).toEqual(['e-a']);
  });

  it('takes the new end time when a later note extends the cut', () => {
    const first = input(noticia('a', { comunas: ['osorno'], vigente_hasta: ago(1), publicado_en: ago(5) }), { tipo: 'corte_agua' });
    const later = input(noticia('b', { comunas: ['osorno'], vigente_hasta: ago(-3), publicado_en: ago(2) }), { tipo: 'corte_agua', sugerido: 'e-a' });
    const { eventos } = run([first, later]);
    expect(closeStale(eventos, NOW).cerrados).toEqual([]);
  });
});

describe('applyToEvents with a lowered level', () => {
  it('does not open an event from a news whose high level the second reading did not confirm, but it still joins one', () => {
    const avion = noticia('a', { titulo: 'Llega avión de Conaf', validacion: 'rebajada' });
    expect(run([input(avion)]).eventos).toEqual([]);
    const { eventos } = run([input(noticia('b')), input(avion, { sugerido: 'e-b' })]);
    expect(eventos.map((e) => [e.id, e.actualizaciones.length])).toEqual([['e-b', 2]]);
  });
});

describe('absorb', () => {
  it('adds earlier published news of the same incident as updates, without changing the state', () => {
    const first = run([input(noticia('d', { publicado_en: ago(1) }), { estado: 'seguimiento' })]).eventos[0]!;
    const older = [noticia('a', { publicado_en: ago(6), nivel: 'alto', validacion: 'aprobada' }), noticia('b', { publicado_en: ago(4) })];
    const e = absorb(first, older);
    expect(e.actualizaciones.map((u) => u.texto)).toEqual(['Resumen a.', 'Resumen b.', 'Resumen d.']);
    expect([e.estado, e.creado_en, e.actualizado_en, e.resumen_actual, e.nivel]).toEqual(['seguimiento', ago(6), ago(1), 'Resumen d.', 'alto']);
    expect(absorb(e, older).actualizaciones).toHaveLength(3);
  });
});

describe('applyGroups (regroup what is already published)', () => {
  const water = (id: string, h: number) => noticia(id, { categoria: 'servicios', comunas: ['osorno'], publicado_en: ago(h) });

  it('turns a group of loose news into one event and links every news item to it', () => {
    const noticias = [water('a', 6), water('b', 4), water('c', 2), noticia('x')];
    const out = applyGroups([], noticias, [{ evento_id: null, tipo: 'corte_agua', estado: 'en_curso', ids: ['b', 'a', 'c'] }], NOW);
    expect(out.eventos.map((e) => [e.id, e.tipo, e.actualizaciones.length])).toEqual([['e-a', 'corte_agua', 3]]);
    expect(out.noticias.map((n) => [n.id, n.evento_id])).toEqual([['a', 'e-a'], ['b', 'e-a'], ['c', 'e-a'], ['x', null]]);
    expect(out.cambiados).toEqual(['e-a']);
  });

  it('adds loose news to an existing open event', () => {
    const start = run([input(water('d', 1), { tipo: 'corte_agua' })]).eventos;
    const out = applyGroups(start, [water('a', 6), water('d', 1)], [{ evento_id: 'e-d', tipo: 'corte_agua', estado: 'en_curso', ids: ['a'] }], NOW);
    expect(out.eventos[0]!.actualizaciones).toHaveLength(2);
    expect(out.noticias.find((n) => n.id === 'a')!.evento_id).toBe('e-d');
  });

  it('does not open an event for repeated news that are not an incident', () => {
    const out = applyGroups([], [water('a', 6), water('b', 4)], [{ evento_id: null, tipo: 'ninguno', estado: null, ids: ['a', 'b'] }], NOW);
    expect(out.eventos).toEqual([]);
    expect(out.noticias.map((n) => n.evento_id)).toEqual([null, null]);
  });

  it('ignores single news, unknown ids and news already in an event', () => {
    const linked = water('b', 4);
    linked.evento_id = 'e-otro';
    const out = applyGroups([], [water('a', 6), linked], [
      { evento_id: null, tipo: 'corte_agua', estado: 'en_curso', ids: ['a'] },
      { evento_id: null, tipo: 'corte_agua', estado: 'en_curso', ids: ['a', 'b', 'zz'] },
    ], NOW);
    expect(out.eventos).toEqual([]);
    expect(out.cambiados).toEqual([]);
  });
});

describe('applyDuplicates (one card for repeated news that are not an incident)', () => {
  it('keeps the news with the longest summary, hides the others and lists every source on it', () => {
    const a = noticia('a', { resumen: '', fuente: { id: 'g', nombre: 'The Clinic', tipo: 'medio', url: 'https://a' }, publicado_en: ago(20) });
    const b = noticia('b', { resumen: 'El profesor fue notificado.', fuente: { id: 'm', nombre: 'MiradaSurTV', tipo: 'medio', url: 'https://b' } });
    const c = noticia('c');
    const out = applyDuplicates([a, b, c], [{ evento_id: null, tipo: 'ninguno', estado: null, ids: ['a', 'b'] }]);
    expect(out.map((n) => [n.id, n.duplicada_de ?? null, (n.otras_fuentes ?? []).map((f) => f.nombre)])).toEqual([
      ['a', 'b', []],
      ['b', null, ['The Clinic']],
      ['c', null, []],
    ]);
    expect(out[1]!.otras_fuentes![0]!.titulo).toBe('Título a');
  });

  it('ignores incident groups, single news and news already in an event or already hidden', () => {
    const linked = noticia('b', { evento_id: 'e-1' });
    const out = applyDuplicates([noticia('a'), linked], [
      { evento_id: null, tipo: 'corte_agua', estado: null, ids: ['a', 'b'] },
      { evento_id: null, tipo: 'ninguno', estado: null, ids: ['a', 'b'] },
    ]);
    expect(out.some((n) => n.duplicada_de)).toBe(false);
  });
});

describe('fixed rule: unscheduled water and power cuts', () => {
  it('makes an ongoing water or power cut event Alto and pins it', () => {
    for (const tipo of ['corte_agua', 'corte_luz'] as const) {
      const e = run([input(noticia('a'), { tipo })]).eventos[0]!;
      expect([e.nivel, e.fijado]).toEqual(['alto', true]);
    }
  });

  it('a scheduled cut is a news item, not an event, even if the AI calls it an incident', () => {
    const programado = noticia('a', { titulo: 'Corte de luz programado en Osorno para el martes 8 de diciembre' });
    expect(run([input(programado, { tipo: 'corte_luz' })]).ids).toEqual([null]);
  });

  it('relevel brings a saved scheduled cut back from Alto', () => {
    const e = run([input(noticia('a'), { tipo: 'corte_luz' })]).eventos[0]!;
    const out = relevel([{ ...e, titulo: 'Programan corte de luz en Osorno', nivel: 'alto', fijado: true }], NOW);
    expect([out.eventos[0]!.nivel, out.eventos[0]!.fijado, out.cambiados]).toEqual(['medio', false, ['e-a']]);
  });

  it('goes back to its base level and unpins when the cut is in follow-up', () => {
    const first = run([input(noticia('a', { publicado_en: ago(3) }), { tipo: 'corte_agua' })]).eventos;
    const e = run([input(noticia('b', { publicado_en: ago(1) }), { tipo: 'corte_agua', estado: 'seguimiento' })], first).eventos[0]!;
    expect([e.nivel, e.fijado, e.historial_nivel.map((h) => h.nivel)]).toEqual(['medio', false, ['alto', 'medio']]);
  });

  it('does not change other incident types, and the official level still wins', () => {
    expect(run([input(noticia('a'), { tipo: 'incendio' })]).eventos[0]!.nivel).toBe('medio');
    const oficial = noticia('a', { fuente: { id: 'saesa', nombre: 'SAESA', tipo: 'oficial', url: 'https://saesa' } });
    expect(run([input(oficial, { tipo: 'corte_luz' })]).eventos[0]!.nivel).toBe('medio');
  });

  it('relevel applies the rule to events saved before it existed', () => {
    const old = { ...run([input(noticia('a'), { tipo: 'incendio' })]).eventos[0]!, tipo: 'corte_agua' as const };
    const { eventos, cambiados } = relevel([old], NOW);
    expect([eventos[0]!.nivel, eventos[0]!.fijado, cambiados]).toEqual(['alto', true, ['e-a']]);
    expect(relevel(eventos, NOW).cambiados).toEqual([]);
  });
});

describe('mergeEvents', () => {
  const ev = (id: string, horas: number[], over: Partial<Evento> = {}): Evento => {
    let e = run([input(noticia(id, { publicado_en: ago(horas[0]!) }))]).eventos[0]!;
    for (const [i, h] of horas.slice(1).entries()) e = absorb(e, [noticia(`${id}${i}`, { publicado_en: ago(h) })]);
    return { ...e, ...over };
  };

  it('spec case: three fire events in Alerce within a day become one, under the oldest id', () => {
    const out = mergeEvents([ev('a', [30]), ev('b', [25]), ev('c', [22], { estado: 'finalizado' })], NOW);
    expect(out.eventos.map((e) => [e.id, e.actualizaciones.length, e.estado])).toEqual([['e-a', 3, 'finalizado']]);
    expect(out.fusiones).toEqual({ 'e-b': 'e-a', 'e-c': 'e-a' });
    expect(out.cambiados).toEqual(['e-a']);
  });

  it('keeps apart events of another commune, another type, or more than 24 hours apart', () => {
    const otraComuna = ev('b', [25], { comunas: ['osorno'] });
    const otroTipo = ev('c', [25], { tipo: 'ruta' });
    const lejos = ev('d', [60]);
    const out = mergeEvents([ev('a', [30]), otraComuna, otroTipo, lejos], NOW);
    expect(out.eventos).toHaveLength(4);
    expect(out.fusiones).toEqual({});
  });

  it('never merges events of type otro, ruta or alerta (different incidents share a commune)', () => {
    const out = mergeEvents([ev('a', [30], { tipo: 'otro' }), ev('b', [25], { tipo: 'otro' })], NOW);
    expect(out.eventos).toHaveLength(2);
  });
});

describe('joinLooseByRule', () => {
  const agua = () => run([input(noticia('a', { comunas: ['osorno'], publicado_en: ago(6) }), { tipo: 'corte_agua' })]).eventos;

  it('spec case: an earlier report of the water cut in the same commune joins the event', () => {
    const rahue = noticia('r', { titulo: 'Cortes no programados de agua afectan a sectores de Rahue Alto', comunas: ['osorno'], publicado_en: ago(10) });
    const out = joinLooseByRule(agua(), [rahue], NOW);
    expect(out.movidas.map((n) => [n.id, n.evento_id])).toEqual([['r', 'e-a']]);
    expect(out.eventos[0]!.actualizaciones).toHaveLength(2);
    expect(out.cambiados).toEqual(['e-a']);
  });

  it('leaves news that only share a word, another commune, or are out of the time window', () => {
    const cuentas = noticia('x', { titulo: 'Estudio señala alza en cuentas de agua en Osorno', comunas: ['osorno'] });
    const otra = noticia('y', { titulo: 'Corte de agua en Castro', comunas: ['castro'] });
    const vieja = noticia('z', { titulo: 'Corte de agua en Osorno', comunas: ['osorno'], publicado_en: ago(40) });
    expect(joinLooseByRule(agua(), [cuentas, otra, vieja], NOW).movidas).toEqual([]);
  });

  it('does not move news already in an event or hidden as repeated', () => {
    const enEvento = noticia('r', { titulo: 'Corte de agua en Osorno', comunas: ['osorno'], evento_id: 'e-x' });
    const repetida = noticia('s', { titulo: 'Corte de agua en Osorno', comunas: ['osorno'], duplicada_de: 'r' });
    expect(joinLooseByRule(agua(), [enEvento, repetida], NOW).movidas).toEqual([]);
  });
});

describe('scheduled or not', () => {
  it('"cortes no programados" is an unscheduled cut: it opens an Alto event', () => {
    const n = noticia('a', { titulo: 'Cortes no programados de agua afectan a sectores de Rahue Alto' });
    expect(run([input(n, { tipo: 'corte_agua' })]).eventos[0]!.nivel).toBe('alto');
  });
});

describe('findDuplicates', () => {
  const at = (id: string, titulo: string, comunas: string[], h = 3) => noticia(id, { titulo, resumen: '', comunas, publicado_en: ago(h) });

  it('groups the same story in the same commune by its distinctive words', () => {
    const groups = findDuplicates([
      at('a', 'Norma frena cámara hiperbárica en Quellón', ['quellon'], 20),
      at('x', 'Chiloé alcanza cobertura en vacunación escolar', ['quellon', 'castro'], 15),
      at('y', 'Asume nuevo director del Servicio de Salud Chiloé', ['castro'], 12),
      at('b', 'Autoridades evalúan homologación de cámara hiperbárica en Quellón', ['quellon'], 10),
      at('c', 'Gobierno proyecta habilitación de cámara hiperbárica en Quellón para 2027', ['quellon'], 2),
    ]);
    expect(groups.map((g) => g.ids)).toEqual([['a', 'b', 'c']]);
  });

  it('keeps apart stories that only share the commune, the type of service, or one word', () => {
    expect(
      findDuplicates([
        at('a', 'Pronóstico de lluvia para Puerto Montt este sábado', ['puerto-montt']),
        at('b', 'Pronóstico de lluvia para Osorno este sábado', ['osorno']),
        at('c', 'Anuncian corte de luz de seis horas para este sábado en Osorno', ['osorno']),
        at('d', 'Estudio señala alza en cuentas de luz en Osorno', ['osorno']),
        at('e', 'Caravana Coca Cola en Osorno', ['osorno']),
        at('f', 'Caravana de bomberos en Osorno', ['osorno']),
      ]),
    ).toEqual([]);
  });

  it('does not touch news in an event, already hidden, or more than 48 hours apart', () => {
    expect(
      findDuplicates([
        at('a', 'Norma frena cámara hiperbárica en Quellón', ['quellon'], 60),
        at('b', 'Autoridades evalúan cámara hiperbárica en Quellón', ['quellon'], 2),
        { ...at('c', 'Cámara hiperbárica en Quellón', ['quellon']), evento_id: 'e-x' },
        { ...at('d', 'Cámara hiperbárica en Quellón', ['quellon']), duplicada_de: 'b' },
      ]),
    ).toEqual([]);
  });
});

describe('applyFixedRules', () => {
  it('moves the news of a merged event to the kept one and leaves untouched news as the same objects', () => {
    const a = run([input(noticia('a', { titulo: 'Incendio en Alerce', publicado_en: ago(30) }))]).eventos[0]!;
    const b = run([input(noticia('b', { titulo: 'Incendio en Alerce contenido', publicado_en: ago(25) }))]).eventos[0]!;
    const news = [
      noticia('a', { titulo: 'Incendio en Alerce', evento_id: 'e-a' }),
      noticia('b', { titulo: 'Incendio en Alerce contenido', evento_id: 'e-b' }),
      noticia('z', { titulo: 'Feria costumbrista en Castro', comunas: ['castro'] }),
    ];
    const out = applyFixedRules([a, b], news, NOW);
    expect(out.fusiones).toEqual({ 'e-b': 'e-a' });
    expect(out.noticias.map((n) => n.evento_id)).toEqual(['e-a', 'e-a', null]);
    expect(out.noticias[2]).toBe(news[2]);
  });
});
