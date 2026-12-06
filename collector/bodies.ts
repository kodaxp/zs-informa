// Article bodies for title-only items (Google News sends only the title and a link to its own redirect
// page). Only clean routes are used: an outlet's public WordPress REST API, or its public sitemap to
// find the article URL from the title, then the article HTML.
import type { FetchText } from './readers/fetch.ts';
import { parseWordpress, wordpressPostsUrl } from './readers/wordpress.ts';
import { bodyText, fold, htmlToText } from './text.ts';

export interface BodySource {
  /** Outlet names as the feeds show them (Google News: "Periódico El Insular"). */
  medios: string[];
  /** WordPress site whose REST API can search posts by title. */
  wordpress?: string;
  /** Sitemap with the outlet's recent articles; `{yyyy}` and `{mm}` are taken from the item date (UTC). */
  sitemap?: string;
  /** Sitemap index: the last child whose URL contains `incluye` holds the newest articles. */
  indice?: { url: string; incluye: string };
}

export interface Body {
  texto: string;
  /** The article itself, to link instead of the aggregator's redirect. */
  url: string;
}

export type BodyFinder = (item: { titulo: string; medio: string | null; publicado_en: string }) => Promise<Body | null>;

/** Share of the title's words that must appear in the article URL or title. */
export const MIN_MATCH = 0.8;
/** And the other way round: a short, recurring headline ("Corte de agua en Osorno") must not take a longer, different story. */
const MIN_REVERSE_MATCH = 0.5;
/** An article published further apart than this is another story with the same headline. */
const MAX_DAYS_APART = 3;

const DAY_MS = 24 * 3600_000;
const closeInTime = (item: string, article: Date | null): boolean =>
  article === null || Math.abs(new Date(item).getTime() - article.getTime()) <= MAX_DAYS_APART * DAY_MS;

/** Date in an article URL (/2026/12/05/), or null when the URL has no full date. */
function urlDate(url: string): Date | null {
  const m = /\/(20\d{2})\/(\d{2})\/(\d{2})\//.exec(url);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`) : null;
}

/** Last path segment of an article URL, the slug that repeats its title. */
function slug(url: string): string {
  const last = (URL.parse(url)?.pathname ?? '').replace(/\/$/, '').split('/').pop() ?? '';
  try {
    return decodeURIComponent(last).replace(/\.\w+$/, '');
  } catch {
    // A malformed escape ("100%-...") only loses this URL, not the lookup.
    return '';
  }
}

/** Only web links are kept as the article link shown on the site. */
const isWebLink = (url: string): boolean => /^https?:$/.test(URL.parse(url)?.protocol ?? '');

/** Title and candidate text (a URL slug or another title) are about the same story, in both directions. */
const sameStory = (titulo: string, other: string): number =>
  titleMatch(other, titulo) >= MIN_REVERSE_MATCH ? titleMatch(titulo, other) : 0;
/** Shorter paragraphs are captions, share buttons or bylines. */
const MIN_PARAGRAPH = 40;
/** Outlet promotion inside or right after the body: newsletter, social channels, copyright. */
const PROMO = /suscr[ií]bete|recibe nuestras noticias|s[ií]guenos en|canal de whatsapp|newsletter|©|todos los derechos reservados/i;

const SHORT_WORDS = new Set(['del', 'las', 'los', 'por', 'para', 'con', 'una', 'que', 'sus', 'tras', 'ante']);
export const words = (s: string): string[] => fold(s).trim().split(' ').filter((w) => w.length >= 3 && !SHORT_WORDS.has(w));

/** Share (0 to 1) of the title's words found in the other text (a URL slug or another title). */
export function titleMatch(titulo: string, other: string): number {
  const own = words(titulo);
  if (own.length === 0) return 0;
  const there = new Set(words(other));
  return own.filter((w) => there.has(w)).length / own.length;
}

const NOT_CONTENT = /<(script|style|noscript|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi;

/**
 * Visible text between two paragraphs of the same block. Images, ads and embeds inside the body have
 * little text; the related-news lists and menus before the site footer have a lot.
 */
const MAX_GAP = 150;

/**
 * The body of an article page as capped plain text: the largest run of consecutive paragraphs (of its
 * <article> when there is one). Site paragraphs (copyright, newsletter) sit far from the body.
 */
export function articleText(html: string): string {
  const page = html.replace(NOT_CONTENT, ' ');
  const scope = /<article\b[\s\S]*?<\/article>/i.exec(page)?.[0] ?? page;
  const runs: string[][] = [];
  let lastEnd = -1;
  for (const m of scope.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    // Cut at the promotion: some pages leave the last body paragraph open before it.
    const raw = bodyText(m[1]!);
    const promo = raw.search(PROMO);
    const text = promo >= 0 ? raw.slice(0, promo).trim() : raw;
    if (text.length < MIN_PARAGRAPH) continue;
    const gap = lastEnd < 0 ? Infinity : htmlToText(scope.slice(lastEnd, m.index)).length;
    if (gap > MAX_GAP) runs.push([]);
    runs.at(-1)!.push(text);
    lastEnd = m.index + m[0].length;
  }
  const size = (run: string[]) => run.reduce((n, p) => n + p.length, 0);
  const body = runs.reduce<string[]>((best, run) => (size(run) > size(best) ? run : best), []);
  return bodyText(body.join(' '));
}

const locs = (xml: string): string[] => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/g)].map((m) => m[1]!);

const fill = (template: string, date: string): string =>
  template.replace('{yyyy}', date.slice(0, 4)).replace('{mm}', date.slice(5, 7));

/** Looks up article bodies; sitemaps are downloaded once per finder (one collector run). */
export function createBodyFinder(sources: BodySource[], fetchText: FetchText): BodyFinder {
  const byMedio = new Map(sources.flatMap((s) => s.medios.map((m) => [m.toLowerCase(), s] as const)));
  const cache = new Map<string, Promise<string[]>>();
  const urlsOf = (url: string): Promise<string[]> => {
    let hit = cache.get(url);
    if (!hit) {
      hit = fetchText(url).then(locs, () => []);
      cache.set(url, hit);
    }
    return hit;
  };

  async function sitemapUrls(s: BodySource, date: string): Promise<string[]> {
    if (s.sitemap) return urlsOf(fill(s.sitemap, date));
    if (!s.indice) return [];
    const { url, incluye } = s.indice;
    const newest = (await urlsOf(url)).filter((u) => u.includes(incluye)).at(-1);
    return newest ? urlsOf(newest) : [];
  }

  async function viaWordpress(site: string, titulo: string, date: string): Promise<Body | null> {
    const json = await fetchText(`${wordpressPostsUrl(site, 5)}&search=${encodeURIComponent(titulo)}`);
    const best = parseWordpress(json)
      .filter((p) => p.texto && isWebLink(p.url) && closeInTime(date, new Date(p.publicado_en)))
      .map((p) => ({ p, score: sameStory(titulo, p.titulo) }))
      .filter((x) => x.score >= MIN_MATCH)
      .sort((a, b) => b.score - a.score)[0];
    return best ? { texto: best.p.texto, url: best.p.url } : null;
  }

  async function viaSitemap(s: BodySource, titulo: string, date: string): Promise<Body | null> {
    const best = (await sitemapUrls(s, date))
      .filter((url) => isWebLink(url) && closeInTime(date, urlDate(url)))
      .map((url) => ({ url, score: sameStory(titulo, slug(url)) }))
      .filter((x) => x.score >= MIN_MATCH)
      .sort((a, b) => b.score - a.score)[0];
    if (!best) return null;
    const texto = articleText(await fetchText(best.url));
    return texto ? { texto, url: best.url } : null;
  }

  return async ({ titulo, medio, publicado_en }) => {
    const s = medio ? byMedio.get(medio.toLowerCase()) : undefined;
    if (!s || !htmlToText(titulo)) return null;
    try {
      return s.wordpress ? await viaWordpress(s.wordpress, titulo, publicado_en) : await viaSitemap(s, titulo, publicado_en);
    } catch {
      // A failed lookup leaves the item as it was: title only.
      return null;
    }
  };
}
