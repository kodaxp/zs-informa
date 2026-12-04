import { GoogleGenAI } from '@google/genai';
import { type AiClient, RateLimitError } from './client.ts';

export const DEFAULT_MODEL = 'gemini-3.8-flash';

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
            temperature: 0.2,
          },
        });
        return JSON.parse(res.text ?? '');
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 429) throw new RateLimitError((err as Error).message);
        throw err;
      }
    },
  };
}
