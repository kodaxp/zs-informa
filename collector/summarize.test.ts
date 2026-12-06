import { describe, expect, it } from 'vitest';
import type { Evento, Noticia } from '../src/domain/types.ts';
import { type AiClient, type AiRequest, RetryLaterError } from './ai/client.ts';
import type { AiResult } from './ai/prompt.ts';
import { SECOND_READING_SCHEMA } from './validate.ts';
import type { Candidato } from './filter.ts';
import { pruneCache, runSummarize } from './summarize.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

const cand = (id: string, over: Partial<Candidato> = {}): Candidato => ({
  id,
  fuente: { id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: `https://example.cl/${id}` },
  medio: 'El Llanquihue',
  titulo: `Título ${id}`,
  texto: '',
  publicado_en: ago(60),
  detectado_en: ago(55),
  comunas: ['frutillar'],
  provincia: 'llanquihue',
  region: 'los-lagos',
  alcance: 'regional',
  ubicacion: { lat: -41.1258, lng: -73.0604 },
  categoria_sugerida: null,
  nivel_oficial: null,
  uso: 'publicar',
  ...over,
});

const result = (id: string, over: Partial<AiResult> = {}): AiResult => ({
  id,
  descartar: false,
  motivo: null,
  porque: null,
  repetida_de: null,
  categoria: 'servicios',
  nivel: 'medio',
  puntajes: { urgencia: 3, alcance: 3 },
  comunas: ['frutillar'],
  efecto_regional: null,
  titulo: `Resumen título ${id}`,
  resumen: `Resumen de ${id}.`,
  cita_oficial: null,
  vigente_desde: null,
  vigente_hasta: null,
  tipo_evento: 'ninguno',
  estado_evento: null,
  evento_id: null,
  relacionadas: [],
  ...over,
});

/** Fake AI: answers each requested id with the given overrides and records the requests. */
function fakeAi(
  over: Record<string, Partial<AiResult>> = {},
  opts: { failAfter?: number; reading?: (prompt: string) => Record<string, unknown> } = {},
) {
  const calls: AiRequest[] = [];
  const client: AiClient = {
    async json(req) {
      calls.push(req);
      if (opts.failAfter !== undefined && calls.length > opts.failAfter) throw new RetryLaterError();
      if (req.schema === SECOND_READING_SCHEMA) return opts.reading?.(req.prompt) ?? { nivel_ok: false, lugar_ok: false, hora_ok: false, cita: '' };
      const ids = [...req.prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]!);
      return { items: ids.map((id) => result(id, over[id])) };
    },
  };
  return { client, calls };
}

const run = (candidatos: Candidato[], ai: AiClient, extra: Partial<Parameters<typeof runSummarize>[0]> = {}) =>
  runSummarize({ candidatos, cache: {}, publicadas: [], ai, now: NOW, ...extra });

describe('runSummarize', () => {
  it('maps a kept result to a published news item', async () => {
    const { nuevas } = await run([cand('a', { texto: 'Texto de la nota.' })], fakeAi().client);
    expect(nuevas).toEqual<Noticia[]>([
      {
        id: 'a',
        titulo: 'Resumen título a',
        resumen: 'Resumen de a.',
        categoria: 'servicios',
        nivel: 'medio',
        comunas: ['frutillar'],
        provincia: 'llanquihue',
        region: 'los-lagos',
        alcance: 'regional',
        fuente: { id: 'google-news', nombre: 'El Llanquihue', tipo: 'medio', url: 'https://example.cl/a' },
        cita_oficial: null,
        ubicacion: null,
        publicado_en: ago(60),
        detectado_en: ago(55),
        vigente_desde: null,
        vigente_hasta: null,
        evento_id: null,
        validacion: 'no_aplica',
        puntajes: { urgencia: 3, alcance: 3 },
      },
    ]);
  });

  it('publishes title-only items without a summary, whatever the AI wrote', async () => {
    const ai = fakeAi({ t: { resumen: 'El título con otras palabras.' } });
    const { nuevas } = await run([cand('t', { texto: '' }), cand('x', { texto: 'Texto de la nota.' })], ai.client);
    expect(nuevas.map((n) => [n.id, n.resumen])).toEqual([
      ['t', ''],
      ['x', 'Resumen de x.'],
    ]);
  });

  it('publishes Informativo only with urgency or reach of at least 3', async () => {
    const low = { nivel: 'informativo' as const, puntajes: { urgencia: 2, alcance: 2 } };
    const ai = fakeAi({
      low,
      reach: { ...low, puntajes: { ...low.puntajes, alcance: 3 } },
      urgent: { ...low, puntajes: { ...low.puntajes, urgencia: 3 } },
      medio: { nivel: 'medio', puntajes: low.puntajes },
    });
    const { nuevas, reporte } = await run([cand('low'), cand('reach'), cand('urgent'), cand('medio')], ai.client);
    expect(nuevas.map((n) => n.id).sort()).toEqual(['medio', 'reach', 'urgent']);
    expect(reporte.descartes).toEqual({ poco_relevante: 1 });
  });

  it('moves Informativo news to Comunidad, except security and official sources', async () => {
    const info = { nivel: 'informativo' as const, puntajes: { urgencia: 3, alcance: 3 } };
    const ai = fakeAi({
      lluvia: { ...info, categoria: 'clima' },
      obra: { ...info, categoria: 'servicios' },
      calor: { nivel: 'medio', categoria: 'clima' },
      busca: { ...info, categoria: 'seguridad' },
      muni: { ...info, categoria: 'servicios' },
    });
    const muni = cand('muni', {
      fuente: { id: 'municipios', nombre: 'Municipalidad de Puerto Montt', tipo: 'oficial', url: 'https://puertomontt.cl/1' },
      categoria_sugerida: 'servicios',
    });
    const { nuevas } = await run([cand('lluvia'), cand('obra'), cand('calor'), cand('busca'), muni], ai.client);
    expect(Object.fromEntries(nuevas.map((n) => [n.id, [n.categoria, n.nivel]]))).toEqual({
      lluvia: ['comunidad', 'informativo'],
      obra: ['comunidad', 'informativo'],
      calor: ['clima', 'medio'],
      busca: ['seguridad', 'informativo'],
      muni: ['servicios', 'informativo'],
    });
  });

  it('discards what the AI discards and national items without regional effect', async () => {
    const ai = fakeAi({ a: { descartar: true, motivo: 'farandula' }, n: { efecto_regional: false } });
    const { nuevas, reporte } = await run([cand('a'), cand('n', { alcance: 'nacional', comunas: [] })], ai.client);
    expect(nuevas).toEqual([]);
    expect(reporte.descartes).toEqual({ farandula: 1, sin_efecto_regional: 1 });
  });

  it('keeps the official level and runs the double validation on Alto and Crítico', async () => {
    const quote = 'evacuar el sector Alerce';
    // The second reading confirms only the items whose text has the quote.
    const ai = fakeAi(
      { s: { nivel: 'medio' }, x: { nivel: 'critico' }, y: { nivel: 'alto' } },
      { reading: (p) => ({ nivel_ok: true, lugar_ok: true, hora_ok: true, cita: p.includes(quote) ? quote : 'otra frase' }) },
    );
    const texto = `Senapred pide ${quote} por incendio forestal.`;
    const senapred = cand('s', {
      fuente: { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'https://t.me/SenapredChile/1' },
      medio: null,
      texto,
      nivel_oficial: 'critico',
      categoria_sugerida: 'emergencias',
    });
    const { nuevas } = await run([senapred, cand('x', { texto }), cand('y', { texto: 'Sin la frase.' })], ai.client);
    expect(nuevas.map((n) => [n.id, n.nivel, n.validacion, n.categoria, n.fuente.nombre])).toEqual([
      ['s', 'critico', 'aprobada', 'emergencias', 'Senapred'],
      ['x', 'alto', 'pendiente', 'servicios', 'El Llanquihue'],
      ['y', 'medio', 'rebajada', 'servicios', 'El Llanquihue'],
    ]);
  });

  it('sends urgent candidates before the rest when the limit leaves some out', async () => {
    const ai = fakeAi();
    const cands = [
      cand('cultura', { publicado_en: ago(5) }),
      cand('corte', { publicado_en: ago(50), categoria_sugerida: 'servicios' }),
      cand('incendio', { publicado_en: ago(200), categoria_sugerida: 'emergencias' }),
      cand('feria', { publicado_en: ago(1), categoria_sugerida: 'comunidad' }),
      cand('muni', { publicado_en: ago(2), categoria_sugerida: 'comunidad', fuente: { id: 'municipios', nombre: 'Municipalidad', tipo: 'oficial', url: 'm' } }),
      cand('senapred', { publicado_en: ago(400), categoria_sugerida: 'emergencias', fuente: { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'u' } }),
    ];
    const { nuevas } = await run(cands, ai.client, { limite: 4, lote: 1 });
    expect(nuevas.map((n) => n.id)).toEqual(['senapred', 'incendio', 'muni', 'corte']);
  });

  it('sends official sources first, then the newest, up to the limit, in batches', async () => {
    const ai = fakeAi();
    const cands = [
      cand('old', { publicado_en: ago(300) }),
      cand('new', { publicado_en: ago(10) }),
      cand('off', { publicado_en: ago(500), fuente: { id: 'senapred', nombre: 'Senapred', tipo: 'oficial', url: 'u' } }),
    ];
    const { nuevas } = await run(cands, ai.client, { limite: 2, lote: 1 });
    expect(ai.calls).toHaveLength(2);
    expect(nuevas.map((n) => n.id)).toEqual(['off', 'new']);
  });

  it('never sends again a candidate that is already published, even with an empty cache', async () => {
    const ai = fakeAi();
    const published = { id: 'dup', titulo: 'Ya publicada' } as Noticia;
    const { nuevas } = await run([cand('dup'), cand('new')], ai.client, { publicadas: [published] });
    expect(nuevas.map((n) => n.id)).toEqual(['new']);
    expect(ai.calls[0]!.prompt).not.toContain('"id":"dup"');
  });

  it('skips cached, crime-only and expired candidates', async () => {
    const ai = fakeAi();
    const { nuevas } = await run(
      [cand('c'), cand('p', { uso: 'resumen_seguridad' }), cand('e', { publicado_en: ago(49 * 60) }), cand('ok')],
      ai.client,
      { cache: { c: { estado: 'publicada', intentos: 1, en: ago(30) } } },
    );
    expect(nuevas.map((n) => n.id)).toEqual(['ok']);
  });

  it('sends older candidates when the window is widened for a backfill', async () => {
    const ai = fakeAi();
    const { nuevas } = await run(
      [cand('old', { publicado_en: ago(100 * 60) }), cand('too-old', { publicado_en: ago(169 * 60) })],
      ai.client,
      { ventanaHoras: 168 },
    );
    expect(nuevas.map((n) => n.id)).toEqual(['old']);
  });

  it('records the written reason of each discard in the cache', async () => {
    const ai = fakeAi({ a: { descartar: true, motivo: 'irrelevante', porque: 'Reunión institucional sin efecto práctico.' } });
    const { cache } = await run([cand('a')], ai.client);
    expect(cache.a).toMatchObject({ estado: 'descartada', motivo: 'irrelevante', porque: 'Reunión institucional sin efecto práctico.' });
  });

  it('sends the published titles so the AI can spot repeated stories', async () => {
    const ai = fakeAi({ b: { descartar: true, motivo: 'repetida', repetida_de: 'a' } });
    const { reporte } = await run([cand('a'), cand('b')], ai.client, { lote: 1 });
    expect(ai.calls[1]!.prompt).toContain('a: Resumen título a');
    expect(reporte.descartes).toEqual({ repetida: 1 });
  });

  it('stops when the AI asks to retry later (quota or overload) and leaves the rest untouched', async () => {
    const ai = fakeAi({}, { failAfter: 1 });
    const { nuevas, cache, reporte } = await run([cand('a', { publicado_en: ago(5) }), cand('b')], ai.client, { lote: 1 });
    expect(nuevas.map((n) => n.id)).toEqual(['a']);
    expect(cache.b).toBeUndefined();
    expect(reporte.detenido_por_limite).toBe(true);
    expect(reporte.enviados).toBe(1);
  });

  it('retries items without a valid answer, at most three times', async () => {
    const broken: AiClient = { json: async () => ({ items: [] }) };
    let cache = {};
    for (let i = 0; i < 4; i++) cache = (await run([cand('a')], broken, { cache })).cache;
    expect(cache).toEqual({ a: { estado: 'sin_respuesta', intentos: 3, en: NOW.toISOString() } });
  });

  it('records errors from a batch and goes on with the next one', async () => {
    let n = 0;
    const flaky: AiClient = {
      json: async (req) => {
        if (n++ === 0) throw new SyntaxError('Unexpected token');
        return { items: [result('b')] };
      },
    };
    const { nuevas, reporte } = await run([cand('a', { publicado_en: ago(5) }), cand('b')], flaky, { lote: 1 });
    expect(nuevas.map((x) => x.id)).toEqual(['b']);
    expect(reporte.errores).toEqual(['Unexpected token']);
  });
});

describe('pruneCache', () => {
  it('forgets outcomes older than 7 days', () => {
    const cache = {
      fresh: { estado: 'publicada' as const, intentos: 1, en: ago(6 * 24 * 60) },
      old: { estado: 'descartada' as const, intentos: 1, en: ago(8 * 24 * 60) },
    };
    expect(Object.keys(pruneCache(cache, NOW))).toEqual(['fresh']);
  });
});

describe('runSummarize with events', () => {
  it('opens an event for an incident, then adds the next news as an update', async () => {
    const ai = fakeAi({
      a: { categoria: 'emergencias', tipo_evento: 'incendio', estado_evento: 'en_curso' },
      b: { categoria: 'emergencias', tipo_evento: 'incendio', estado_evento: 'seguimiento', evento_id: 'e-a' },
    });
    const first = await run([cand('a', { publicado_en: ago(90) })], ai.client);
    expect(first.nuevas[0]!.evento_id).toBe('e-a');
    expect(first.eventos.map((e) => [e.id, e.estado])).toEqual([['e-a', 'en_curso']]);
    expect(first.cambiados).toEqual(['e-a']);

    const second = await run([cand('b', { publicado_en: ago(30) })], ai.client, { eventos: first.eventos });
    expect(ai.calls.at(-1)!.prompt).toContain('e-a [incendio, en_curso]');
    expect(second.nuevas[0]!.evento_id).toBe('e-a');
    expect(second.eventos).toHaveLength(1);
    expect(second.eventos[0]!.estado).toBe('seguimiento');
    expect(second.eventos[0]!.actualizaciones).toHaveLength(2);
  });

  it('keeps news that are not about an incident out of events', async () => {
    const { nuevas, eventos, cambiados } = await run([cand('a')], fakeAi().client);
    expect(nuevas[0]!.evento_id).toBeNull();
    expect(eventos).toEqual([]);
    expect(cambiados).toEqual([]);
  });
});

describe('runSummarize keeps the outlets of repeated stories', () => {
  const kept = {
    id: 'p1', titulo: 'Fonasa Osorno habilita hora silenciosa', resumen: 'Fonasa habilita una hora silenciosa.', evento_id: null,
    publicado_en: ago(300), fuente: { id: 'google-news', nombre: 'CLG Medios', tipo: 'medio', url: 'https://clg.cl/p1' },
    nivel: 'informativo', comunas: ['osorno'],
  } as Noticia;
  const repeated = (id: string, medio: string, texto = '') =>
    cand(id, { medio, titulo: `Hora silenciosa en Fonasa (${medio})`, texto, fuente: { id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: `https://x.cl/${id}` } });

  it('adds the outlet of a repeated story to the published news, with its title, and returns what it told', async () => {
    const ai = fakeAi({ b: { descartar: true, motivo: 'repetida', repetida_de: 'p1' } });
    const { reagrupadas, coberturas, reporte } = await run([repeated('b', 'MiradaSurTV', 'Atiende de 8 a 10 horas.')], ai.client, { publicadas: [kept] });
    expect(reporte.descartes).toEqual({ repetida: 1 });
    expect(reagrupadas).toHaveLength(1);
    expect(reagrupadas[0]!.otras_fuentes).toEqual([
      { id: 'google-news', nombre: 'MiradaSurTV', tipo: 'medio', url: 'https://x.cl/b', titulo: 'Hora silenciosa en Fonasa (MiradaSurTV)' },
    ]);
    expect(coberturas).toEqual({ p1: [{ medio: 'MiradaSurTV', titulo: 'Hora silenciosa en Fonasa (MiradaSurTV)', texto: 'Atiende de 8 a 10 horas.' }] });
    expect(kept.otras_fuentes).toBeUndefined();
  });

  it('adds it to a news published in the same run, once per outlet', async () => {
    const ai = fakeAi({
      b: { descartar: true, motivo: 'repetida', repetida_de: 'a' },
      c: { descartar: true, motivo: 'repetida', repetida_de: 'a' },
      d: { descartar: true, motivo: 'repetida', repetida_de: 'a' },
    });
    const { nuevas } = await run([cand('a'), repeated('b', 'MiradaSurTV'), repeated('c', 'MiradaSurTV'), repeated('d', 'El Llanquihue')], ai.client, { lote: 1 });
    // The same outlet twice, or the outlet of the published news itself, adds nothing.
    expect(nuevas[0]!.otras_fuentes?.map((f) => f.nombre)).toEqual(['MiradaSurTV']);
  });

  it('ignores a repeated story that points to a news it does not know', async () => {
    const ai = fakeAi({ b: { descartar: true, motivo: 'repetida', repetida_de: 'nope' } });
    const { reagrupadas, coberturas } = await run([repeated('b', 'MiradaSurTV')], ai.client, { publicadas: [kept] });
    expect(reagrupadas).toEqual([]);
    expect(coberturas).toEqual({});
  });
});

describe('runSummarize joins earlier news of the same incident', () => {
  it('adds the published news the AI marks as the same incident to the event, and returns them relinked', async () => {
    const loose = { id: 'p1', titulo: 'Corte de agua en Frutillar', resumen: '', evento_id: null, publicado_en: ago(300),
      fuente: { id: 'google-news', nombre: 'Radio Sago', tipo: 'medio', url: 'https://example.cl/p1' }, nivel: 'medio', comunas: ['frutillar'] } as Noticia;
    const other = { ...loose, id: 'p2', evento_id: 'e-otro', fuente: { ...loose.fuente, url: 'https://example.cl/p2' } } as Noticia;
    const ai = fakeAi({ a: { tipo_evento: 'corte_agua', estado_evento: 'en_curso', relacionadas: ['p1', 'p2', 'nope'] } });
    const { eventos, reagrupadas } = await run([cand('a')], ai.client, { publicadas: [loose, other] });
    expect(eventos[0]!.actualizaciones.map((u) => u.fuente)).toEqual(['Radio Sago', 'El Llanquihue']);
    expect(reagrupadas.map((n) => [n.id, n.evento_id])).toEqual([['p1', 'e-a']]);
    expect(loose.evento_id).toBeNull();
  });
});

describe('runSummarize looks for the detail of urgent title-only news', () => {
  const detail = { texto: 'Bomberos combaten el fuego. Evacuar el sector Pichil.', url: 'https://radiosago.cl/nota', medio: 'Radio Sago', titulo: 'Incendio en Pichil amenaza viviendas' };

  it('reads an Alto title-only news from another outlet, classifies it again with that text and lists the outlet', async () => {
    const asked: string[] = [];
    const { client, calls } = fakeAi({ a: { nivel: 'alto' } });
    const { nuevas, reporte } = await run([cand('a')], client, {
      buscarDetalle: async (item) => {
        asked.push(item.titulo);
        return detail;
      },
    });
    expect(asked).toEqual(['Título a']);
    const classify = calls.filter((c) => c.schema !== SECOND_READING_SCHEMA);
    expect(classify).toHaveLength(2);
    expect(classify[1]!.prompt).toContain('Evacuar el sector Pichil');
    expect(classify[1]!.prompt).toContain('"solo_titulo":false');
    expect(calls.find((c) => c.schema === SECOND_READING_SCHEMA)?.prompt).toContain('Evacuar el sector Pichil');
    expect(nuevas[0]!.resumen).toBe('Resumen de a.');
    expect(nuevas[0]!.fuente.url).toBe('https://example.cl/a');
    expect(nuevas[0]!.otras_fuentes).toEqual([
      { id: 'google-news', nombre: 'Radio Sago', tipo: 'medio', url: 'https://radiosago.cl/nota', titulo: 'Incendio en Pichil amenaza viviendas' },
    ]);
    expect(reporte.con_detalle).toBe(1);
  });

  it('does not search for news below Alto, news with text, or discarded news', async () => {
    const asked: string[] = [];
    const { client } = fakeAi({ b: { nivel: 'alto' }, c: { nivel: 'alto', descartar: true, motivo: 'irrelevante' } });
    await run([cand('a'), cand('b', { texto: 'Texto.' }), cand('c')], client, {
      buscarDetalle: async (item) => {
        asked.push(item.titulo);
        return detail;
      },
    });
    expect(asked).toEqual([]);
  });

  it('keeps the title-only news when nothing is found or the second classification fails', async () => {
    const none = await run([cand('a')], fakeAi({ a: { nivel: 'alto' } }).client, { buscarDetalle: async () => null });
    expect(none.nuevas[0]!.resumen).toBe('');
    expect(none.reporte.con_detalle).toBe(0);

    const { client } = fakeAi({ a: { nivel: 'alto' } }, { failAfter: 1 });
    const failed = await run([cand('a')], client, { buscarDetalle: async () => detail });
    expect(failed.nuevas).toHaveLength(1);
    expect(failed.nuevas[0]!.resumen).toBe('');
    expect(failed.nuevas[0]!.otras_fuentes).toBeUndefined();
  });
});

describe('runSummarize keeps only official instructions found in the source', () => {
  it('keeps a quote that is in the title or text, whatever its case and accents', async () => {
    const { nuevas } = await run(
      [cand('a', { texto: 'Senapred indicó: evacuar la ribera del río Lenca de inmediato.' })],
      fakeAi({ a: { cita_oficial: 'Evacuar la ribera del rio Lenca' } }).client,
    );
    expect(nuevas[0]!.cita_oficial).toBe('Evacuar la ribera del rio Lenca');
  });

  it('starts a quote taken from reported speech with a capital letter', async () => {
    const { nuevas } = await run(
      [cand('a', { texto: 'Suralis recomendó dejar correr el agua unos momentos antes de tomarla.' })],
      fakeAi({ a: { cita_oficial: 'dejar correr el agua unos momentos antes de tomarla' } }).client,
    );
    expect(nuevas[0]!.cita_oficial).toBe('Dejar correr el agua unos momentos antes de tomarla');
  });

  it('drops a quote that the source does not say', async () => {
    const { nuevas } = await run(
      [cand('a', { texto: 'Senapred monitorea el río Lenca.' })],
      fakeAi({ a: { cita_oficial: 'Evacuar la ribera del río Lenca' } }).client,
    );
    expect(nuevas[0]!.cita_oficial).toBeNull();
  });
});

describe('runSummarize keeps when the effect starts', () => {
  it('publishes the start and end of a scheduled cut', async () => {
    const { nuevas } = await run(
      [cand('a', { texto: 'Corte de luz el martes 8 de 9:00 a 14:00.' })],
      fakeAi({ a: { vigente_desde: '2026-12-08T12:00:00.000Z', vigente_hasta: '2026-12-08T17:00:00.000Z' } }).client,
    );
    expect(nuevas[0]!.vigente_desde).toBe('2026-12-08T12:00:00.000Z');
    expect(nuevas[0]!.vigente_hasta).toBe('2026-12-08T17:00:00.000Z');
  });
});

describe('runSummarize retries garbled AI text', () => {
  it('treats a title with a word the source does not have, mixing letters and digits, as no answer', async () => {
    const { nuevas, reporte, cache } = await run(
      [cand('a', { titulo: 'Inician programa en Cochamó', texto: 'El programa parte en Cochamó.' })],
      fakeAi({ a: { titulo: 'Inician programa en Cocham3' } }).client,
    );
    expect(nuevas).toEqual([]);
    expect(reporte.sin_respuesta).toBe(1);
    expect(cache.a?.estado).toBe('sin_respuesta');
  });
});

describe('runSummarize tries again the second reading that could not run', () => {
  const quote = 'Bomberos combaten el fuego';
  const texto = `${quote} en una casa de Rahue.`;
  const published = (over: Partial<Noticia> = {}): Noticia =>
    ({
      id: 'a', titulo: 'Incendio en Rahue', resumen: 'Resumen.', categoria: 'emergencias', nivel: 'medio', comunas: ['frutillar'],
      provincia: 'llanquihue', region: 'los-lagos', alcance: 'regional',
      fuente: { id: 'google-news', nombre: 'El Llanquihue', tipo: 'medio', url: 'https://example.cl/a' }, cita_oficial: null, ubicacion: null,
      publicado_en: ago(60), detectado_en: ago(55), vigente_hasta: null, evento_id: 'e-a', validacion: 'sin_verificar', nivel_propuesto: 'alto',
      ...over,
    }) as Noticia;
  const evento = {
    id: 'e-a', tipo: 'incendio', categoria: 'emergencias', titulo: 'Incendio en Rahue', resumen_actual: 'Resumen.', nivel: 'medio', estado: 'en_curso',
    comunas: ['frutillar'], provincia: 'llanquihue', region: 'los-lagos', alcance: 'regional', ubicacion: null, cita_oficial: null, fijado: false,
    historial_nivel: [{ nivel: 'medio', desde: ago(60) }], creado_en: ago(60), actualizado_en: ago(60),
    actualizaciones: [{ hora: ago(60), texto: 'Resumen.', fuente: 'El Llanquihue', url: 'https://example.cl/a', nivel: 'medio', oficial: false }],
  } as Evento;
  const confirm = { reading: (p: string) => ({ nivel_ok: true, lugar_ok: true, hora_ok: true, cita: p.includes(quote) ? quote : 'x' }) };

  it('raises the news and its event when the check now confirms the level', async () => {
    const { reagrupadas, eventos, cambiados } = await run([cand('a', { texto })], fakeAi({}, confirm).client, { publicadas: [published()], eventos: [evento] });
    expect(reagrupadas.map((n) => [n.id, n.nivel, n.validacion])).toEqual([['a', 'alto', 'aprobada']]);
    expect([eventos[0]!.nivel, eventos[0]!.fijado, cambiados]).toEqual(['alto', true, ['e-a']]);
  });

  it('leaves it as it is while the check still cannot run, and lowers it for good once it is older than 12 hours', async () => {
    const still = await run([cand('a', { texto })], fakeAi({}, { failAfter: 0 }).client, { publicadas: [published()], eventos: [evento] });
    expect(still.reagrupadas).toEqual([]);
    const old = await run([cand('a', { texto, publicado_en: ago(13 * 60) })], fakeAi({}, confirm).client, {
      publicadas: [published({ publicado_en: ago(13 * 60) })],
      eventos: [evento],
      ventanaHoras: 48,
    });
    expect(old.reagrupadas.map((n) => [n.nivel, n.validacion])).toEqual([['medio', 'rebajada']]);
  });
});

describe('runSummarize never rates as high a news saying the incident ended', () => {
  it('publishes a reopening or a restoration at most as Medio, without a second reading', async () => {
    const ai = fakeAi({ a: { nivel: 'alto', tipo_evento: 'ruta', estado_evento: 'finalizado' }, b: { nivel: 'alto', tipo_evento: 'ruta', estado_evento: 'en_curso' } });
    const { nuevas } = await run([cand('a', { texto: 'Reabren el paso.' }), cand('b', { texto: 'Cierran el paso.' })], ai.client);
    expect(nuevas.map((n) => [n.id, n.nivel, n.validacion])).toEqual([
      ['a', 'medio', 'no_aplica'],
      ['b', 'medio', 'rebajada'],
    ]);
    expect(ai.calls.filter((c) => c.schema === SECOND_READING_SCHEMA)).toHaveLength(1);
  });
});
