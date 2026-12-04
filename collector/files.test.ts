import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chileDay, isOlderDayFile, rewriteNews } from './files.ts';

describe('chileDay', () => {
  it('uses the Chile calendar date, not UTC', () => {
    expect(chileDay(new Date('2026-12-05T02:00:00Z'))).toBe('2026-12-04');
    expect(chileDay(new Date('2026-12-05T04:00:00Z'))).toBe('2026-12-05');
  });
});

describe('isOlderDayFile', () => {
  const now = new Date('2026-12-04T15:00:00Z');
  it('marks daily files older than the kept days, and ignores other names', () => {
    expect(isOlderDayFile('2026-12-01.json', now, 3)).toBe(true);
    expect(isOlderDayFile('2026-12-02.json', now, 3)).toBe(false);
    expect(isOlderDayFile('2026-12-04.json', now, 3)).toBe(false);
    expect(isOlderDayFile('notas.json', now, 3)).toBe(false);
  });
});

describe('rewriteNews', () => {
  it('replaces the news with the same id in the daily files and leaves the rest untouched', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zs-news-'));
    try {
      writeFileSync(join(dir, '2026-12-03.json'), JSON.stringify([{ id: 'a', evento_id: null }]));
      writeFileSync(join(dir, '2026-12-04.json'), JSON.stringify([{ id: 'b', evento_id: null }, { id: 'c', evento_id: null }]));
      const changed = rewriteNews(pathToFileURL(`${dir}/`), [{ id: 'c', evento_id: 'e-1' }] as never);
      expect(changed).toEqual(['2026-12-04.json']);
      expect(JSON.parse(readFileSync(join(dir, '2026-12-04.json'), 'utf8'))).toEqual([{ id: 'b', evento_id: null }, { id: 'c', evento_id: 'e-1' }]);
      expect(JSON.parse(readFileSync(join(dir, '2026-12-03.json'), 'utf8'))).toEqual([{ id: 'a', evento_id: null }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
