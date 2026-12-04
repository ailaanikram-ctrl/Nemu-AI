// Deno entry for Supabase Edge Functions. NOT type-checked or run in the offline build environment: test it after deploying.
// Deploy WITH JWT verification on (the default): `supabase functions deploy qwen-interpret`.
// Secrets: AI_API_KEY, AI_BASE_URL (https, OpenAI-compatible), AI_MODEL, ALLOWED_ORIGIN. The key is never returned or logged.
// @ts-nocheck
import { handleQwenRequest } from './handler.ts';

const hits = new Map<string, number[]>();
function userIdFrom(req: Request): string | null {
  const h = req.headers.get('authorization') ?? ''; if (!h.startsWith('Bearer ')) return null;
  try { const p = JSON.parse(atob(h.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return typeof p.sub === 'string' ? p.sub : null; } catch { return null; } // signature already verified by the platform
}
Deno.serve(async (req) => {
  const origin = Deno.env.get('ALLOWED_ORIGIN') ?? '', cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const out = await handleQwenRequest({ method: req.method, origin: req.headers.get('origin'), userId: userIdFrom(req), body: await req.text() }, {
    allowedOrigin: origin, rateLimit: { perMinute: 30, hits }, log: (e) => console.log(JSON.stringify(e)),
    callProvider: async (messages, o) => {
      const base = (Deno.env.get('AI_BASE_URL') ?? '').replace(/\/$/, ''), key = Deno.env.get('AI_API_KEY') ?? '', model = Deno.env.get('AI_MODEL') ?? '';
      if (!base.startsWith('https://') || !key || !model) throw new Error('not_configured');
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), o.timeoutMs);
      try {
        const r = await fetch(base + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, temperature: 0, response_format: { type: 'json_object' }, messages }), signal: ctl.signal });
        if (!r.ok) throw new Error('provider_' + r.status);
        return (await r.json())?.choices?.[0]?.message?.content ?? '';
      } finally { clearTimeout(t); }
    } });
  return new Response(JSON.stringify(out.body), { status: out.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
});
