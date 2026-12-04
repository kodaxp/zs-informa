import type { Activos, Categoria } from '../domain/types';
import activosJson from '../../data/activos.json';

/** Data read at build time. The site is rebuilt whenever data/activos.json changes. */
export const activos = activosJson as Activos;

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
