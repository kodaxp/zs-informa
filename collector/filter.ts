import { createHash } from 'node:crypto';
import type { Alcance, Categoria, Fuente, Nivel, Provincia, Ubicacion } from '../src/domain/types.ts';
import type { Exclusiones, FuenteConfig } from './config.ts';
import type { PlaceDetector } from './places.ts';
import type { RawItem } from './readers/types.ts';
import { findPhrase, fold } from './text.ts';

const WINDOW_MS = 48 * 3600_000;

/** A reader item with the source it came from. */
export interface SourcedItem extends RawItem {
  fuente: FuenteConfig;
  /** Commune the feed query is about (Google News per commune). */
  pista?: string;
  /** The feed query had regional context (see FeedConfig.contexto). */
  pistaConContexto?: boolean;
  /** Fixed commune of a municipal feed. */
  comuna?: string;
}

/** An item that survived step 3, with the rule-based part of step 4. Phase 3 (AI) summarizes and decides. */
export interface Candidato {
  id: string;
  fuente: Fuente;
  medio: string | null;
  titulo: string;
  texto: string;
  publicado_en: string;
  detectado_en: string;
  comunas: string[];
  provincia: Provincia | null;
  region: string;
  alcance: Alcance;
  ubicacion: Ubicacion | null;
  /** Null when no rule matched: the AI picks from the closed list. */
  categoria_sugerida: Categoria | null;
  /** Level stated by an official source, if any. */
  nivel_oficial: Nivel | null;
  /** Crime news goes only to the weekly security summary. */
  uso: 'publicar' | 'resumen_seguridad';
}

export type Motivo =
  | 'duplicado'
  | 'antiguo'
  | 'exclusion'
  | 'deporte'
  | 'fuera_de_region'
  | 'nacional_sin_efecto';

export type Resultado = { candidato: Candidato; motivo?: undefined } | { candidato?: undefined; motivo: Motivo };

// Category keywords, checked in this order after the source rule.
const CATEGORY_WORDS: [Categoria, string[]][] = [
  ['emergencias', ['incendio', 'incendios', 'evacuación', 'evacuar', 'evacúe', 'evacuen', 'alerta roja', 'alerta amarilla', 'desborde', 'inundación', 'inundaciones', 'aluvión', 'sismo', 'tsunami', 'volcán', 'erupción', 'rescate', 'explosión', 'derrame', 'emergencia']],
  ['clima', ['lluvia', 'lluvias', 'sistema frontal', 'temporal', 'viento', 'vientos', 'calor extremo', 'helada', 'heladas', 'nevadas', 'marejadas', 'alerta meteorológica', 'aviso meteorológico', 'radiación uv']],
  ['servicios', ['corte de luz', 'cortes de luz', 'corte de agua', 'cortes de agua', 'sin luz', 'sin agua', 'desconexión', 'desconexiones', 'suministro', 'Ruta 5', 'Cardenal Samoré', 'transbordador', 'barcaza', 'tránsito', 'desvío', 'cierre de ruta']],
  ['comunidad', ['marea roja', 'vacunación', 'operativo', 'feria', 'municipalidad', 'clases', 'colegios', 'alerta sanitaria', 'cesfam', 'hospital', 'consultorio']],
];

// Official Senapred wording (spec section 5, "Niveles"). Checked from most to least severe.
const SENAPRED_LEVELS: [Nivel, string[]][] = [
  ['critico', ['alerta roja', 'evacúe', 'evacuen', 'evacuar', 'evacuación']],
  ['alto', ['alerta amarilla']],
  ['medio', ['alerta temprana preventiva']],
];

const hasAny = (folded: string, words: string[]): boolean => words.some((w) => findPhrase(folded, w) >= 0);

export interface FilterDeps {
  detectPlaces: PlaceDetector;
  exclusiones: Exclusiones;
  now: Date;
  /** Keys of items already processed (this run and previous runs). Updated in place. */
  seen: Set<string>;
  /** Age window in hours (default 48). Widened only for a one-off backfill. */
  ventanaHoras?: number;
}

export function dedupeKeys(item: Pick<RawItem, 'url' | 'titulo'>): string[] {
  return [`u:${item.url}`, `t:${fold(item.titulo).trim()}`];
}

export function createFilter({ detectPlaces, exclusiones, now, seen, ventanaHoras }: FilterDeps) {
  const windowMs = ventanaHoras ? ventanaHoras * 3600_000 : WINDOW_MS;
  return function evaluate(item: SourcedItem): Resultado {
    const keys = dedupeKeys(item);
    if (keys.some((k) => seen.has(k))) return { motivo: 'duplicado' };
    for (const k of keys) seen.add(k);

    if (now.getTime() - new Date(item.publicado_en).getTime() > windowMs) return { motivo: 'antiguo' };

    const folded = fold(`${item.titulo} ${item.texto}`);
    if (hasAny(folded, exclusiones.excluir)) return { motivo: 'exclusion' };
    if (hasAny(folded, exclusiones.deporte)) return { motivo: 'deporte' };

    const places = detectPlaces(`${item.titulo} ${item.texto}`, { comuna: item.pista, contexto: item.pistaConContexto, fija: item.comuna });
    let alcance: Alcance = 'regional';
    if (!places.enRegion) {
      if (item.fuente.alcance !== 'nacional') return { motivo: 'fuera_de_region' };
      if (!hasAny(folded, item.fuente.palabras_clave ?? [])) return { motivo: 'nacional_sin_efecto' };
      alcance = 'nacional';
    }
    const { comunas, provincia, ubicacion } = places;

    const policial = hasAny(folded, exclusiones.policial);
    const publicable = hasAny(folded, exclusiones.policial_publicable);
    const byWords = CATEGORY_WORDS.find(([, words]) => hasAny(folded, words))?.[0];
    // Crime words win over other keywords; "asks something of people" words only when nothing else matched.
    const categoria: Categoria | null =
      item.fuente.categoria ?? (policial ? 'seguridad' : null) ?? byWords ?? (publicable ? 'seguridad' : null);

    const nivel =
      item.fuente.id === 'senapred' ? (SENAPRED_LEVELS.find(([, words]) => hasAny(folded, words))?.[0] ?? null) : null;

    return {
      candidato: {
        id: createHash('sha256').update(item.url).digest('hex').slice(0, 16),
        fuente: { id: item.fuente.id, nombre: item.fuente.nombre, tipo: item.fuente.tipo, url: item.url },
        medio: item.medio,
        titulo: item.titulo,
        texto: item.texto,
        publicado_en: item.publicado_en,
        detectado_en: now.toISOString(),
        comunas,
        provincia,
        region: 'los-lagos',
        alcance,
        ubicacion,
        categoria_sugerida: categoria,
        nivel_oficial: nivel,
        uso: policial && !publicable ? 'resumen_seguridad' : 'publicar',
      },
    };
  };
}
