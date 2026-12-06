import { describe, expect, it } from 'vitest';
import { articleText, type BodySource, createBodyFinder, titleMatch } from './bodies.ts';

const html = (paras: string[], extra = '') =>
  `<html><head><script>var x = "<p>no es texto del artículo, aunque sea largo y parezca un párrafo</p>";</script></head><body>
<nav><p>Inicio | Actualidad | Deportes | Contacto | Suscríbete a nuestro boletín semanal</p></nav>${extra}
<article><h1>Título</h1>${paras.map((p) => `<p>${p}</p>`).join('\n')}<p>Compartir</p></article>
<footer><p>Todos los derechos reservados, Diario de Osorno, 2026. Prohibida su reproducción.</p></footer></body></html>`;

const P1 = 'La Municipalidad de Osorno informó que la calle Ramírez estará cerrada entre Matta y O’Higgins desde las 18:00 horas.';
const P2 = 'El cierre es por el encendido de luces navideñas en la Plaza de Armas, que comienza a las 20:00 horas.';

describe('articleText', () => {
  it('keeps the article paragraphs and leaves out scripts, menus, footers and short lines', () => {
    expect(articleText(html([P1, P2]))).toBe(`${P1} ${P2}`);
  });

  it('keeps the largest run of consecutive paragraphs, leaving out site paragraphs far from the body', () => {
    // An ad inside the body has almost no text; the related-news list before the footer has a lot.
    const ad = '<div class="banner"><img src="a.png"><script>ads()</script><a href="/x">Publicidad</a></div>'.repeat(5);
    const related = '<ul>' + '<li><a href="/n">Otra noticia de la semana en la provincia</a></li>'.repeat(8) + '</ul>';
    const page = `<body><div class="article-content"><p>${P1}</p>${ad}<p>${P2} Recibe nuestras noticias en: WhatsApp</p></div>${related}
<p>Recibe nuestras noticias en: WhatsApp | Instagram | Newsletter de la semana.</p><div class="pie"><p>© Red de medios electrónicos con presencia en la Región de Los Lagos</p><p>Grupo DiarioSur, una plataforma de Global Channel SPA.</p></div></body>`;
    expect(articleText(page)).toBe(`${P1} ${P2}`);
  });

  it('reads the paragraphs of the whole page when there is no <article>', () => {
    expect(articleText(`<body><div class="nota"><p>${P1}</p></div></body>`)).toBe(P1);
  });
});

describe('titleMatch', () => {
  it('scores how much of the title is in the article URL', () => {
    const url = 'https://www.diariodeosorno.cl/noticia/actualidad/2026/12/cierran-calle-ramirez-por-encendido-de-luces';
    expect(titleMatch('Cierran calle Ramírez por encendido de luces', url)).toBe(1);
    expect(titleMatch('Corte de agua en Rahue Alto', url)).toBeLessThan(0.3);
  });
});

const DOS: BodySource = { medios: ['Diario de Osorno'], sitemap: 'https://dos.cl/sitemap/{yyyy}/{mm}/posts.xml' };
const SAGO: BodySource = { medios: ['Radio Sago'], indice: { url: 'https://sago.cl/wp-sitemap.xml', incluye: 'posts-post' } };
const WP: BodySource = { medios: ['Periódico El Insular', 'El Insular'], wordpress: 'https://elinsular.cl' };

const ARTICLE = 'https://dos.cl/noticia/actualidad/2026/12/cierran-calle-ramirez-por-encendido-de-luces';
const urlset = (...urls: string[]) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;

function finder(pages: Record<string, string>, sources: BodySource[] = [DOS, SAGO, WP]) {
  const calls: string[] = [];
  const find = createBodyFinder(sources, async (url) => {
    calls.push(url);
    const page = pages[url];
    if (page === undefined) throw new Error('HTTP 404');
    return page;
  });
  return { find, calls };
}

const item = (titulo: string, medio: string | null, publicado_en = '2026-12-05T21:00:00.000Z') => ({ titulo, medio, publicado_en });

describe('createBodyFinder', () => {
  it('finds the article in the monthly sitemap of the item date and returns its text and URL', async () => {
    const { find } = finder({
      'https://dos.cl/sitemap/2026/12/posts.xml': urlset('https://dos.cl/noticia/otra-cosa', ARTICLE),
      [ARTICLE]: html([P1, P2]),
    });
    expect(await find(item('Cierran calle Ramírez por encendido de luces', 'Diario de Osorno'))).toEqual({ texto: `${P1} ${P2}`, url: ARTICLE });
  });

  it('follows the last child of a sitemap index that matches, and reads each sitemap once per run', async () => {
    const art = 'https://sago.cl/cierran-calle-ramirez-por-encendido-de-luces/';
    const { find, calls } = finder({
      'https://sago.cl/wp-sitemap.xml': `<sitemapindex><sitemap><loc>https://sago.cl/wp-sitemap-posts-post-1.xml</loc></sitemap><sitemap><loc>https://sago.cl/wp-sitemap-posts-post-2.xml</loc></sitemap><sitemap><loc>https://sago.cl/wp-sitemap-users-1.xml</loc></sitemap></sitemapindex>`,
      'https://sago.cl/wp-sitemap-posts-post-2.xml': urlset(art),
      [art]: html([P1]),
    });
    expect(await find(item('Cierran calle Ramírez por encendido de luces', 'Radio Sago'))).toEqual({ texto: P1, url: art });
    expect(await find(item('Otra nota que no está', 'Radio Sago'))).toBeNull();
    expect(calls.filter((u) => u.includes('sitemap'))).toEqual(['https://sago.cl/wp-sitemap.xml', 'https://sago.cl/wp-sitemap-posts-post-2.xml']);
  });

  it('searches a WordPress outlet through its REST API and keeps the post whose title matches', async () => {
    const search = 'https://elinsular.cl/wp-json/wp/v2/posts?per_page=5&_fields=date_gmt,link,title,content&search=' + encodeURIComponent('Incendio de una casa en Llau Llao');
    const { find } = finder({
      [search]: JSON.stringify([
        { date_gmt: '2026-12-05T20:00:00', link: 'https://elinsular.cl/otra/', title: { rendered: 'Feria costumbrista en Castro' }, content: { rendered: '<p>Otra.</p>' } },
        { date_gmt: '2026-12-05T20:00:00', link: 'https://elinsular.cl/incendio/', title: { rendered: 'Incendio de una casa en Llau Llao' }, content: { rendered: `<p>${P1}</p>` } },
      ]),
    });
    expect(await find(item('Incendio de una casa en Llau Llao', 'Periódico El Insular'))).toEqual({ texto: P1, url: 'https://elinsular.cl/incendio/' });
  });

  it('does not take an article from days apart or one whose URL is about much more than the title', async () => {
    const old = 'https://dos.cl/noticia/actualidad/2026/11/20/corte-de-agua-en-osorno';
    const longer = 'https://dos.cl/noticia/actualidad/2026/12/05/corte-de-agua-en-osorno-deja-sin-clases-a-cinco-colegios-de-rahue-y-ovejeria';
    const { find } = finder({ 'https://dos.cl/sitemap/2026/12/posts.xml': urlset(old, longer), [old]: html([P1]), [longer]: html([P2]) });
    expect(await find(item('Corte de agua en Osorno', 'Diario de Osorno'))).toBeNull();
  });

  it('does not take a WordPress post published days apart from the item', async () => {
    const search = 'https://elinsular.cl/wp-json/wp/v2/posts?per_page=5&_fields=date_gmt,link,title,content&search=' + encodeURIComponent('Corte de agua en Castro');
    const { find } = finder({
      [search]: JSON.stringify([{ date_gmt: '2026-11-28T10:00:00', link: 'https://elinsular.cl/viejo/', title: { rendered: 'Corte de agua en Castro' }, content: { rendered: `<p>${P1}</p>` } }]),
    });
    expect(await find(item('Corte de agua en Castro', 'El Insular'))).toBeNull();
  });

  it('skips a malformed URL in the sitemap instead of losing the whole lookup', async () => {
    const { find } = finder({
      'https://dos.cl/sitemap/2026/12/posts.xml': urlset('https://dos.cl/noticia/100%-cierran-calle', ARTICLE),
      [ARTICLE]: html([P1, P2]),
    });
    expect(await find(item('Cierran calle Ramírez por encendido de luces', 'Diario de Osorno'))).toEqual({ texto: `${P1} ${P2}`, url: ARTICLE });
  });

  it('does not keep a link that is not http or https', async () => {
    const search = 'https://elinsular.cl/wp-json/wp/v2/posts?per_page=5&_fields=date_gmt,link,title,content&search=' + encodeURIComponent('Incendio de una casa en Llau Llao');
    const { find } = finder({
      [search]: JSON.stringify([{ date_gmt: '2026-12-05T20:00:00', link: 'javascript:alert(1)', title: { rendered: 'Incendio de una casa en Llau Llao' }, content: { rendered: `<p>${P1}</p>` } }]),
    });
    expect(await find(item('Incendio de una casa en Llau Llao', 'El Insular'))).toBeNull();
  });

  it('returns null for outlets without a route, unmatched titles and failed downloads', async () => {
    const { find } = finder({ 'https://dos.cl/sitemap/2026/12/posts.xml': urlset(ARTICLE) });
    expect(await find(item('Cierran calle Ramírez por encendido de luces', 'SoyChile.cl'))).toBeNull();
    expect(await find(item('Cierran calle Ramírez por encendido de luces', null))).toBeNull();
    expect(await find(item('Corte de agua en Rahue Alto', 'Diario de Osorno'))).toBeNull();
    // The sitemap matches but the article download fails.
    expect(await find(item('Cierran calle Ramírez por encendido de luces', 'Diario de Osorno'))).toBeNull();
  });
});
