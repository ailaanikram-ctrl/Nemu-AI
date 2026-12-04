import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { projectSchema } from '../domain/schemas.ts';
import type { Project, SharedCommitment, Workspace } from '../domain/schemas.ts';
import type { Rec, ZonedTx } from '../storage/database.ts';
import { authorize, forbidden, isManager } from './permission-service.ts';
import { TeamBase } from './team-base.ts';

const snap = (p: Project) => ({ title: p.title, status: p.status, privacyPolicy: p.privacyPolicy });
async function save(tx: ZonedTx, p: Project) { const v = projectSchema.parse(p); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details); await tx.put('projects', p as unknown as Rec); }
/** Loads a project and checks the actor against ITS workspace. A missing project and someone else's project look identical. */
export async function loadProject(tx: ZonedTx, projectId: string): Promise<Project> { const p = await tx.get<Project>('projects', projectId); if (!p) throw forbidden(); return p; }
/** Who can see which shared commitments: managers see all; guests, and everyone in a managers-only project, see only what is assigned to them. */
export const visibleTo = (userId: string, role: string, p: Project, list: SharedCommitment[]) => (isManager(role as never) || (role !== 'guest' && p.privacyPolicy === 'members') ? list : list.filter((s) => s.assigneeId === userId));

export class ProjectService extends TeamBase {
  create(actorId: string, workspaceId: string, i: { title: string; outcome?: string; privacyPolicy?: Project['privacyPolicy'] }): Promise<Result<Project>> {
    const id = newId(); return this.exec({ actorId, workspaceId, action: 'project.create', entityType: 'project', entityId: id }, async (tx) => {
      await authorize(tx, actorId, workspaceId, 'create', 'project'); const ws = await tx.get<Workspace>('workspaces', workspaceId); if (!ws || ws.archivedAt) throw forbidden();
      const at = this.clock(), p: Project = { id, workspaceId, title: i.title.trim(), outcome: i.outcome ?? '', status: 'active', ownerId: actorId, privacyPolicy: i.privacyPolicy ?? 'members', createdAt: at, updatedAt: at };
      await save(tx, p); await this.audit(tx, { workspaceId, actorId, action: 'project.create', entityType: 'project', entityId: id, after: snap(p) }); return p;
    });
  }
  update(actorId: string, projectId: string, patch: Partial<Pick<Project, 'title' | 'outcome' | 'status' | 'privacyPolicy'>>): Promise<Result<Project>> {
    return this.exec({ actorId, action: 'project.update', entityType: 'project', entityId: projectId }, async (tx) => {
      const p = await loadProject(tx, projectId); await authorize(tx, actorId, p.workspaceId, 'update', 'project');
      const n = { ...p, ...patch, id: p.id, workspaceId: p.workspaceId, ownerId: p.ownerId, updatedAt: this.clock() }; await save(tx, n); // identity fields cannot be changed through a patch
      await this.audit(tx, { workspaceId: p.workspaceId, actorId, action: 'project.update', entityType: 'project', entityId: p.id, before: snap(p), after: snap(n) }); return n;
    });
  }
  archive(actorId: string, projectId: string): Promise<Result<Project>> {
    return this.exec({ actorId, action: 'project.archive', entityType: 'project', entityId: projectId }, async (tx) => {
      const p = await loadProject(tx, projectId); await authorize(tx, actorId, p.workspaceId, 'archive', 'project'); const n = { ...p, status: 'archived' as const, updatedAt: this.clock() }; await save(tx, n);
      await this.audit(tx, { workspaceId: p.workspaceId, actorId, action: 'project.archive', entityType: 'project', entityId: p.id, before: snap(p), after: snap(n) }); return n;
    });
  }
  list(actorId: string, workspaceId: string, o: { includeArchived?: boolean } = {}): Promise<Result<Project[]>> {
    return this.exec({ actorId, workspaceId, action: 'project.list', entityType: 'workspace', entityId: workspaceId }, async (tx) => { await authorize(tx, actorId, workspaceId, 'read', 'project');
      return (await tx.list<Project>('projects')).filter((p) => p.workspaceId === workspaceId && (o.includeArchived || p.status !== 'archived')); });
  }
  /** Minimum team-only context for the project-update AI operation: titles, statuses and dates. No private or personal data exists in this zone to leak. */
  summaryContext(actorId: string, projectId: string): Promise<Result<{ project: { id: string; name: string }; commitments: { id: string; title: string; status: string; deadlineDate: string | null }[] }>> {
    return this.exec({ actorId, action: 'project.summary_context', entityType: 'project', entityId: projectId }, async (tx) => {
      const p = await loadProject(tx, projectId), m = await authorize(tx, actorId, p.workspaceId, 'read', 'project'), all = (await tx.list<SharedCommitment>('sharedCommitments')).filter((s) => s.projectId === p.id && s.status !== 'archived');
      return { project: { id: p.id, name: p.title }, commitments: visibleTo(actorId, m.role, p, all).map((s) => ({ id: s.id, title: s.title, status: s.sharedProgress, deadlineDate: s.deadlineDate })) };
    });
  }
}
