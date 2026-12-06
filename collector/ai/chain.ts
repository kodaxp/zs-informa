import { type AiClient, type AiRequest, RetryLaterError } from './client.ts';
import { createGeminiClient, DEFAULT_MODEL } from './gemini.ts';
import { createOpenAiCompatibleClient } from './openai-compatible.ts';

// Free tiers are small, so the summarize step chains several providers: when one runs out of quota,
// the next one answers. Providers are ordered by quality; the first one answers whenever it can.

export interface Provider {
  /** `provider:model`, shown in the run report. */
  nombre: string;
  client: AiClient;
}

export interface AiChain extends AiClient {
  /** Answers per provider in this run. */
  uso(): Record<string, number>;
  /** Providers skipped for the rest of this run: out of quota, or failing call after call. */
  agotados(): string[];
}

/** A provider that fails this many calls in a row (not by quota) is broken for this run: wrong model, bad answers. */
const MAX_FAILURES_IN_A_ROW = 2;

export function createAiChain(providers: Provider[]): AiChain {
  const exhausted = new Set<string>();
  const used: Record<string, number> = {};
  const failures: Record<string, number> = {};
  return {
    async json(request: AiRequest) {
      let lastError: Error | null = null;
      for (const p of providers) {
        if (exhausted.has(p.nombre)) continue;
        try {
          const answer = await p.client.json(request);
          used[p.nombre] = (used[p.nombre] ?? 0) + 1;
          failures[p.nombre] = 0;
          return answer;
        } catch (err) {
          // Out of quota: skip it for the rest of the run. Any other failure (a bad answer, a model that
          // rejects the request) moves this call to the next provider, and repeated ones skip it too.
          if (err instanceof RetryLaterError) {
            exhausted.add(p.nombre);
            continue;
          }
          lastError = new Error(`${p.nombre}: ${err instanceof Error ? err.message : String(err)}`);
          failures[p.nombre] = (failures[p.nombre] ?? 0) + 1;
          if (failures[p.nombre]! >= MAX_FAILURES_IN_A_ROW) exhausted.add(p.nombre);
        }
      }
      throw lastError ?? new RetryLaterError('every AI provider is out of quota');
    },
    uso: () => ({ ...used }),
    agotados: () => [...exhausted],
  };
}

// Groq: each model has its own daily quota, so two models double it. Only these two production
// models accept json_schema (console.groq.com/docs/structured-outputs, checked 6 Dec 2026).
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
// OpenRouter: the daily quota is shared by all free models, so one entry is enough. Its free router
// picks a free model that supports the requested features (structured output).
export const OPENROUTER_MODELS = ['openrouter/free'];

const list = (value: string | undefined, fallback: string[]) =>
  value ? value.split(',').map((m) => m.trim()).filter(Boolean) : fallback;

/** The provider chain from the environment; a provider without its key is left out. */
export function providersFromEnv(env: Record<string, string | undefined>): Provider[] {
  const providers: Provider[] = [];
  if (env.GEMINI_API_KEY) {
    const model = env.GEMINI_MODEL || DEFAULT_MODEL;
    providers.push({ nombre: `gemini:${model}`, client: createGeminiClient(env.GEMINI_API_KEY, model) });
  }
  const compatible = [
    { id: 'groq', key: env.GROQ_API_KEY, models: list(env.GROQ_MODELS, GROQ_MODELS), baseUrl: 'https://api.groq.com/openai/v1' },
    { id: 'openrouter', key: env.OPENROUTER_API_KEY, models: list(env.OPENROUTER_MODELS, OPENROUTER_MODELS), baseUrl: 'https://openrouter.ai/api/v1' },
  ];
  for (const { id, key, models, baseUrl } of compatible) {
    if (!key) continue;
    for (const model of models) {
      providers.push({ nombre: `${id}:${model}`, client: createOpenAiCompatibleClient({ baseUrl, apiKey: key, model }) });
    }
  }
  return providers;
}
