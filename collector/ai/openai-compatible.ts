import { type AiClient, RetryLaterError, TEMPERATURE } from './client.ts';

// Adapter for providers with the OpenAI chat completions API (Groq, OpenRouter).
// Structured output uses `response_format: json_schema` in best-effort mode: the schema has optional
// fields, which strict mode does not accept. The answer is still validated by `parseAiResponse`.

export interface OpenAiCompatibleOptions {
  /** API root, for example `https://api.groq.com/openai/v1`. */
  baseUrl: string;
  apiKey: string;
  model: string;
  fetchFn?: typeof fetch;
  /** A request that takes longer is dropped as "try another provider" (default 60 s). */
  timeoutMs?: number;
}

/** Quota (429) and server errors (5xx) mean "try later" or "try another provider", not "this item failed". */
const RETRY_LATER = (status: number) => status === 429 || status >= 500;

/** Some models wrap the JSON in a markdown code block. */
const unfence = (text: string) => text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

export function createOpenAiCompatibleClient({ baseUrl, apiKey, model, fetchFn = fetch, timeoutMs = 60_000 }: OpenAiCompatibleOptions): AiClient {
  return {
    async json({ system, prompt, schema }) {
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'respuesta', schema } },
          temperature: TEMPERATURE,
        }),
      }).catch((err: unknown) => {
        if (err instanceof Error && err.name === 'TimeoutError') throw new RetryLaterError(`timeout after ${timeoutMs} ms`);
        throw err;
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        choices?: { message?: { content?: string } }[];
      };
      if (!res.ok) {
        const message = `HTTP ${res.status}: ${body.error?.message ?? res.statusText}`;
        throw RETRY_LATER(res.status) ? new RetryLaterError(message) : new Error(message);
      }
      return JSON.parse(unfence(body.choices?.[0]?.message?.content ?? ''));
    },
  };
}
