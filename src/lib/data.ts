import type { Activos, Categoria, Evento, Noticia } from '../domain/types';
import activosJson from '../../data/activos.json';

/** Data read at build time. The site is rebuilt whenever data/activos.json changes. */
export const activos = activosJson as Activos;

// Archive written by the collector (phase 2): one file per event and one per day
// of news. Detail pages are built from the archive plus the active data, so a
// shared link keeps working after the item leaves the home page.
const eventFiles = import.meta.glob<Evento>('../../data/eventos/*.json', { eager: true, import: 'default' });
const newsFiles = import.meta.glob<Noticia[]>('../../data/noticias/*.json', { eager: true, import: 'default' });
// Merged events: old id → page that replaces it (written by the collector; may not exist yet).
const mergeFiles = import.meta.glob<Record<string, string>>('../../data/fusiones.json', { eager: true, import: 'default' });

/** Old event ids that were merged into another event (or turned into a news item), with their new path. */
export function fusiones(): Record<string, string> {
  return Object.values(mergeFiles)[0] ?? {};
}

function mergeById<T extends { id: string }>(archive: T[], active: T[]): T[] {
  const byId = new Map(archive.map((x) => [x.id, x]));
  for (const x of active) byId.set(x.id, x);
  return [...byId.values()];
}

export function allEventos(): Evento[] {
  return mergeById(Object.values(eventFiles), activos.eventos);
}

export function allNoticias(): Noticia[] {
  return mergeById(Object.values(newsFiles).flat(), activos.noticias);
}

/** Prefixes a site-relative path with the deploy base (GitHub Pages project path). */
export function url(path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}

export const CATEGORIAS: { id: Categoria; label: string }[] = [
  { id: 'emergencias', label: 'Emergencias' },
  { id: 'servicios', label: 'Servicios' },
  { id: 'clima', label: 'Clima' },
  { id: 'comunidad', label: 'Comunidad' },
  { id: 'seguridad', label: 'Seguridad' },
];

export const CATEGORIA_LABEL: Record<Categoria, string> = {
  emergencias: 'Emergencias',
  servicios: 'Servicios',
  clima: 'Clima',
  comunidad: 'Comunidad',
  seguridad: 'Seguridad',
  deporte: 'Deporte',
};

export const NIVEL_LABEL = {
  critico: 'Crítico',
  alto: 'Alto',
  medio: 'Medio',
  informativo: 'Informativo',
} as const;

const COMUNA_LABEL: Record<string, string> = {
  'puerto-montt': 'Puerto Montt',
  'puerto-varas': 'Puerto Varas',
  osorno: 'Osorno',
  castro: 'Castro',
  chonchi: 'Chonchi',
};

/** Place shown on cards: "Nacional", the first commune, or the region. */
export function placeLabel(item: { alcance: string; comunas: string[] }): string {
  if (item.alcance === 'nacional') return 'Nacional';
  const first = item.comunas[0];
  if (!first) return 'Los Lagos';
  return COMUNA_LABEL[first] ?? first.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
