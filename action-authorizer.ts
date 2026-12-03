// Approval authorizes ONE exact plan version, ONCE (blueprint 15).
import type { Plan } from '../domain/schemas.ts';
export type AuthResult = { ok: true } | { ok: false; code: 'already_executed' | 'not_executable' | 'approval_required'; message: string };

export function canExecute(p: Pick<Plan, 'status' | 'version' | 'approvalRequirement' | 'approvedVersion' | 'approvedAt'>): AuthResult {
  if (p.status === 'active' || p.status === 'completed') return { ok: false, code: 'already_executed', message: 'This plan has already been applied.' };
  if (p.status !== 'proposed' && p.status !== 'approved') return { ok: false, code: 'not_executable', message: `A ${p.status} plan cannot be applied.` };
  if (p.approvalRequirement === 'none' || p.approvalRequirement === 'undo_only') return { ok: true };
  if (p.status === 'approved' && p.approvedAt && p.approvedVersion === p.version) return { ok: true };
  return { ok: false, code: 'approval_required', message: 'Nothing changes until you confirm this plan.' };
}
