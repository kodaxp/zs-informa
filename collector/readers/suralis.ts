import { chileTimeToIso } from '../config.ts';
import { fold } from '../text.ts';
import type { RawItem } from './types.ts';

/** Suralis localities in the Los Lagos region; the rest of its area is in Los Ríos. */
const LOCALIDADES_LOS_LAGOS = new Set(
  [
    'Achao', 'Alerce', 'Ancud', 'Calbuco', 'Castro', 'Chaitén', 'Chonchi', 'Corte Alto', 'Dalcahue', 'Fresia', 'Frutillar',
    'Futaleufú', 'Llanquihue', 'Los Muermos', 'Maullín', 'Osorno', 'Puerto Montt', 'Puerto Varas', 'Purranque', 'Quellón',
    'Río Negro', 'San Pablo',
  ].map(fold),
);

const LOWER_WORDS = new Set(['de', 'del', 'y', 'e', 'en', 'a']);

/** "VILLA LOS COLONOS" → "Villa Los Colonos": place names from ALL CAPS data. */
export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && LOWER_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** "SE ESTABLECE … NORMAL. 2-. NAVEGACION" → "Se establece … normal. 2-. Navegacion". */
export function sentenceCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[.!?]\s+)(\p{L})/gu, (_m, pre: string, letter: string) => pre + letter.toUpperCase());
}

/** Ends a sentence with a period when it has none. */
export const period = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

export const ddmmyyyy = (y: number, m: number, d: number) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;

interface Outage {
  idAviso?: unknown;
  nombreLocalidad?: unknown;
  tipoCorte?: unknown;
  fechaCorte?: unknown;
  horaInicio?: unknown;
  horaFin?: unknown;
  sectores?: unknown;
  motivo?: unknown;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const SECTOR_MAX = 60;

/** Title-sized sector: up to the first comma or street range ("desde … hasta …"), capped at a word. */
function shortSector(line: string): string {
  const head = line.split(/,|\s(?:desde|entre|hasta)\s/i)[0]!.trim();
  return head.length <= SECTOR_MAX ? head : head.slice(0, Math.max(head.lastIndexOf(' ', SECTOR_MAX), 0) || SECTOR_MAX);
}

function toItem(o: Outage): RawItem | null {
  const id = typeof o.idAviso === 'number' || typeof o.idAviso === 'string' ? String(o.idAviso) : '';
  const localidad = str(o.nombreLocalidad);
  const fecha = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(o.fechaCorte));
  if (!id || !fecha || !LOCALIDADES_LOS_LAGOS.has(fold(localidad))) return null;
  const [y, m, d] = [Number(fecha[1]), Number(fecha[2]), Number(fecha[3])];
  const inicio = /^(\d{1,2}):(\d{2})/.exec(str(o.horaInicio));
  const publicado = chileTimeToIso(y, m, d, inicio ? Number(inicio[1]) : 0, inicio ? Number(inicio[2]) : 0);
  if (!publicado) return null;

  const lineas = str(o.sectores).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const sector = titleCase(shortSector(lineas[0] ?? '')).replace(/^Sector /, 'sector ');
  const lugar = titleCase(localidad);
  const tipo = /no programad/i.test(str(o.tipoCorte)) ? 'no programado' : 'programado';
  const horario = inicio && str(o.horaFin) ? `, desde las ${str(o.horaInicio)} hasta las ${str(o.horaFin)}` : '';
  const partes = [`Corte de agua ${tipo} en ${lugar} (región de Los Lagos) el ${ddmmyyyy(y, m, d)}${horario}.`];
  if (lineas.length) partes.push(period(`Sectores: ${lineas.join('; ')}`));
  if (str(o.motivo)) partes.push(period(`Motivo: ${str(o.motivo)}`));
  return {
    titulo: sector ? `Corte de agua en ${sector}, ${lugar}` : `Corte de agua en ${lugar}`,
    texto: partes.join(' '),
    url: `https://www.suralis.cl/#corte/${id}`,
    publicado_en: publicado,
    medio: null,
  };
}

/** Suralis active water outages (`/api/suspension-suministro/cortes-activos`), only in Los Lagos communes. */
export function parseSuralis(json: string): RawItem[] {
  let outages: unknown;
  try {
    outages = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(outages)) return [];
  return outages.flatMap((o: Outage | null) => {
    const item = o && typeof o === 'object' ? toItem(o) : null;
    return item ? [item] : [];
  });
}
