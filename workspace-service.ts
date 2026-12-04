import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { deriveId, newId } from '../utils/ids.ts';
import { membershipSchema, workspaceSchema } from '../domain/schemas.ts';
import type { Availability, Membership, Role, SharedCommitment, Workspace } from '../domain/schemas.ts';
import type { Rec, ZonedTx } from '../storage/database.ts';
import { authorize, forbidden } from './permission-service.ts';
import { TeamBase } from './team-base.ts';

const put = async (tx: ZonedTx, store: 'workspaces' | 'memberships', rec: Workspace | Membership) => {
  const v = (store === 'workspaces' ? workspaceSchema : membershipSchema).parse(rec); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details); await tx.put(store, rec as unknown as Rec);
};
export const membershipId = (workspaceId: string, userId: string) => deriveId('membership', workspaceId, userId);
const activeOwners = (all: Membership[], ws: string) => all.filter((m) => m.workspaceId === ws && m.role === 'owner' && !m.removedAt);

export class WorkspaceService extends TeamBase {
  create(actorId: string, name: string): Promise<Result<{ workspace: Workspace; membership: Membership }>> {
    const at = this.clock(), workspace: Workspace = { id: newId(), name: name.trim(), ownerId: actorId, createdAt: at, updatedAt: at, archivedAt: null };
    const membership: Membership = { id: membershipId(workspace.id, actorId), workspaceId: workspace.id, userId: actorId, role: 'owner', availability: null, availabilityUpdatedAt: null, createdAt: at, updatedAt: at, removedAt: null };
    return this.exec({ actorId, workspaceId: workspace.id, action: 'workspace.create', entityType: 'workspace', entityId: workspace.id }, async (tx) => {
      await put(tx, 'workspaces', workspace); await put(tx, 'memberships', membership); await this.audit(tx, { workspaceId: workspace.id, actorId, action: 'workspace.create', entityType: 'workspace', entityId: workspace.id, after: { name: workspace.name } });
      return { workspace, membership };
    });
  }
  listMine(actorId: string): Promise<Result<Workspace[]>> {
    return this.db.transact('TEAM_WORKSPACE', async (tx) => { const ids = new Set((await tx.list<Membership>('memberships')).filter((m) => m.userId === actorId && !m.removedAt).map((m) => m.workspaceId));
      return (await tx.list<Workspace>('workspaces')).filter((w) => ids.has(w.id) && !w.archivedAt); });
  }
  /** Teams appears in the app only when the user belongs to at least one workspace (blueprint 6). */
  async hasWorkspace(actorId: string): Promise<boolean> { const r = await this.listMine(actorId); return r.ok && r.value.length > 0; }
  /** Only owners manage membership. Being invited is not being an administrator. */
  invite(actorId: string, workspaceId: string, userId: string, role: Role): Promise<Result<Membership>> {
    return this.exec({ actorId, workspaceId, action: 'membership.invite', entityType: 'membership', entityId: membershipId(workspaceId, userId) }, async (tx) => {
      await authorize(tx, actorId, workspaceId, 'configure', 'membership'); const at = this.clock(), id = membershipId(workspaceId, userId), ex = await tx.get<Membership>('memberships', id);
      if (ex && !ex.removedAt) throw new AppFail('already_member', 'That person is already a member.');
      const m: Membership = { id, workspaceId, userId, role, availability: null, availabilityUpdatedAt: null, createdAt: ex?.createdAt ?? at, updatedAt: at, removedAt: null };
      await put(tx, 'memberships', m); await this.audit(tx, { workspaceId, actorId, action: 'membership.invite', entityType: 'membership', entityId: id, after: { userId, role } }); return m;
    });
  }
  changeRole(actorId: string, workspaceId: string, userId: string, role: Role): Promise<Result<Membership>> {
    return this.exec({ actorId, workspaceId, action: 'membership.change_role', entityType: 'membership', entityId: membershipId(workspaceId, userId) }, async (tx) => {
      await authorize(tx, actorId, workspaceId, 'configure', 'membership'); const all = await tx.list<Membership>('memberships'), m = all.find((x) => x.workspaceId === workspaceId && x.userId === userId && !x.removedAt);
      if (!m) throw new AppFail('not_found', 'That person is not a member.'); if (m.role === 'owner' && role !== 'owner' && activeOwners(all, workspaceId).length === 1) throw new AppFail('last_owner', 'A workspace needs at least one owner.');
      const n = { ...m, role, updatedAt: this.clock() }; await put(tx, 'memberships', n); await this.audit(tx, { workspaceId, actorId, action: 'membership.change_role', entityType: 'membership', entityId: m.id, before: { role: m.role }, after: { role } }); return n;
    });
  }
  /** Owners remove members; anyone may leave. Their assigned work goes back to unassigned so nothing is stranded. */
  removeMember(actorId: string, workspaceId: string, userId: string): Promise<Result<void>> {
    return this.exec({ actorId, workspaceId, action: 'membership.remove', entityType: 'membership', entityId: membershipId(workspaceId, userId) }, async (tx) => {
      if (actorId === userId) await authorize(tx, actorId, workspaceId, 'read', 'workspace'); else await authorize(tx, actorId, workspaceId, 'configure', 'membership');
      const all = await tx.list<Membership>('memberships'), m = all.find((x) => x.workspaceId === workspaceId && x.userId === userId && !x.removedAt); if (!m) throw new AppFail('not_found', 'That person is not a member.');
      if (m.role === 'owner' && activeOwners(all, workspaceId).length === 1) throw new AppFail('last_owner', 'A workspace needs at least one owner. Transfer ownership first.');
      const at = this.clock(); await put(tx, 'memberships', { ...m, removedAt: at, availability: null, availabilityUpdatedAt: null, updatedAt: at });
      for (const sc of (await tx.list<SharedCommitment>('sharedCommitments')).filter((s) => s.workspaceId === workspaceId && s.assigneeId === userId && s.status !== 'archived')) {
        const n = { ...sc, assigneeId: null, sharedProgress: 'not_accepted' as const, status: sc.status === 'completed' ? sc.status : 'open' as const, version: sc.version + 1, updatedAt: at };
        if (sc.status === 'completed') n.sharedProgress = 'completed' as never; await tx.put('sharedCommitments', n as unknown as Rec);
        await this.audit(tx, { workspaceId, actorId, action: 'shared_commitment.unassigned_on_removal', entityType: 'sharedCommitment', entityId: sc.id, before: { assigneeId: userId }, after: { assigneeId: null }, source: 'system' });
      }
      await this.audit(tx, { workspaceId, actorId, action: 'membership.remove', entityType: 'membership', entityId: m.id, before: { role: m.role }, after: { removed: true } });
    });
  }
  transferOwnership(actorId: string, workspaceId: string, toUserId: string): Promise<Result<Workspace>> {
    return this.exec({ actorId, workspaceId, action: 'workspace.transfer_ownership', entityType: 'workspace', entityId: workspaceId }, async (tx) => {
      await authorize(tx, actorId, workspaceId, 'configure', 'workspace'); const ws = await tx.get<Workspace>('workspaces', workspaceId); if (!ws) throw forbidden();
      const all = await tx.list<Membership>('memberships'), to = all.find((m) => m.workspaceId === workspaceId && m.userId === toUserId && !m.removedAt), me = all.find((m) => m.workspaceId === workspaceId && m.userId === actorId && !m.removedAt);
      if (!to || !me) throw new AppFail('not_found', 'The new owner must already be a member.'); const at = this.clock();
      await put(tx, 'memberships', { ...to, role: 'owner', updatedAt: at }); await put(tx, 'memberships', { ...me, role: 'project_manager', updatedAt: at });
      const n = { ...ws, ownerId: toUserId, updatedAt: at }; await put(tx, 'workspaces', n); await this.audit(tx, { workspaceId, actorId, action: 'workspace.transfer_ownership', entityType: 'workspace', entityId: workspaceId, before: { ownerId: ws.ownerId }, after: { ownerId: toUserId } }); return n;
    });
  }
  /** What the team can see about members: role and an approved availability state. Never a reason. */
  members(actorId: string, workspaceId: string): Promise<Result<{ userId: string; role: Role; availability: Availability | null }[]>> {
    return this.exec({ actorId, workspaceId, action: 'membership.list', entityType: 'membership', entityId: workspaceId }, async (tx) => { await authorize(tx, actorId, workspaceId, 'read', 'membership');
      return (await tx.list<Membership>('memberships')).filter((m) => m.workspaceId === workspaceId && !m.removedAt).map((m) => ({ userId: m.userId, role: m.role, availability: m.availability })); });
  }
}
