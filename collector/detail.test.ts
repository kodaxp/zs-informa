import { describe, expect, it } from 'vitest';
import type { BodyFinder, BodySource } from './bodies.ts';
import { createDetailSearch, searchQueries, searchUrl } from './detail.ts';

const SOURCES: BodySource[] = [
  { medios: ['Radio Sago'], indice: { url: 'https://www.radiosago.cl/wp-sitemap.xml', incluye: 'posts-post' } },
  { medios: ['Diario de Puerto Montt'], sitemap: 'https://www.diariodepuertomontt.cl/sitemap/{yyyy}/{mm}/sitemap-pt-post.xml' },
];

const item = (titulo: string, medio: string, pubDate = 'Thu, 03 Dec 2026 13:00:00 GMT') =>
  `<item><title>${titulo} - ${medio}</title><link>https://news.google.com/rss/articles/X</link><pubDate>${pubDate}</pubDate><source url="https://x.cl">${medio}</source></item>`;
const rss = (...items: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel>${items.join('')}</channel></rss>`;

const NEWS = { titulo: 'Controlan incendio forestal en Parque Vivero Alerce', medio: 'soychile.cl', publicado_en: '2026-12-03T15:46:00Z' };
const OTRO = 'Ocho hectáreas afectadas por incendio forestal en Parque Vivero Alerce';
const BODY = 'El incendio forestal en el Parque Vivero de Alerce, en Puerto Montt, consumió ocho hectáreas. Bomberos y Conaf lo controlaron.';

/** Google News answers each query with `feeds[query]` (or nothing); the body finder answers by headline. */
function setup(feeds: Record<string, string>, bodies: Record<string, string> = {}) {
  const queries: string[] = [];
  const looked: string[] = [];
  const fetchText = async (url: string) => {
    const q = new URL(url).searchParams.get('q')!.replace(' when:1d', '');
    queries.push(q);
    return feeds[q] ?? rss();
  };
  const findBody: BodyFinder = async ({ titulo, medio }) => {
    looked.push(`${medio}: ${titulo}`);
    const texto = bodies[titulo];
    return texto ? { texto, url: 'https://www.diariodepuertomontt.cl/noticia/1' } : null;
  };
  return { search: createDetailSearch(SOURCES, fetchText, findBody), queries, looked };
}

describe('searchQueries', () => {
  it('tries the full title, then the title without its first word', () => {
    expect(searchQueries(NEWS.titulo)).toEqual([NEWS.titulo, 'incendio forestal en Parque Vivero Alerce']);
    expect(searchQueries('Temporal')).toEqual(['Temporal']);
    expect(decodeURIComponent(searchUrl('x'))).toContain('q=x when:1d');
  });
});

describe('createDetailSearch', () => {
  it('reads the story from another outlet with a clean route, found with the shorter query', async () => {
    const { search, queries } = setup({ 'incendio forestal en Parque Vivero Alerce': rss(item(OTRO, 'Diario De Puerto Montt')) }, { [OTRO]: BODY });
    expect(await search(NEWS)).toEqual({ texto: BODY, url: 'https://www.diariodepuertomontt.cl/noticia/1', medio: 'Diario De Puerto Montt', titulo: OTRO });
    expect(queries).toEqual([NEWS.titulo, 'incendio forestal en Parque Vivero Alerce']);
  });

  it('skips the same outlet, outlets without a clean route, other stages of the story and other headlines', async () => {
    const { search, looked } = setup({
      [NEWS.titulo]: rss(
        item(OTRO, 'soychile.cl'),
        item(OTRO, 'Paislobo Prensa'),
        item(OTRO, 'Radio Sago', 'Fri, 04 Dec 2026 09:00:00 GMT'),
        item('Corte de agua en Rahue Alto', 'Radio Sago'),
      ),
    });
    expect(await search(NEWS)).toBeNull();
    expect(looked).toEqual([]);
  });

  it('rejects an article whose text is about another story', async () => {
    const { search, looked } = setup({ [NEWS.titulo]: rss(item(OTRO, 'Radio Sago')) }, { [OTRO]: 'Bomberos de Osorno atendieron un choque en la Ruta 215.' });
    expect(await search(NEWS)).toBeNull();
    expect(looked).toHaveLength(1);
  });

  it('reads at most three articles, the closest headline and time first', async () => {
    const titles = ['Incendio forestal en Parque Vivero', 'Incendio forestal en Alerce', 'Parque Vivero Alerce: incendio', 'Vivero Alerce sin incendio forestal'];
    const { search, looked } = setup({
      [NEWS.titulo]: rss(item(titles[1]!, 'Radio Sago', 'Thu, 03 Dec 2026 06:00:00 GMT'), item(titles[0]!, 'Radio Sago'), item(titles[2]!, 'Radio Sago'), item(titles[3]!, 'Radio Sago')),
    });
    expect(await search(NEWS)).toBeNull();
    expect(looked).toHaveLength(3);
    // titles[1] shares fewer words (3 of 6) than the others (4): it is left out.
    expect(looked).not.toContain(`Radio Sago: ${titles[1]}`);
  });

  it('returns null when the search fails', async () => {
    const search = createDetailSearch(SOURCES, async () => Promise.reject(new Error('503')), async () => null);
    expect(await search(NEWS)).toBeNull();
  });
});
