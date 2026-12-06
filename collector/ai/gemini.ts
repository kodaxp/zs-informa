import { GoogleGenAI } from '@google/genai';
import { type AiClient, RetryLaterError, TEMPERATURE } from './client.ts';

// Verified on 4 Dec 2026 with a free-tier key: 3.7 and 3.8 flash answered 503 (high demand),
// 2.5 flash is no longer available to new users.
// Flash-Lite: its free tier allows 500 requests a day, enough for a run every 10 minutes.
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

/** Quota (429) and overload (503) mean "try later", not "this item failed". */
export function toAiError(err: unknown): unknown {
  const status = (err as { status?: number }).status;
  if (status === 429 || status === 503) return new RetryLaterError((err as Error).message);
  return err;
}

/** Gemini adapter (Gemini Developer API, free tier). The key comes from GEMINI_API_KEY. */
export function createGeminiClient(apiKey: string, model = DEFAULT_MODEL): AiClient {
  const ai = new GoogleGenAI({ apiKey });
  return {
    async json({ system, prompt, schema }) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: system,
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            temperature: TEMPERATURE,
          },
        });
        return JSON.parse(res.text ?? '');
      } catch (err) {
        throw toAiError(err);
      }
    },
  };
}
