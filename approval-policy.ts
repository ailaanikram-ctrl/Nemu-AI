import { maxRisk, riskOf } from './risk-policy.ts';
import type { RiskLevel } from './risk-policy.ts';
import type { PlanAction } from '../domain/schemas.ts';

/** 0 manual, 1 suggest, 2 prepare tentative private blocks, 3 flexible Nemu-owned blocks, 4 managed schedule. Never raised silently. */
export type Autonomy = 0 | 1 | 2 | 3 | 4;
export type Approval = 'none' | 'undo_only' | 'confirmation' | 'explicit_confirmation' | 'strong_confirmation';

export function approvalFor(risk: RiskLevel, autonomy: Autonomy): Approval {
  switch (risk) {
    case 'READ_ONLY': return 'none';
    case 'LOCAL_REVERSIBLE': return autonomy >= 2 ? 'undo_only' : 'confirmation';
    case 'IMPORTANT_LOCAL_CHANGE': return 'confirmation';
    case 'EXTERNAL_WRITE': case 'SENSITIVE_SHARE': return 'explicit_confirmation';
    case 'IRREVERSIBLE_OR_COMMUNICATIVE': return 'strong_confirmation';
  }
}
/** Rescheduling several existing blocks is an important change; adding new private blocks is reversible. */
export function planRisk(actions: PlanAction[], o: { changesToExistingBlocks: number }): RiskLevel {
  const base = maxRisk(actions.map((a) => riskOf(a.type)));
  return o.changesToExistingBlocks > 3 ? maxRisk([base, 'IMPORTANT_LOCAL_CHANGE']) : base;
}
