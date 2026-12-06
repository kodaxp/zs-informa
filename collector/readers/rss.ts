import { XMLParser } from 'fast-xml-parser';
import { bodyText, htmlToText } from '../text.ts';
import { toIso, type RawItem } from './types.ts';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  isArray: (name) => name === 'item',
});

const str = (v: unknown): string => {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object' && '#text' in (v as object)) return String((v as { '#text': unknown })['#text']);
  return String(v);
};

/** RSS 2.0 (Google News, WordPress /feed/). Items without a valid date or link are skipped. */
export function parseRss(xml: string): RawItem[] {
  let doc: { rss?: { channel?: { item?: Record<string, unknown>[] } } };
  try {
    doc = parser.parse(xml);
  } catch {
    return [];
  }
  const items = doc.rss?.channel?.item ?? [];
  const out: RawItem[] = [];
  for (const it of items) {
    const url = str(it.link).trim();
    const publicado = toIso(str(it.pubDate));
    if (!url || !publicado) continue;
    const medio = it.source !== undefined ? str(it.source).trim() || null : null;
    let titulo = htmlToText(str(it.title));
    if (medio && titulo.endsWith(` - ${medio}`)) titulo = titulo.slice(0, -(medio.length + 3));
    out.push({
      titulo,
      // Google News descriptions only repeat the title and outlet.
      texto: medio ? '' : bodyText(str(it.description)),
      url,
      publicado_en: publicado,
      medio,
    });
  }
  return out;
}
