// AI port: the summarize step depends on this interface, not on a vendor SDK.

export interface AiRequest {
  system: string;
  prompt: string;
  /** JSON Schema of the expected answer. */
  schema: unknown;
}

export interface AiClient {
  /** Returns the parsed JSON answer. Throws RateLimitError when the quota is exhausted. */
  json(request: AiRequest): Promise<unknown>;
}

export class RateLimitError extends Error {
  constructor(message = 'AI rate limit reached') {
    super(message);
    this.name = 'RateLimitError';
  }
}
