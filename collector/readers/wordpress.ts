import { bodyText, htmlToText } from '../text.ts';
import type { RawItem } from './types.ts';

interface Post {
  date_gmt?: unknown;
  link?: unknown;
  title?: { rendered?: unknown };
  content?: { rendered?: unknown };
}

/** URL of the public WordPress REST API with the latest posts and only the fields the reader uses. */
export const wordpressPostsUrl = (site: string, perPage = 30): string =>
  `${site.replace(/\/$/, '')}/wp-json/wp/v2/posts?per_page=${perPage}&_fields=date_gmt,link,title,content`;

/** WordPress REST API post list (`/wp-json/wp/v2/posts`): the full body, not the RSS excerpt. */
export function parseWordpress(json: string): RawItem[] {
  let posts: unknown;
  try {
    posts = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(posts)) return [];
  const out: RawItem[] = [];
  for (const p of posts as Post[]) {
    const url = typeof p.link === 'string' ? p.link.trim() : '';
    // date_gmt has no zone designator: it is UTC.
    const date = typeof p.date_gmt === 'string' ? new Date(`${p.date_gmt}Z`) : null;
    if (!url || !date || Number.isNaN(date.getTime())) continue;
    out.push({
      titulo: htmlToText(String(p.title?.rendered ?? '')),
      texto: bodyText(String(p.content?.rendered ?? '')),
      url,
      publicado_en: date.toISOString(),
      medio: null,
    });
  }
  return out;
}
