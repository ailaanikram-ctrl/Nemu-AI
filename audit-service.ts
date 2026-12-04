// Every team mutation creates an AuditEvent in the SAME transaction (blueprint 13). Append-only: there is no update or delete.
import { newId } from '../utils/ids.ts';
import { AppFail, ok, err } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { auditEventSchema } from '../domain/schemas.ts';
import type { AuditEvent } from '../domain/schemas.ts';
import type { Database, Rec, ZonedTx } from '../storage/database.ts';
import { SENSITIVE } from '../ai/operation-context.ts';
import { authorize } from './permission-service.ts';

export interface AuditInput { workspaceId: string | null; actorId: string; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown; source?: AuditEvent['source']; approvalId?: string | null; result?: AuditEvent['result'] }
/** Defense in depth: strips anything that even looks like private data, and keeps only simple values. */
export function safeSnapshot(v: unknown, depth = 0): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v.slice(0, 300); if (typeof v !== 'object') return v; if (depth > 3) return null;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => safeSnapshot(x, depth + 1));
  return Object.fromEntries(Object.entries(v as object).filter(([k]) => !SENSITIVE.test(k) && !/reason/i.test(k)).map(([k, x]) => [k, safeSnapshot(x, depth + 1)]));
}
export async function recordAudit(tx: ZonedTx, clock: () => string, i: AuditInput): Promise<AuditEvent> {
  const e: AuditEvent = { id: newId(), workspaceId: i.workspaceId, actorId: i.actorId, action: i.action, entityType: i.entityType, entityId: i.entityId, beforeSnapshot: i.before === undefined ? null : safeSnapshot(i.before),
    afterSnapshot: i.after === undefined ? null : safeSnapshot(i.after), source: i.source ?? 'user', approvalId: i.approvalId ?? null, result: i.result ?? 'success', createdAt: clock() };
  const v = auditEventSchema.parse(e); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
  await tx.put('auditEvents', e as unknown as Rec); return e;
}
export class AuditService {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string) { this.db = db; this.clock = clock; }
  /** Owners and project managers can read the workspace's history. Nobody else can. */
  async history(actorId: string, workspaceId: string, o: { entityId?: string; limit?: number } = {}): Promise<Result<AuditEvent[]>> {
    return this.db.transact('TEAM_WORKSPACE', async (tx) => { await authorize(tx, actorId, workspaceId, 'read', 'audit');
      return (await tx.list<AuditEvent>('auditEvents')).filter((e) => e.workspaceId === workspaceId && (!o.entityId || e.entityId === o.entityId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, o.limit ?? 100); });
  }
}
export { ok, err };
