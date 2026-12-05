// Shared plumbing for team services. Everything runs in the TEAM_WORKSPACE zone only, so a team service can never read the
// Wellbeing Vault or personal tasks. Denied attempts are audited too (in their own transaction, since the mutation is rolled back).
import type { Result } from '../utils/results.ts';
import { nowIso } from '../utils/dates.ts';
import type { Database, ZonedTx } from '../storage/database.ts';
import { recordAudit } from './audit-service.ts';
import type { AuditInput } from './audit-service.ts';

export class TeamBase {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string = nowIso) { this.db = db; this.clock = clock; }
  audit(tx: ZonedTx, i: AuditInput) { return recordAudit(tx, this.clock, i); }
  async exec<T>(meta: { actorId: string; workspaceId?: string | null; action: string; entityType: string; entityId: string }, fn: (tx: ZonedTx) => Promise<T>): Promise<Result<T>> {
    const r = await this.db.transact('TEAM_WORKSPACE', fn);
    if (!r.ok && r.error.code === 'forbidden') await this.db.transact('TEAM_WORKSPACE', async (tx) => {
      // The attempt is filed under the workspace that owns the target, so ITS owners can see who tried. The caller is never told which workspace that is.
      let ws = meta.workspaceId ?? null; const store = meta.entityType === 'sharedCommitment' ? 'sharedCommitments' : meta.entityType === 'project' ? 'projects' : null;
      if (!ws && store) ws = (await tx.get<{ workspaceId: string }>(store, meta.entityId))?.workspaceId ?? null;
      await recordAudit(tx, this.clock, { workspaceId: ws, actorId: meta.actorId, action: meta.action, entityType: meta.entityType, entityId: meta.entityId, result: 'denied' }); });
    return r;
  }
}
