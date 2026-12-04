// Personal-team projection (blueprint 13). Direction 1 (team -> me): an assigned shared commitment shows up in MY Personal Tasks, and I schedule it privately.
// Direction 2 (me -> team): ONLY an explicit progress state leaves my side. Estimates, energy, work blocks, wellbeing and recovery never do.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { deriveId } from '../utils/ids.ts';
import { commitmentSchema } from '../domain/schemas.ts';
import type { Availability, Commitment, Membership, SharedCommitment } from '../domain/schemas.ts';
import type { Database, Rec } from '../storage/database.ts';
import { buildCommitment } from '../repositories/commitment-repository.ts';
import { CAN_WORK, activeMembership } from './permission-service.ts';
import { SharedCommitmentService } from './shared-commitment-service.ts';
import type { Progress } from './shared-commitment-service.ts';
import { TeamBase } from './team-base.ts';
import { membershipSchema } from '../domain/schemas.ts';

export const projectionId = (userId: string, sharedId: string) => deriveId('projection', userId, sharedId);
/** A SUGGESTION for the progress to share. Nothing is sent until the user chooses to report it. */
export function suggestProgress(c: Pick<Commitment, 'status' | 'actualMinutes'>, deadlineStatus: string): Progress {
  if (c.status === 'completed') return 'completed';
  if (['overdue', 'impossible_current_plan', 'critical', 'at_risk'].includes(deadlineStatus)) return 'at_risk';
  return c.status === 'active' || c.actualMinutes > 0 ? 'in_progress' : 'accepted';
}
export class ProjectionService extends TeamBase {
  personalDb: Database; shared: SharedCommitmentService;
  constructor(teamDb: Database, personalDb: Database, clock: () => string) { super(teamDb, clock); this.personalDb = personalDb; this.shared = new SharedCommitmentService(teamDb, clock); }
  /** Make the user's Personal Tasks match what is assigned to them. Idempotent. Personal fields (estimate, energy, plan) are never overwritten. */
  async sync(userId: string): Promise<Result<{ projected: number; released: number }>> {
    const a = await this.db.transact('TEAM_WORKSPACE', async (tx) => { const ws = new Set((await tx.list<Membership>('memberships')).filter((m) => m.userId === userId && !m.removedAt && CAN_WORK.includes(m.role)).map((m) => m.workspaceId));
      return (await tx.list<SharedCommitment>('sharedCommitments')).filter((s) => ws.has(s.workspaceId) && s.assigneeId === userId && s.status !== 'archived'); });
    if (!a.ok) return a;
    return this.personalDb.transact('PERSONAL_CORE', async (tx) => {
      const at = this.clock(), mine = (await tx.list<Commitment>('commitments')).filter((c) => c.sharedCommitmentId && c.ownerId === userId), by = new Map(mine.map((c) => [c.sharedCommitmentId as string, c])), keep = new Set<string>();
      let projected = 0, released = 0;
      const write = async (c: Commitment, op: 'create' | 'update', base: number) => { const v = commitmentSchema.parse(c); if (!v.ok) throw new Error(v.error.message); await tx.put('commitments', c as unknown as Rec); await tx.enqueue({ entityType: 'commitment', entityId: c.id, operation: op, payload: c, baseVersion: base }); };
      for (const s of a.value) {
        keep.add(s.id); const cur = by.get(s.id);
        if (!cur) { const c = buildCommitment({ ownerId: userId, title: s.title, scope: 'shared', sharedCommitmentId: s.id, deadlineDate: s.deadlineDate, deadlineAt: s.deadlineAt, deadlineHasExplicitTime: s.deadlineHasExplicitTime,
          fieldOrigins: { title: { origin: 'extracted', sourceText: 'shared commitment' } } }, at); c.id = projectionId(userId, s.id); await write(c, 'create', 0); projected++; continue; }
        const changed = cur.title !== s.title || cur.deadlineDate !== s.deadlineDate || cur.deadlineAt !== s.deadlineAt || cur.deadlineHasExplicitTime !== s.deadlineHasExplicitTime || cur.status === 'released';
        if (changed) { await write({ ...cur, title: s.title, deadlineDate: s.deadlineDate, deadlineAt: s.deadlineAt, deadlineHasExplicitTime: s.deadlineHasExplicitTime, status: cur.status === 'released' ? 'ready' : cur.status, releasedAt: cur.status === 'released' ? null : cur.releasedAt, version: cur.version + 1, updatedAt: at }, 'update', cur.version); projected++; }
      }
      for (const c of mine) if (!keep.has(c.sharedCommitmentId as string) && !['completed', 'released', 'deleted'].includes(c.status)) { await write({ ...c, status: 'released', releasedAt: at, version: c.version + 1, updatedAt: at }, 'update', c.version); released++; }
      return { projected, released };
    });
  }
  /** The user chose to share a progress state. Only that state is written to the team. */
  async reportProgress(userId: string, personalCommitmentId: string, progress: Progress): Promise<Result<SharedCommitment>> {
    const c = await this.personalDb.transact('PERSONAL_CORE', (tx) => tx.get<Commitment>('commitments', personalCommitmentId)); if (!c.ok) return c;
    if (!c.value || c.value.ownerId !== userId || !c.value.sharedCommitmentId) return err('not_shared', 'This is not shared work.');
    return this.shared.reportProgress(userId, c.value.sharedCommitmentId, progress);
  }
  /** Sharing availability needs an explicit yes each time it is called, accepts only the three allowed states, and has no place for a reason. */
  setAvailability(userId: string, workspaceId: string, state: Availability | null, approved: boolean): Promise<Result<Membership>> {
    if (approved !== true) return Promise.resolve(err('not_approved', 'Nothing was shared.'));
    return this.exec({ actorId: userId, workspaceId, action: 'membership.availability', entityType: 'membership', entityId: workspaceId }, async (tx) => {
      const m = await activeMembership(tx, userId, workspaceId); if (!m) throw new (await import('../utils/results.ts')).AppFail('forbidden', 'You do not have access.');
      const n: Membership = { ...m, availability: state, availabilityUpdatedAt: state ? this.clock() : null, updatedAt: this.clock() }; const v = membershipSchema.parse(n);
      if (!v.ok) throw new (await import('../utils/results.ts')).AppFail('validation_failed', 'That state is not allowed.');
      await tx.put('memberships', n as unknown as Rec); await this.audit(tx, { workspaceId, actorId: userId, action: 'membership.availability', entityType: 'membership', entityId: m.id, before: { availability: m.availability }, after: { availability: state } }); return n;
    });
  }
}
export { ok };
