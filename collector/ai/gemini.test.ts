import { describe, expect, it } from 'vitest';
import { RetryLaterError } from './client.ts';
import { toAiError } from './gemini.ts';

describe('toAiError', () => {
  it('turns quota (429) and overload (503) into retry-later errors', () => {
    expect(toAiError(Object.assign(new Error('quota'), { status: 429 }))).toBeInstanceOf(RetryLaterError);
    expect(toAiError(Object.assign(new Error('high demand'), { status: 503 }))).toBeInstanceOf(RetryLaterError);
  });

  it('keeps other errors as they are', () => {
    const err = Object.assign(new Error('bad request'), { status: 400 });
    expect(toAiError(err)).toBe(err);
  });
});
