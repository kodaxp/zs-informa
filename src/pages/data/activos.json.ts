import type { APIRoute } from 'astro';
import { activos } from '../../lib/data';

// Published as /data/activos.json so open clients can poll for new data.
export const GET: APIRoute = () =>
  new Response(JSON.stringify(activos), { headers: { 'Content-Type': 'application/json' } });
