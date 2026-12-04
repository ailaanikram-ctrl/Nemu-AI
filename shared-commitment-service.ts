// Shared commitments (blueprint 5.11, 13). Assignment lets a person REPORT PROGRESS on their own item and nothing more.
import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { sharedCommitmentSchema } from '../domain/schemas.ts';
import type { SharedCommitment } from '../domain/schemas.ts';
import type { Rec, ZonedTx } from '../storage/database.ts';
import { CAN_WORK, activeMembership, authorize, forbidden } from './permission-service.ts';
import { loadProject, visibleTo } from './project-service.ts';
import { TeamBase } from './team-base.ts';

export type Progress = 'accepted' | 'in_progress' | 'at_risk' | 'completed';
export const REPORTABLE: Progress[] = ['accepted', 'in_progress', 'at_risk', 'completed'];
export const snap = (s: SharedCommitment) => ({ title: s.title, assigneeId: s.assigneeId, status: s.status, sharedProgress: s.sharedProgress, deadlineDate: s.deadlineDate, deadlineAt: s.deadlineAt, version: s.version });
export async function saveShared(tx: ZonedTx, s: SharedCommitment) { const v = sharedCommitmentSchema.parse(s); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details); await tx.put('sharedCommitments', s as unknown as Rec); }
export async function loadShared(tx: ZonedTx, id: string): Promise<SharedCommitment> { const s = await tx.get<SharedCommitment>('sharedCommitments', id); if (!s) throw forbidden(); return s; }
async function checkAssignee(tx: ZonedTx, workspaceId: string, userId: string) {
  const m = await activeMembership(tx, userId, workspaceId); if (!m || !CAN_WORK.includes(m.role)) throw new AppFail('assignee_cannot_work', 'That person cannot be given work in this workspace.');
}
type Deadline = { deadlineDate?: string | null; deadlineAt?: string | null };
function applyDeadline(s: { deadlineDate: string | null; deadlineAt: string | null; deadlineHasExplicitTime: boolean }, p: Deadline) {
  if (p.deadlineAt) return { deadlineDate: null, deadlineAt: p.deadlineAt, deadlineHasExplicitTime: true };
  if (p.deadlineDate) return { deadlineDate: p.deadlineDate, deadlineAt: null, deadlineHasExplicitTime: false };
  if (p.deadlineDate === null || p.deadlineAt === null) return { deadlineDate: null, deadlineAt: null, deadlineHasExplicitTime: false };
  return { deadlineDate: s.deadlineDate, deadlineAt: s.deadlineAt, deadlineHasExplicitTime: s.deadlineHasExplicitTime };
}
export class SharedCommitmentService extends TeamBase {
  create(actorId: string, projectId: string, i: { title: string; assigneeId?: string | null } & Deadline): Promise<Result<SharedCommitment>> {
    const id = newId(); return this.exec({ actorId, action: 'shared_commitment.create', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const p = await loadProject(tx, projectId); await authorize(tx, actorId, p.workspaceId, 'create', 'shared_commitment'); if (p.status === 'archived') throw new AppFail('project_archived', 'This project is archived.');
      if (i.assigneeId) { await authorize(tx, actorId, p.workspaceId, 'assign', 'shared_commitment'); await checkAssignee(tx, p.workspaceId, i.assigneeId); }
      const at = this.clock(), s: SharedCommitment = { id, projectId, workspaceId: p.workspaceId, title: i.title.trim(), assigneeId: i.assigneeId ?? null, status: 'open', ...applyDeadline({ deadlineDate: null, deadlineAt: null, deadlineHasExplicitTime: false }, i),
        dependencyIds: [], sharedProgress: 'not_accepted', version: 1, createdAt: at, updatedAt: at };
      await saveShared(tx, s); await this.audit(tx, { workspaceId: p.workspaceId, actorId, action: 'shared_commitment.create', entityType: 'sharedCommitment', entityId: id, after: snap(s) }); return s;
    });
  }
  update(actorId: string, id: string, patch: { title?: string } & Deadline, expectedVersion?: number): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'shared_commitment.update', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id); await authorize(tx, actorId, s.workspaceId, 'update', 'shared_commitment');
      if (expectedVersion !== undefined && expectedVersion !== s.version) throw new AppFail('version_conflict', `Expected version ${expectedVersion} but found ${s.version}.`, { current: snap(s) });
      const n: SharedCommitment = { ...s, title: patch.title?.trim() ?? s.title, ...applyDeadline(s, patch), version: s.version + 1, updatedAt: this.clock() }; // only title and deadline can change here
      await saveShared(tx, n); await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'shared_commitment.update', entityType: 'sharedCommitment', entityId: id, before: snap(s), after: snap(n) }); return n;
    });
  }
  /** Only people with the assign permission (owners and project managers). Being assigned grants no extra rights. */
  assign(actorId: string, id: string, assigneeId: string | null): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'shared_commitment.assign', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id); await authorize(tx, actorId, s.workspaceId, 'assign', 'shared_commitment'); if (assigneeId) await checkAssignee(tx, s.workspaceId, assigneeId);
      const changed = assigneeId !== s.assigneeId, n: SharedCommitment = { ...s, assigneeId, sharedProgress: changed && s.status !== 'completed' ? 'not_accepted' : s.sharedProgress, version: s.version + 1, updatedAt: this.clock() };
      await saveShared(tx, n); await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'shared_commitment.assign', entityType: 'sharedCommitment', entityId: id, before: snap(s), after: snap(n) }); return n;
    });
  }
  /** The ONLY write an assignee can make, and the only thing a person's private work ever turns into for the team. */
  reportProgress(actorId: string, id: string, progress: Progress): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'shared_commitment.report_progress', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id), m = await activeMembership(tx, actorId, s.workspaceId);
      if (!m || !CAN_WORK.includes(m.role) || s.assigneeId !== actorId || s.status === 'archived') throw forbidden();
      if (!REPORTABLE.includes(progress)) throw new AppFail('invalid_progress', 'Choose accepted, in progress, at risk or completed.');
      const n: SharedCommitment = { ...s, sharedProgress: progress, status: progress === 'completed' ? 'completed' : 'open', version: s.version + 1, updatedAt: this.clock() };
      await saveShared(tx, n); await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'shared_commitment.report_progress', entityType: 'sharedCommitment', entityId: id, before: { sharedProgress: s.sharedProgress, status: s.status }, after: { sharedProgress: n.sharedProgress, status: n.status } }); return n;
    });
  }
  archive(actorId: string, id: string): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'shared_commitment.archive', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id); await authorize(tx, actorId, s.workspaceId, 'archive', 'shared_commitment'); const n: SharedCommitment = { ...s, status: 'archived', version: s.version + 1, updatedAt: this.clock() };
      await saveShared(tx, n); await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'shared_commitment.archive', entityType: 'sharedCommitment', entityId: id, before: snap(s), after: snap(n) }); return n;
    });
  }
  list(actorId: string, projectId: string, o: { includeArchived?: boolean } = {}): Promise<Result<SharedCommitment[]>> {
    return this.exec({ actorId, action: 'shared_commitment.list', entityType: 'project', entityId: projectId }, async (tx) => {
      const p = await loadProject(tx, projectId), m = await authorize(tx, actorId, p.workspaceId, 'read', 'shared_commitment');
      return visibleTo(actorId, m.role, p, (await tx.list<SharedCommitment>('sharedCommitments')).filter((s) => s.projectId === p.id && (o.includeArchived || s.status !== 'archived')));
    });
  }
  /** Counts by progress only. Nemu does not rank or evaluate people, so there is deliberately no per-person number. */
  async progressSummary(actorId: string, projectId: string): Promise<Result<Record<'total' | 'not_accepted' | 'accepted' | 'in_progress' | 'at_risk' | 'completed', number>>> {
    const l = await this.list(actorId, projectId); if (!l.ok) return l; const c = { total: l.value.length, not_accepted: 0, accepted: 0, in_progress: 0, at_risk: 0, completed: 0 };
    for (const s of l.value) c[s.sharedProgress]++; return { ok: true, value: c };
  }
}
