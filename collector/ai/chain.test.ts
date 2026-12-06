import { describe, expect, it } from 'vitest';
import { type AiClient, RetryLaterError } from './client.ts';
import { createAiChain, providersFromEnv } from './chain.ts';
import { createOpenAiCompatibleClient } from './openai-compatible.ts';

const REQ = { system: 'sys', prompt: 'p', schema: { type: 'object' } };

function fake(answers: (unknown | Error)[]) {
  let calls = 0;
  const client: AiClient = {
    async json() {
      const a = answers[Math.min(calls++, answers.length - 1)];
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return { client, calls: () => calls };
}

describe('createAiChain', () => {
  it('uses the first provider while it answers', async () => {
    const a = fake([{ ok: 'a' }]);
    const b = fake([{ ok: 'b' }]);
    const chain = createAiChain([{ nombre: 'gemini', client: a.client }, { nombre: 'groq', client: b.client }]);
    expect(await chain.json(REQ)).toEqual({ ok: 'a' });
    expect(b.calls()).toBe(0);
    expect(chain.uso()).toEqual({ gemini: 1 });
  });

  it('moves to the next provider when one runs out of quota, and does not go back to it in the same run', async () => {
    const a = fake([new RetryLaterError('quota')]);
    const b = fake([{ ok: 'b' }]);
    const chain = createAiChain([{ nombre: 'gemini', client: a.client }, { nombre: 'groq', client: b.client }]);
    expect(await chain.json(REQ)).toEqual({ ok: 'b' });
    expect(await chain.json(REQ)).toEqual({ ok: 'b' });
    expect(a.calls()).toBe(1);
    expect(chain.uso()).toEqual({ groq: 2 });
    expect(chain.agotados()).toEqual(['gemini']);
  });

  it('tries the next provider for a call that fails otherwise, but keeps the failing one for later calls', async () => {
    const a = fake([new Error('bad request'), { ok: 'a' }]);
    const b = fake([{ ok: 'b' }]);
    const chain = createAiChain([{ nombre: 'gemini', client: a.client }, { nombre: 'groq', client: b.client }]);
    expect(await chain.json(REQ)).toEqual({ ok: 'b' });
    expect(await chain.json(REQ)).toEqual({ ok: 'a' });
  });

  it('skips for the rest of the run a provider that failed twice in a row, so a broken model does not cost every call', async () => {
    const a = fake([new Error('model does not support json_schema')]);
    const b = fake([{ ok: 'b' }]);
    const chain = createAiChain([{ nombre: 'groq:x', client: a.client }, { nombre: 'openrouter:y', client: b.client }]);
    for (let i = 0; i < 4; i++) expect(await chain.json(REQ)).toEqual({ ok: 'b' });
    expect(a.calls()).toBe(2);
    expect(chain.agotados()).toEqual(['groq:x']);
  });

  it('names the provider and model in the error', async () => {
    const chain = createAiChain([{ nombre: 'groq:openai/gpt-oss-20b', client: fake([new Error('invalid json')]).client }]);
    await expect(chain.json(REQ)).rejects.toThrow('groq:openai/gpt-oss-20b: invalid json');
  });

  it('asks to retry later when every provider is out of quota', async () => {
    const chain = createAiChain([
      { nombre: 'gemini', client: fake([new RetryLaterError()]).client },
      { nombre: 'groq', client: fake([new RetryLaterError()]).client },
    ]);
    await expect(chain.json(REQ)).rejects.toBeInstanceOf(RetryLaterError);
  });

  it('reports the last real error when no provider could answer and some did not run out of quota', async () => {
    const chain = createAiChain([
      { nombre: 'gemini', client: fake([new RetryLaterError()]).client },
      { nombre: 'groq', client: fake([new Error('invalid json')]).client },
    ]);
    await expect(chain.json(REQ)).rejects.toThrow('groq: invalid json');
  });
});

describe('providersFromEnv', () => {
  it('builds the chain in quality order and skips providers without a key', () => {
    expect(providersFromEnv({ GEMINI_API_KEY: 'g' }).map((p) => p.nombre)).toEqual(['gemini:gemini-3.5-flash-lite']);
    expect(providersFromEnv({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', OPENROUTER_API_KEY: 'o' }).map((p) => p.nombre)).toEqual([
      'gemini:gemini-3.5-flash-lite',
      'groq:openai/gpt-oss-120b',
      'groq:openai/gpt-oss-20b',
      'openrouter:openrouter/free',
    ]);
  });

  it('takes the models from the environment, comma separated', () => {
    const env = { GROQ_API_KEY: 'q', GROQ_MODELS: 'a, b', GEMINI_MODEL: 'x' };
    expect(providersFromEnv(env).map((p) => p.nombre)).toEqual(['groq:a', 'groq:b']);
    expect(providersFromEnv({ GEMINI_API_KEY: 'g', GEMINI_MODEL: 'x' }).map((p) => p.nombre)).toEqual(['gemini:x']);
  });

  it('is empty when there is no key', () => {
    expect(providersFromEnv({})).toEqual([]);
  });
});

describe('createOpenAiCompatibleClient', () => {
  function server(status: number, body: unknown) {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init: init! });
      return new Response(JSON.stringify(body), { status });
    };
    return { fetchFn: fetchFn as typeof fetch, sent };
  }
  const ok = (content: string) => ({ choices: [{ message: { content } }] });

  it('sends the system and user messages with the JSON schema, and parses the answer', async () => {
    const { fetchFn, sent } = server(200, ok('{"items":[]}'));
    const client = createOpenAiCompatibleClient({ baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'k', model: 'm', fetchFn });
    expect(await client.json(REQ)).toEqual({ items: [] });
    expect(sent[0]!.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((sent[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer k');
    expect(JSON.parse(sent[0]!.init.body as string)).toEqual({
      model: 'm',
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'p' }],
      response_format: { type: 'json_schema', json_schema: { name: 'respuesta', schema: { type: 'object' } } },
      temperature: 0.2,
    });
  });

  it('gives up on a request that takes too long, as a retry-later error', async () => {
    const hang = (async (_url: string, init?: RequestInit) =>
      new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))) as typeof fetch;
    const client = createOpenAiCompatibleClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchFn: hang, timeoutMs: 10 });
    await expect(client.json(REQ)).rejects.toBeInstanceOf(RetryLaterError);
  });

  it('accepts an answer wrapped in a markdown code block', async () => {
    const { fetchFn } = server(200, ok('```json\n{"a":1}\n```'));
    expect(await createOpenAiCompatibleClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchFn }).json(REQ)).toEqual({ a: 1 });
  });

  it('turns quota and overload answers into retry-later errors, and keeps other errors', async () => {
    for (const status of [429, 500, 502, 503]) {
      const { fetchFn } = server(status, { error: { message: 'busy' } });
      await expect(createOpenAiCompatibleClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchFn }).json(REQ)).rejects.toBeInstanceOf(RetryLaterError);
    }
    const { fetchFn } = server(400, { error: { message: 'model does not support json_schema' } });
    const err = createOpenAiCompatibleClient({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', fetchFn }).json(REQ);
    await expect(err).rejects.not.toBeInstanceOf(RetryLaterError);
    await expect(err).rejects.toThrow('HTTP 400: model does not support json_schema');
  });
});
