import { readFileSync } from 'node:fs';
import type { Categoria, Fuente, Provincia } from '../src/domain/types.ts';

export interface Localidad {
  nombre: string;
  /** Also a common word: only counts with regional context. */
  ambigua?: boolean;
}

export interface Comuna {
  id: string;
  nombre: string;
  provincia: Provincia;
  lat: number;
  lng: number;
  ambigua?: boolean;
  localidades: Localidad[];
}

export interface ComunasConfig {
  region: { id: string; nombre: string; menciones: string[] };
  provincias: { id: Provincia; nombre: string; menciones: string[] }[];
  comunas: Comuna[];
}

const CONFIG_DIR = new URL('../config/', import.meta.url);

export function readConfig<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, CONFIG_DIR), 'utf8')) as T;
}

export function loadComunas(): ComunasConfig {
  return readConfig<ComunasConfig>('comunas.json');
}

export interface Exclusiones {
  /** Topics never published (spec section 5, "Exclusiones fijas"). */
  excluir: string[];
  /** Sports are out of the MVP. */
  deporte: string[];
  /** Crime news: counted for the weekly security summary, not published alone. */
  policial: string[];
  /** Crime news that asks something of people (avoid an area, a missing person, an active scam): published. */
  policial_publicable: string[];
}

export interface FeedConfig {
  url: string;
  /** Commune the query is about; lets ambiguous names count (see places.ts). */
  comuna?: string;
}

export interface FuenteConfig {
  id: string;
  nombre: string;
  tipo: Fuente['tipo'];
  /** Home page of the source. */
  url: string;
  lector: 'rss' | 'telegram';
  /** Minimum minutes between reads. */
  cada_min: number;
  /** Category by source rule (spec section 3, step 4). */
  categoria?: Categoria;
  /** `nacional`: no commune needed, but must match a practical-effect keyword. */
  alcance?: 'nacional';
  palabras_clave?: string[];
  /** Fixed commune for a municipal feed. */
  comuna?: string;
  feeds: FeedConfig[];
}

export function loadFuentes(): FuenteConfig[] {
  return readConfig<{ fuentes: FuenteConfig[] }>('fuentes.json').fuentes;
}

export function loadExclusiones(): Exclusiones {
  return readConfig<Exclusiones>('exclusiones.json');
}
