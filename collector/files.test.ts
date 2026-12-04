import { describe, expect, it } from 'vitest';
import { chileDay } from './files.ts';

describe('chileDay', () => {
  it('uses the Chile calendar date, not UTC', () => {
    expect(chileDay(new Date('2026-12-05T02:00:00Z'))).toBe('2026-12-04');
    expect(chileDay(new Date('2026-12-05T04:00:00Z'))).toBe('2026-12-05');
  });
});
