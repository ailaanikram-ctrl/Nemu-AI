// Recovery Mode (blueprint 12.5): preserves hard commitments, protects rest, moves only flexible work, quiets notifications,
// and never exposes the private reason to a team.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import { recoverySessionSchema } from '../domain/schemas.ts';
import type { Commitment, RecoverySession } from '../domain/schemas.ts';
import type { Database, Rec as DbRec } from '../storage/database.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import type { CapacityLevel, PriorityContext } from '../priority/types.ts';
import type { WellbeingPrivacy } from './wellbeing-privacy.ts';

export type RecoveryMode = RecoverySession['mode'];
export interface RecoveryPolicy { preserveHardCommitments: true; protect: ('meals' | 'rest' | 'sleep')[]; moveFlexibleOnly: true; notifications: 'quiet' | 'minimal'; capacityLevel: CapacityLevel;
  essentialOnly: boolean; extraProtected: { start: string; end: string }[]; teamImpactVisible: true; teamReasonHidden: true }
const BASE = { preserveHardCommitments: true, protect: ['meals', 'rest', 'sleep'], moveFlexibleOnly: true, teamImpactVisible: true, teamReasonHidden: true } as const;
const REST = [{ start: '14:00', end: '15:00' }];

export function recoveryPolicy(mode: RecoveryMode, custom: Partial<Pick<RecoveryPolicy, 'capacityLevel' | 'notifications' | 'essentialOnly' | 'extraProtected'>> = {}): RecoveryPolicy {
  const p = { ...BASE, protect: [...BASE.protect] };
  switch (mode) {
    case 'gentle_day': return { ...p, capacityLevel: 'limited', notifications: 'quiet', essentialOnly: false, extraProtected: [] };
    case 'rest_focused': return { ...p, capacityLevel: 'recovery', notifications: 'quiet', essentialOnly: false, extraProtected: REST };
    case 'essential_only': return { ...p, capacityLevel: 'recovery', notifications: 'minimal', essentialOnly: true, extraProtected: REST };
    case 'custom': return { ...p, capacityLevel: custom.capacityLevel ?? 'limited', notifications: custom.notifications ?? 'quiet', essentialOnly: custom.essentialOnly ?? false, extraProtected: custom.extraProtected ?? [] };
  }
}
/** Hard commitments are always kept. Under essential-only, everything else is PAUSED (listed, never silently dropped). */
export function applyRecovery(mode: RecoveryMode, i: { rules: PlanningRules; ctx: PriorityContext; commitments: Commitment[]; custom?: Parameters<typeof recoveryPolicy>[1] }) {
  const policy = recoveryPolicy(mode, i.custom), open = (c: Commitment) => !c.deletedAt && !['completed', 'released', 'deleted'].includes(c.status);
  const paused = policy.essentialOnly ? i.commitments.filter((c) => open(c) && c.commitmentStrength !== 'hard') : [];
  return { policy, paused, commitments: i.commitments.filter((c) => !paused.includes(c)), rules: { ...i.rules, protectedDaily: [...i.rules.protectedDaily, ...policy.extraProtected] }, ctx: { ...i.ctx, capacityLevel: policy.capacityLevel } };
}
export class RecoveryService {
  db: Database; privacy: WellbeingPrivacy; clock: () => string;
  constructor(db: Database, privacy: WellbeingPrivacy, clock: () => string = nowIso) { this.db = db; this.privacy = privacy; this.clock = clock; }
  async start(ownerId: string, mode: RecoveryMode, o: { endsAt?: string; custom?: unknown } = {}): Promise<Result<RecoverySession>> {
    const c = await this.privacy.require('storeLocally'); if (!c.ok) return c; const at = this.clock();
    const rec: RecoverySession = { id: newId(), ownerId, mode, status: 'active', startedAt: at, endsAt: o.endsAt ?? null, customRules: o.custom ?? {}, createdAt: at, updatedAt: at };
    const v = recoverySessionSchema.parse(rec); if (!v.ok) return v;
    const w = await this.db.transact('WELLBEING_VAULT', async (tx) => {
      for (const s of await tx.list<RecoverySession>('recoverySessions')) if (s.status === 'active') await tx.put('recoverySessions', { ...s, status: 'ended', updatedAt: at } as unknown as DbRec); // one active mode at a time
      await tx.put('recoverySessions', rec as unknown as DbRec); if (c.value.syncPrivately) await tx.enqueue({ entityType: 'recoverySession', entityId: rec.id, operation: 'create', payload: rec, baseVersion: 0 });
    });
    return w.ok ? ok(rec) : w;
  }
  async end(id: string): Promise<Result<RecoverySession>> {
    return this.db.transact('WELLBEING_VAULT', async (tx) => { const s = await tx.get<RecoverySession>('recoverySessions', id); if (!s) throw new (await import('../utils/results.ts')).AppFail('not_found', 'No such Recovery Mode.');
      const n = { ...s, status: 'ended' as const, updatedAt: this.clock() }; await tx.put('recoverySessions', n as unknown as DbRec); return n; });
  }
  async current(): Promise<Result<RecoverySession | null>> {
    const r = await this.db.transact('WELLBEING_VAULT', (tx) => tx.list<RecoverySession>('recoverySessions')); if (!r.ok) return r;
    const now = Date.parse(this.clock()); return ok(r.value.find((s) => s.status === 'active' && (!s.endsAt || Date.parse(s.endsAt) > now)) ?? null);
  }
}
export { err };
