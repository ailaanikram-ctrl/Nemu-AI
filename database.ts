// Storage with trust zones (blueprint 4 and 16). Every transaction runs inside ONE zone and cannot touch another
// zone's stores, so team code is technically unable to read the Wellbeing Vault. Mutations are written to the
// outbox in the same transaction as the data change, so a local write is never "lost" before sync.
import { ok, err, AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import { mutationSchema } from '../domain/schemas.ts';

export type Zone = 'PERSONAL_CORE' | 'WELLBEING_VAULT' | 'TEAM_WORKSPACE' | 'SYSTEM';
const P = 'PERSONAL_CORE' as const, W = 'WELLBEING_VAULT' as const, T = 'TEAM_WORKSPACE' as const, Y = 'SYSTEM' as const;
export const STORE_META = {
  captures: { zone: P, key: 'id' }, commitments: { zone: P, key: 'id' }, steps: { zone: P, key: 'id' }, events: { zone: P, key: 'id' },
  workBlocks: { zone: P, key: 'id' }, plans: { zone: P, key: 'id' },
  wellbeingEntries: { zone: W, key: 'id' }, capacityProfiles: { zone: W, key: 'id' },
  workspaces: { zone: T, key: 'id' }, projects: { zone: T, key: 'id' }, sharedCommitments: { zone: T, key: 'id' }, auditEvents: { zone: T, key: 'id' },
  mutations: { zone: Y, key: 'operationId' }, syncState: { zone: Y, key: 'id' }, settings: { zone: Y, key: 'id' },
} as const;
export type StoreName = keyof typeof STORE_META;
export type Rec = Record<string, unknown>;

export interface RawStore {
  get(store: StoreName, key: string): Promise<Rec | undefined>; put(store: StoreName, key: string, rec: Rec): Promise<void>;
  list(store: StoreName): Promise<Rec[]>; remove(store: StoreName, key: string): Promise<void>;
}
export interface NewMutation { entityType: string; entityId: string; operation: 'create' | 'update' | 'delete'; payload: unknown; baseVersion: number }

export class ZonedTx {
  zone: Zone; raw: RawStore; deviceId: string; clock: () => string;
  constructor(zone: Zone, raw: RawStore, deviceId: string, clock: () => string) { this.zone = zone; this.raw = raw; this.deviceId = deviceId; this.clock = clock; }
  private guard(store: StoreName): void {
    if (STORE_META[store].zone !== this.zone) throw new AppFail('zone_violation', `${this.zone} cannot access ${store}`);
  }
  async get<T = Rec>(store: StoreName, id: string): Promise<T | undefined> { this.guard(store); return (await this.raw.get(store, id)) as T | undefined; }
  async list<T = Rec>(store: StoreName): Promise<T[]> { this.guard(store); return (await this.raw.list(store)) as T[]; }
  async put(store: StoreName, rec: Rec): Promise<void> {
    this.guard(store); const key = rec[STORE_META[store].key];
    if (typeof key !== 'string') throw new AppFail('invalid_record', `${store} record has no ${STORE_META[store].key}`);
    await this.raw.put(store, key, rec);
  }
  async remove(store: StoreName, id: string): Promise<void> { this.guard(store); await this.raw.remove(store, id); }
  /** Outbox write. Allowed from any zone, but only ever touches the mutations and syncState stores. */
  async enqueue(m: NewMutation): Promise<void> {
    const seq = (((await this.raw.get('syncState', 'sequence'))?.value as number | undefined) ?? 0) + 1;
    const full = { operationId: newId(), deviceId: this.deviceId, sequence: seq, ...m, createdAt: this.clock(), attemptCount: 0, status: 'pending', lastError: null };
    const v = mutationSchema.parse(full); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
    await this.raw.put('syncState', 'sequence', { id: 'sequence', value: seq });
    await this.raw.put('mutations', full.operationId, full);
  }
}

export interface Database { transact<T>(zone: Zone, fn: (tx: ZonedTx) => Promise<T>): Promise<Result<T>> }

/** In-memory database for tests and as the reference behaviour. All-or-nothing, one transaction at a time. */
export class MemoryDatabase implements Database {
  data = new Map<StoreName, Map<string, Rec>>(); deviceId: string; clock: () => string; private chain: Promise<unknown> = Promise.resolve();
  constructor(opts: { deviceId?: string; clock?: () => string } = {}) { this.deviceId = opts.deviceId ?? 'device-local'; this.clock = opts.clock ?? nowIso; }
  private view(m: Map<StoreName, Map<string, Rec>>): RawStore {
    const s = (n: StoreName) => { let x = m.get(n); if (!x) { x = new Map(); m.set(n, x); } return x; };
    return {
      get: async (n, k) => { const v = s(n).get(k); return v === undefined ? undefined : structuredClone(v); },
      put: async (n, k, r) => { s(n).set(k, structuredClone(r)); },
      list: async (n) => [...s(n).values()].map((v) => structuredClone(v)), remove: async (n, k) => { s(n).delete(k); },
    };
  }
  transact<T>(zone: Zone, fn: (tx: ZonedTx) => Promise<T>): Promise<Result<T>> {
    const run = async (): Promise<Result<T>> => {
      const work = structuredClone(this.data);
      try { const v = await fn(new ZonedTx(zone, this.view(work), this.deviceId, this.clock)); this.data = work; return ok(v); }
      catch (e) { if (e instanceof AppFail) return err(e.code, e.message, e.details); throw e; } // roll back; unexpected bugs still surface
    };
    const p = this.chain.then(run, run); this.chain = p.catch(() => undefined); return p;
  }
}
// TODO(Phase 1b): IndexedDbDatabase implementing the same Database interface (needs a browser test run).
