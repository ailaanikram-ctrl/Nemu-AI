// The sync loop (blueprint 16). Local writes never wait for it. Order: push (one mutation per entity per batch, in sequence), then pull.
// Safe by construction: server writes are idempotent by operationId, conflicts become questions, private wellbeing needs consent at SEND time.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { STORE_META } from '../storage/database.ts';
import type { Database, Rec } from '../storage/database.ts';
import type { Consent } from '../wellbeing/wellbeing-privacy.ts';
import { ConflictService, classifyConflict } from './conflict-resolver.ts';
import { getCursor, getVersion, setCursor, setVersion } from './cursor.ts';
import { Outbox } from './outbox.ts';
import type { OutboxMutation } from './outbox.ts';
import { MAX_ATTEMPTS, classifyFailure, delayMs } from './retry-policy.ts';
import type { ChangeNotifier, SyncLock } from './sync-lock.ts';
import { ENTITY_STORE, WELLBEING_TYPES, isEntityType } from './sync-types.ts';
import type { PushMutation, Transport } from './sync-types.ts';
import type { SyncTrigger } from './connectivity.ts';

export type SyncState = 'saved_on_device' | 'syncing' | 'synced' | 'needs_attention';
export interface SyncReport { skipped: boolean; pushed: number; duplicates: number; conflicts: number; rejected: number; pulled: number; retryLater: boolean; authNeeded: boolean }
export interface EngineDeps { db: Database; transport: Transport; lock: SyncLock; now: () => number; consent: () => Promise<Consent>; deviceId: string; notifier?: ChangeNotifier; batchSize?: number; jitter?: (ms: number) => number }
const MESSAGES: Record<SyncState, string> = { saved_on_device: 'Saved on this device. Cloud sync is waiting.', syncing: 'Syncing…', synced: 'Synced.', needs_attention: 'Something needs your attention.' };

export class SyncEngine {
  d: EngineDeps; outbox: Outbox; conflicts: ConflictService; syncing = false;
  constructor(d: EngineDeps) { this.d = d; this.outbox = new Outbox(d.db, d.now); this.conflicts = new ConflictService(d.db, () => new Date(d.now()).toISOString()); }

  async syncOnce(_trigger: SyncTrigger): Promise<Result<SyncReport>> {
    const rep: SyncReport = { skipped: false, pushed: 0, duplicates: 0, conflicts: 0, rejected: 0, pulled: 0, retryLater: false, authNeeded: false };
    const ran = await this.d.lock.runExclusive(async () => {
      this.syncing = true;
      try { const r = await this.recoverAndPush(rep); if (!r.ok) return r; if (!rep.retryLater && !rep.authNeeded) { const p = await this.pull(rep); if (!p.ok) return p; } return ok(undefined); }
      finally { this.syncing = false; }
    });
    if (!ran.ran) { rep.skipped = true; return ok(rep); } // another tab is already syncing
    if (!ran.value.ok) return ran.value;
    if (rep.pushed || rep.pulled || rep.duplicates) this.d.notifier?.notify(); // tell other tabs to re-read
    return ok(rep);
  }
  private async recoverAndPush(rep: SyncReport): Promise<Result<void>> {
    const rec = await this.outbox.recoverStuck(); if (!rec.ok) return rec;
    const consent = await this.d.consent();
    for (let loop = 0; loop < 50; loop++) {
      const all = await this.outbox.all(); if (!all.ok) return all;
      const byEntity = new Map<string, OutboxMutation[]>(); for (const m of all.value) if (m.status !== 'done') { const k = `${m.entityType}:${m.entityId}`; (byEntity.get(k) ?? byEntity.set(k, []).get(k)!).push(m); }
      const batch: OutboxMutation[] = [];
      for (const list of byEntity.values()) {
        const first = list[0]; // an entity's later changes wait for its earlier ones
        if (first.status !== 'pending' || (first.nextAttemptAt ?? 0) > this.d.now()) continue;
        if (WELLBEING_TYPES.includes(first.entityType) && !consent.syncPrivately) continue; // consent is checked again at send time
        batch.push(first); if (batch.length >= (this.d.batchSize ?? 20)) break;
      }
      if (!batch.length) return ok(undefined);
      batch.sort((a, b) => a.sequence - b.sequence);
      await this.outbox.markSending(batch.map((m) => m.operationId));
      const muts: PushMutation[] = [];
      for (const m of batch) { const v = await getVersion(this.d.db, m.entityType, m.entityId); if (!v.ok) return v; muts.push({ operationId: m.operationId, entityType: m.entityType, entityId: m.entityId, operation: m.operation, payload: m.payload, baseVersion: m.operation === 'create' ? 0 : v.value }); }
      const res = await this.d.transport.push({ deviceId: this.d.deviceId, mutations: muts });
      if (!res.ok) return this.onTransportFailure(res.error.code, batch, rep);
      const byOp = new Map(res.value.results.map((r) => [r.operationId, r]));
      for (const m of batch) {
        const r = byOp.get(m.operationId);
        if (!r) { await this.outbox.markRetry(m.operationId, delayMs(m.attemptCount + 1, this.d.jitter), 'no_result'); rep.retryLater = true; continue; }
        if (r.status === 'applied' || r.status === 'duplicate') { await this.outbox.markDone(m.operationId); await setVersion(this.d.db, m.entityType, m.entityId, r.newVersion ?? r.serverVersion ?? 1); if (r.status === 'applied') rep.pushed++; else rep.duplicates++; }
        else if (r.status === 'conflict') { await this.onConflict(m, r.serverVersion ?? 0, (r.serverRecord as Rec | null) ?? null, rep); }
        else { await this.outbox.markFailed(m.operationId, r.code ?? 'rejected'); rep.rejected++; }
      }
      if (rep.retryLater) return ok(undefined);
    }
    return ok(undefined);
  }
  private async onTransportFailure(code: string, batch: OutboxMutation[], rep: SyncReport): Promise<Result<void>> {
    const cls = classifyFailure(code);
    for (const m of batch) {
      if (cls === 'retry' && m.attemptCount + 1 < MAX_ATTEMPTS) await this.outbox.markRetry(m.operationId, delayMs(m.attemptCount + 1, this.d.jitter), code);
      else if (cls === 'retry') await this.outbox.markFailed(m.operationId, 'too_many_attempts');
      else if (cls === 'auth') await this.outbox.markRetry(m.operationId, 0, code); // not the change's fault: keep it, ask to sign in
      else await this.outbox.markFailed(m.operationId, code);
    }
    if (cls === 'auth') { rep.authNeeded = true; await this.d.db.transact('SYSTEM', async (tx) => { await tx.put('syncState', { id: 'authNeeded', value: true }); }); }
    rep.retryLater = cls === 'retry'; return ok(undefined);
  }
  private async onConflict(m: OutboxMutation, serverVersion: number, serverRecord: Rec | null, rep: SyncReport): Promise<void> {
    const store = isEntityType(m.entityType) ? ENTITY_STORE[m.entityType] : null;
    const local = store ? await this.d.db.transact(STORE_META[store].zone, (tx) => tx.get<Rec>(store, m.entityId)) : null;
    const localRecord = local && local.ok ? local.value ?? null : (m.payload as Rec | null);
    const c = classifyConflict(m.entityType, localRecord, serverRecord);
    if (c.same) { await this.outbox.markDone(m.operationId); await setVersion(this.d.db, m.entityType, m.entityId, serverVersion); return; } // both devices already agree
    await this.outbox.markFailed(m.operationId, 'conflict');
    await this.conflicts.record({ operationId: m.operationId, entityType: m.entityType, entityId: m.entityId, kind: c.kind, diffFields: c.diffFields, serverVersion, serverRecord, localRecord });
    rep.conflicts++;
  }
  private async pull(rep: SyncReport): Promise<Result<void>> {
    const consent = await this.d.consent(); let cursor = await getCursor(this.d.db); if (!cursor.ok) return cursor; let cur = cursor.value;
    for (let page = 0; page < 20; page++) {
      const res = await this.d.transport.pull(cur, 100);
      if (!res.ok) { rep.retryLater = classifyFailure(res.error.code) === 'retry'; rep.authNeeded = classifyFailure(res.error.code) === 'auth'; return ok(undefined); }
      for (const ch of res.value.changes) {
        if (!isEntityType(ch.entityType)) continue; const store = ENTITY_STORE[ch.entityType], zone = STORE_META[store].zone;
        if (WELLBEING_TYPES.includes(ch.entityType) && !consent.storeLocally) continue; // never store wellbeing locally without consent
        const known = await getVersion(this.d.db, ch.entityType, ch.entityId); if (!known.ok) return known; if (ch.version <= known.value) continue; // our own echo or already applied
        const all = await this.outbox.all(); if (!all.ok) return all;
        const pending = all.value.some((m) => m.entityType === ch.entityType && m.entityId === ch.entityId && m.status !== 'done');
        if (pending) { // this device also changed it: ask, never overwrite
          const lr = await this.d.db.transact(zone, (tx) => tx.get<Rec>(store, ch.entityId)); const local = lr.ok ? lr.value ?? null : null;
          const c = classifyConflict(ch.entityType, local, ch.record as Rec | null);
          if (!c.same) { await this.conflicts.record({ operationId: null, entityType: ch.entityType, entityId: ch.entityId, kind: c.kind, diffFields: c.diffFields, serverVersion: ch.version, serverRecord: ch.record as Rec | null, localRecord: local });
            await this.d.db.transact('SYSTEM', async (tx) => { for (const m of await tx.list<OutboxMutation>('mutations')) if (m.entityType === ch.entityType && m.entityId === ch.entityId && m.status === 'pending') await tx.put('mutations', { ...m, status: 'failed', lastError: 'conflict' } as never); });
            rep.conflicts++; continue; }
        }
        const w = await this.d.db.transact(zone, async (tx) => { if (ch.record) await tx.put(store, ch.record as Rec); else await tx.remove(store, ch.entityId); }); if (!w.ok) return w; // applied WITHOUT queuing a mutation: no echo loop
        await setVersion(this.d.db, ch.entityType, ch.entityId, ch.version); rep.pulled++;
      }
      cur = res.value.nextCursor; const s = await setCursor(this.d.db, cur); if (!s.ok) return s; if (!res.value.hasMore) break;
    }
    return ok(undefined);
  }
  /** Calm sync states for the UI (blueprint 16). */
  async status(): Promise<Result<{ state: SyncState; message: string; pending: number; conflicts: number; failed: number }>> {
    const all = await this.outbox.all(); if (!all.ok) return all; const c = await this.conflicts.list(); if (!c.ok) return c;
    const auth = await this.d.db.transact('SYSTEM', (tx) => tx.get<{ value: boolean }>('syncState', 'authNeeded')); if (!auth.ok) return auth;
    const pending = all.value.filter((m) => m.status === 'pending' || m.status === 'sending').length, failed = all.value.filter((m) => m.status === 'failed').length;
    const state: SyncState = this.syncing ? 'syncing' : failed || c.value.length || auth.value?.value ? 'needs_attention' : pending ? 'saved_on_device' : 'synced';
    return ok({ state, message: MESSAGES[state], pending, conflicts: c.value.length, failed });
  }
  async clearAuthNeeded() { return this.d.db.transact('SYSTEM', async (tx) => { await tx.put('syncState', { id: 'authNeeded', value: false }); }); }
}
export { err };
