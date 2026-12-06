// Step 6 (and the AI part of steps 3 and 4): send candidates to the AI in batches, keep what it
// publishes as Noticia, and remember every outcome so nothing is sent twice (spec section 6).
import type { Categoria, Evento, Nivel, Noticia, OtraFuente, Provincia } from '../src/domain/types.ts';
import { type AiClient, RetryLaterError } from './ai/client.ts';
import type { Coberturas } from './ai/coverage.ts';
import { type AiResult, buildPrompt, parseAiResponse, RESPONSE_SCHEMA, SYSTEM_INSTRUCTION } from './ai/prompt.ts';
import { garbledWords } from './ai/writing.ts';
import { loadComunas } from './config.ts';
import type { DetailSearch } from './detail.ts';
import { absorb, applyToEvents, isFollowable, setUpdateLevel } from './events.ts';
import type { Candidato } from './filter.ts';
import { findPhrase, fold } from './text.ts';
import { type Validation, validateLevel } from './validate.ts';

const WINDOW_MS = 48 * 3600_000;
const MAX_ATTEMPTS = 3;
const DEFAULT_LIMIT = 40;
const DEFAULT_BATCH = 8;

const COMUNAS = loadComunas().comunas;
const PROVINCIA_DE = new Map(COMUNAS.map((c) => [c.id, c.provincia]));
const NOMBRE_DE = new Map(COMUNAS.map((c) => [c.id, c.nombre]));
/** Informativo items need at least this urgency or reach, so the home page stays short. */
const MIN_INFORMATIVO_SCORE = 3;

export interface CacheEntry {
  estado: 'publicada' | 'descartada' | 'sin_respuesta';
  intentos: number;
  en: string;
  motivo?: string;
  /** The AI's written reason for a discard, to review discards later. */
  porque?: string;
}

export interface SummarizeInput {
  candidatos: Candidato[];
  /** By candidate id. Persisted in data/estado/ia.json. */
  cache: Record<string, CacheEntry>;
  /** News already published in the last 48 hours (to spot repeated stories). */
  publicadas: Noticia[];
  ai: AiClient;
  now: Date;
  /** Max candidates sent per run. */
  limite?: number;
  /** Candidates per AI request. */
  lote?: number;
  /** Age window in hours (default 48). Widened only for a one-off backfill. */
  ventanaHoras?: number;
  /** Known events; open ones get the updates and are listed to the AI. */
  eventos?: Evento[];
  /** Finds the text of an Alto or Crítico title-only news in another outlet (collector/detail.ts). */
  buscarDetalle?: DetailSearch;
}

export interface SummarizeReport {
  enviados: number;
  publicadas: number;
  descartes: Record<string, number>;
  sin_respuesta: number;
  detenido_por_limite: boolean;
  /** Alto or Crítico title-only news that got their text from another outlet. */
  con_detalle: number;
  errores: string[];
}

function provinciaDe(comunas: string[], fallback: Provincia | null): Provincia | null {
  if (comunas.length === 0) return fallback;
  const set = new Set(comunas.map((c) => PROVINCIA_DE.get(c)));
  return set.size === 1 ? ([...set][0] ?? null) : null;
}

/** Google News gives only titles: then there is nothing to summarize. */
const isTitleOnly = (c: Candidato): boolean => c.texto.trim() === '';

const URGENT: ReadonlySet<Nivel> = new Set(['alto', 'critico']);

/** A published answer with a word the model broke ("Cocham3" for "Cochamó") is no valid answer: it is retried. */
const garbled = (c: Candidato, r: AiResult): boolean =>
  !r.descartar && garbledWords(`${r.titulo} ${r.resumen}`, `${c.titulo} ${c.texto}`).length > 0;

const comunasDe = (c: Candidato, r: AiResult): string[] =>
  c.alcance === 'nacional' ? [] : r.comunas.length ? r.comunas : c.comunas;

/** Place of a news in words, for the second reading. */
const lugarDe = (alcance: Candidato['alcance'], comunas: string[]): string =>
  alcance === 'nacional'
    ? 'Todo Chile, incluida la Región de Los Lagos'
    : comunas.map((id) => NOMBRE_DE.get(id) ?? id).join(', ') || 'Región de Los Lagos';

/**
 * Proposed level: the official one is read from the data (control 1). A news saying the incident ended
 * (a route reopened, the water restored) is never above Medio: the list of high cases names the incident
 * ("Samoré cortado"), and the verifier confirmed a reopening as Alto.
 */
function proposedLevel(c: Candidato, r: AiResult): Nivel {
  if (c.nivel_oficial) return c.nivel_oficial;
  return r.estado_evento === 'finalizado' && (r.nivel === 'alto' || r.nivel === 'critico') ? 'medio' : r.nivel;
}

/** Levels: Alto and Crítico go through the double validation. */
function validate(c: Candidato, r: AiResult, ai: AiClient, now: Date): Promise<Validation> {
  const comunas = comunasDe(c, r);
  const nivel = proposedLevel(c, r);
  return validateLevel({
    nivel,
    oficial: c.fuente.tipo === 'oficial',
    titulo: c.titulo,
    texto: c.texto,
    resumen: r.resumen,
    lugar: lugarDe(c.alcance, comunas),
    publicado_en: c.publicado_en,
    vigente_hasta: r.vigente_hasta,
    alcance: c.alcance,
    now,
    ai,
  });
}

/**
 * Category: the official source's rule first, then the AI. The urgent categories are kept for what
 * affects people now or in the next days: other Informativo news is community information.
 * Security keeps its category because it is only published when it asks something of people.
 */
function categoriaDe(c: Candidato, r: AiResult, v: Validation): Categoria {
  if (c.fuente.tipo === 'oficial' && c.categoria_sugerida) return c.categoria_sugerida;
  if (v.nivel === 'informativo' && r.categoria !== 'seguridad') return 'comunidad';
  return r.categoria;
}

/** Shown as «Instrucción oficial»: kept only when the source says it word for word (case and accents aside). */
const quoted = (c: Candidato, cita: string | null): string | null =>
  cita && findPhrase(fold(`${c.titulo} ${c.texto}`), cita) >= 0 ? cita.charAt(0).toUpperCase() + cita.slice(1) : null;

function toNoticia(c: Candidato, r: AiResult, v: Validation): Noticia {
  const comunas = comunasDe(c, r);
  return {
    id: c.id,
    titulo: r.titulo,
    // No text, no summary: repeating the title in other words adds nothing.
    resumen: isTitleOnly(c) ? '' : r.resumen,
    categoria: categoriaDe(c, r, v),
    nivel: v.nivel,
    comunas,
    provincia: c.alcance === 'nacional' ? null : provinciaDe(comunas, c.provincia),
    region: c.region,
    alcance: c.alcance,
    fuente: { ...c.fuente, nombre: c.medio ?? c.fuente.nombre },
    cita_oficial: quoted(c, r.cita_oficial),
    // A commune center is not the place of the news; maps are for events with a real location.
    ubicacion: null,
    publicado_en: c.publicado_en,
    detectado_en: c.detectado_en,
    vigente_desde: r.vigente_desde,
    vigente_hasta: r.vigente_hasta,
    evento_id: null,
    validacion: v.validacion,
    ...(v.validacion === 'sin_verificar' ? { nivel_propuesto: proposedLevel(c, r) } : {}),
    puntajes: r.puntajes,
  };
}

function discardReason(c: Candidato, r: AiResult): string | null {
  if (r.descartar) return r.motivo ?? 'irrelevante';
  if (c.alcance === 'nacional' && r.efecto_regional !== true) return 'sin_efecto_regional';
  const informativo = (c.nivel_oficial ?? r.nivel) === 'informativo';
  if (informativo && Math.max(r.puntajes.urgencia, r.puntajes.alcance) < MIN_INFORMATIVO_SCORE) return 'poco_relevante';
  return null;
}

const CACHE_TTL_MS = 7 * 24 * 3600_000;

/** Drops outcomes older than 7 days: by then the candidate is long out of the 48-hour window. */
export function pruneCache(cache: Record<string, CacheEntry>, now: Date): Record<string, CacheEntry> {
  return Object.fromEntries(
    Object.entries(cache).filter(([, e]) => now.getTime() - new Date(e.en).getTime() <= CACHE_TTL_MS),
  );
}

/**
 * Order in which candidates reach the AI, so the run limit and the AI quota never leave an emergency
 * behind: official emergency sources (Senapred), any emergency, other official sources (municipal
 * notices), weather and services, then the rest.
 */
function priority(c: Candidato): number {
  const oficial = c.fuente.tipo === 'oficial';
  const emergencia = c.categoria_sugerida === 'emergencias';
  if (oficial && emergencia) return 4;
  if (emergencia) return 3;
  if (oficial) return 2;
  if (c.categoria_sugerida === 'clima' || c.categoria_sugerida === 'servicios') return 1;
  return 0;
}

export async function runSummarize(input: SummarizeInput) {
  const { now } = input;
  const nowIso = now.toISOString();
  const windowMs = input.ventanaHoras ? input.ventanaHoras * 3600_000 : WINDOW_MS;
  const cache: Record<string, CacheEntry> = { ...input.cache };
  // Guard for a lost cache: what is already published is never sent again.
  const publishedIds = new Set(input.publicadas.map((n) => n.id));
  const pending = input.candidatos
    .filter((c) => c.uso === 'publicar' && !publishedIds.has(c.id))
    .filter((c) => now.getTime() - new Date(c.publicado_en).getTime() <= windowMs)
    .filter((c) => {
      const e = cache[c.id];
      return !e || (e.estado === 'sin_respuesta' && e.intentos < MAX_ATTEMPTS);
    })
    .sort((a, b) => priority(b) - priority(a) || b.publicado_en.localeCompare(a.publicado_en))
    .slice(0, input.limite ?? DEFAULT_LIMIT);

  const published = input.publicadas.map((n) => ({ id: n.id, titulo: n.titulo }));
  const nuevas: Noticia[] = [];
  const reporte: SummarizeReport = {
    enviados: 0,
    publicadas: 0,
    descartes: {},
    sin_respuesta: 0,
    detenido_por_limite: false,
    con_detalle: 0,
    errores: [],
  };
  const size = input.lote ?? DEFAULT_BATCH;
  let eventos = input.eventos ?? [];
  const cambiados = new Set<string>();
  // Published news that join an event now; the caller rewrites them with their evento_id.
  const loose = new Map(input.publicadas.filter((n) => n.evento_id === null).map((n) => [n.id, n]));
  const reagrupadas = new Map<string, Noticia>();
  const coberturas: Coberturas = {};
  const publishedById = new Map(input.publicadas.map((n) => [n.id, n]));

  /** A repeated story keeps its outlet: it is listed on the published news, and what it told is kept for the combined summary. */
  function addCoverage(id: string, c: Candidato) {
    const nueva = nuevas.findIndex((n) => n.id === id);
    const target = nueva >= 0 ? nuevas[nueva] : (reagrupadas.get(id) ?? publishedById.get(id));
    if (!target) return;
    const medio = c.medio ?? c.fuente.nombre;
    const known = [target.fuente, ...(target.otras_fuentes ?? [])];
    if (known.some((f) => f.nombre === medio || f.url === c.fuente.url)) return;
    const updated = { ...target, otras_fuentes: [...(target.otras_fuentes ?? []), { ...c.fuente, nombre: medio, titulo: c.titulo }] };
    if (nueva >= 0) nuevas[nueva] = updated;
    else reagrupadas.set(id, updated);
    (coberturas[id] ??= []).push({ medio, titulo: c.titulo, texto: c.texto });
  }

  // A second reading that could not run (quota) is tried again while the news is recent: the source
  // text is still in the candidates. If it runs now, the news and its event take the checked level.
  const candById = new Map(input.candidatos.map((c) => [c.id, c]));
  for (const n of input.publicadas) {
    const c = candById.get(n.id);
    if (n.validacion !== 'sin_verificar' || !n.nivel_propuesto || !c) continue;
    const v = await validateLevel({
      nivel: n.nivel_propuesto,
      oficial: c.fuente.tipo === 'oficial',
      titulo: c.titulo,
      texto: c.texto,
      resumen: n.resumen,
      lugar: lugarDe(n.alcance, n.comunas),
      publicado_en: n.publicado_en,
      vigente_hasta: n.vigente_hasta,
      alcance: n.alcance,
      now,
      ai: input.ai,
    });
    if (v.validacion === 'sin_verificar') continue;
    const { nivel_propuesto: _, ...rest } = n;
    reagrupadas.set(n.id, { ...rest, nivel: v.nivel, validacion: v.validacion });
    if (n.evento_id) {
      eventos = eventos.map((e) => (e.id === n.evento_id ? setUpdateLevel(e, n.fuente.url, v.nivel) : e));
      cambiados.add(n.evento_id);
    }
  }

  const openEvents = () =>
    eventos.filter((e) => isFollowable(e, now)).map((e) => ({ id: e.id, tipo: e.tipo, titulo: e.titulo, comunas: e.comunas, estado: e.estado }));

  /**
   * An urgent title-only news: its text is read from another outlet and it is classified again with it,
   * so the summary, the time and the quote of the second reading come from a real article.
   */
  async function withDetail(c: Candidato, r: AiResult): Promise<{ c: Candidato; r: AiResult; otra: OtraFuente } | null> {
    const found = await input.buscarDetalle?.({ titulo: c.titulo, medio: c.medio, publicado_en: c.publicado_en });
    if (!found) return null;
    const enriched = { ...c, texto: found.texto };
    try {
      const raw = await input.ai.json({ system: SYSTEM_INSTRUCTION, prompt: buildPrompt([enriched], published, openEvents(), now), schema: RESPONSE_SCHEMA });
      const again = parseAiResponse(raw, [c.id]).get(c.id);
      if (!again || garbled(enriched, again)) return null;
      return { c: enriched, r: again, otra: { id: c.fuente.id, nombre: found.medio, tipo: 'medio', url: found.url, titulo: found.titulo } };
    } catch (err) {
      // Quota or a bad answer: the news is published title-only, as it came.
      if (!(err instanceof RetryLaterError)) reporte.errores.push(err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  for (let i = 0; i < pending.length; i += size) {
    const batch = pending.slice(i, i + size);
    let results = new Map<string, AiResult>();
    try {
      const raw = await input.ai.json({
        system: SYSTEM_INSTRUCTION,
        prompt: buildPrompt(batch, published, openEvents(), now),
        schema: RESPONSE_SCHEMA,
      });
      results = parseAiResponse(
        raw,
        batch.map((c) => c.id),
        new Set(batch.filter(isTitleOnly).map((c) => c.id)),
      );
    } catch (err) {
      if (err instanceof RetryLaterError) {
        reporte.detenido_por_limite = true;
        break;
      }
      reporte.errores.push(err instanceof Error ? err.message : String(err));
    }
    reporte.enviados += batch.length;

    for (const candidato of batch) {
      let c = candidato;
      let r = results.get(c.id);
      if (r && garbled(c, r)) r = undefined;
      if (!r) {
        cache[c.id] = { estado: 'sin_respuesta', intentos: (cache[c.id]?.intentos ?? 0) + 1, en: nowIso };
        reporte.sin_respuesta++;
        continue;
      }
      let motivo = discardReason(c, r);
      let otra: OtraFuente | null = null;
      if (!motivo && isTitleOnly(c) && URGENT.has(c.nivel_oficial ?? r.nivel)) {
        const detailed = await withDetail(c, r);
        if (detailed) {
          ({ c, r, otra } = detailed);
          motivo = discardReason(c, r);
          reporte.con_detalle++;
        }
      }
      if (motivo === 'repetida' && r.repetida_de) addCoverage(r.repetida_de, c);
      if (motivo) {
        cache[c.id] = {
          estado: 'descartada',
          intentos: (cache[c.id]?.intentos ?? 0) + 1,
          en: nowIso,
          motivo,
          ...(r.porque && r.descartar ? { porque: r.porque } : {}),
        };
        reporte.descartes[motivo] = (reporte.descartes[motivo] ?? 0) + 1;
        continue;
      }
      const noticia = toNoticia(c, r, await validate(c, r, input.ai, now));
      if (otra) noticia.otras_fuentes = [otra];
      const grouped = applyToEvents(eventos, { noticia, tipo: r.tipo_evento, estado: r.estado_evento, sugerido: r.evento_id }, now);
      eventos = grouped.eventos;
      if (grouped.evento) {
        noticia.evento_id = grouped.evento.id;
        cambiados.add(grouped.evento.id);
        const related = r.relacionadas.map((id) => loose.get(id)).filter((n): n is Noticia => n !== undefined);
        if (related.length) {
          const evento = absorb(grouped.evento, related);
          eventos = eventos.map((e) => (e.id === evento.id ? evento : e));
          for (const n of related) {
            loose.delete(n.id);
            reagrupadas.set(n.id, { ...n, evento_id: evento.id });
          }
        }
      }
      nuevas.push(noticia);
      published.push({ id: noticia.id, titulo: noticia.titulo });
      cache[c.id] = { estado: 'publicada', intentos: (cache[c.id]?.intentos ?? 0) + 1, en: nowIso };
      reporte.publicadas++;
    }
  }

  return { nuevas, cache, reporte, eventos, cambiados: [...cambiados], reagrupadas: [...reagrupadas.values()], coberturas };
}
