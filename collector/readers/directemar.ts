import { chileTimeToIso } from '../config.ts';
import { fold } from '../text.ts';
import { ddmmyyyy, period, sentenceCase, titleCase } from './suralis.ts';
import type { RawItem } from './types.ts';

/** SITPORT bays in the Los Lagos region and the commune each one is in. */
const BAHIAS_LOS_LAGOS: Record<string, string> = Object.fromEntries(
  Object.entries({
    'Puerto Montt': 'Puerto Montt',
    'Bahía Chincui': 'Puerto Montt',
    'Canal Tenglo': 'Puerto Montt',
    'Lago Chapo': 'Puerto Montt',
    'Lago Llanquihue': 'Puerto Varas',
    'Lago Todos Los Santos': 'Puerto Varas',
    'Lago Rupanco': 'Puerto Octay',
    'Bahía de Calbuco': 'Calbuco',
    'Canal Chacao sector Pargua y Punta Coronel': 'Calbuco',
    'San Jose-Caicaen': 'Calbuco',
    'Bahía Maullín': 'Maullín',
    'Rada de Carelmapu': 'Maullín',
    'Ensenada Estaquilla': 'Los Muermos',
    'Cochamo': 'Cochamó',
    'Lago Tagua Tagua': 'Cochamó',
    'Canal Hornopirén': 'Hualaihué',
    'Canal Cholgo': 'Hualaihué',
    'Estero Comau': 'Hualaihué',
    'Estero Pichicolo': 'Hualaihué',
    'Ensenada Hualaihué': 'Hualaihué',
    'Ensenada Rolecha': 'Hualaihué',
    'Chaitén': 'Chaitén',
    'Sector Ayacara': 'Chaitén',
    'Sector Buill': 'Chaitén',
    'Castro': 'Castro',
    'Bahía Quellón': 'Quellón',
    'Bahía Ancud y Canal Chacao': 'Ancud',
    'Bahía Ancud': 'Ancud',
    'Canal Chacao': 'Ancud',
    'Chonchi': 'Chonchi',
    'Puerto Quemchi': 'Quemchi',
    'Achao': 'Quinchao',
    'Chequian': 'Quinchao',
    'Queilen': 'Queilén',
    'Canal Dalcahue': 'Dalcahue',
    'Puqueldón (Isla Lemuy)': 'Puqueldón',
  }).map(([bahia, comuna]) => [fold(bahia), comuna]),
);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

interface Restriccion {
  IDRestriccion?: unknown;
  GLBahia?: unknown;
  FCinicio?: unknown;
  MotivoRestriccion?: unknown;
  Observacion?: unknown;
  Detalle?: unknown;
}

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

function toItem(r: Restriccion): RawItem | null {
  const id = typeof r.IDRestriccion === 'number' || typeof r.IDRestriccion === 'string' ? String(r.IDRestriccion) : '';
  const bahia = str(r.GLBahia);
  const comuna = BAHIAS_LOS_LAGOS[fold(bahia)];
  // "06 Dec 2026 10:48:00:000", Chile time.
  const f = /^(\d{1,2}) ([a-z]{3}) (\d{4}) (\d{2}):(\d{2})/i.exec(str(r.FCinicio));
  const mes = f ? MONTHS.indexOf(f[2]!.toLowerCase()) + 1 : 0;
  if (!id || !comuna || !f || !mes) return null;
  const [y, d, hh, mm] = [Number(f[3]), Number(f[1]), f[4]!, f[5]!];
  const publicado = chileTimeToIso(y, mes, d, Number(hh), Number(mm));
  if (!publicado) return null;

  const motivo = str(r.MotivoRestriccion).toLowerCase();
  const detalle = str(r.Detalle).replace(/^-$/, '');
  const partes = [str(r.Observacion), detalle].filter(Boolean).map((p) => period(sentenceCase(p)));
  partes.push(`Vigente desde el ${ddmmyyyy(y, mes, d)} a las ${hh}:${mm} (comuna de ${comuna}, región de Los Lagos).`);
  return {
    titulo: `Restricción en el puerto de ${titleCase(bahia)}${motivo ? `: ${motivo}` : ''}`,
    texto: partes.join(' '),
    url: `https://sitport.directemar.cl/#restriccion/${id}`,
    publicado_en: publicado,
    medio: null,
  };
}

/** Directemar SITPORT port restrictions (`consultaRestricciones`), only for Los Lagos bays. */
export function parseDirectemar(json: string): RawItem[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const rows = (data as { recordsets?: unknown[] } | null)?.recordsets?.[0];
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r: Restriccion | null) => {
    const item = r && typeof r === 'object' ? toItem(r) : null;
    return item ? [item] : [];
  });
}
