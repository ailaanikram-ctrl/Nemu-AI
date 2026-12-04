// Server side of sync (blueprint 16). Pure logic over a ServerStore so it can be tested; the Postgres store is supplied by the Deno entry.
// Rules: every row is keyed by the signed-in user (no cross-user reads or writes), writes are idempotent by operationId,
// stale writes become conflicts (never overwritten), deletions are tombstones, pulls use a monotonic per-user cursor.
import { SCHEMAS } from '../../../src/domain/schemas.ts';
import { ENTITY_STORE, isEntityType } from '../../../src/sync/sync-types.ts';
import type { Change, PushMutation, PushResult } from '../../../src/sync/sync-types.ts';
import { isUuid } from '../../../src/utils/ids.ts';

export interface ServerRow { version: number; deleted: boolean; record: unknown | null; seq: number }
export interface ServerStore {
  getEntity(user: string, type: string, id: string): Promise<ServerRow | undefined>; putEntity(user: string, type: string, id: string, row: ServerRow): Promise<void>;
  nextSeq(user: string): Promise<number>; getOp(user: string, opId: string): Promise<PushResult | undefined>; putOp(user: string, opId: string, r: PushResult): Promise<void>;
  listSince(user: string, seq: number, limit: number): Promise<{ type: string; id: string; row: ServerRow }[]>;
}
export class MemoryServerStore implements ServerStore {
  rows = new Map<string, ServerRow>(); seqs = new Map<string, number>(); ops = new Map<string, PushResult>();
  async getEntity(u: string, t: string, id: string) { const r = this.rows.get(`${u}|${t}|${id}`); return r ? structuredClone(r) : undefined; }
  async putEntity(u: string, t: string, id: string, row: ServerRow) { this.rows.set(`${u}|${t}|${id}`, structuredClone(row)); }
  async nextSeq(u: string) { const n = (this.seqs.get(u) ?? 0) + 1; this.seqs.set(u, n); return n; }
  async getOp(u: string, op: string) { return this.ops.get(`${u}|${op}`); }
  async putOp(u: string, op: string, r: PushResult) { this.ops.set(`${u}|${op}`, r); }
  async listSince(u: string, seq: number, limit: number) {
    return [...this.rows].filter(([k, v]) => k.startsWith(`${u}|`) && v.seq > seq).map(([k, v]) => { const [, type, id] = k.split('|'); return { type, id, row: structuredClone(v) }; }).sort((a, b) => a.row.seq - b.row.seq).slice(0, limit);
  }
}
export interface SyncRequest { userId: string | null; path: string; body: unknown }
const R = (status: number, body: unknown) => ({ status, body });
const OWNED = new Set(['capture', 'commitment', 'event', 'workBlock', 'plan', 'wellbeingEntry', 'capacityProfile', 'recoverySession']);

async function applyOne(user: string, m: PushMutation, store: ServerStore): Promise<PushResult> {
  const rej = (code: string, message: string): PushResult => ({ operationId: m.operationId, status: 'rejected', code, message });
  if (!isUuid(m.operationId) || !isUuid(m.entityId) || !['create', 'update', 'delete'].includes(m.operation) || !Number.isInteger(m.baseVersion) || m.baseVersion < 0) return rej('invalid', 'The change is malformed.');
  if (!isEntityType(m.entityType)) return rej('unknown_entity', 'Unknown item type.');
  const prior = await store.getOp(user, m.operationId); if (prior) return { ...prior, status: 'duplicate' }; // a retry after a lost reply is safe
  const p = m.payload as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || Array.isArray(p) || p.id !== m.entityId) return rej('invalid_payload', 'The payload does not match the item.');
  const minimalDelete = m.operation === 'delete' && Object.keys(p).length === 1;
  if (!minimalDelete) {
    if (OWNED.has(m.entityType) && p.ownerId !== user) return rej('forbidden', 'You can only write your own items.'); // no forging someone else as owner
    const v = SCHEMAS[ENTITY_STORE[m.entityType]].parse(p); if (!v.ok) return rej('invalid_payload', 'The item failed validation.');
  }
  const row = await store.getEntity(user, m.entityType, m.entityId), done = async (r: PushResult) => { await store.putOp(user, m.operationId, r); return r; };
  if (m.operation === 'create') { if (row) return { operationId: m.operationId, status: 'conflict', serverVersion: row.version, serverRecord: row.record }; }
  else { if (!row) return rej('not_found', 'That item does not exist on the server.'); if (m.baseVersion !== row.version) return { operationId: m.operationId, status: 'conflict', serverVersion: row.version, serverRecord: row.record }; }
  const version = (row?.version ?? 0) + 1, seq = await store.nextSeq(user);
  await store.putEntity(user, m.entityType, m.entityId, { version, deleted: m.operation === 'delete', record: minimalDelete ? null : p, seq });
  return done({ operationId: m.operationId, status: 'applied', newVersion: version });
}
export async function handleSync(req: SyncRequest, store: ServerStore): Promise<{ status: number; body: unknown }> {
  if (!req.userId) return R(401, { error: { code: 'not_signed_in', message: 'Sign in first.' } });
  const b = req.body as Record<string, unknown> | null;
  if (req.path === '/push') {
    if (!b || !Array.isArray(b.mutations) || b.mutations.length > 50) return R(400, { error: { code: 'bad_request', message: 'Send 1 to 50 changes.' } });
    const results: PushResult[] = []; for (const m of b.mutations as PushMutation[]) results.push(await applyOne(req.userId, m, store)); // in order, one at a time
    return R(200, { results });
  }
  if (req.path === '/pull') {
    const cursor = Number(b?.cursor ?? 0), limit = Math.min(200, Math.max(1, Number(b?.limit ?? 100)));
    if (!Number.isInteger(cursor) || cursor < 0) return R(400, { error: { code: 'bad_request', message: 'Invalid cursor.' } });
    const rows = await store.listSince(req.userId, cursor, limit + 1), page = rows.slice(0, limit);
    const changes: Change[] = page.map((x) => ({ entityType: x.type, entityId: x.id, version: x.row.version, deleted: x.row.deleted, record: x.row.record, seq: x.row.seq }));
    return R(200, { changes, nextCursor: page.length ? page[page.length - 1].row.seq : cursor, hasMore: rows.length > limit });
  }
  return R(404, { error: { code: 'not_found', message: 'Unknown path.' } });
}
