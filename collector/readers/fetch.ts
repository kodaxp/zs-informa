const USER_AGENT = 'ZSInforma/0.1 (+https://kodaxp.github.io/zs-informa/)';
const TIMEOUT_MS = 20_000;

export type FetchText = (url: string) => Promise<string>;

/** GET a URL as text with a timeout; throws on HTTP errors so the pipeline can record source health. */
export const fetchText: FetchText = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};
