import { type Exclusiones, feedPost, feedUrl, type FuenteConfig, type Lector } from './config.ts';
import { type Candidato, createFilter, type Motivo, type SourcedItem } from './filter.ts';
import type { BodyFinder } from './bodies.ts';
import type { PlaceDetector } from './places.ts';
import type { FetchInit, FetchText } from './readers/fetch.ts';
import { parseDirectemar } from './readers/directemar.ts';
import { parseRss } from './readers/rss.ts';
import { parseSec } from './readers/sec.ts';
import { parseSuralis } from './readers/suralis.ts';
import { parseTelegram } from './readers/telegram.ts';
import { parseWordpress } from './readers/wordpress.ts';
import type { RawItem } from './readers/types.ts';

const MINUTE = 60_000;
const SEEN_TTL_MS = 7 * 24 * 60 * MINUTE;
const NO_DATA_ALERT_MS = 24 * 60 * MINUTE;
/** Cron runs drift a little; a source due in 10 minutes is read after 9. */
const SCHEDULE_SLACK_MIN = 1;
const CONCURRENCY = 4;

export interface SaludFuente {
  primera_lectura: string;
  ultima_lectura: string;
  /** Last run in which the source returned at least one item. */
  ultimo_con_datos: string | null;
  ultimo_error: { en: string; mensaje: string } | null;
}

/** Persisted between runs in data/estado/. */
export interface Estado {
  /** Dedupe keys (see dedupeKeys) and when they were first seen. */
  vistos: Record<string, string>;
  fuentes: Record<string, SaludFuente>;
}

export interface Reporte {
  inicio: string;
  fin: string;
  fuentes_leidas: string[];
  leidos: number;
  candidatos: number;
  descartes: Partial<Record<Motivo, number>>;
  errores: { fuente: string; feed: string; mensaje: string }[];
  /** Sources with no items for more than a day (spec section 8: alert the admin). */
  sin_datos_24h: string[];
  /** Candidates that reach the AI with text, not only a title. */
  con_texto: number;
  /** Body lookups for title-only candidates. */
  cuerpos: { buscados: number; encontrados: number };
}

export interface RunInput {
  fuentes: FuenteConfig[];
  fetchText: FetchText;
  now: Date;
  estado: Estado;
  detectPlaces: PlaceDetector;
  exclusiones: Exclusiones;
  /** Ignore each source's frequency and read everything. */
  todas?: boolean;
  /** Age window in hours (default 48). Widened only for a one-off backfill. */
  ventanaHoras?: number;
  /** Finds the article body of a title-only candidate (see bodies.ts). */
  buscarCuerpo?: BodyFinder;
}

/** Body lookups per run: a first run or a backfill finds hundreds of title-only items. */
export const MAX_BODY_LOOKUPS = 60;

/** Emergencies first, then weather and services: the lookup cap must not leave an emergency without its body. */
const LOOKUP_ORDER: (string | null)[] = ['emergencias', 'clima', 'servicios'];
const lookupRank = (c: Candidato): number => {
  const i = LOOKUP_ORDER.indexOf(c.categoria_sugerida);
  return i < 0 ? LOOKUP_ORDER.length : i;
};

export const emptyState = (): Estado => ({ vistos: {}, fuentes: {} });

/** Readers get the run time too: the SEC data carries no date of its own. */
const READERS: Record<Lector, (body: string, now: Date) => RawItem[]> = {
  rss: parseRss,
  telegram: parseTelegram,
  wordpress: parseWordpress,
  sec: parseSec,
  suralis: parseSuralis,
  directemar: parseDirectemar,
};

const postInit = (body: string): FetchInit => ({ method: 'POST', body, headers: { 'content-type': 'application/json' } });

function isDue(f: FuenteConfig, salud: SaludFuente | undefined, now: Date): boolean {
  if (!salud) return true;
  const minutes = (now.getTime() - new Date(salud.ultima_lectura).getTime()) / MINUTE;
  return minutes >= f.cada_min - SCHEDULE_SLACK_MIN;
}

/** Runs tasks with a concurrency limit and returns results in input order. */
async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

type FeedResult = {
  fuente: FuenteConfig;
  lector: Lector;
  url: string;
  pista?: string;
  contexto?: boolean;
  medio?: string;
  items: RawItem[];
  error?: string;
};

export async function runCollector(input: RunInput): Promise<{ candidatos: Candidato[]; estado: Estado; reporte: Reporte }> {
  const { now } = input;
  const nowIso = now.toISOString();
  const due = input.fuentes.filter((f) => input.todas || isDue(f, input.estado.fuentes[f.id], now));

  const jobs = due.flatMap((fuente) =>
    fuente.feeds.map((feed) => ({
      fuente,
      lector: feed.lector ?? fuente.lector,
      url: feedUrl(feed),
      pista: feed.comuna,
      contexto: feed.contexto,
      medio: feed.medio,
      post: feedPost(feed, now),
    })),
  );
  const results = await pool(jobs, CONCURRENCY, async (job): Promise<FeedResult> => {
    try {
      const text = job.post === undefined ? await input.fetchText(job.url) : await input.fetchText(job.url, postInit(job.post));
      return { ...job, items: READERS[job.lector](text, now) };
    } catch (err) {
      return { ...job, items: [], error: errorText(err) };
    }
  });

  // Seen keys older than the TTL are forgotten; the rest are reused for dedupe.
  const vistos: Record<string, string> = {};
  for (const [k, when] of Object.entries(input.estado.vistos)) {
    if (now.getTime() - new Date(when).getTime() <= SEEN_TTL_MS) vistos[k] = when;
  }
  const seen = new Set(Object.keys(vistos));
  const evaluate = createFilter({
    detectPlaces: input.detectPlaces,
    exclusiones: input.exclusiones,
    now,
    seen,
    ventanaHoras: input.ventanaHoras,
  });

  const candidatos: Candidato[] = [];
  const descartes: Partial<Record<Motivo, number>> = {};
  let leidos = 0;
  for (const r of results) {
    for (const raw of r.items) {
      leidos++;
      const item: SourcedItem = {
        ...raw,
        medio: raw.medio ?? r.medio ?? null,
        fuente: r.fuente,
        pista: r.pista,
        pistaConContexto: r.contexto,
        comuna: r.fuente.comuna,
      };
      const res = evaluate(item);
      if (res.candidato) candidatos.push(res.candidato);
      else descartes[res.motivo] = (descartes[res.motivo] ?? 0) + 1;
    }
  }
  for (const k of seen) vistos[k] ??= nowIso;

  const cuerpos = { buscados: 0, encontrados: 0 };
  const buscar = input.buscarCuerpo;
  if (buscar) {
    const sinTexto = candidatos
      .filter((c) => !c.texto.trim())
      .sort((a, b) => lookupRank(a) - lookupRank(b))
      .slice(0, MAX_BODY_LOOKUPS);
    cuerpos.buscados = sinTexto.length;
    await pool(sinTexto, CONCURRENCY, async (c) => {
      const body = await buscar(c).catch(() => null);
      if (!body) return;
      c.texto = body.texto;
      c.fuente = { ...c.fuente, url: body.url };
      cuerpos.encontrados++;
    });
  }

  const fuentes: Record<string, SaludFuente> = { ...input.estado.fuentes };
  for (const f of due) {
    const own = results.filter((r) => r.fuente === f);
    const failed = own.filter((r) => r.error);
    const prev = fuentes[f.id];
    fuentes[f.id] = {
      primera_lectura: prev?.primera_lectura ?? nowIso,
      ultima_lectura: nowIso,
      ultimo_con_datos: own.some((r) => r.items.length > 0) ? nowIso : (prev?.ultimo_con_datos ?? null),
      ultimo_error: failed.length
        ? { en: nowIso, mensaje: failed.map((r) => `${r.url}: ${r.error}`).join('; ') }
        : (prev?.ultimo_error ?? null),
    };
  }

  const sinDatos = input.fuentes
    .filter((f) => {
      const s = fuentes[f.id];
      const ref = s?.ultimo_con_datos ?? s?.primera_lectura;
      return ref !== undefined && now.getTime() - new Date(ref).getTime() > NO_DATA_ALERT_MS;
    })
    .map((f) => f.id);

  return {
    candidatos,
    estado: { vistos, fuentes },
    reporte: {
      inicio: nowIso,
      fin: new Date().toISOString(),
      fuentes_leidas: due.map((f) => f.id),
      leidos,
      candidatos: candidatos.length,
      descartes,
      errores: results.filter((r) => r.error).map((r) => ({ fuente: r.fuente.id, feed: r.url, mensaje: r.error! })),
      sin_datos_24h: sinDatos,
      con_texto: candidatos.filter((c) => c.texto.trim()).length,
      cuerpos,
    },
  };
}

/** Error text for the source health log. fetch says only "fetch failed": its cause tells a timeout, a refused connection or a bad certificate apart. */
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause;
  if (!(cause instanceof Error)) return err.message;
  const code = (cause as { code?: unknown }).code;
  return `${err.message} (${typeof code === 'string' ? `${code}: ` : ''}${cause.message})`;
}
