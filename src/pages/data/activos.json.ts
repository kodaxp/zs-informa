import type { APIRoute } from 'astro';
import { activos } from '../../lib/data';
import { contentVersion } from '../../domain/feed';

// Published as /data/activos.json so open clients can poll for new data.
export const GET: APIRoute = () =>
  new Response(JSON.stringify({ ...activos, version: contentVersion(activos) }), { headers: { 'Content-Type': 'application/json' } });
