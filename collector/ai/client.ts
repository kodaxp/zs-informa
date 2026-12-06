// AI port: the summarize step depends on this interface, not on a vendor SDK.

export interface AiRequest {
  system: string;
  prompt: string;
  /** JSON Schema of the expected answer. */
  schema: unknown;
}

export interface AiClient {
  /** Returns the parsed JSON answer. Throws RetryLaterError when the quota is exhausted or the model is overloaded. */
  json(request: AiRequest): Promise<unknown>;
}

/** The AI cannot answer now (quota or overload); the run stops and the items wait for the next one. */
/** Same answer for the same news: classification and summaries are not creative work. */
export const TEMPERATURE = 0;

export class RetryLaterError extends Error {
  constructor(message = 'AI unavailable, retry later') {
    super(message);
    this.name = 'RetryLaterError';
  }
}
