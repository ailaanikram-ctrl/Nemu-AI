import { ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import type { Database } from '../storage/database.ts';
import type { Mutation } from '../domain/schemas.ts';

/** Outbox record = the blueprint's mutation fields, plus `nextAttemptAt` for backoff (stored locally only). */
export type OutboxMutation = Mutation & { nextAttemptAt?: number };
const write = (db: Database, id: string, patch: (m: OutboxMutation) => OutboxMutation) => db.transact('SYSTEM', async (tx) => {
  const m = await tx.get<OutboxMutation>('mutations', id); if (m) await tx.put('mutations', patch(m) as never); });

export class Outbox {
  db: Database; clock: () => number;
  constructor(db: Database, clock: () => number) { this.db = db; this.clock = clock; }
  async all(): Promise<Result<OutboxMutation[]>> { const r = await this.db.transact('SYSTEM', (tx) => tx.list<OutboxMutation>('mutations')); return r.ok ? ok([...r.value].sort((a, b) => a.sequence - b.sequence)) : r; }
  /** A crash can leave "sending" behind. While we hold the sync lock nothing is really sending, so put them back. */
  recoverStuck(): Promise<Result<void>> { return this.db.transact('SYSTEM', async (tx) => { for (const m of await tx.list<OutboxMutation>('mutations')) if (m.status === 'sending') await tx.put('mutations', { ...m, status: 'pending' } as never); }); }
  markSending(ids: string[]) { return Promise.all(ids.map((id) => write(this.db, id, (m) => ({ ...m, status: 'sending', attemptCount: m.attemptCount + 1 })))); }
  markDone(id: string) { return write(this.db, id, (m) => ({ ...m, status: 'done', lastError: null })); }
  markRetry(id: string, delayMs: number, error: string) { return write(this.db, id, (m) => ({ ...m, status: 'pending', nextAttemptAt: this.clock() + delayMs, lastError: error.slice(0, 500) })); }
  markFailed(id: string, error: string) { return write(this.db, id, (m) => ({ ...m, status: 'failed', lastError: error.slice(0, 500) })); }
  release(id: string) { return write(this.db, id, (m) => ({ ...m, status: 'pending', attemptCount: 0, nextAttemptAt: 0, lastError: null })); }
  /** Keep only the most recent finished mutations. Pending and failed ones are never pruned. */
  async pruneDone(keep = 200): Promise<Result<number>> {
    return this.db.transact('SYSTEM', async (tx) => { const done = (await tx.list<OutboxMutation>('mutations')).filter((m) => m.status === 'done').sort((a, b) => a.sequence - b.sequence), drop = done.slice(0, Math.max(0, done.length - keep));
      for (const m of drop) await tx.remove('mutations', m.operationId); return drop.length; });
  }
}
