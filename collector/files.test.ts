import { describe, expect, it } from 'vitest';
import { chileDay, isOlderDayFile } from './files.ts';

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
