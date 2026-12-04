// Deny by default (blueprint 13). Identity, membership, role, permission, ownership and assignment are SEPARATE things:
// a role grants verbs on resources; assignment only lets you report progress on your own item and never grants admin rights.
import { AppFail } from '../utils/results.ts';
import { VERBS } from '../domain/enums.ts';
import type { Membership, Role } from '../domain/schemas.ts';
import type { ZonedTx } from '../storage/database.ts';

export type Verb = (typeof VERBS)[number];
export type Resource = 'workspace' | 'project' | 'shared_commitment' | 'membership' | 'audit';
const READ: Verb[] = ['read'];
export const MATRIX: Record<Role, Partial<Record<Resource, readonly Verb[]>>> = {
  owner: { workspace: VERBS, project: VERBS, shared_commitment: VERBS, membership: VERBS, audit: ['read', 'export'] },
  project_manager: { workspace: READ, project: ['create', 'read', 'update', 'assign', 'approve', 'archive', 'export'], shared_commitment: ['create', 'read', 'update', 'delete', 'assign', 'approve', 'archive', 'export'], membership: READ, audit: READ },
  contributor: { workspace: READ, project: READ, shared_commitment: READ, membership: READ },
  viewer: { workspace: READ, project: READ, shared_commitment: READ, membership: READ },
  guest: { project: READ, shared_commitment: READ }, // guests are further limited to items assigned to them (see visibleTo)
};
/** Anything not listed is denied. */
export const roleAllows = (role: Role, verb: Verb, resource: Resource): boolean => !!MATRIX[role]?.[resource]?.includes(verb);
/** Roles that may do work on an assigned item. Viewers can read but never be assigned work or report progress. */
export const CAN_WORK: Role[] = ['owner', 'project_manager', 'contributor', 'guest'];
export const isManager = (r: Role) => r === 'owner' || r === 'project_manager';
const DENIED = 'You do not have access.'; // the same words for "missing" and "someone else's": no leak about what exists

export async function activeMembership(tx: ZonedTx, userId: string, workspaceId: string): Promise<Membership | null> {
  const all = await tx.list<Membership>('memberships'); return all.find((m) => m.workspaceId === workspaceId && m.userId === userId && !m.removedAt) ?? null;
}
/** Throws forbidden unless the actor is an active member whose role allows the verb on the resource. */
export async function authorize(tx: ZonedTx, userId: string, workspaceId: string, verb: Verb, resource: Resource): Promise<Membership> {
  const m = await activeMembership(tx, userId, workspaceId);
  if (!m || !roleAllows(m.role, verb, resource)) throw new AppFail('forbidden', DENIED);
  return m;
}
export const forbidden = (): AppFail => new AppFail('forbidden', DENIED);
