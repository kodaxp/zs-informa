import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from './types';
import {
  archiveByDay,
  updatedLabel,
  eventSources,
  buildHome,
  contentVersion,
  estadoLabel,
  isOnHome,
  liveState,
  freshness,
  lastUpdate,
  relativeTime,
  timelineSteps,
  type RecentItem,
} from './feed';

const NOW = new Date('2026-12-04T18:00:00-03:00');
const itemId = (r: RecentItem) => (r.tipo === 'evento' ? r.evento.id : r.noticia.id);

function noticia(over: Partial<Noticia> = {}): Noticia {
  return {
    id: 'n1',
    titulo: 'Corte de luz programado en Puerto Montt',
    resumen: 'SAESA programó una desconexión.',
    categoria: 'servicios',
    nivel: 'medio',
    comunas: ['puerto-montt'],
    provincia: 'llanquihue',
    region: 'los-lagos',
    alcance: 'regional',
    fuente: { id: 'saesa', nombre: 'SAESA', tipo: 'oficial', url: 'https://example.cl' },
    cita_oficial: null,
    ubicacion: null,
    publicado_en: '2026-12-04T15:00:00-03:00',
    detectado_en: '2026-12-04T15:05:00-03:00',
    vigente_hasta: null,
    evento_id: null,
    validacion: 'no_aplica',
    ...over,
  };
}

function evento(over: Partial<Evento> = {}): Evento {
  return {
    id: 'e1',
    tipo: 'incendio',
    categoria: 'emergencias',
    titulo: 'Incendio forestal en Alerce, Puerto Montt',
    estado: 'en_curso',
    nivel: 'alto',
    historial_nivel: [{ nivel: 'alto', desde: '2026-12-04T12:35:00-03:00' }],
    comunas: ['puerto-montt'],
    region: 'los-lagos',
    alcance: 'regional',
    ubicacion: null,
    resumen_actual: 'Sigue en curso.',
    cita_oficial: null,
    actualizaciones: [
      { hora: '2026-12-04T12:35:00-03:00', texto: 'Primer aviso.', fuente: 'Conaf', url: 'https://example.cl' },
    ],
    creado_en: '2026-12-04T12:35:00-03:00',
    actualizado_en: '2026-12-04T14:20:00-03:00',
    fijado: true,
    ...over,
  };
}

describe('buildHome orders Medio and Informativo by urgency', () => {
  const p = (urgencia: 1 | 2 | 3 | 4 | 5) => ({ urgencia, alcance: 3 as const });
  it('puts the most urgent first and the newest first among equals; Alto stays by time', () => {
    const noticias = [
      noticia({ id: 'nueva', puntajes: p(2), publicado_en: '2026-12-04T17:50:00-03:00' }),
      noticia({ id: 'urgente', puntajes: p(5), publicado_en: '2026-12-04T09:00:00-03:00' }),
      noticia({ id: 'media', puntajes: p(3), publicado_en: '2026-12-04T12:00:00-03:00' }),
      noticia({ id: 'media2', puntajes: p(3), publicado_en: '2026-12-04T14:00:00-03:00' }),
      noticia({ id: 'info', nivel: 'informativo', puntajes: p(5), publicado_en: '2026-12-04T17:00:00-03:00' }),
      noticia({ id: 'alto1', nivel: 'alto', puntajes: p(1), publicado_en: '2026-12-04T17:00:00-03:00' }),
      noticia({ id: 'alto2', nivel: 'alto', puntajes: p(5), publicado_en: '2026-12-04T10:00:00-03:00' }),
    ];
    const home = buildHome({ eventos: [], noticias, now: NOW });
    expect(home.news.map((x) => x.id)).toEqual(['alto1', 'alto2', 'urgente', 'media2', 'media', 'nueva', 'info']);
  });

  it('gives an event the urgency of its most urgent news', () => {
    const ev = evento({ id: 'e-1', nivel: 'medio', estado: 'seguimiento', actualizado_en: '2026-12-04T08:00:00-03:00' });
    const noticias = [
      noticia({ id: 'suelta', puntajes: p(3), publicado_en: '2026-12-04T17:00:00-03:00' }),
      noticia({ id: 'del-evento', evento_id: 'e-1', puntajes: p(4), publicado_en: '2026-12-04T08:00:00-03:00' }),
    ];
    const home = buildHome({ eventos: [ev], noticias, now: NOW });
    expect(home.recent.map((x) => (x.tipo === 'evento' ? x.evento.id : x.noticia.id))).toEqual(['e-1', 'suelta']);
  });

  it('gives a finished event back on the list the urgency of its latest news, as with its level', () => {
    const ev = evento({
      id: 'e-1', nivel: 'medio', estado: 'finalizado', finalizado_en: '2026-12-04T09:00:00-03:00', actualizado_en: '2026-12-04T16:00:00-03:00',
      actualizaciones: [{ hora: '2026-12-04T16:00:00-03:00', texto: 'Investigan causas.', fuente: 'X', url: 'https://x.cl/b', nivel: 'medio', oficial: false }],
    });
    const noticias = [
      noticia({ id: 'suelta', puntajes: p(3), publicado_en: '2026-12-04T15:00:00-03:00' }),
      noticia({ id: 'corte', evento_id: 'e-1', puntajes: p(5), publicado_en: '2026-12-04T08:00:00-03:00' }),
      noticia({ id: 'causas', evento_id: 'e-1', puntajes: p(2), publicado_en: '2026-12-04T16:00:00-03:00' }),
    ];
    const home = buildHome({ eventos: [ev], noticias, now: NOW });
    expect(home.recent.map((x) => (x.tipo === 'evento' ? x.evento.id : x.noticia.id))).toEqual(['suelta', 'e-1']);
  });
});

describe('buildHome with dated news', () => {
  const ids = (h: ReturnType<typeof buildHome>) => h.news.map((x) => [x.id, x.nivel]);
  const otra = noticia({ id: 'otra', titulo: 'Abren postulación a subsidio', publicado_en: '2026-12-04T17:00:00-03:00' });

  it('raises a scheduled water or power cut to Alto on its day, ordered by its start', () => {
    const corte = noticia({
      id: 'corte', titulo: 'Corte de luz programado en Alerce', publicado_en: '2026-12-01T10:00:00-03:00',
      vigente_desde: '2026-12-04T09:00:00-03:00', vigente_hasta: '2026-12-04T19:00:00-03:00',
    });
    expect(ids(buildHome({ eventos: [], noticias: [otra, corte], now: NOW }))).toEqual([['corte', 'alto'], ['otra', 'medio']]);
  });

  it('raises a cut spanning several days only on its first day: the dates in between may have no cut', () => {
    const varios = noticia({
      id: 'corte', titulo: 'Cortes de luz en Osorno el 3, 5 y 8 de diciembre', publicado_en: '2026-12-01T10:00:00-03:00',
      vigente_desde: '2026-12-03T09:00:00-03:00', vigente_hasta: '2026-12-08T19:00:00-03:00',
    });
    expect(ids(buildHome({ eventos: [], noticias: [otra, varios], now: NOW }))).toEqual([['otra', 'medio'], ['corte', 'medio']]);
  });

  it('leaves a cut of another day as it is', () => {
    const manana = noticia({
      id: 'corte', titulo: 'Corte de agua programado en Alerce', publicado_en: '2026-12-04T10:00:00-03:00',
      vigente_desde: '2026-12-05T09:00:00-03:00', vigente_hasta: '2026-12-05T19:00:00-03:00',
    });
    expect(ids(buildHome({ eventos: [], noticias: [otra, manana], now: NOW }))).toEqual([['otra', 'medio'], ['corte', 'medio']]);
  });

  it('orders anything else that starts today by its start, without raising it', () => {
    const feria = noticia({
      id: 'feria', titulo: 'Feria navideña en la plaza', categoria: 'comunidad', publicado_en: '2026-12-01T10:00:00-03:00',
      vigente_desde: '2026-12-04T10:00:00-03:00', vigente_hasta: '2026-12-06T20:00:00-03:00',
    });
    const ayer = noticia({ id: 'ayer', titulo: 'Nueva ruta de buses', publicado_en: '2026-12-03T20:00:00-03:00' });
    expect(ids(buildHome({ eventos: [], noticias: [ayer, feria], now: NOW }))).toEqual([['feria', 'medio'], ['ayer', 'medio']]);
  });
});

describe('buildHome', () => {
  it('pins in-progress Crítico and Alto events, Crítico first', () => {
    const home = buildHome({
      eventos: [evento({ id: 'alto' }), evento({ id: 'crit', nivel: 'critico' })],
      noticias: [],
      now: NOW,
    });
    expect(home.pinned.map((e) => e.id)).toEqual(['crit', 'alto']);
    expect(home.hasCritical).toBe(true);
  });

  it('pins Alto and Crítico events En vivo or En seguimiento until they finish; Medio goes in the list; finalizado is hidden', () => {
    const home = buildHome({
      eventos: [
        evento({ id: 'seg', actualizado_en: '2026-12-04T08:00:00-03:00' }),
        evento({ id: 'seg-ai', estado: 'seguimiento', actualizado_en: '2026-12-04T09:00:00-03:00' }),
        evento({ id: 'medio', nivel: 'medio', actualizado_en: '2026-12-04T17:50:00-03:00' }),
        evento({ id: 'fin', estado: 'finalizado' }),
      ],
      noticias: [],
      now: NOW,
    });
    expect(home.pinned.map((e) => e.id)).toEqual(['seg-ai', 'seg']);
    expect(home.followUp.map((e) => e.id)).toEqual(['medio']);
    expect(home.hasCritical).toBe(false);
  });

  it('brings back a finished event that got a later note: in the list at the note level, its news not repeated, for 48 hours', () => {
    const fin = (over: Partial<Evento>) =>
      evento({
        estado: 'finalizado',
        finalizado_en: '2026-12-04T10:00:00-03:00',
        actualizaciones: [
          { hora: '2026-12-04T08:00:00-03:00', texto: 'Incendio en Alerce.', fuente: 'Bomberos', url: 'https://x.cl/1', nivel: 'alto' },
          { hora: '2026-12-04T10:00:00-03:00', texto: 'Incendio extinguido.', fuente: 'Bomberos', url: 'https://x.cl/2', nivel: 'alto' },
          { hora: '2026-12-04T16:00:00-03:00', texto: 'Investigan las causas.', fuente: 'Radio', url: 'https://x.cl/3', nivel: 'informativo' },
        ],
        ...over,
      });
    const home = buildHome({
      eventos: [
        fin({ id: 'later', actualizado_en: '2026-12-04T16:00:00-03:00' }),
        fin({ id: 'quiet', actualizado_en: '2026-12-04T10:00:00-03:00' }),
        fin({ id: 'old', finalizado_en: '2026-12-01T10:00:00-03:00', actualizado_en: '2026-12-02T16:00:00-03:00' }),
      ],
      noticias: [
        noticia({ id: 'causas', nivel: 'informativo', evento_id: 'later', publicado_en: '2026-12-04T16:00:00-03:00' }),
        noticia({ id: 'medio', nivel: 'medio', publicado_en: '2026-12-04T12:00:00-03:00' }),
      ],
      now: NOW,
    });
    expect(home.pinned).toEqual([]);
    expect(home.recent.map((r) => (r.tipo === 'evento' ? `evento:${r.evento.id}` : r.noticia.id))).toEqual(['medio', 'evento:later']);
    expect(isOnHome(fin({ actualizado_en: '2026-12-04T16:00:00-03:00' }), NOW)).toBe(true);
    expect(isOnHome(fin({ actualizado_en: '2026-12-04T10:00:00-03:00' }), NOW)).toBe(false);
  });

  it('orders news by level, then newest first', () => {
    const home = buildHome({
      eventos: [],
      noticias: [
        noticia({ id: 'info', nivel: 'informativo', publicado_en: '2026-12-04T17:00:00-03:00' }),
        noticia({ id: 'medio-old', nivel: 'medio', publicado_en: '2026-12-04T10:00:00-03:00' }),
        noticia({ id: 'medio-new', nivel: 'medio', publicado_en: '2026-12-04T16:00:00-03:00' }),
      ],
      now: NOW,
    });
    expect(home.news.map((n) => n.id)).toEqual(['medio-new', 'medio-old', 'info']);
  });

  it('hides news older than 48 hours unless still in force', () => {
    const home = buildHome({
      eventos: [],
      noticias: [
        noticia({ id: 'old', publicado_en: '2026-12-01T10:00:00-03:00' }),
        noticia({
          id: 'weekly',
          publicado_en: '2026-11-30T08:00:00-03:00',
          vigente_hasta: '2026-12-07T08:00:00-03:00',
        }),
      ],
      now: NOW,
    });
    expect(home.news.map((n) => n.id)).toEqual(['weekly']);
  });

  it('shows news in force for at most 7 days from publication or from the start of the effect', () => {
    const home = buildHome({
      eventos: [],
      noticias: [
        noticia({ id: 'tariff', publicado_en: '2026-11-26T08:00:00-03:00', vigente_hasta: '2027-01-31T23:59:00-03:00' }),
        noticia({
          id: 'cut',
          publicado_en: '2026-11-20T08:00:00-03:00',
          vigente_desde: '2026-12-04T09:00:00-03:00',
          vigente_hasta: '2026-12-04T20:00:00-03:00',
        }),
      ],
      now: NOW,
    });
    expect(home.news.map((n) => n.id)).toEqual(['cut']);
  });

  it('hides news whose validity already expired', () => {
    const home = buildHome({
      eventos: [],
      noticias: [noticia({ id: 'heat', vigente_hasta: '2026-12-04T17:00:00-03:00' })],
      now: NOW,
    });
    expect(home.news).toEqual([]);
  });

  it('drops national items when the user turned them off', () => {
    const input = {
      eventos: [evento({ id: 'paro', alcance: 'nacional' as const })],
      noticias: [noticia({ id: 'feriado', alcance: 'nacional' as const })],
      now: NOW,
    };
    expect(buildHome({ ...input, includeNational: false }).pinned).toEqual([]);
    expect(buildHome({ ...input, includeNational: false }).news).toEqual([]);
    expect(buildHome(input).pinned).toHaveLength(1);
    expect(buildHome(input).news).toHaveLength(1);
  });

  it('filters by category', () => {
    const home = buildHome({
      eventos: [evento()],
      noticias: [noticia({ id: 'serv' }), noticia({ id: 'clima', categoria: 'clima' })],
      now: NOW,
      categoria: 'clima',
    });
    expect(home.pinned).toEqual([]);
    expect(home.news.map((n) => n.id)).toEqual(['clima']);
  });

  it('keeps hasCritical true even when a filter hides the Crítico event', () => {
    const home = buildHome({
      eventos: [evento({ nivel: 'critico' })],
      noticias: [],
      now: NOW,
      categoria: 'clima',
    });
    expect(home.hasCritical).toBe(true);
  });
});

describe('recent list order', () => {
  it('orders open events that are not pinned together with the news, by level and then newest', () => {
    const info = { ...evento(), id: 'e-info', nivel: 'informativo' as const, estado: 'seguimiento' as const, actualizado_en: '2026-12-04T17:00:00-03:00' };
    const medio = noticia({ id: 'n-medio', nivel: 'medio', publicado_en: '2026-12-04T10:00:00-03:00' });
    const home = buildHome({ eventos: [info], noticias: [medio], now: NOW });
    expect(home.recent.map((r) => (r.tipo === 'evento' ? r.evento.id : r.noticia.id))).toEqual(['n-medio', 'e-info']);
  });
});

describe('repeated news', () => {
  it('hides news marked as a duplicate on the home page and in the archive', () => {
    const items = [noticia({ id: 'n1' }), noticia({ id: 'n2', duplicada_de: 'n1' })];
    expect(buildHome({ eventos: [], noticias: items, now: NOW }).news.map((n) => n.id)).toEqual(['n1']);
    const old = items.map((n) => ({ ...n, publicado_en: '2026-12-01T10:00:00-03:00' }));
    expect(archiveByDay(old, NOW).flatMap((d) => d.items.map(itemId))).toEqual(['n1']);
  });
});

describe('buildHome and events', () => {
  it('does not repeat as a card the news of an open event', () => {
    const e = { ...evento(), id: 'e-1', estado: 'en_curso' as const };
    const home = buildHome({
      eventos: [e],
      noticias: [noticia({ id: 'n1', evento_id: 'e-1' }), noticia({ id: 'n2', evento_id: 'e-viejo' }), noticia({ id: 'n3' })],
      now: NOW,
    });
    expect(home.news.map((n) => n.id).sort()).toEqual(['n2', 'n3']);
  });
});

describe('timelineSteps across midnight', () => {
  it('labels the day of the steps that are not on the same day as the last one', () => {
    const u = (hora: string) => ({ hora, texto: '', fuente: '', url: '' });
    const steps = timelineSteps([u('2026-12-03T18:59:00-03:00'), u('2026-12-04T10:53:00-03:00')]);
    expect(steps.map((s) => [s.time, s.day])).toEqual([
      ['18:59', '3 dic'],
      ['10:53', null],
    ]);
  });
});

describe('timelineSteps', () => {
  const ups = Array.from({ length: 7 }, (_, i) => ({
    hora: `2026-12-04T1${i}:00:00-03:00`,
    texto: `Paso ${i}`,
    fuente: 'Conaf',
    url: 'https://example.cl',
  }));

  it('keeps the 5 most recent updates in chronological order', () => {
    const steps = timelineSteps(ups);
    expect(steps.map((s) => s.texto)).toEqual(['Paso 2', 'Paso 3', 'Paso 4', 'Paso 5', 'Paso 6']);
  });

  it('formats the time in Chile time', () => {
    expect(timelineSteps(ups.slice(0, 1))[0]?.time).toBe('10:00');
  });

  it('sorts unordered updates', () => {
    const steps = timelineSteps([ups[3]!, ups[1]!]);
    expect(steps.map((s) => s.texto)).toEqual(['Paso 1', 'Paso 3']);
  });
});

describe('lastUpdate', () => {
  it('gives the Chile time of the last run, with the day when it was not today', () => {
    expect(lastUpdate('2026-12-04T20:44:00Z', NOW)).toBe('Última actualización a las 17:44');
    expect(lastUpdate('2026-12-03T23:10:00-03:00', NOW)).toBe('Última actualización el jue. 3 dic a las 23:10');
  });
});

describe('freshness', () => {
  it('reports minutes and is fresh up to 30 minutes', () => {
    expect(freshness('2026-12-04T17:57:00-03:00', NOW)).toEqual({
      minutes: 3,
      label: 'Actualizado hace 3 min',
      stale: false,
    });
  });

  it('is stale after 30 minutes', () => {
    expect(freshness('2026-12-04T17:29:00-03:00', NOW).stale).toBe(true);
  });

  it('says "recién" under a minute', () => {
    expect(freshness('2026-12-04T17:59:40-03:00', NOW).label).toBe('Actualizado recién');
  });
});

describe('relativeTime', () => {
  it.each([
    ['2026-12-04T17:59:40-03:00', 'recién'],
    ['2026-12-04T17:45:00-03:00', 'hace 15 min'],
    ['2026-12-04T15:00:00-03:00', 'hace 3 h'],
    ['2026-12-03T10:00:00-03:00', 'ayer'],
    ['2026-11-30T08:00:00-03:00', 'lun. 30 nov'],
  ])('%s -> %s', (iso, expected) => {
    expect(relativeTime(iso, NOW)).toBe(expected);
  });
});

describe('estadoLabel', () => {
  it('maps every state to a general label', () => {
    expect(estadoLabel('en_curso')).toBe('En vivo');
    expect(estadoLabel('seguimiento')).toBe('En seguimiento');
    expect(estadoLabel('finalizado')).toBe('Finalizado');
  });
});

describe('archiveByDay', () => {
  it('keeps only what left the home page (older than 48 hours or no longer in force), by Chile day, newest first', () => {
    const days = archiveByDay(
      [
        noticia({ id: 'a', publicado_en: '2026-12-01T23:30:00-03:00' }),
        noticia({ id: 'b', publicado_en: '2026-12-04T09:00:00-03:00' }),
        noticia({ id: 'c', publicado_en: '2026-12-02T10:00:00-03:00' }),
        noticia({ id: 'd', publicado_en: '2026-12-02T08:00:00-03:00' }),
        noticia({ id: 'e', publicado_en: '2026-12-04T08:00:00-03:00', vigente_hasta: '2026-12-04T12:00:00-03:00' }),
      ],
      NOW,
    );
    expect(days.map((d) => [d.label, d.items.map(itemId)])).toEqual([
      ['Hoy', ['e']],
      ['Miércoles 2 de diciembre', ['c', 'd']],
      ['Martes 1 de diciembre', ['a']],
    ]);
  });
});

describe('eventSources', () => {
  it('lists every source of an event once, newest first', () => {
    const u = (hora: string, fuente: string) => ({ hora, texto: '', fuente, url: '' });
    expect(eventSources([u('2026-12-04T10:00:00Z', 'Paislobo'), u('2026-12-04T12:00:00Z', 'BioBioChile'), u('2026-12-04T14:00:00Z', 'Paislobo')]))
      .toEqual(['Paislobo', 'BioBioChile']);
  });
});

describe('updatedLabel', () => {
  it.each([
    ['2026-12-04T17:11:00-03:00', '17:11'],
    ['2026-12-03T17:11:00-03:00', 'ayer 17:11'],
    ['2026-12-01T09:05:00-03:00', '1 dic 09:05'],
  ])('%s -> %s', (iso, expected) => {
    expect(updatedLabel(iso, NOW)).toBe(expected);
  });
});

describe('archiveByDay with events', () => {
  it('shows a finished event once, on the day of its last update, instead of its news; open events stay on the home page', () => {
    const fin = { ...evento(), id: 'e-fin', estado: 'finalizado' as const, actualizado_en: '2026-12-02T09:00:00-03:00' };
    const abierto = { ...evento(), id: 'e-abierto', estado: 'seguimiento' as const, actualizado_en: '2026-12-04T17:11:00-03:00' };
    const days = archiveByDay(
      [
        noticia({ id: 'a', evento_id: 'e-fin', publicado_en: '2026-12-01T11:08:00-03:00' }),
        noticia({ id: 'b', evento_id: 'e-fin', publicado_en: '2026-12-02T09:00:00-03:00' }),
        noticia({ id: 'c', evento_id: 'e-abierto', publicado_en: '2026-12-01T10:00:00-03:00' }),
        noticia({ id: 'd', evento_id: 'e-desconocido', publicado_en: '2026-12-02T08:00:00-03:00' }),
      ],
      NOW,
      [fin, abierto],
    );
    expect(days.map((d) => [d.label, d.items.map(itemId)])).toEqual([['Miércoles 2 de diciembre', ['e-fin', 'd']]]);
  });
});

describe('contentVersion', () => {
  const base = { generado_en: '2026-12-04T20:00:00Z', region: 'los-lagos', eventos: [], noticias: [] };

  it('does not change when only the generation time changes', () => {
    expect(contentVersion({ ...base, generado_en: '2026-12-04T20:10:00Z' })).toBe(contentVersion(base));
  });

  it('changes when the news or events change', () => {
    const conNoticia = { ...base, noticias: [{ id: 'a' }] } as unknown as typeof base;
    expect(contentVersion(conNoticia)).not.toBe(contentVersion(base));
  });
});

describe('liveState', () => {
  const at = (iso: string) => new Date(iso);
  const last = (iso: string) => evento({ actualizado_en: iso });

  it('is En vivo for 30 minutes after the last update, then En seguimiento', () => {
    const e = last('2026-12-04T17:00:00-03:00');
    expect(liveState(e, at('2026-12-04T17:29:00-03:00'))).toBe('en_curso');
    expect(liveState(e, at('2026-12-04T17:30:00-03:00'))).toBe('seguimiento');
  });

  it('counts the night too: an update at 23:50 is En seguimiento at 00:20', () => {
    const e = last('2026-12-04T23:50:00-03:00');
    expect(liveState(e, at('2026-12-05T00:19:00-03:00'))).toBe('en_curso');
    expect(liveState(e, at('2026-12-05T00:20:00-03:00'))).toBe('seguimiento');
  });

  it('ignores the state the AI read from the text, except finalizado', () => {
    expect(liveState(evento({ estado: 'seguimiento', actualizado_en: '2026-12-04T17:45:00-03:00' }), NOW)).toBe('en_curso');
    expect(liveState(evento({ estado: 'finalizado', actualizado_en: '2026-12-04T17:00:00-03:00' }), NOW)).toBe('finalizado');
  });
});
