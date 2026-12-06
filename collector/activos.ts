import { isNewsVisible, isOnHome } from '../src/domain/feed.ts';
import type { Activos, Evento, Noticia } from '../src/domain/types.ts';

export interface ActivosInput {
  noticias: Noticia[];
  eventos: Evento[];
  now: Date;
}

/** What the home page reads (spec section 4): open events, finished events with a later note, and the news still visible. */
export function buildActivos({ noticias, eventos, now }: ActivosInput): Activos {
  const byId = new Map<string, Noticia>();
  for (const n of noticias) byId.set(n.id, n);
  return {
    generado_en: now.toISOString(),
    region: 'los-lagos',
    eventos: eventos.filter((e) => isOnHome(e, now)),
    noticias: [...byId.values()]
      .filter((n) => isNewsVisible(n, now.getTime()))
      .sort((a, b) => b.publicado_en.localeCompare(a.publicado_en)),
  };
}
