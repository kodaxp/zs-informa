/** What every reader returns (spec section 3, step 1): text, title, date, link. The source is added by the pipeline. */
export interface RawItem {
  titulo: string;
  texto: string;
  url: string;
  /** ISO 8601 (UTC). */
  publicado_en: string;
  /** Outlet name when the feed aggregates several (Google News), else null. */
  medio: string | null;
}

export function toIso(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
