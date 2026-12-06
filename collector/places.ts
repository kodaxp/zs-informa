import type { Provincia, Ubicacion } from '../src/domain/types.ts';
import type { ComunasConfig } from './config.ts';
import { findPhrase, fold } from './text.ts';

export interface Places {
  /** Communes mentioned, in order of appearance. */
  comunas: string[];
  /** Province when every match belongs to one province, else null. */
  provincia: Provincia | null;
  /** True when the text is about the Los Lagos region at all. */
  enRegion: boolean;
  /** Center of the first commune, as an approximate location. */
  ubicacion: Ubicacion | null;
}

export interface PlaceHint {
  /** The commune a source query was about (for example a Google News search per commune). */
  comuna?: string;
  /** The search already required regional context, so even an ambiguous commune name counts. */
  contexto?: boolean;
  /** Fixed commune of the source (a municipal feed): used when the text names no place. */
  fija?: string;
}

interface Term {
  phrase: string;
  comuna: string;
  ambigua: boolean;
  /** A locality (not the commune name itself): the query hint can vouch for it. */
  localidad: boolean;
  /** A street: only the hint of its own commune vouches for it, regional context does not. */
  calle: boolean;
}

/** A street name alone is often a surname or a common word ("Mackenna", "Crucero"): the text must name the street type. */
const STREET_TYPES = ['calle', 'avenida', 'av', 'pasaje'];
const NAMED_TYPE = /^(avenida|av|calle|pasaje|plaza|puente|paseo|camino|costanera)\b/i;
const streetPhrases = (name: string): string[] => (NAMED_TYPE.test(name) ? [name] : STREET_TYPES.map((t) => `${t} ${name}`));

export function createPlaceDetector(config: ComunasConfig) {
  const terms: Term[] = config.comunas.flatMap((c) => [
    { phrase: c.nombre, comuna: c.id, ambigua: c.ambigua === true, localidad: false, calle: false },
    ...c.localidades.flatMap((l) =>
      (l.calle ? streetPhrases(l.nombre) : [l.nombre]).map((phrase) => ({
        phrase,
        comuna: c.id,
        ambigua: l.ambigua === true || l.calle === true || c.ambigua === true,
        localidad: true,
        calle: l.calle === true,
      })),
    ),
  ]);
  const byId = new Map(config.comunas.map((c) => [c.id, c]));

  return function detectPlaces(text: string, hint: PlaceHint = {}): Places {
    const folded = fold(text);
    const regionMention = config.region.menciones.some((m) => findPhrase(folded, m) >= 0);
    const provinces = config.provincias.filter((p) => p.menciones.some((m) => findPhrase(folded, m) >= 0));

    const hits: { comuna: string; pos: number; ambigua: boolean; localidad: boolean; calle: boolean }[] = [];
    for (const t of terms) {
      const pos = findPhrase(folded, t.phrase);
      if (pos >= 0) hits.push({ comuna: t.comuna, pos, ambigua: t.ambigua, localidad: t.localidad, calle: t.calle });
    }

    // Ambiguous names (surnames, common words) need some other sign that the text is about the region.
    // A query hint vouches only for localities: a search for "Castro" also returns the surname.
    const context =
      regionMention || provinces.length > 0 || findPhrase(folded, 'Los Lagos') >= 0 || hits.some((h) => !h.ambigua);
    const accepted = hits
      .filter((h) =>
        h.calle
          ? h.comuna === hint.comuna
          : !h.ambigua || context || (h.comuna === hint.comuna && (h.localidad || hint.contexto === true)),
      )
      .sort((a, b) => a.pos - b.pos);

    const comunas = [...new Set(accepted.map((h) => h.comuna))];
    if (comunas.length === 0 && provinces.length === 0 && !regionMention && hint.fija && byId.has(hint.fija)) {
      comunas.push(hint.fija);
    }
    const provinceIds = new Set<Provincia>([
      ...comunas.map((id) => byId.get(id)!.provincia),
      ...(comunas.length === 0 ? provinces.map((p) => p.id) : []),
    ]);
    const first = comunas[0] ? byId.get(comunas[0]) : undefined;

    return {
      comunas,
      provincia: provinceIds.size === 1 ? [...provinceIds][0]! : null,
      enRegion: comunas.length > 0 || provinces.length > 0 || regionMention,
      ubicacion: first ? { lat: first.lat, lng: first.lng } : null,
    };
  };
}

export type PlaceDetector = ReturnType<typeof createPlaceDetector>;
