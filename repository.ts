// Generic repository: validate -> write -> enqueue outbox mutation, all in one zone transaction.
import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { nowIso } from '../utils/dates.ts';
import { STORE_META } from '../storage/database.ts';
import type { Database, Rec, StoreName, Zone } from '../storage/database.ts';
import type { Schema } from '../domain/validate.ts';

export interface RepoConfig<T> { store: StoreName; entity: string; schema: Schema<T>; versioned: boolean }

export class Repository<T extends { id: string }> {
  db: Database; cfg: RepoConfig<T>; clock: () => string;
  constructor(db: Database, cfg: RepoConfig<T>, clock: () => string = nowIso) { this.db = db; this.cfg = cfg; this.clock = clock; }
  get zone(): Zone { return STORE_META[this.cfg.store].zone; }

  async create(rec: T): Promise<Result<T>> {
    const v = this.cfg.schema.parse(rec); if (!v.ok) return v;
    const c = this.cfg;
    return this.db.transact(this.zone, async (tx) => {
      if (await tx.get(c.store, rec.id)) throw new AppFail('duplicate_id', `${c.entity} ${rec.id} already exists`);
      await tx.put(c.store, rec as unknown as Rec);
      await tx.enqueue({ entityType: c.entity, entityId: rec.id, operation: 'create', payload: rec, baseVersion: 0 });
      return rec;
    });
  }
  get(id: string): Promise<Result<T | undefined>> { return this.db.transact(this.zone, (tx) => tx.get<T>(this.cfg.store, id)); }
  list(opts: { includeDeleted?: boolean } = {}): Promise<Result<T[]>> {
    return this.db.transact(this.zone, async (tx) => (await tx.list<T & { deletedAt?: string | null }>(this.cfg.store)).filter((r) => opts.includeDeleted || !r.deletedAt));
  }
  /** expectedVersion enables optimistic concurrency: a stale edit fails with version_conflict instead of overwriting. */
  update(id: string, patch: Partial<T>, expectedVersion?: number, operation: 'update' | 'delete' = 'update'): Promise<Result<T>> {
    const c = this.cfg;
    return this.db.transact(this.zone, async (tx) => {
      const cur = await tx.get<T & { version?: number }>(c.store, id);
      if (!cur) throw new AppFail('not_found', `${c.entity} ${id} was not found`);
      const curV = cur.version ?? 0;
      if (expectedVersion !== undefined && expectedVersion !== curV) throw new AppFail('version_conflict', `Expected version ${expectedVersion} but found ${curV}`, { current: cur });
      const next = { ...cur, ...patch, id: cur.id, updatedAt: this.clock(), ...(c.versioned ? { version: curV + 1 } : {}) };
      const v = c.schema.parse(next); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
      await tx.put(c.store, next as unknown as Rec);
      await tx.enqueue({ entityType: c.entity, entityId: id, operation, payload: next, baseVersion: curV });
      return next as T;
    });
  }
}
