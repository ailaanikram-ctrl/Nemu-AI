import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import type { SharedCommitment } from '../domain/schemas.ts';
import { authorize } from './permission-service.ts';
import { loadProject, visibleTo } from './project-service.ts';
import { loadShared, saveShared, snap } from './shared-commitment-service.ts';
import { TeamBase } from './team-base.ts';

export class DependencyService extends TeamBase {
  /** Dependencies stay inside one project (and so one workspace), never form a loop, and are never duplicated. */
  add(actorId: string, id: string, dependsOnId: string): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'dependency.add', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id); await authorize(tx, actorId, s.workspaceId, 'update', 'shared_commitment');
      const d = await tx.get<SharedCommitment>('sharedCommitments', dependsOnId);
      if (!d || d.workspaceId !== s.workspaceId || d.projectId !== s.projectId || d.status === 'archived' || s.status === 'archived' || dependsOnId === id) throw new AppFail('invalid_dependency', 'A dependency must be a different, active item in the same project.');
      if (s.dependencyIds.includes(dependsOnId)) return s; // already there: nothing to do
      const seen = new Set<string>(), stack = [dependsOnId];
      while (stack.length) { const x = stack.pop()!; if (x === id) throw new AppFail('dependency_cycle', 'That would make the work wait on itself.'); if (seen.has(x)) continue; seen.add(x); const n = await tx.get<SharedCommitment>('sharedCommitments', x); if (n) stack.push(...n.dependencyIds); }
      const n = { ...s, dependencyIds: [...s.dependencyIds, dependsOnId], version: s.version + 1, updatedAt: this.clock() }; await saveShared(tx, n);
      await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'dependency.add', entityType: 'sharedCommitment', entityId: id, before: snap(s), after: { ...snap(n), dependsOn: dependsOnId } }); return n;
    });
  }
  remove(actorId: string, id: string, dependsOnId: string): Promise<Result<SharedCommitment>> {
    return this.exec({ actorId, action: 'dependency.remove', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id); await authorize(tx, actorId, s.workspaceId, 'update', 'shared_commitment'); if (!s.dependencyIds.includes(dependsOnId)) return s;
      const n = { ...s, dependencyIds: s.dependencyIds.filter((x) => x !== dependsOnId), version: s.version + 1, updatedAt: this.clock() }; await saveShared(tx, n);
      await this.audit(tx, { workspaceId: s.workspaceId, actorId, action: 'dependency.remove', entityType: 'sharedCommitment', entityId: id, before: snap(s), after: snap(n) }); return n;
    });
  }
  /** What this is waiting for. Titles of items the actor cannot see are hidden. */
  readiness(actorId: string, id: string): Promise<Result<{ ready: boolean; blockedBy: { id: string; title: string }[] }>> {
    return this.exec({ actorId, action: 'dependency.readiness', entityType: 'sharedCommitment', entityId: id }, async (tx) => {
      const s = await loadShared(tx, id), m = await authorize(tx, actorId, s.workspaceId, 'read', 'shared_commitment'), p = await loadProject(tx, s.projectId);
      const open: SharedCommitment[] = []; for (const x of s.dependencyIds) { const d = await tx.get<SharedCommitment>('sharedCommitments', x); if (d && d.status !== 'completed' && d.status !== 'archived') open.push(d); }
      const visible = new Set(visibleTo(actorId, m.role, p, open).map((x) => x.id));
      return { ready: open.length === 0, blockedBy: open.map((d) => ({ id: d.id, title: visible.has(d.id) ? d.title : 'Another item' })) };
    });
  }
}
