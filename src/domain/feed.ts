import type { Activos, Actualizacion, Categoria, EstadoEvento, Evento, Nivel, Noticia } from './types';

export const TIME_ZONE = 'America/Santiago';
const HOUR = 60 * 60 * 1000;
const NEWS_WINDOW_MS = 48 * HOUR;
/** A news in force stays on the home page at most this long, from publication or from the start of its effect. */
const MAX_IN_FORCE_MS = 7 * 24 * HOUR;
const STALE_AFTER_MIN = 30;
const MAX_STEPS = 5;

const LEVEL_RANK: Record<Nivel, number> = { critico: 0, alto: 1, medio: 2, informativo: 3 };

const ESTADO_LABEL: Record<EstadoEvento, string> = {
  en_curso: 'En vivo',
  seguimiento: 'En seguimiento',
  finalizado: 'Finalizado',
};

export function estadoLabel(estado: EstadoEvento): string {
  return ESTADO_LABEL[estado];
}

const time = (iso: string): number => new Date(iso).getTime();

function byLevelThenNewest<T extends { nivel: Nivel }>(dateOf: (x: T) => string) {
  return (a: T, b: T): number =>
    LEVEL_RANK[a.nivel] - LEVEL_RANK[b.nivel] || time(dateOf(b)) - time(dateOf(a));
}

export interface HomeInput {
  eventos: Evento[];
  noticias: Noticia[];
  now: Date;
  /** User preference from Settings; national items are shown by default. */
  includeNational?: boolean;
  /** Active category chip; null or undefined means "Todas". */
  categoria?: Categoria | null;
}

export type RecentItem = { tipo: 'evento'; evento: Evento } | { tipo: 'noticia'; noticia: Noticia };

export interface Home {
  /** In-progress Crítico and Alto events, pinned at the top. */
  pinned: Evento[];
  /** Events still open but not pinned (in follow-up, or Medio and below). */
  followUp: Evento[];
  news: Noticia[];
  /** Follow-up events and news in one list, by level and then newest (an Informativo never goes above a Medio). */
  recent: RecentItem[];
  /** True when a Crítico event is in progress, regardless of the category filter. */
  hasCritical: boolean;
}

/** Hours of activity without news after which an open event goes from En vivo to En seguimiento. */
const LIVE_ACTIVE_HOURS = 6;
/** Night hours in Chile (00:00 to 07:00) do not count: outlets rarely publish then. */
const NIGHT_END_HOUR = 7;

const localClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Milliseconds since local midnight in Chile. */
function msSinceLocalMidnight(ms: number): number {
  const parts = Object.fromEntries(localClock.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  return ((parts.hour ?? 0) * 3600 + (parts.minute ?? 0) * 60 + (parts.second ?? 0)) * 1000 + (ms % 1000);
}

/** Time between two instants, leaving out the night hours. */
export function activeMsBetween(from: number, to: number): number {
  const nightEnd = NIGHT_END_HOUR * HOUR;
  let active = 0;
  let cur = from;
  while (cur < to) {
    const sinceMidnight = msSinceLocalMidnight(cur);
    if (sinceMidnight < nightEnd) {
      cur += nightEnd - sinceMidnight;
    } else {
      const next = cur + (24 * HOUR - sinceMidnight);
      active += Math.min(next, to) - cur;
      cur = next;
    }
  }
  return active;
}

/**
 * State shown to people, from the time of the last update rather than the AI's reading of the text:
 * En vivo for 6 hours of activity after the last update, then En seguimiento. Finalizado (an official
 * source said so, or 24 hours without news) is kept.
 */
export function liveState(e: Pick<Evento, 'estado' | 'actualizado_en'>, now: Date): EstadoEvento {
  if (e.estado === 'finalizado') return 'finalizado';
  return activeMsBetween(time(e.actualizado_en), now.getTime()) < LIVE_ACTIVE_HOURS * HOUR ? 'en_curso' : 'seguimiento';
}

function isPinned(e: Evento, now: Date): boolean {
  return liveState(e, now) === 'en_curso' && (e.nivel === 'critico' || e.nivel === 'alto');
}

/** A news item is shown while in force (at most 7 days), or for 48 hours when it has no end date. */
export function isNewsVisible(n: Pick<Noticia, 'vigente_desde' | 'vigente_hasta' | 'publicado_en'>, now: number): boolean {
  if (n.vigente_hasta !== null) {
    const from = Math.max(time(n.publicado_en), n.vigente_desde ? time(n.vigente_desde) : 0);
    return time(n.vigente_hasta) > now && now - from <= MAX_IN_FORCE_MS;
  }
  return now - time(n.publicado_en) <= NEWS_WINDOW_MS;
}

export function buildHome(input: HomeInput): Home {
  const now = input.now.getTime();
  const national = input.includeNational ?? true;
  const cat = input.categoria ?? null;
  const allowed = (x: { alcance: string }) => national || x.alcance !== 'nacional';
  const inCategory = (x: { categoria: Categoria }) => cat === null || x.categoria === cat;

  const open = input.eventos.filter((e) => e.estado !== 'finalizado' && allowed(e));
  const hasCritical = open.some((e) => isPinned(e, input.now) && e.nivel === 'critico');
  const byEventDate = byLevelThenNewest<Evento>((e) => e.actualizado_en);

  // The news of an open event are already in its card and timeline.
  const inOpenEvent = new Set(open.map((e) => e.id));

  const followUp = open.filter((e) => !isPinned(e, input.now) && inCategory(e)).sort(byEventDate);
  const news = input.noticias
      .filter((n) => allowed(n) && inCategory(n) && isNewsVisible(n, now) && !n.duplicada_de && !(n.evento_id && inOpenEvent.has(n.evento_id)))
      .sort(byLevelThenNewest<Noticia>((n) => n.publicado_en));
  const recent: RecentItem[] = [
    ...followUp.map((evento) => ({ tipo: 'evento' as const, evento, nivel: evento.nivel, fecha: evento.actualizado_en })),
    ...news.map((noticia) => ({ tipo: 'noticia' as const, noticia, nivel: noticia.nivel, fecha: noticia.publicado_en })),
  ]
    .sort(byLevelThenNewest((x) => x.fecha))
    .map((x) => (x.tipo === 'evento' ? { tipo: 'evento', evento: x.evento } : { tipo: 'noticia', noticia: x.noticia }));

  return {
    pinned: open.filter((e) => isPinned(e, input.now) && inCategory(e)).sort(byEventDate),
    followUp,
    news,
    recent,
    hasCritical,
  };
}

// ---- Time formatting (always in Chile time) ----

const clockFmt = new Intl.DateTimeFormat('es-CL', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

const WEEKDAYS: Record<string, string> = {
  Sun: 'dom.', Mon: 'lun.', Tue: 'mar.', Wed: 'mié.', Thu: 'jue.', Fri: 'vie.', Sat: 'sáb.',
};
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function chileDate(d: Date): { key: string; weekday: string; day: number; month: number } {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    key: `${p.year}-${p.month}-${p.day}`,
    weekday: WEEKDAYS[p.weekday ?? ''] ?? '',
    day: Number(p.day),
    month: Number(p.month),
  };
}

export function clock(iso: string): string {
  return clockFmt.format(new Date(iso));
}

export function relativeTime(iso: string, now: Date): string {
  const diff = now.getTime() - time(iso);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'recién';
  if (minutes < 60) return `hace ${minutes} min`;
  if (diff < 24 * HOUR) return `hace ${Math.floor(diff / HOUR)} h`;
  const then = chileDate(new Date(iso));
  const yesterday = chileDate(new Date(now.getTime() - 24 * HOUR));
  if (then.key === yesterday.key) return 'ayer';
  return `${then.weekday} ${then.day} ${MONTHS[then.month - 1]}`;
}

export interface Freshness {
  minutes: number;
  label: string;
  stale: boolean;
}

export function freshness(generadoEn: string, now: Date): Freshness {
  const minutes = Math.max(0, Math.floor((now.getTime() - time(generadoEn)) / 60000));
  const rel = relativeTime(generadoEn, now);
  return {
    minutes,
    label: rel === 'recién' ? 'Actualizado recién' : `Actualizado ${rel}`,
    stale: minutes > STALE_AFTER_MIN,
  };
}

export interface Step extends Actualizacion {
  time: string;
  /** Short date ("3 dic") when the step is not on the same day as the last one, so times across midnight read right. */
  day: string | null;
}

/** The most recent updates (max 5), oldest first, for the card step line. */
export function timelineSteps(updates: Actualizacion[], max = MAX_STEPS): Step[] {
  const recent = [...updates].sort((a, b) => time(a.hora) - time(b.hora)).slice(-max);
  const lastDay = recent.length ? chileDate(new Date(recent.at(-1)!.hora)).key : '';
  return recent.map((u) => {
    const d = chileDate(new Date(u.hora));
    return { ...u, time: clock(u.hora), day: d.key === lastDay ? null : `${d.day} ${MONTHS[d.month - 1]}` };
  });
}

export interface ArchiveDay {
  key: string;
  label: string;
  /** Events (once, on the day of their last update) and loose news, newest first. */
  items: RecentItem[];
}

const dayLabelFmt = new Intl.DateTimeFormat('es-CL', { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' });

/**
 * What already left the home page, grouped by Chile day, newest first: news older than 48 hours or
 * no longer in force, and finished events older than 48 hours (shown once, as their card, instead
 * of their news). Open events and their news stay on the home page; repeated copies are left out.
 */
export function archiveByDay(noticias: Noticia[], now: Date, eventos: Evento[] = []): ArchiveDay[] {
  const today = chileDate(now).key;
  const yesterday = chileDate(new Date(now.getTime() - 24 * HOUR)).key;
  const byId = new Map(eventos.map((e) => [e.id, e]));
  const shown = new Set<string>();
  const entries: { item: RecentItem; fecha: string }[] = [];
  const nowMs = now.getTime();
  for (const n of noticias) {
    if (n.duplicada_de) continue;
    const e = n.evento_id ? byId.get(n.evento_id) : undefined;
    if (!e) {
      if (!isNewsVisible(n, nowMs)) entries.push({ item: { tipo: 'noticia', noticia: n }, fecha: n.publicado_en });
    } else if (e.estado === 'finalizado' && nowMs - time(e.actualizado_en) > NEWS_WINDOW_MS && !shown.has(e.id)) {
      shown.add(e.id);
      entries.push({ item: { tipo: 'evento', evento: e }, fecha: e.actualizado_en });
    }
  }
  const days = new Map<string, ArchiveDay>();
  for (const { item, fecha } of entries.sort((a, b) => time(b.fecha) - time(a.fecha))) {
    const d = new Date(fecha);
    const key = chileDate(d).key;
    if (!days.has(key)) {
      const long = dayLabelFmt.format(d).replace(',', '');
      const label = key === today ? 'Hoy' : key === yesterday ? 'Ayer' : long.charAt(0).toUpperCase() + long.slice(1);
      days.set(key, { key, label, items: [] });
    }
    days.get(key)!.items.push(item);
  }
  return [...days.values()];
}

/** Every source that reported on an event, once each, newest first. */
export function eventSources(updates: Actualizacion[]): string[] {
  return [...new Set([...updates].sort((a, b) => time(b.hora) - time(a.hora)).map((u) => u.fuente))];
}

/** Time of the last update, with "ayer" or the date when it is not today (Chile time). */
export function updatedLabel(iso: string, now: Date): string {
  const then = chileDate(new Date(iso));
  if (then.key === chileDate(now).key) return clock(iso);
  if (then.key === chileDate(new Date(now.getTime() - 24 * HOUR)).key) return `ayer ${clock(iso)}`;
  return `${then.day} ${MONTHS[then.month - 1]} ${clock(iso)}`;
}

/**
 * Short hash of what the home page shows. The collector rewrites generado_en on every run, so open
 * pages compare this instead and reload only when the news or events changed.
 */
export function contentVersion(a: Activos): string {
  const text = JSON.stringify([a.eventos, a.noticias]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
