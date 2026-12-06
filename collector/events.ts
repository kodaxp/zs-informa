// Live events (spec, "Eventos en vivo"): news about the same incident join one event with a
// timeline, a state and a level. Simple rules first; the AI suggestion settles doubtful cases.
import type { EstadoEvento, Evento, Nivel, Noticia, TipoEvento } from '../src/domain/types.ts';
import { distinctive, normalize, shared } from './similarity.ts';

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
/** Later notes (an investigation, compensation) can still join an event finished in the last 48 hours. */
const FOLLOW_MS = 48 * 3600_000;
/** Open events, and events finished recently: the AI may attach later notes to them. */
export const isFollowable = (e: Evento, now: Date) =>
  isOpen(e, now) || (e.estado === 'finalizado' && now.getTime() - time(e.actualizado_en) <= FOLLOW_MS);
/** Alto and Crítico events stay on top, En vivo or En seguimiento, until they finish. */
const isPinned = (e: Pick<Evento, 'estado' | 'nivel'>) => e.estado !== 'finalizado' && RANK[e.nivel] >= RANK.alto;
const sameZone = (e: Evento, n: Noticia) =>
  e.alcance === n.alcance &&
  ((e.comunas.length === 0 && n.comunas.length === 0) || n.comunas.some((c) => e.comunas.includes(c)));

function findEvent(eventos: Evento[], u: EventInput, now: Date): Evento | undefined {
  const open = eventos.filter((e) => isOpen(e, now));
  // A finished event takes later notes only when the AI points to it: a new fire in the same place is another event.
  const suggested = eventos.filter((e) => isFollowable(e, now)).find((e) => e.id === u.sugerido);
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
// "Cortes no programados" is the opposite: an unscheduled cut.
const SCHEDULED = /(?<!\bno\s)\bprograma(?:do|da|dos|das|n|r)?\b/i;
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
  const estado = u.estado ?? 'en_curso';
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
    ...(OUTAGES.includes(u.tipo as TipoEvento) && n.vigente_hasta ? { hasta: n.vigente_hasta } : {}),
  };
  e.nivel = levelOf(e);
  e.historial_nivel = [{ nivel: e.nivel, desde: n.publicado_en }];
  if (estado === 'finalizado') e.finalizado_en = n.publicado_en;
  e.fijado = isPinned(e);
  return e;
}

function update(e: Evento, u: EventInput): Evento {
  const n = u.noticia;
  const latest = time(n.publicado_en) >= time(e.actualizado_en);
  const actualizaciones = [...e.actualizaciones, toUpdate(n)].sort((a, b) => time(a.hora) - time(b.hora));
  const next: Evento = {
    ...e,
    // Finished is final: later notes join the timeline as post-incident news. A late item that is
    // older than the last update does not change the state either.
    estado: e.estado === 'finalizado' ? 'finalizado' : latest && u.estado ? u.estado : e.estado,
    comunas: [...new Set([...e.comunas, ...n.comunas])],
    resumen_actual: actualizaciones.at(-1)!.texto,
    cita_oficial: (latest && n.cita_oficial) || e.cita_oficial,
    actualizaciones,
    actualizado_en: latest ? n.publicado_en : e.actualizado_en,
    // A later note with a new end time (the restoration was put off) replaces the announced one.
    ...(latest && OUTAGES.includes(e.tipo) && n.vigente_hasta ? { hasta: n.vigente_hasta } : {}),
  };
  if (next.estado === 'finalizado' && e.estado !== 'finalizado') next.finalizado_en = n.publicado_en;
  next.nivel = levelOf(next);
  if (next.nivel !== e.nivel) next.historial_nivel = [...e.historial_nivel, { nivel: next.nivel, desde: n.publicado_en }];
  next.fijado = isPinned(next);
  return next;
}

/**
 * Adds a published news item to its event, or opens a new event for an incident of level Medio
 * or higher. Returns the updated list and the event the news belongs to (null if none).
 */
export function applyToEvents(eventos: Evento[], input: EventInput, now: Date): { eventos: Evento[]; evento: Evento | null } {
  // A scheduled cut is an announcement, not an incident, even when the AI tags it as one.
  const n = input.noticia;
  const scheduledCut = OUTAGES.includes(input.tipo as TipoEvento) && SCHEDULED.test(`${n.titulo} ${n.resumen}`);
  const u: EventInput = scheduledCut ? { ...input, tipo: 'ninguno' } : input;
  const found = findEvent(eventos, u, now);
  if (found) {
    const evento = update(found, u);
    return { eventos: eventos.map((e) => (e.id === found.id ? evento : e)), evento };
  }
  // A news that does not say how the incident is (no state) joins an open event but never opens one.
  // Neither does one whose high level the second reading did not confirm (too old, expired, or not an
  // incident: "Llega avión de Conaf" was tagged as a fire).
  if (u.tipo === 'ninguno' || u.estado === null || RANK[u.noticia.nivel] < RANK.medio || n.validacion === 'rebajada') {
    return { eventos, evento: null };
  }
  const evento = create(u);
  return { eventos: [...eventos, evento], evento };
}

/** A news of the event got its level late (a second reading that could not run before): its update and the event follow. */
export function setUpdateLevel(e: Evento, url: string, nivel: Nivel): Evento {
  const next: Evento = { ...e, actualizaciones: e.actualizaciones.map((a) => (a.url === url ? { ...a, nivel } : a)) };
  next.nivel = levelOf(next);
  if (next.nivel !== e.nivel) next.historial_nivel = [...e.historial_nivel, { nivel: next.nivel, desde: e.actualizado_en }];
  next.fijado = isPinned(next);
  return next;
}

/**
 * Finishes events with no news for 24 hours, and water or power cuts once their announced end time has
 * passed (a source rarely says the water is back). Returns the list and the ids it closed.
 */
export function closeStale(eventos: Evento[], now: Date): { eventos: Evento[]; cerrados: string[] } {
  const cerrados: string[] = [];
  const out = eventos.map((e) => {
    if (e.estado === 'finalizado') return e;
    const ended = e.hasta !== undefined && time(e.hasta) <= now.getTime();
    if (!ended && now.getTime() - time(e.actualizado_en) <= STALE_MS) return e;
    cerrados.push(e.id);
    return { ...e, estado: 'finalizado' as const, fijado: false, finalizado_en: ended ? e.hasta! : now.toISOString() };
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
      // A card that already lists other sources stays the card, so later repeats never hide it.
      (a, b) =>
        (b.otras_fuentes?.length ?? 0) - (a.otras_fuentes?.length ?? 0) ||
        b.resumen.length - a.resumen.length ||
        time(a.publicado_en) - time(b.publicado_en),
    );
    const otras = [...(keep!.otras_fuentes ?? []), ...rest.map((n) => ({ ...n.fuente, titulo: n.titulo }))];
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

// ---------------------------------------------------------------------------------------------
// Fixed grouping rules (no AI). Same place, same type and the same distinctive words mean the
// same incident. Merging events loses nothing (every update stays in the timeline), so these
// rules are broad; hiding a repeated news item does, so that rule asks for more evidence.

const DAY_MS = 24 * 3600_000;
/** Types where two events in the same commune on the same day are the same incident. */
const MERGEABLE: TipoEvento[] = ['incendio', 'corte_agua', 'corte_luz', 'volcan'];
/** Types where a commune can have two at once, so they also need a distinctive word in common. */
const NEEDS_NAME: TipoEvento[] = ['incendio'];

const eventWords = (e: Evento) => distinctive([e.titulo, ...e.actualizaciones.map((a) => a.texto)].join(' '), e.comunas);
const newsWords = (n: Noticia) => distinctive(`${n.titulo} ${n.resumen}`, n.comunas);
const shareCommune = (a: string[], b: string[]) => a.some((c) => b.includes(c));

/** Two events are the same incident: same type, same commune, at most a day apart, and for fires a shared name. */
function sameIncident(a: Evento, b: Evento): boolean {
  if (a.tipo !== b.tipo || !MERGEABLE.includes(a.tipo) || !shareCommune(a.comunas, b.comunas)) return false;
  const gap = Math.max(time(a.creado_en), time(b.creado_en)) - Math.min(time(a.actualizado_en), time(b.actualizado_en));
  if (gap > DAY_MS) return false;
  return !NEEDS_NAME.includes(a.tipo) || shared(eventWords(a), eventWords(b)) > 0;
}

function mergeInto(target: Evento, other: Evento): Evento {
  const known = new Set(target.actualizaciones.map((a) => a.url));
  const actualizaciones = [...target.actualizaciones, ...other.actualizaciones.filter((a) => !known.has(a.url))].sort(
    (a, b) => time(a.hora) - time(b.hora),
  );
  const latest = time(other.actualizado_en) > time(target.actualizado_en) ? other : target;
  const next: Evento = {
    ...target,
    estado: latest.estado,
    finalizado_en: latest.estado === 'finalizado' ? latest.finalizado_en : undefined,
    comunas: [...new Set([...target.comunas, ...other.comunas])],
    actualizaciones,
    resumen_actual: latest.resumen_actual,
    cita_oficial: latest.cita_oficial ?? target.cita_oficial ?? other.cita_oficial,
    creado_en: actualizaciones[0]!.hora,
    actualizado_en: latest.actualizado_en,
  };
  next.nivel = levelOf(next);
  if (next.nivel !== target.nivel) next.historial_nivel = [...target.historial_nivel, { nivel: next.nivel, desde: next.actualizado_en }];
  next.fijado = isPinned(next);
  return next;
}

/**
 * Merges events that are the same incident into the oldest one. Returns the remaining events, the
 * merged ids (old id → kept id, for redirects and for moving their news) and the kept ids that changed.
 */
export function mergeEvents(eventos: Evento[], _now: Date): { eventos: Evento[]; fusiones: Record<string, string>; cambiados: string[] } {
  const ordered = [...eventos].sort((a, b) => time(a.creado_en) - time(b.creado_en));
  const kept: Evento[] = [];
  const fusiones: Record<string, string> = {};
  const cambiados = new Set<string>();
  for (const e of ordered) {
    const i = kept.findIndex((k) => sameIncident(k, e));
    if (i === -1) {
      kept.push(e);
      continue;
    }
    kept[i] = mergeInto(kept[i]!, e);
    fusiones[e.id] = kept[i]!.id;
    cambiados.add(kept[i]!.id);
  }
  const keptIds = new Set(kept.map((e) => e.id));
  return { eventos: eventos.filter((e) => keptIds.has(e.id)).map((e) => kept.find((k) => k.id === e.id)!), fusiones, cambiados: [...cambiados] };
}

/** Words that tell a news item is about an incident of this type. */
const TYPE_WORDS: Partial<Record<TipoEvento, RegExp[]>> = {
  corte_agua: [/\bagua\b/, /\b(corte|cortes|suministro|reposicion|sin agua|interrup\w*|restablec\w*)\b/],
  corte_luz: [/\b(luz|energia|electric\w*)\b/, /\b(corte|cortes|suministro|reposicion|sin luz|apagon|interrup\w*|restablec\w*)\b/],
  incendio: [/\b(incendio|incendios|fuego|siniestro)\b/],
  volcan: [/\bvolcan\w*\b/],
};

/**
 * Loose news that belong to an event: same commune, published from a day before the event began
 * to a day after its last update, with the words of its type (for fires, also a shared name).
 * Catches the first report of an incident that came in before its event existed.
 */
export function joinLooseByRule(eventos: Evento[], noticias: Noticia[], _now: Date): { eventos: Evento[]; movidas: Noticia[]; cambiados: string[] } {
  let out = eventos;
  const movidas: Noticia[] = [];
  const cambiados = new Set<string>();
  for (const n of noticias) {
    if (n.evento_id !== null || n.duplicada_de) continue;
    const text = normalize(`${n.titulo} ${n.resumen}`);
    const t = time(n.publicado_en);
    const target = out.find((e) => {
      const words = TYPE_WORDS[e.tipo];
      if (!words || !shareCommune(e.comunas, n.comunas)) return false;
      if (t < time(e.creado_en) - DAY_MS || t > time(e.actualizado_en) + DAY_MS) return false;
      if (!words.every((re) => re.test(text))) return false;
      if (OUTAGES.includes(e.tipo) && SCHEDULED.test(text)) return false;
      return !NEEDS_NAME.includes(e.tipo) || shared(eventWords(e), newsWords(n)) > 0;
    });
    if (!target) continue;
    const evento = absorb(target, [n]);
    out = out.map((e) => (e.id === evento.id ? evento : e));
    movidas.push({ ...n, evento_id: evento.id });
    cambiados.add(evento.id);
  }
  return { eventos: out, movidas, cambiados: [...cambiados] };
}

/**
 * Repeated news that are not an incident (the same story told by several outlets): same commune,
 * published within 48 hours, with at least two distinctive words in common. Strict on purpose:
 * a repeated item is hidden behind the one kept, so a wrong match would hide a different story.
 */
export function findDuplicates(noticias: Noticia[]): Group[] {
  const loose = noticias
    .filter((n) => n.evento_id === null && !n.duplicada_de)
    .sort((a, b) => time(a.publicado_en) - time(b.publicado_en));
  // Titles only: summaries add background words ("Chiloé", "salud") that unrelated stories share.
  const words = new Map(loose.map((n) => [n.id, distinctive(n.titulo, n.comunas)]));
  const same = (a: Noticia, b: Noticia) =>
    (a.comunas.length === 0 ? b.comunas.length === 0 : shareCommune(a.comunas, b.comunas)) &&
    Math.abs(time(a.publicado_en) - time(b.publicado_en)) <= 2 * DAY_MS &&
    shared(words.get(a.id)!, words.get(b.id)!) >= 2;
  // Every member must match every other one, so a chain of loose resemblances never joins two stories.
  const groups: Noticia[][] = [];
  for (const n of loose) {
    const g = groups.find((members) => members.every((m) => same(m, n)));
    if (g) g.push(n);
    else groups.push([n]);
  }
  return groups.filter((g) => g.length > 1).map((g) => ({ evento_id: null, tipo: 'ninguno', estado: null, ids: g.map((n) => n.id) }));
}

/**
 * Every fixed rule in order: merge events that are the same incident (their news follow), join
 * loose news to their event, then mark repeated news. Returns the full lists, the events that
 * changed and the merged ids (old → kept).
 */
export function applyFixedRules(
  eventos: Evento[],
  noticias: Noticia[],
  now: Date,
): { eventos: Evento[]; noticias: Noticia[]; cambiados: string[]; fusiones: Record<string, string> } {
  const merged = mergeEvents(eventos, now);
  const remapped = noticias.map((n) =>
    n.evento_id && merged.fusiones[n.evento_id] ? { ...n, evento_id: merged.fusiones[n.evento_id]! } : n,
  );
  const joined = joinLooseByRule(merged.eventos, remapped, now);
  const byId = new Map(joined.movidas.map((n) => [n.id, n]));
  const linked = remapped.map((n) => byId.get(n.id) ?? n);
  return {
    eventos: joined.eventos,
    noticias: applyDuplicates(linked, findDuplicates(linked)),
    cambiados: [...new Set([...merged.cambiados, ...joined.cambiados])],
    fusiones: merged.fusiones,
  };
}
