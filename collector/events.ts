// Live events (spec, "Eventos en vivo"): news about the same incident join one event with a
// timeline, a state and a level. Simple rules first; the AI suggestion settles doubtful cases.
import type { EstadoEvento, Evento, Nivel, Noticia, TipoEvento } from '../src/domain/types.ts';

/** An event with no news for this long is finished (spec: "tras 24 horas sin novedades"). */
const STALE_MS = 24 * 3600_000;
const RANK: Record<Nivel, number> = { informativo: 0, medio: 1, alto: 2, critico: 3 };

export interface EventInput {
  /** The news item just published (level already validated). */
  noticia: Noticia;
  tipo: TipoEvento | 'ninguno';
  /** State the source reports, when it is about an incident. */
  estado: EstadoEvento | null;
  /** Open event the AI says this news is about. */
  sugerido: string | null;
}

const time = (iso: string) => new Date(iso).getTime();
export const isOpen = (e: Evento, now: Date) => e.estado !== 'finalizado' && now.getTime() - time(e.actualizado_en) <= STALE_MS;
const isPinned = (e: Pick<Evento, 'estado' | 'nivel'>) => e.estado === 'en_curso' && RANK[e.nivel] >= RANK.alto;
const sameZone = (e: Evento, n: Noticia) =>
  e.alcance === n.alcance &&
  ((e.comunas.length === 0 && n.comunas.length === 0) || n.comunas.some((c) => e.comunas.includes(c)));

/** Only an official source can declare an event finished; a medium saying so moves it to follow-up. */
const stateFrom = (estado: EstadoEvento, oficial: boolean): EstadoEvento =>
  estado === 'finalizado' && !oficial ? 'seguimiento' : estado;

function findEvent(eventos: Evento[], u: EventInput, now: Date): Evento | undefined {
  const open = eventos.filter((e) => isOpen(e, now));
  const suggested = open.find((e) => e.id === u.sugerido);
  // A follow-up that is not an incident itself (a complaint, a statement) joins only by the AI.
  if (u.tipo === 'ninguno') return suggested;
  const sameType = open.filter((e) => e.tipo === u.tipo);
  const byRule = sameType.filter((e) => sameZone(e, u.noticia));
  if (byRule.length) {
    return byRule.find((e) => e.id === u.sugerido) ?? byRule.sort((a, b) => time(b.actualizado_en) - time(a.actualizado_en))[0];
  }
  return suggested?.tipo === u.tipo ? suggested : undefined;
}

/** Unscheduled water and power cuts in progress are Alto (spec levels: "corte de luz masivo" is Alto). */
const OUTAGES: TipoEvento[] = ['corte_agua', 'corte_luz'];
/** A scheduled cut ("corte programado", "programan un corte") keeps its validated level, usually Medio. */
const SCHEDULED = /\bprograma(?:do|da|dos|das|n|r)?\b/i;
const isScheduled = (e: Evento) => SCHEDULED.test(e.titulo) || e.actualizaciones.some((a) => SCHEDULED.test(a.texto));

/**
 * Level, in the spec's order: the latest official update's; otherwise the fixed rules (an ongoing
 * unscheduled water or power cut is at least Alto); otherwise the highest validated level of its updates.
 */
function levelOf(e: Evento): Nivel {
  const oficiales = e.actualizaciones.filter((a) => a.oficial && a.nivel);
  if (oficiales.length) return oficiales.at(-1)!.nivel!;
  const base = e.actualizaciones.reduce<Nivel>((max, a) => (a.nivel && RANK[a.nivel] > RANK[max] ? a.nivel : max), 'informativo');
  if (OUTAGES.includes(e.tipo) && e.estado === 'en_curso' && !isScheduled(e) && RANK[base] < RANK.alto) return 'alto';
  return base;
}

const toUpdate = (n: Noticia) => ({
  hora: n.publicado_en,
  texto: n.resumen || n.titulo,
  fuente: n.fuente.nombre,
  url: n.fuente.url,
  nivel: n.nivel,
  oficial: n.fuente.tipo === 'oficial',
});

function create(u: EventInput): Evento {
  const n = u.noticia;
  const oficial = n.fuente.tipo === 'oficial';
  const estado = stateFrom(u.estado ?? 'en_curso', oficial);
  const e: Evento = {
    id: `e-${n.id}`,
    tipo: u.tipo as TipoEvento,
    categoria: n.categoria,
    titulo: n.titulo,
    estado,
    nivel: n.nivel,
    historial_nivel: [{ nivel: n.nivel, desde: n.publicado_en }],
    comunas: [...n.comunas],
    region: n.region,
    alcance: n.alcance,
    ubicacion: n.ubicacion,
    resumen_actual: n.resumen || n.titulo,
    cita_oficial: n.cita_oficial,
    actualizaciones: [toUpdate(n)],
    creado_en: n.publicado_en,
    actualizado_en: n.publicado_en,
    fijado: false,
  };
  e.nivel = levelOf(e);
  e.historial_nivel = [{ nivel: e.nivel, desde: n.publicado_en }];
  e.fijado = isPinned(e);
  return e;
}

function update(e: Evento, u: EventInput): Evento {
  const n = u.noticia;
  const oficial = n.fuente.tipo === 'oficial';
  const latest = time(n.publicado_en) >= time(e.actualizado_en);
  const actualizaciones = [...e.actualizaciones, toUpdate(n)].sort((a, b) => time(a.hora) - time(b.hora));
  const next: Evento = {
    ...e,
    // A late item that is older than the last update does not change the state.
    estado: latest && u.estado ? stateFrom(u.estado, oficial) : e.estado,
    comunas: [...new Set([...e.comunas, ...n.comunas])],
    resumen_actual: actualizaciones.at(-1)!.texto,
    cita_oficial: (latest && n.cita_oficial) || e.cita_oficial,
    actualizaciones,
    actualizado_en: latest ? n.publicado_en : e.actualizado_en,
  };
  next.nivel = levelOf(next);
  if (next.nivel !== e.nivel) next.historial_nivel = [...e.historial_nivel, { nivel: next.nivel, desde: n.publicado_en }];
  next.fijado = isPinned(next);
  return next;
}

/**
 * Adds a published news item to its event, or opens a new event for an incident of level Medio
 * or higher. Returns the updated list and the event the news belongs to (null if none).
 */
export function applyToEvents(eventos: Evento[], u: EventInput, now: Date): { eventos: Evento[]; evento: Evento | null } {
  const found = findEvent(eventos, u, now);
  if (found) {
    const evento = update(found, u);
    return { eventos: eventos.map((e) => (e.id === found.id ? evento : e)), evento };
  }
  if (u.tipo === 'ninguno' || RANK[u.noticia.nivel] < RANK.medio) return { eventos, evento: null };
  const evento = create(u);
  return { eventos: [...eventos, evento], evento };
}

/** Finishes events with no news for 24 hours. Returns the list and the ids it closed. */
export function closeStale(eventos: Evento[], now: Date): { eventos: Evento[]; cerrados: string[] } {
  const cerrados: string[] = [];
  const out = eventos.map((e) => {
    if (e.estado === 'finalizado' || now.getTime() - time(e.actualizado_en) <= STALE_MS) return e;
    cerrados.push(e.id);
    return { ...e, estado: 'finalizado' as const, fijado: false };
  });
  return { eventos: out, cerrados };
}

/**
 * Adds news already published about the same incident as updates. They are older than what the
 * event already knows, so they fill the timeline without changing its state.
 */
export function absorb(e: Evento, noticias: Noticia[]): Evento {
  const known = new Set(e.actualizaciones.map((a) => a.url));
  const fresh = noticias.filter((n) => !known.has(n.fuente.url));
  if (!fresh.length) return e;
  const actualizaciones = [...e.actualizaciones, ...fresh.map(toUpdate)].sort((a, b) => time(a.hora) - time(b.hora));
  const next: Evento = {
    ...e,
    comunas: [...new Set([...e.comunas, ...fresh.flatMap((n) => n.comunas)])],
    actualizaciones,
    resumen_actual: actualizaciones.at(-1)!.texto,
    creado_en: actualizaciones[0]!.hora,
    actualizado_en: actualizaciones.at(-1)!.hora,
  };
  next.nivel = levelOf(next);
  if (next.nivel !== e.nivel) next.historial_nivel = [...e.historial_nivel, { nivel: next.nivel, desde: next.actualizado_en }];
  next.fijado = isPinned(next);
  return next;
}

export interface Group {
  /** Open event the news belong to, or null to open one with them. */
  evento_id: string | null;
  tipo: TipoEvento | 'ninguno';
  estado: EstadoEvento | null;
  ids: string[];
}

/**
 * Regroups published news that are about the same incident: each group joins an open event or,
 * with two news or more, becomes a new event. Only news not yet in an event are moved.
 */
export function applyGroups(
  eventos: Evento[],
  noticias: Noticia[],
  groups: Group[],
  now: Date,
): { eventos: Evento[]; noticias: Noticia[]; cambiados: string[] } {
  let out = eventos;
  const link = new Map<string, string>();
  const cambiados = new Set<string>();
  for (const g of groups) {
    const members = noticias
      .filter((n) => g.ids.includes(n.id) && n.evento_id === null && !link.has(n.id))
      .sort((a, b) => time(a.publicado_en) - time(b.publicado_en));
    const target = out.find((e) => e.id === g.evento_id && isOpen(e, now));
    let evento: Evento;
    if (target) {
      if (!members.length) continue;
      evento = absorb(target, members);
    } else {
      // Repeated news that are not an incident become one news card (applyDuplicates), not an event.
      if (members.length < 2 || g.tipo === 'ninguno') continue;
      evento = absorb(create({ noticia: members[0]!, tipo: g.tipo, estado: g.estado, sugerido: null }), members.slice(1));
    }
    out = target ? out.map((e) => (e.id === evento.id ? evento : e)) : [...out, evento];
    for (const n of members) link.set(n.id, evento.id);
    cambiados.add(evento.id);
  }
  return {
    eventos: out,
    noticias: noticias.map((n) => (link.has(n.id) ? { ...n, evento_id: link.get(n.id)! } : n)),
    cambiados: [...cambiados],
  };
}

/**
 * Repeated news that are not an incident: one card stays (the one with the longest summary, then
 * the oldest) and lists every source; the others are marked as duplicates and hidden from lists.
 */
export function applyDuplicates(noticias: Noticia[], groups: Group[]): Noticia[] {
  const updates = new Map<string, Noticia>();
  for (const g of groups) {
    if (g.tipo !== 'ninguno' || g.evento_id !== null) continue;
    const members = noticias.filter(
      (n) => g.ids.includes(n.id) && n.evento_id === null && !n.duplicada_de && !updates.has(n.id),
    );
    if (members.length < 2) continue;
    const [keep, ...rest] = [...members].sort(
      (a, b) => b.resumen.length - a.resumen.length || time(a.publicado_en) - time(b.publicado_en),
    );
    const otras = [...(keep!.otras_fuentes ?? []), ...rest.map((n) => n.fuente)];
    updates.set(keep!.id, { ...keep!, otras_fuentes: otras.filter((f, i) => otras.findIndex((x) => x.url === f.url) === i) });
    for (const n of rest) updates.set(n.id, { ...n, duplicada_de: keep!.id });
  }
  return noticias.map((n) => updates.get(n.id) ?? n);
}

/** Recomputes the level of open events (for example after a new fixed rule). Returns the list and the ids that changed. */
export function relevel(eventos: Evento[], now: Date): { eventos: Evento[]; cambiados: string[] } {
  const cambiados: string[] = [];
  const out = eventos.map((e) => {
    if (e.estado === 'finalizado') return e;
    const nivel = levelOf(e);
    if (nivel === e.nivel) return e;
    cambiados.push(e.id);
    const next: Evento = { ...e, nivel, historial_nivel: [...e.historial_nivel, { nivel, desde: now.toISOString() }] };
    next.fijado = isPinned(next);
    return next;
  });
  return { eventos: out, cambiados };
}
