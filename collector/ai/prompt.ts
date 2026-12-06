// Prompt and response schema for the classify + summarize call (spec section 6, steps 1 and 2).
// The prompt is in Spanish because the model must answer in Spanish for a Chilean audience.
import type { Categoria, EstadoEvento, Nivel, Puntajes, TipoEvento } from '../../src/domain/types.ts';
import { chileClock, chileTimeToIso, loadComunas } from '../config.ts';
import type { Candidato } from '../filter.ts';
import { aiText, isDamaged, SUMMARY_RULE, TITLE_RULE } from './writing.ts';

const CATEGORIAS = ['emergencias', 'servicios', 'clima', 'comunidad', 'seguridad'] as const;
const NIVELES = ['critico', 'alto', 'medio', 'informativo'] as const;
export const TIPOS_EVENTO = ['incendio', 'alerta', 'corte_luz', 'corte_agua', 'ruta', 'volcan', 'clima', 'otro'] as const;
const ESTADOS_EVENTO = ['en_curso', 'seguimiento', 'finalizado'] as const;
const MOTIVOS = ['farandula', 'publicidad', 'opinion', 'aniversario', 'repetida', 'sin_efecto_regional', 'deporte', 'policial', 'irrelevante'] as const;

const COMUNAS = loadComunas().comunas;
const COMUNA_IDS = new Set(COMUNAS.map((c) => c.id));

const score = { type: 'integer', minimum: 1, maximum: 5 } as const;

export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          descartar: { type: 'boolean' },
          motivo: { anyOf: [{ type: 'string', enum: [...MOTIVOS] }, { type: 'null' }] },
          porque: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          repetida_de: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          categoria: { type: 'string', enum: [...CATEGORIAS] },
          nivel: { type: 'string', enum: [...NIVELES] },
          puntajes: {
            type: 'object',
            properties: { urgencia: score, alcance: score },
            required: ['urgencia', 'alcance'],
          },
          comunas: { type: 'array', items: { type: 'string' } },
          efecto_regional: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
          titulo: { type: 'string' },
          resumen: { type: 'string' },
          cita_oficial: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          vigente_desde: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          vigente_hasta: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          tipo_evento: { type: 'string', enum: [...TIPOS_EVENTO, 'ninguno'] },
          estado_evento: { anyOf: [{ type: 'string', enum: [...ESTADOS_EVENTO] }, { type: 'null' }] },
          evento_id: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          relacionadas: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'id', 'descartar', 'motivo', 'porque', 'repetida_de', 'categoria', 'nivel', 'puntajes', 'comunas',
          'efecto_regional', 'titulo', 'resumen', 'cita_oficial', 'vigente_desde', 'vigente_hasta',
          'tipo_evento', 'estado_evento', 'evento_id', 'relacionadas',
        ],
      },
    },
  },
  required: ['items'],
} as const;

export const SYSTEM_INSTRUCTION = `Eres el editor de ZS Informa, un servicio que resume lo importante de la Región de Los Lagos (Chile) para sus habitantes.
Para cada elemento decides si se publica, lo clasificas y lo resumes. Respondes solo con el JSON pedido, en español de Chile neutro.

Reglas:
- categoria: una de estas cinco. El deporte no se publica (descartar, motivo "deporte").
  - emergencias: riesgo para personas o bienes ahora (incendio, alerta de Senapred, evacuación, volcán, accidente grave, marea roja con prohibición de consumo).
  - servicios: algo que deja de funcionar o cambia (corte de agua o de luz, ruta o calle cortada, desvío, transporte, atención de salud, un trámite con plazo).
  - clima: pronósticos, alertas y avisos meteorológicos (lluvia, viento, temporal, ola de calor, heladas, marejadas).
  - comunidad: actividades, eventos y anuncios sin urgencia (ferias, encendido de luces, obras futuras, proyectos, actividades municipales).
  - seguridad: delitos que piden una acción (evitar una zona, una estafa activa, una persona extraviada).
  Si una noticia calza en dos: Si hay riesgo para personas, emergencias. Si lo que cambia es que algo no funciona (una ruta cortada por un accidente, un corte de luz por un temporal), servicios. Una alerta o un aviso meteorológico es clima aunque cause cortes.
- Descarta (descartar: true, con motivo): farándula (también la farándula política), publicidad, opinión o columnas, aniversarios sin novedad, notas sin utilidad práctica para quien vive en la región ("irrelevante"), y la misma noticia ya publicada ("repetida", con repetida_de igual al id publicado).
- porque: si descartas, una frase corta con la razón concreta (por ejemplo "Reunión institucional sin efecto práctico" o "Misma noticia que el corte de agua ya publicado"). Si no descartas, null.
- Una polémica, una nota política o un aniversario se publica si trae algo práctico para la gente (una actividad con lugar y hora, una calle cortada, un plazo, un anuncio concreto). En ese caso el titulo y el resumen parten por eso práctico, no por la polémica ni la celebración (por ejemplo "Cortan calle Ramírez desde las 18:00 por encendido de luces", no "Osorno enciende sus luces navideñas").
- Una actividad que ya ocurrió (ceremonia, celebración, inauguración, desfile) se descarta como "aniversario", salvo que deje algo que la gente pueda hacer después (visitar una muestra abierta hasta una fecha, un servicio nuevo con horario).
- Policial: solo se publica si pide evitar una zona, busca a una persona, avisa de una estafa activa o corta una calle; si no, descartar con motivo "policial". Nunca escribas nombres de víctimas ni de detenidos, ni de menores involucrados en un hecho policial.
  Excepción: en la búsqueda de una persona extraviada difundida por Carabineros, la PDI o su familia, escribe su nombre, edad, descripción, dónde y cuándo se la vio por última vez y a qué número avisar, si el texto lo dice: sin esos datos nadie puede reconocerla. Si es menor de edad, solo cuando la búsqueda la difunden Carabineros o la PDI.
- nivel: critico (alerta roja, evacuación, alerta o evacuación por tsunami, volcán en alerta EAV 3 o más), alto (alerta amarilla, un incendio activo de cualquier tipo (forestal, de una casa o un edificio, de un relleno o vertedero), esté o no cerca de zonas pobladas (un incendio es un fuego concreto en un lugar; refuerzos, prohibiciones de quemas, prevención o balances de la temporada no son un incendio), Ruta 5, Ruta 215, Ruta 226, Carretera Austral o paso Cardenal Samoré cortados, barcazas del canal de Chacao suspendidas, un corte de agua o de luz no programado que sigue afectando a un sector o una comuna, sea del tamaño que sea, un corte de agua o de luz programado para hoy), medio (algo que cambia el día a día de la gente en los próximos días: cortes de servicios programados para otro día, alertas preventivas, emergencias controladas, un cierre o un plazo concreto), informativo (el resto: planes, evaluaciones, proyectos, obras futuras o trámites administrativos son informativo aunque sean de salud o de servicios). Clima: un pronóstico de rutina ("lluvia el sábado") es informativo; una ola de calor, un frente o temporal fuerte, una alerta o un aviso meteorológico es al menos medio.
- Eventos masivos en espacios públicos (encendido de luces, caravanas, desfiles, ferias, conciertos al aire libre): si el texto dice que cortan o desvían calles, el tránsito o el transporte, categoria servicios y nivel medio (alto si es hoy), y el resumen dice qué calles, desde qué hora y hasta cuándo. Si no menciona cortes pero es hoy o mañana y trae lugar y hora, categoria comunidad y nivel medio. Si es más adelante o no trae lugar ni hora, comunidad e informativo. Nunca supongas cortes que el texto no dice.
- puntajes de 1 a 5:
  - urgencia: 5 hay que actuar ahora, 4 hoy, 3 en los próximos días, 2 en semanas, 1 no pide nada.
  - alcance: a cuántas personas esto les cambia algo o les pide algo. 5 toda la región, 4 una comuna completa o más, 3 varios sectores o barrios, 2 un sector, una calle o un grupo, 1 pocas personas. Si no le cambia nada a nadie (una ceremonia, un balance, un reconocimiento), 1.
- comunas: ids de esta lista donde ocurre o a las que afecta, no las que se nombran de paso (en "vecinos de Puerto Montt viajan a Osorno por el corte de agua", solo osorno). comunas_detectadas: las que encontró el buscador de lugares, que conoce sectores, rutas y calles (Rahue es Osorno, Alerce es Puerto Montt); confírmalas o corrígelas con el texto. Lista: ${COMUNAS.map((c) => `${c.id} (${c.nombre})`).join(', ')}.
- titulo: ${TITLE_RULE}
- resumen: ${SUMMARY_RULE}
- Si solo_titulo es true, resumen es "" (vacío): no hay más información que el título y no se repite con otras palabras. El titulo sigue la regla del titulo usando solo lo que dice el título original; puedes agregar la comuna solo si está en comunas_detectadas. No agregues horas, plazos, cifras ni causas que el título no diga.
- cita_oficial: una instrucción que una autoridad o el servicio afectado (Senapred, Carabineros, Bomberos, Conaf, Seremi, municipio, Suralis, SAESA, Armada) da a la gente sobre qué hacer: evacuar, hervir el agua, evitar una ruta, acudir a un punto de abastecimiento (por ejemplo "Evacuar la ribera del río Lenca"). Copiada tal cual del texto, una sola frase, sin comillas; si el texto la cuenta ("Suralis recomendó dejar correr el agua unos momentos antes de tomarla"), copia solo la instrucción ("dejar correr el agua unos momentos antes de tomarla"). Declaraciones, opiniones o balances no son instrucciones: null. Si el texto no trae una instrucción, null.
- vigente_desde y vigente_hasta: solo para algo que empieza y termina (un corte, una alerta, una calle cerrada, una restricción): cuándo empieza y cuándo termina, si el texto lo dice. Hora de Chile, formato "AAAA-MM-DDTHH:MM" sin zona horaria (por ejemplo "2026-12-08T09:00"). Si solo dice el día: vigente_desde a las 00:00 y vigente_hasta a las 23:59 de ese día. Si dice solo el inicio o solo el fin, el otro es null. Un alza, un plazo, un anuncio o un proyecto: los dos null.
- efecto_regional: solo para elementos con alcance "nacional"; en el resto, null.
- tipo_evento: si el elemento trata de un incidente real que está pasando o acaba de pasar en un lugar y que termina (un incendio, un corte de luz o de agua no programado, una ruta cortada, una alerta declarada por la autoridad, un volcán, un temporal con daños), su tipo: incendio, alerta, corte_luz, corte_agua, ruta, volcan, clima u otro. No son eventos (van como "ninguno"): pronósticos, medidas preventivas, la llegada de recursos, planes, inspecciones, advertencias generales ("Pronostican lluvias", "Delegan acciones preventivas ante el calor", "Llega avión de Conaf", "Alertan por cicuta"). Los cortes programados, avisos, trámites y el resto: "ninguno". Una nota sobre un evento abierto lleva el tipo de ese evento, aunque solo cuente sus consecuencias.
- estado_evento: si tipo_evento no es "ninguno", lo que dice la fuente sobre cómo está el incidente: en_curso solo si la fuente dice que sigue (sigue, aún sin agua, se extiende), seguimiento (controlado, el servicio ya está volviendo, con restricción, alerta rebajada) o finalizado solo si la fuente dice explícitamente que el incidente terminó (incendio controlado, apagado o extinguido; suministro repuesto o normalizado; ruta habilitada; alerta cancelada). Un corte cuya reposición se extiende, se atrasa o tiene nuevo plazo sigue en_curso: todavía no se arregla. Una nota que no dice cómo está el incidente (una investigación, compensaciones, críticas, una querella, un balance): null, y el estado no cambia. Si tipo_evento es "ninguno", null.
- evento_id: si el elemento es sobre uno de los eventos de la lista (mismo incidente, mismo lugar), su id; si no, null. Si el evento está finalizado, solo para notas posteriores sobre ese mismo incidente (una investigación, compensaciones, un balance); un incidente nuevo en el mismo lugar es otro evento (null). Si trae algo nuevo sobre ese evento (cambio de estado, nueva cifra, una instrucción, una acción de una autoridad), no la descartes como "repetida": publícala con ese evento_id. Solo es "repetida" si no agrega nada.
- relacionadas: si tipo_evento no es "ninguno", los ids de las noticias ya publicadas que tratan del mismo incidente (mismo hecho y mismo lugar, aunque cuenten otro aspecto: la cifra de afectados, un sector, una extensión del plazo). Si no hay, [].`;

export interface OpenEvent {
  id: string;
  tipo: TipoEvento;
  titulo: string;
  comunas: string[];
  estado: EstadoEvento;
}

export interface PublishedTitle {
  id: string;
  titulo: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Publication time on the Chile clock: the rules talk about "hoy" and "mañana" in Chile. */
export function chileStamp(iso: string): string {
  const c = chileClock(new Date(iso));
  return `${c.anho}-${pad(c.mes)}-${pad(c.dia)} ${pad(c.hora)}:${pad(c.minuto)} (hora de Chile)`;
}

const TODAY_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** "Ahora en Chile: domingo, 6 de diciembre de 2026, 18:46." */
export const nowLine = (now: Date): string => `Ahora en Chile: ${TODAY_FORMAT.format(now)}.`;

/** `now` tells the AI what "hoy", "mañana" or "el martes" mean. */
export function buildPrompt(items: Candidato[], published: PublishedTitle[], open: OpenEvent[] = [], now = new Date()): string {
  const lines = items.map((c) =>
    JSON.stringify({
      id: c.id,
      fuente: c.fuente.nombre,
      medio: c.medio,
      alcance: c.alcance,
      publicado_en: chileStamp(c.publicado_en),
      titulo: c.titulo,
      texto: c.texto,
      solo_titulo: c.texto.trim() === '',
      comunas_detectadas: c.comunas,
    }),
  );
  const national = items.some((c) => c.alcance === 'nacional')
    ? '\nPara los elementos con alcance "nacional", efecto_regional: responde true solo si cambia algo práctico para alguien en Los Lagos en los próximos 7 días, o trae un plazo o una fecha concreta (postular a un bono hasta el 31, un alza desde enero, un paro que corta rutas, el día de una elección). Una pelea, una declaración o una encuesta es false. Si es false, descartar con motivo "sin_efecto_regional".\n'
    : '';
  const already = published.length
    ? `Ya publicadas en las últimas 48 horas (para detectar repetidas):\n${published.map((p) => `${p.id}: ${p.titulo}`).join('\n')}\n`
    : 'No hay noticias publicadas en las últimas 48 horas.\n';
  const events = open.length
    ? `Eventos abiertos y terminados en las últimas 48 horas:\n${open.map((e) => `${e.id} [${e.tipo}, ${e.estado}] ${e.titulo} (${e.comunas.join(', ') || 'región'})`).join('\n')}\n`
    : 'No hay eventos abiertos.\n';
  return `${nowLine(now)}\n${already}${events}${national}\nElementos a revisar (uno por línea, JSON):\n${lines.join('\n')}\n\nDevuelve un resultado por cada id.`;
}

export interface AiResult {
  id: string;
  descartar: boolean;
  motivo: (typeof MOTIVOS)[number] | null;
  /** Written reason of a discard, kept in the AI log only (never published). */
  porque: string | null;
  repetida_de: string | null;
  categoria: Categoria;
  nivel: Nivel;
  puntajes: Puntajes;
  comunas: string[];
  efecto_regional: boolean | null;
  titulo: string;
  resumen: string;
  cita_oficial: string | null;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  tipo_evento: TipoEvento | 'ninguno';
  estado_evento: EstadoEvento | null;
  evento_id: string | null;
  /** Published news about the same incident. */
  relacionadas: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && list.includes(v as T);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const clamp = (v: unknown): number => Math.min(5, Math.max(1, Math.round(typeof v === 'number' ? v : 1)));

/**
 * Validates the model output. Anything malformed is dropped, so the candidate is retried next run.
 * `soloTitulo` lists the ids sent without text: for them an empty summary is valid.
 */
/** "2026-12-08T09:00" is Chile time (the servers run in UTC); a time with a zone is taken as it is. */
function aiTime(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(v.trim());
  if (m) return chileTimeToIso(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseAiResponse(raw: unknown, ids: string[], soloTitulo: Set<string> = new Set()): Map<string, AiResult> {
  const out = new Map<string, AiResult>();
  if (!isObj(raw) || !Array.isArray(raw.items)) return out;
  const wanted = new Set(ids);
  for (const it of raw.items) {
    if (!isObj(it) || typeof it.id !== 'string' || !wanted.has(it.id)) continue;
    if (typeof it.descartar !== 'boolean' || !oneOf(CATEGORIAS, it.categoria) || !oneOf(NIVELES, it.nivel)) continue;
    // Damaged text is no valid answer: the item is sent again in the next run.
    if (isDamaged(it.titulo) || isDamaged(it.resumen)) continue;
    const titulo = aiText(it.titulo);
    const resumen = aiText(it.resumen);
    if (!it.descartar && (!titulo || (!resumen && !soloTitulo.has(it.id)))) continue;
    const p = isObj(it.puntajes) ? it.puntajes : {};
    out.set(it.id, {
      id: it.id,
      descartar: it.descartar,
      motivo: oneOf(MOTIVOS, it.motivo) ? it.motivo : null,
      porque: aiText(it.porque),
      repetida_de: strOrNull(it.repetida_de),
      categoria: it.categoria,
      nivel: it.nivel,
      puntajes: { urgencia: clamp(p.urgencia), alcance: clamp(p.alcance) },
      comunas: Array.isArray(it.comunas) ? it.comunas.filter((c): c is string => typeof c === 'string' && COMUNA_IDS.has(c)) : [],
      efecto_regional: typeof it.efecto_regional === 'boolean' ? it.efecto_regional : null,
      titulo: titulo ?? '',
      resumen: resumen ?? '',
      cita_oficial: aiText(it.cita_oficial),
      vigente_desde: aiTime(it.vigente_desde),
      vigente_hasta: aiTime(it.vigente_hasta),
      tipo_evento: oneOf(TIPOS_EVENTO, it.tipo_evento) ? it.tipo_evento : 'ninguno',
      estado_evento: oneOf(ESTADOS_EVENTO, it.estado_evento) ? it.estado_evento : null,
      evento_id: strOrNull(it.evento_id),
      relacionadas: Array.isArray(it.relacionadas) ? it.relacionadas.filter((x): x is string => typeof x === 'string' && x !== '') : [],
    });
  }
  return out;
}
