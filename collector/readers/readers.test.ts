import { describe, expect, it } from 'vitest';
import { parseRss } from './rss.ts';
import { parseTelegram } from './telegram.ts';
import { parseWordpress } from './wordpress.ts';
import { BODY_MAX, bodyText, decodeEntities } from '../text.ts';

const GOOGLE_NEWS = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>"Osorno" - Google Noticias</title>
<item><title>Osorno: Cortes de agua no programados en sectores de Rahue Alto - Paislobo Prensa</title><link>https://news.google.com/rss/articles/ABC?oc=5</link><guid isPermaLink="false">ABC</guid><pubDate>Fri, 04 Dec 2026 10:16:00 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/ABC?oc=5" target="_blank"&gt;Osorno: Cortes de agua no programados en sectores de Rahue Alto&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Paislobo Prensa&lt;/font&gt;</description><source url="https://www.paislobo.cl">Paislobo Prensa</source></item>
<item><title>Sin fecha válida - Medio</title><link>https://news.google.com/rss/articles/DEF</link><pubDate>no es fecha</pubDate></item>
</channel></rss>`;

const WORDPRESS = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Municipalidad</title>
<item>
  <title>Corte de tránsito por obras en avenida Diego Portales</title>
  <link>https://www.puertomontt.cl/corte-transito/</link>
  <pubDate>Wed, 02 Dec 2026 15:52:01 +0000</pubDate>
  <description><![CDATA[<p>Desde el lunes habrá desvíos &amp; cortes parciales.</p>]]></description>
</item>
</channel></rss>`;

const TELEGRAM = `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="SenapredChile/1708">
<div class="tgme_widget_message_bubble"><div class="tgme_widget_message_text js-message_text" dir="auto"><a href="https://x.com/hashtag/SENAPREDInforma">#SENAPREDInforma</a> ¡ATENCIÓN&#33; Por desborde de Río Choapa, EVACÚE sector ByPass, comuna de SALAMANCA, Región de Coquimbo. <br/><br/><a href="https://senapred.cl">senapred.cl</a></div>
<div class="tgme_widget_message_footer"><a class="tgme_widget_message_date" href="https://t.me/SenapredChile/1708"><time datetime="2026-12-02T13:05:04+00:00" class="time">13:05</time></a></div></div></div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="SenapredChile/1709">
<div class="tgme_widget_message_bubble"><div class="tgme_widget_message_photo_wrap"></div>
<div class="tgme_widget_message_footer"><time datetime="2026-12-02T16:31:22+00:00" class="time">16:31</time></div></div></div></div>`;

describe('parseRss', () => {
  it('reads Google News items and strips the outlet from the title', () => {
    const [item, ...rest] = parseRss(GOOGLE_NEWS);
    expect(rest).toHaveLength(0);
    expect(item).toEqual({
      titulo: 'Osorno: Cortes de agua no programados en sectores de Rahue Alto',
      texto: '',
      url: 'https://news.google.com/rss/articles/ABC?oc=5',
      publicado_en: '2026-12-04T10:16:00.000Z',
      medio: 'Paislobo Prensa',
    });
  });

  it('reads WordPress feeds with HTML descriptions', () => {
    expect(parseRss(WORDPRESS)).toEqual([
      {
        titulo: 'Corte de tránsito por obras en avenida Diego Portales',
        texto: 'Desde el lunes habrá desvíos & cortes parciales.',
        url: 'https://www.puertomontt.cl/corte-transito/',
        publicado_en: '2026-12-02T15:52:01.000Z',
        medio: null,
      },
    ]);
  });

  it('returns nothing for a document that is not RSS', () => {
    expect(parseRss('<html><body>Error</body></html>')).toEqual([]);
  });
});

describe('parseTelegram', () => {
  it('reads text posts with their link and time, skipping posts without text', () => {
    expect(parseTelegram(TELEGRAM)).toEqual([
      {
        titulo: '¡ATENCIÓN! Por desborde de Río Choapa, EVACÚE sector ByPass, comuna de SALAMANCA, Región de Coquimbo.',
        texto: '#SENAPREDInforma ¡ATENCIÓN! Por desborde de Río Choapa, EVACÚE sector ByPass, comuna de SALAMANCA, Región de Coquimbo. senapred.cl',
        url: 'https://t.me/SenapredChile/1708',
        publicado_en: '2026-12-02T13:05:04.000Z',
        medio: null,
      },
    ]);
  });
});

describe('parseWordpress', () => {
  const post = (over: Record<string, unknown> = {}) => ({
    date_gmt: '2026-12-06T16:00:00',
    link: 'https://elinsular.cl/2026/12/06/punta-gruesa/',
    title: { rendered: 'Aprueban $107 millones para Punta Gruesa &#8211; Chilo&eacute;' },
    content: { rendered: '<p class="wp-block-paragraph">La iniciativa contempla <strong>$536 millones</strong>.</p>\n<p>Obras desde marzo.</p>' },
    ...over,
  });

  it('reads the REST API posts with their full body', () => {
    expect(parseWordpress(JSON.stringify([post()]))).toEqual([
      {
        titulo: 'Aprueban $107 millones para Punta Gruesa – Chiloé',
        texto: 'La iniciativa contempla $536 millones. Obras desde marzo.',
        url: 'https://elinsular.cl/2026/12/06/punta-gruesa/',
        publicado_en: '2026-12-06T16:00:00.000Z',
        medio: null,
      },
    ]);
  });

  it('skips posts without link or date and returns nothing for a response that is not a post list', () => {
    expect(parseWordpress(JSON.stringify([post({ link: '' }), post({ date_gmt: 'x' })]))).toEqual([]);
    expect(parseWordpress('{"code":"rest_forbidden"}')).toEqual([]);
    expect(parseWordpress('<html>Error</html>')).toEqual([]);
  });
});

describe('bodyText', () => {
  it('removes the WordPress "La entrada … se publicó primero en …" line', () => {
    expect(bodyText('<p>Corte de agua en Rahue.</p><p>La entrada Corte de agua se publicó primero en Periódico El Insular .</p>')).toBe(
      'Corte de agua en Rahue.',
    );
  });

  it('caps a body with no spaces at the limit', () => {
    expect(bodyText('x'.repeat(BODY_MAX + 50))).toBe(`${'x'.repeat(BODY_MAX)}…`);
  });

  it('caps a long body at a word boundary, ending with an ellipsis', () => {
    const long = `<p>${'palabra '.repeat(1000)}</p>`;
    const text = bodyText(long);
    expect(text.length).toBeLessThanOrEqual(BODY_MAX + 1);
    expect(text.endsWith('palabra…')).toBe(true);
  });
});

describe('decodeEntities', () => {
  it('decodes named accented letters and Spanish punctuation', () => {
    expect(decodeEntities('re&uacute;ne a&ntilde;o &Aacute;rea &iexcl;Ya! &laquo;cita&raquo; ping&uuml;ino &foo;')).toBe('reúne año Área ¡Ya! «cita» pingüino &foo;');
  });
});
