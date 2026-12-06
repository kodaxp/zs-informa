const USER_AGENT = 'ZSInforma/0.1 (+https://kodaxp.github.io/zs-informa/)';
const TIMEOUT_MS = 20_000;

/** Request options for a POST feed; a GET passes none. */
export interface FetchInit {
  method: 'POST';
  body: string;
  headers: Record<string, string>;
}

export type FetchText = (url: string, init?: FetchInit) => Promise<string>;

/** GET (or POST) a URL as text with a timeout; throws on HTTP errors so the pipeline can record source health. */
export const fetchText: FetchText = async (url, init) => {
  const res = await fetch(url, {
    method: init?.method,
    body: init?.body,
    headers: { ...init?.headers, 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};
