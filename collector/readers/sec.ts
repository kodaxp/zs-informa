import { chileClock, chileTimeToIso } from '../config.ts';
import { fold } from '../text.ts';
import type { RawItem } from './types.ts';

/** Customers without power in a commune from which an outage is news (assumption A1). */
export const SEC_MIN_CLIENTES = 500;

interface Row {
  NOMBRE_REGION?: unknown;
  NOMBRE_COMUNA?: unknown;
  CLIENTES_AFECTADOS?: unknown;
  NOMBRE_EMPRESA?: unknown;
}

const pad = (n: number) => String(n).padStart(2, '0');
const slug = (s: string) => fold(s).trim().replace(/ /g, '-');

/**
 * SEC customers without power per commune (`ClientesAfectados/GetPorFecha`, asked for the Chile hour of the run).
 * One item per commune and Chile day: the url carries the day, so later hours of the same outage are duplicates.
 */
export function parseSec(json: string, now: Date): RawItem[] {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const c = chileClock(now);
  const day = `${c.anho}-${pad(c.mes)}-${pad(c.dia)}`;
  const publicado = chileTimeToIso(c.anho, c.mes, c.dia, c.hora, 0)!;
  const out: RawItem[] = [];
  for (const r of rows as (Row | null)[]) {
    if (!r || typeof r.NOMBRE_COMUNA !== 'string' || typeof r.NOMBRE_REGION !== 'string') continue;
    const clientes = r.CLIENTES_AFECTADOS;
    if (fold(r.NOMBRE_REGION) !== fold('Los Lagos') || typeof clientes !== 'number' || clientes < SEC_MIN_CLIENTES) continue;
    const comuna = r.NOMBRE_COMUNA.trim();
    const n = clientes.toLocaleString('es-CL');
    const empresa = typeof r.NOMBRE_EMPRESA === 'string' && r.NOMBRE_EMPRESA.trim() ? ` Empresa distribuidora: ${r.NOMBRE_EMPRESA.trim()}.` : '';
    out.push({
      titulo: `Corte de luz afecta a ${n} clientes en ${comuna}`,
      texto: `Según la SEC, a las ${pad(c.hora)}:00 hay ${n} clientes sin suministro eléctrico en ${comuna}, región de Los Lagos.${empresa}`,
      url: `https://www.sec.cl/#clientes-sin-luz/${slug(comuna)}/${day}`,
      publicado_en: publicado,
      medio: null,
    });
  }
  return out;
}
