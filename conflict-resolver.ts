// Conflicts are never resolved silently (blueprint 16). A real difference becomes a calm question; identical content resolves itself.
import { ok, err } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { deriveId } from '../utils/ids.ts';
import { STORE_META } from '../storage/database.ts';
import type { Database, Rec } from '../storage/database.ts';
import { setVersion } from './cursor.ts';
import { ENTITY_STORE, WELLBEING_TYPES, isEntityType } from './sync-types.ts';
import type { OutboxMutation } from './outbox.ts';

export type ConflictKind = 'deadline' | 'completion_vs_deletion' | 'work_block' | 'plan_approval' | 'other';
export interface Conflict { id: string; operationId: string | null; entityType: string; entityId: string; kind: ConflictKind; diffFields: string[]; serverVersion: number;
  serverRecord: Rec | null; localRecord: Rec | null; createdAt: string; status: 'open' | 'resolved' }
const IGNORE = new Set(['updatedAt', 'version']), DEADLINE = ['deadlineDate', 'deadlineAt', 'deadlineHasExplicitTime'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function classifyConflict(type: string, local: Rec | null, server: Rec | null): { same: boolean; kind: ConflictKind; diffFields: string[] } {
  const keys = new Set([...Object.keys(local ?? {}), ...Object.keys(server ?? {})]), diff = [...keys].filter((k) => !IGNORE.has(k) && !same(local?.[k], server?.[k]));
  if (!diff.length) return { same: true, kind: 'other', diffFields: [] };
  const del = (r: Rec | null) => !!r && (!!r.deletedAt || r.status === 'deleted'), done = (r: Rec | null) => !!r && r.status === 'completed';
  let kind: ConflictKind = 'other';
  if (type === 'workBlock') kind = 'work_block';
  else if (type === 'plan' && diff.some((f) => ['status', 'approvedAt', 'approvedVersion'].includes(f))) kind = 'plan_approval';
  else if (type === 'commitment' && ((del(local) && done(server)) || (done(local) && del(server)))) kind = 'completion_vs_deletion';
  else if (type === 'commitment' && diff.some((f) => DEADLINE.includes(f))) kind = 'deadline';
  return { same: false, kind, diffFields: diff };
}
export interface ConflictCard { id: string; title: string; body: string; fields: string[]; options: { choice: 'keep_mine' | 'keep_theirs'; label: string }[] }
const cid = (type: string, id: string) => deriveId('conflict', type, id);

export class ConflictService {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string) { this.db = db; this.clock = clock; }
  async record(c: Omit<Conflict, 'id' | 'createdAt' | 'status'>): Promise<Result<Conflict>> {
    const full: Conflict = { ...c, id: cid(c.entityType, c.entityId), createdAt: this.clock(), status: 'open' };
    const r = await this.db.transact('SYSTEM', async (tx) => { const ex = await tx.get<{ id: string; value: Conflict }>('syncState', `conflict:${full.id}`); if (ex && ex.value.status === 'open') return ex.value; await tx.put('syncState', { id: `conflict:${full.id}`, value: full }); return full; });
    return r;
  }
  async list(): Promise<Result<Conflict[]>> { const r = await this.db.transact('SYSTEM', (tx) => tx.list<{ id: string; value: Conflict }>('syncState')); return r.ok ? ok(r.value.filter((x) => x.id.startsWith('conflict:') && x.value.status === 'open').map((x) => x.value)) : r; }
  async openFor(type: string, id: string): Promise<boolean> { const l = await this.list(); return l.ok && l.value.some((c) => c.entityType === type && c.entityId === id); }
  /** Plain words. Private wellbeing items never show their content or field names. */
  describe(c: Conflict): ConflictCard {
    const priv = WELLBEING_TYPES.includes(c.entityType), title = (c.localRecord?.title ?? c.serverRecord?.title) as string | undefined, name = title ? `"${title}"` : 'This item';
    const body = priv ? 'A private wellbeing item was changed on both devices.' : ({ deadline: `The date for ${name} is different on each device.`, completion_vs_deletion: `${name} was finished on one device and deleted on another.`,
      work_block: 'A work block was changed on both devices.', plan_approval: 'A plan was approved or changed on both devices.', other: `${name} was edited on both devices.` } as Record<ConflictKind, string>)[c.kind];
    return { id: c.id, title: 'This changed on two devices.', body, fields: priv ? [] : c.diffFields, options: [{ choice: 'keep_mine', label: 'Keep this device’s version' }, { choice: 'keep_theirs', label: 'Keep the other version' }] };
  }
  /** keep_theirs: take the server copy and drop this device's pending changes. keep_mine: rebase onto the server version and send again. */
  async resolve(conflictId: string, choice: 'keep_mine' | 'keep_theirs'): Promise<Result<void>> {
    const got = await this.db.transact('SYSTEM', (tx) => tx.get<{ id: string; value: Conflict }>('syncState', `conflict:${conflictId}`)); if (!got.ok) return got;
    if (!got.value || got.value.value.status !== 'open') return err('not_found', 'That conflict is not open.');
    const c = got.value.value;
    if (choice === 'keep_theirs') {
      if (isEntityType(c.entityType) && c.serverRecord) { const store = ENTITY_STORE[c.entityType]; const w = await this.db.transact(STORE_META[store].zone, async (tx) => { await tx.put(store, c.serverRecord as Rec); }); if (!w.ok) return w; }
      const p = await this.db.transact('SYSTEM', async (tx) => { for (const m of await tx.list<OutboxMutation>('mutations')) if (m.entityType === c.entityType && m.entityId === c.entityId && m.status !== 'done') await tx.remove('mutations', m.operationId); }); if (!p.ok) return p;
    } else {
      const p = await this.db.transact('SYSTEM', async (tx) => { for (const m of await tx.list<OutboxMutation>('mutations')) if (m.entityType === c.entityType && m.entityId === c.entityId && m.status === 'failed') await tx.put('mutations', { ...m, status: 'pending', attemptCount: 0, nextAttemptAt: 0, lastError: null } as never); }); if (!p.ok) return p;
    }
    const v = await setVersion(this.db, c.entityType, c.entityId, c.serverVersion); if (!v.ok) return v;
    return this.db.transact('SYSTEM', async (tx) => { await tx.put('syncState', { id: `conflict:${c.id}`, value: { ...c, status: 'resolved' } }); });
  }
}
