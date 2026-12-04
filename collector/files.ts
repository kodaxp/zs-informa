// File helpers shared by the collector and summarize commands.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { TIME_ZONE } from '../src/domain/feed.ts';

export const DATA = new URL('../data/', import.meta.url);
export const ESTADO = new URL('estado/', DATA);
export const ENTRADA = new URL('entrada/', DATA);
export const NOTICIAS = new URL('noticias/', DATA);
export const EVENTOS = new URL('eventos/', DATA);

export const readJson = <T>(url: URL, fallback: T): T =>
  existsSync(url) ? (JSON.parse(readFileSync(url, 'utf8')) as T) : fallback;

export function writeJson(url: URL, value: unknown): void {
  mkdirSync(new URL('.', url), { recursive: true });
  writeFileSync(url, JSON.stringify(value, null, 2) + '\n');
}

/** Chile calendar date (AAAA-MM-DD) of an instant. */
export const chileDay = (d: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(d);

/** Daily files (AAAA-MM-DD.json) of the last `days` Chile days, oldest first, that exist. */
export function recentDayFiles(dir: URL, now: Date, days: number): URL[] {
  const wanted = new Set(Array.from({ length: days }, (_, i) => `${chileDay(new Date(now.getTime() - i * 86_400_000))}.json`));
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => wanted.has(f))
    .sort()
    .map((f) => new URL(f, dir));
}

/** Every JSON file in a directory (for data/eventos/). */
export function allJsonFiles(dir: URL): URL[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => new URL(f, dir));
}

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

/** True for a daily file (AAAA-MM-DD.json) older than the last `keepDays` Chile days. */
export function isOlderDayFile(name: string, now: Date, keepDays: number): boolean {
  if (!DAY_FILE.test(name)) return false;
  const oldestKept = chileDay(new Date(now.getTime() - (keepDays - 1) * 86_400_000));
  return name.slice(0, 10) < oldestKept;
}

/** Deletes daily files older than the last `keepDays` Chile days. Returns the deleted names. */
export function pruneDayFiles(dir: URL, now: Date, keepDays: number): string[] {
  if (!existsSync(dir)) return [];
  const old = readdirSync(dir).filter((f) => isOlderDayFile(f, now, keepDays));
  for (const f of old) rmSync(new URL(f, dir));
  return old;
}

/** Replaces published news by id in the daily files (for example when they join an event). Returns the files it rewrote. */
export function rewriteNews(dir: URL, updated: { id: string }[]): string[] {
  if (!updated.length || !existsSync(dir)) return [];
  const byId = new Map(updated.map((n) => [n.id, n]));
  const changed: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const file = new URL(f, dir);
    const items = readJson<{ id: string }[]>(file, []);
    if (!items.some((n) => byId.has(n.id))) continue;
    writeJson(file, items.map((n) => byId.get(n.id) ?? n));
    changed.push(f);
  }
  return changed;
}

/** Deletes the files of events merged into another one. */
export function removeEvents(dir: URL, ids: string[]): void {
  for (const id of ids) rmSync(new URL(`${id}.json`, dir), { force: true });
}

/**
 * Keeps old event links working: maps each merged id to the page that replaces it ("evento/<id>/").
 * An old entry that pointed to an event merged now is pointed further.
 */
export function recordMerges(file: URL, fusiones: Record<string, string>): void {
  if (!Object.keys(fusiones).length) return;
  const target = (id: string) => `evento/${id}/`;
  const prev = readJson<Record<string, string>>(file, {});
  const next: Record<string, string> = {};
  for (const [old, path] of Object.entries(prev)) {
    const id = path.match(/^evento\/([^/]+)\/$/)?.[1];
    next[old] = id && fusiones[id] ? target(fusiones[id]!) : path;
  }
  for (const [old, kept] of Object.entries(fusiones)) next[old] = target(kept);
  writeJson(file, next);
}
