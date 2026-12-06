import { describe, expect, it } from 'vitest';
import { feedUrl, type FuenteConfig, loadComunas, loadExclusiones } from './config.ts';
import { createPlaceDetector } from './places.ts';
import { emptyState, errorText, runCollector, type Estado } from './pipeline.ts';

const NOW = new Date('2026-12-04T15:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

const rss = (...items: [string, string, string][]) =>
  `<rss><channel>${items
    .map(([t, link, date]) => `<item><title>${t}</title><link>${link}</link><pubDate>${date}</pubDate></item>`)
    .join('')}</channel></rss>`;

const GN: FuenteConfig = {
  id: 'google-news', nombre: 'Google Noticias', tipo: 'medio', url: 'https://news.google.com/', lector: 'rss', cada_min: 10,
  feeds: [{ consulta: '"Puerto Montt"', comuna: 'puerto-montt' }, { url: 'https://broken.example/feed' }],
};
const MUNI: FuenteConfig = {
  id: 'municipios', nombre: 'Municipalidad de Puerto Montt', tipo: 'oficial', url: 'https://puertomontt.cl/', lector: 'rss', cada_min: 60,
  categoria: 'comunidad', comuna: 'puerto-montt', feeds: [{ url: 'https://puertomontt.cl/feed/' }],
};

const PAGES: Record<string, string> = {
  [feedUrl(GN.feeds[0]!)]: rss(
    ['Incendio forestal en Alerce', 'https://n/1', ago(30)],
    ['Choque en la Ruta 5 en Lampa', 'https://n/2', ago(30)],
    ['Corte de agua en Frutillar', 'https://n/3', ago(60 * 50)],
  ),
  'https://puertomontt.cl/feed/': rss(['Convocatoria Foodtrucks', 'https://pm/1', ago(120)]),
};

const fakeFetch = async (url: string) => {
  const page = PAGES[url];
  if (page === undefined) throw new Error('HTTP 503');
  return page;
};

function run(estado: Estado = emptyState(), opts: { todas?: boolean; now?: Date } = {}) {
  return runCollector({
    fuentes: [GN, MUNI],
    fetchText: fakeFetch,
    now: opts.now ?? NOW,
    estado,
    detectPlaces: createPlaceDetector(loadComunas()),
    exclusiones: loadExclusiones(),
    todas: opts.todas,
  });
}

describe('runCollector', () => {
  it('reads every feed, keeps candidates and counts discards by reason', async () => {
    const { candidatos, reporte } = await run();
    expect(candidatos.map((c) => [c.titulo, c.comunas])).toEqual([
      ['Incendio forestal en Alerce', ['puerto-montt']],
      ['Convocatoria Foodtrucks', ['puerto-montt']],
    ]);
    expect(reporte).toMatchObject({
      fuentes_leidas: ['google-news', 'municipios'],
      leidos: 4,
      candidatos: 2,
      descartes: { fuera_de_region: 1, antiguo: 1 },
      errores: [{ fuente: 'google-news', feed: 'https://broken.example/feed', mensaje: 'HTTP 503' }],
    });
  });

  it('records source health, including the last error', async () => {
    const { estado } = await run();
    expect(estado.fuentes['google-news']).toEqual({
      primera_lectura: NOW.toISOString(),
      ultima_lectura: NOW.toISOString(),
      ultimo_con_datos: NOW.toISOString(),
      ultimo_error: { en: NOW.toISOString(), mensaje: 'https://broken.example/feed: HTTP 503' },
    });
  });

  it('skips sources that are not due unless asked to read all', async () => {
    const first = await run();
    const later = new Date(NOW.getTime() + 20 * 60_000);
    const second = await run(first.estado, { now: later });
    expect(second.reporte.fuentes_leidas).toEqual(['google-news']);
    const forced = await run(first.estado, { now: later, todas: true });
    expect(forced.reporte.fuentes_leidas).toEqual(['google-news', 'municipios']);
  });

  it('remembers seen items across runs and forgets them after 7 days', async () => {
    const first = await run();
    const again = await run(first.estado, { todas: true });
    expect(again.candidatos).toEqual([]);
    expect(again.reporte.descartes.duplicado).toBe(4);

    const old = { ...first.estado, vistos: { 'u:https://viejo': ago(8 * 24 * 60) } };
    const pruned = await run(old);
    expect(pruned.estado.vistos['u:https://viejo']).toBeUndefined();
  });

  it('lists sources that brought no items for more than a day', async () => {
    const estado: Estado = {
      vistos: {},
      fuentes: {
        municipios: { primera_lectura: ago(3 * 24 * 60), ultima_lectura: ago(120), ultimo_con_datos: ago(25 * 60), ultimo_error: null },
      },
    };
    const emptyFeed = async (url: string) => (url.includes('puertomontt') ? rss() : fakeFetch(url));
    const { reporte } = await runCollector({
      fuentes: [MUNI], fetchText: emptyFeed, now: NOW, estado,
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
    });
    expect(reporte.sin_datos_24h).toEqual(['municipios']);
  });
});

describe('source order', () => {
  it('keeps the version from the source listed first when two bring the same story', async () => {
    const MEDIO: FuenteConfig = {
      id: 'medios', nombre: 'Medios locales', tipo: 'medio', url: 'https://medio.cl/', lector: 'rss', cada_min: 10,
      feeds: [{ url: 'https://medio.cl/feed/', medio: 'El Medio' }],
    };
    const withText = `<rss><channel><item><title>Corte de agua en Frutillar</title><link>https://medio.cl/1</link><pubDate>${ago(30)}</pubDate><description>Suralis corta el agua hasta las 18:00.</description></item></channel></rss>`;
    const titleOnly = rss(['Corte de agua en Frutillar', 'https://news.google.com/x', ago(30)]);
    const fetchBoth = async (url: string) => (url.includes('medio.cl') ? withText : titleOnly);
    const GN_ONE: FuenteConfig = { ...GN, feeds: [{ url: 'https://news.google.com/rss/one' }] };
    const { candidatos, reporte } = await runCollector({
      fuentes: [MEDIO, GN_ONE], fetchText: fetchBoth, now: NOW, estado: emptyState(),
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
    });
    expect(candidatos.map((c) => [c.fuente.id, c.medio, c.texto])).toEqual([
      ['medios', 'El Medio', 'Suralis corta el agua hasta las 18:00.'],
    ]);
    expect(reporte.descartes).toEqual({ duplicado: 1 });
  });
});

describe('feed readers', () => {
  it('reads a feed with its own reader when it declares one, and the rest with the source reader', async () => {
    const MEDIOS: FuenteConfig = {
      id: 'medios', nombre: 'Medios locales', tipo: 'medio', url: 'https://medio.cl/', lector: 'rss', cada_min: 10,
      feeds: [
        { url: 'https://wp.cl/wp-json/wp/v2/posts', lector: 'wordpress', medio: 'El WP' },
        { url: 'https://rss.cl/feed/', medio: 'El RSS' },
      ],
    };
    const pages: Record<string, string> = {
      'https://wp.cl/wp-json/wp/v2/posts': JSON.stringify([
        { date_gmt: ago(30).slice(0, 19), link: 'https://wp.cl/1', title: { rendered: 'Corte de luz en Frutillar' }, content: { rendered: '<p>Saesa corta la luz hasta las 18:00.</p>' } },
      ]),
      'https://rss.cl/feed/': rss(['Corte de agua en Frutillar', 'https://rss.cl/1', ago(30)]),
    };
    const { candidatos, reporte } = await runCollector({
      fuentes: [MEDIOS], fetchText: async (url) => pages[url]!, now: NOW, estado: emptyState(),
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
    });
    expect(candidatos.map((c) => [c.medio, c.titulo, c.texto])).toEqual([
      ['El WP', 'Corte de luz en Frutillar', 'Saesa corta la luz hasta las 18:00.'],
      ['El RSS', 'Corte de agua en Frutillar', ''],
    ]);
    expect(reporte.errores).toEqual([]);
  });
});

describe('article bodies', () => {
  it('looks up the body of title-only candidates, links the article and reports text coverage', async () => {
    const GN_ONE: FuenteConfig = { ...GN, feeds: [{ url: 'https://news.google.com/rss/one' }] };
    const feed = `<rss><channel>${[
      ['Corte de agua en Frutillar', 'Diario de Osorno', 'https://news.google.com/a'],
      ['Corte de luz en Frutillar', 'SoyChile.cl', 'https://news.google.com/b'],
      ['Incendio en Frutillar', 'Diario de Osorno', 'https://news.google.com/c'],
    ]
      .map(([t, m, l]) => `<item><title>${t} - ${m}</title><link>${l}</link><pubDate>${ago(30)}</pubDate><source url="https://x">${m}</source></item>`)
      .join('')}</channel></rss>`;
    const asked: string[] = [];
    const { candidatos, reporte } = await runCollector({
      fuentes: [GN_ONE], fetchText: async () => feed, now: NOW, estado: emptyState(),
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
      buscarCuerpo: async ({ titulo, medio }) => {
        asked.push(`${medio}: ${titulo}`);
        if (titulo.startsWith('Incendio')) throw new Error('boom');
        return titulo.startsWith('Corte de agua') ? { texto: 'Suralis corta el agua hasta las 18:00.', url: 'https://dos.cl/corte' } : null;
      },
    });
    expect(candidatos.map((c) => [c.titulo, c.texto, c.fuente.url])).toEqual([
      ['Corte de agua en Frutillar', 'Suralis corta el agua hasta las 18:00.', 'https://dos.cl/corte'],
      ['Corte de luz en Frutillar', '', 'https://news.google.com/b'],
      ['Incendio en Frutillar', '', 'https://news.google.com/c'],
    ]);
    expect(asked).toHaveLength(3);
    expect(reporte).toMatchObject({ candidatos: 3, con_texto: 1, cuerpos: { buscados: 3, encontrados: 1 } });
  });

  it('does not look up candidates that already have text', async () => {
    let asked = 0;
    const { reporte } = await runCollector({
      fuentes: [MUNI], now: NOW, estado: emptyState(),
      fetchText: async () => `<rss><channel><item><title>Convocatoria Foodtrucks</title><link>https://pm/1</link><pubDate>${ago(30)}</pubDate><description>Postulaciones hasta el viernes.</description></item></channel></rss>`,
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
      buscarCuerpo: async () => { asked++; return null; },
    });
    expect(asked).toBe(0);
    expect(reporte).toMatchObject({ con_texto: 1, cuerpos: { buscados: 0, encontrados: 0 } });
  });
});

describe('POST feeds', () => {
  it('POSTs the JSON body with the Chile date of the run and reads GET feeds as before', async () => {
    const SEC: FuenteConfig = {
      id: 'sec', nombre: 'SEC', tipo: 'oficial', url: 'https://www.sec.cl/', lector: 'sec', cada_min: 30, categoria: 'servicios',
      feeds: [{ url: 'https://sec.example/GetPorFecha', post: { anho: '{anho}', mes: '{mes}', dia: '{dia}', hora: '{hora}' } }],
    };
    const calls: unknown[][] = [];
    const fetchSpy = async (...args: unknown[]) => {
      calls.push(args);
      const [url] = args as [string];
      if (url === 'https://sec.example/GetPorFecha') {
        return JSON.stringify([{ NOMBRE_REGION: 'Los Lagos', NOMBRE_COMUNA: 'Frutillar', CLIENTES_AFECTADOS: 800 }]);
      }
      return fakeFetch(url);
    };
    const { candidatos, reporte } = await runCollector({
      fuentes: [SEC, MUNI], fetchText: fetchSpy, now: NOW, estado: emptyState(),
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
    });
    expect(calls).toEqual([
      [
        'https://sec.example/GetPorFecha',
        { method: 'POST', body: '{"anho":2026,"mes":12,"dia":4,"hora":12}', headers: { 'content-type': 'application/json' } },
      ],
      ['https://puertomontt.cl/feed/'],
    ]);
    expect(candidatos.map((c) => [c.fuente.id, c.titulo, c.comunas, c.categoria_sugerida])).toEqual([
      ['sec', 'Corte de luz afecta a 800 clientes en Frutillar', ['frutillar'], 'servicios'],
      ['municipios', 'Convocatoria Foodtrucks', ['puerto-montt'], 'comunidad'],
    ]);
    expect(reporte.errores).toEqual([]);
  });
});

describe('body lookup order', () => {
  it('looks up emergencies first when the lookup cap leaves some out', async () => {
    const GN_ONE: FuenteConfig = { ...GN, feeds: [{ url: 'https://news.google.com/rss/one' }] };
    const titles = ['Feria costumbrista en Frutillar', 'Corte de agua en Frutillar', 'Incendio forestal en Frutillar'];
    const feed = `<rss><channel>${titles
      .map((t, i) => `<item><title>${t} - Diario</title><link>https://news.google.com/${i}</link><pubDate>${ago(30)}</pubDate><source url="https://x">Diario</source></item>`)
      .join('')}</channel></rss>`;
    const asked: string[] = [];
    await runCollector({
      fuentes: [GN_ONE], fetchText: async () => feed, now: NOW, estado: emptyState(),
      detectPlaces: createPlaceDetector(loadComunas()), exclusiones: loadExclusiones(),
      buscarCuerpo: async ({ titulo }) => { asked.push(titulo); return null; },
    });
    expect(asked).toEqual(['Incendio forestal en Frutillar', 'Corte de agua en Frutillar', 'Feria costumbrista en Frutillar']);
  });
});

describe('errorText', () => {
  it('adds the network cause that fetch hides behind "fetch failed"', () => {
    const timeout = new TypeError('fetch failed', { cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
    expect(errorText(timeout)).toBe('fetch failed (UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error)');
    expect(errorText(new TypeError('fetch failed', { cause: new Error('certificate has expired') }))).toBe('fetch failed (certificate has expired)');
    expect(errorText(new Error('HTTP 403'))).toBe('HTTP 403');
    expect(errorText('raro')).toBe('raro');
  });
});
