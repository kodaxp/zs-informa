import { readFileSync } from 'node:fs';
import type { Categoria, Fuente, Provincia } from '../src/domain/types.ts';
import type { BodySource } from './bodies.ts';

export interface Localidad {
  nombre: string;
  /** Also a common word: only counts with regional context. */
  ambigua?: boolean;
  /** A street: its name repeats across Chile, so it only counts when the source is about its commune. */
  calle?: boolean;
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
  /** Full feed URL. */
  url?: string;
  /** Google News search query (spanish, Chile edition); used when there is no url. */
  consulta?: string;
  /** Commune the query is about; lets ambiguous localities count (see places.ts). */
  comuna?: string;
  /** The query itself requires regional context, so it also vouches for an ambiguous commune name. */
  contexto?: boolean;
  /** Outlet name shown as the source, for a source that groups several outlets' feeds. */
  medio?: string;
  /** Reader for this feed when it differs from the source's (a WordPress outlet in a source of RSS feeds). */
  lector?: Lector;
  /**
   * JSON body: the feed is read with POST. The strings "{anho}", "{mes}", "{dia}" and "{hora}"
   * become the Chile date and hour of the run, as numbers (see feedPost).
   */
  post?: Record<string, unknown>;
}

export type Lector = 'rss' | 'telegram' | 'wordpress' | 'sec' | 'suralis' | 'directemar';

export interface FuenteConfig {
  id: string;
  nombre: string;
  tipo: Fuente['tipo'];
  /** Home page of the source. */
  url: string;
  lector: Lector;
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

export function feedUrl(feed: FeedConfig): string {
  if (feed.url) return feed.url;
  const q = encodeURIComponent(feed.consulta ?? '');
  return `https://news.google.com/rss/search?q=${q}&hl=es-419&gl=CL&ceid=CL:es-419`;
}

const TIME_ZONE = 'America/Santiago';

export interface ChileClock {
  anho: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
}

/** Date and time of an instant on the Chile clock. */
export function chileClock(d: Date): ChileClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(d);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { anho: n('year'), mes: n('month'), dia: n('day'), hora: n('hour'), minuto: n('minute') };
}

/** Instant of a Chile wall-clock time, as ISO 8601 UTC; null for an invalid time. */
export function chileTimeToIso(anho: number, mes: number, dia: number, hora: number, minuto: number): string | null {
  const wall = Date.UTC(anho, mes - 1, dia, hora, minuto);
  if (Number.isNaN(wall)) return null;
  // Guess with the offset at the wall time read as UTC, then correct once across a DST change.
  let t = wall;
  for (let i = 0; i < 2; i++) {
    const c = chileClock(new Date(t));
    t += wall - Date.UTC(c.anho, c.mes - 1, c.dia, c.hora, c.minuto);
  }
  return new Date(t).toISOString();
}

/** JSON body of a POST feed with its date placeholders filled, or undefined for a GET feed. */
export function feedPost(feed: FeedConfig, now: Date): string | undefined {
  if (!feed.post) return undefined;
  const clock = chileClock(now) as unknown as Record<string, number>;
  return JSON.stringify(feed.post, (_k, v: unknown) => {
    const m = typeof v === 'string' ? /^\{(anho|mes|dia|hora)\}$/.exec(v) : null;
    return m ? clock[m[1]!] : v;
  });
}

export function loadFuentes(): FuenteConfig[] {
  return readConfig<{ fuentes: FuenteConfig[] }>('fuentes.json').fuentes;
}

export function loadExclusiones(): Exclusiones {
  return readConfig<Exclusiones>('exclusiones.json');
}

/** Clean routes to the article body of title-only items, per outlet (see bodies.ts). */
export function loadCuerpos(): BodySource[] {
  return readConfig<{ fuentes: BodySource[] }>('cuerpos.json').fuentes;
}
