// Detail for urgent title-only news: when the AI rates a title-only item Alto or Crítico, the same story is
// searched in Google News and read from another outlet that has a clean body route (config/cuerpos.json).
// No AI here: the found article is a real source, linked on the news, that the second reading can quote.
import { type Body, type BodyFinder, type BodySource, titleMatch, words } from './bodies.ts';
import { parseRss } from './readers/rss.ts';
import type { FetchText } from './readers/fetch.ts';

export interface Detail extends Body {
  medio: string;
  /** The other outlet's headline, listed on the news page. */
  titulo: string;
}

export type DetailSearch = (item: { titulo: string; medio: string | null; publicado_en: string }) => Promise<Detail | null>;

/** Outlets word one story differently: a headline sharing this many words with ours is worth reading... */
const MIN_SHARED_WORDS = 2;
/** ...and the article is the same story when its text holds this share of our title's words. */
const MIN_BODY_MATCH = 0.6;
/**
 * Another stage of the story ("el agua volvió" the next day) is not the detail of this news: the article
 * must be this close in time. An Alto or Crítico news is at most 12 hours old anyway (second reading).
 */
const MAX_HOURS_APART = 12;
/** Articles read per news, best headline first: each one is a request to the outlet. */
const MAX_READS = 3;
const HOUR_MS = 3600_000;

export function searchUrl(query: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:1d`)}&hl=es-419&gl=CL&ceid=CL:es-419`;
}

/**
 * The full title first; when it finds nothing, the title without its first word, usually a verb each
 * outlet words its own way ("Controlan incendio en Parque Vivero Alerce").
 */
export function searchQueries(titulo: string): string[] {
  const rest = titulo.trim().split(/\s+/).slice(1).join(' ');
  return words(rest).length >= MIN_SHARED_WORDS ? [titulo, rest] : [titulo];
}

export function createDetailSearch(sources: BodySource[], fetchText: FetchText, findBody: BodyFinder): DetailSearch {
  const clean = new Set(sources.flatMap((s) => s.medios.map((m) => m.toLowerCase())));
  const own = (titulo: string) => words(titulo).length;

  return async ({ titulo, medio, publicado_en }) => {
    const time = new Date(publicado_en).getTime();
    const tried = new Set<string>();
    try {
      for (const query of searchQueries(titulo)) {
        const results = parseRss(await fetchText(searchUrl(query)))
          .filter((r) => r.medio && clean.has(r.medio.toLowerCase()) && r.medio.toLowerCase() !== medio?.toLowerCase())
          .map((r) => ({ r, n: Math.round(titleMatch(titulo, r.titulo) * own(titulo)), apart: Math.abs(new Date(r.publicado_en).getTime() - time) }))
          .filter((x) => x.apart <= MAX_HOURS_APART * HOUR_MS && x.n >= MIN_SHARED_WORDS)
          .sort((a, b) => b.n - a.n || a.apart - b.apart);
        for (const { r } of results) {
          const key = `${r.medio}|${r.titulo}`;
          if (tried.has(key) || tried.size >= MAX_READS) continue;
          tried.add(key);
          const body = await findBody({ titulo: r.titulo, medio: r.medio, publicado_en: r.publicado_en });
          if (body && titleMatch(titulo, body.texto) >= MIN_BODY_MATCH) return { ...body, medio: r.medio!, titulo: r.titulo };
        }
        if (tried.size >= MAX_READS) break;
      }
    } catch {
      // A failed search leaves the news as it was: title only.
    }
    return null;
  };
}
