// Deno entry. FIRST DRAFT, not run in the offline build environment. Known gap: applyOne does several store calls per change; for production
// move it into ONE SQL function (so check, write and op log are a single transaction) before relying on it with several devices.
// Deploy WITH JWT verification on. Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (provided by Supabase), ALLOWED_ORIGIN.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleSync } from './handler.ts';

const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const store = {
  async getEntity(u, t, id) { const { data } = await db.from('sync_entities').select('version,deleted,record,seq').eq('user_id', u).eq('entity_type', t).eq('entity_id', id).maybeSingle(); return data ?? undefined; },
  async putEntity(u, t, id, row) { const { error } = await db.from('sync_entities').upsert({ user_id: u, entity_type: t, entity_id: id, ...row }); if (error) throw error; },
  async nextSeq(u) { const { data, error } = await db.rpc('next_sync_seq', { uid: u }); if (error) throw error; return Number(data); },
  async getOp(u, op) { const { data } = await db.from('sync_ops').select('result').eq('user_id', u).eq('operation_id', op).maybeSingle(); return data?.result; },
  async putOp(u, op, r) { const { error } = await db.from('sync_ops').upsert({ user_id: u, operation_id: op, result: r }); if (error) throw error; },
  async listSince(u, seq, limit) { const { data, error } = await db.from('sync_entities').select('entity_type,entity_id,version,deleted,record,seq').eq('user_id', u).gt('seq', seq).order('seq').limit(limit); if (error) throw error;
    return data.map((r) => ({ type: r.entity_type, id: r.entity_id, row: { version: r.version, deleted: r.deleted, record: r.record, seq: r.seq } })); },
};
function userIdFrom(req) { const h = req.headers.get('authorization') ?? ''; if (!h.startsWith('Bearer ')) return null;
  try { const p = JSON.parse(atob(h.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return typeof p.sub === 'string' ? p.sub : null; } catch { return null; } } // signature already verified by the platform
Deno.serve(async (req) => {
  const origin = Deno.env.get('ALLOWED_ORIGIN') ?? '', cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.headers.get('origin') !== origin) return new Response('Forbidden', { status: 403 });
  const path = new URL(req.url).pathname.replace(/^.*\/functions\/v1\/sync/, '') || '/', body = await req.json().catch(() => null);
  const out = await handleSync({ userId: userIdFrom(req), path, body }, store);
  return new Response(JSON.stringify(out.body), { status: out.status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
});
