// Risk levels (blueprint 15). Unknown actions get the strictest level, so a new action is never accidentally easy.
export const RISK_LEVELS = ['READ_ONLY', 'LOCAL_REVERSIBLE', 'IMPORTANT_LOCAL_CHANGE', 'EXTERNAL_WRITE', 'SENSITIVE_SHARE', 'IRREVERSIBLE_OR_COMMUNICATIVE'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const ACTION_RISK: Record<string, RiskLevel> = {
  find_free_slots: 'READ_ONLY', calculate: 'READ_ONLY', explain: 'READ_ONLY',
  create_work_block: 'LOCAL_REVERSIBLE', cancel_work_block: 'LOCAL_REVERSIBLE', complete_commitment: 'LOCAL_REVERSIBLE', save_first_step: 'LOCAL_REVERSIBLE',
  move_work_block: 'IMPORTANT_LOCAL_CHANGE', change_deadline: 'IMPORTANT_LOCAL_CHANGE', release_hard_commitment: 'IMPORTANT_LOCAL_CHANGE',
  create_external_event: 'EXTERNAL_WRITE', update_external_event: 'EXTERNAL_WRITE', draft_from_private_email: 'EXTERNAL_WRITE', share_wellbeing: 'SENSITIVE_SHARE',
  delete_permanently: 'IRREVERSIBLE_OR_COMMUNICATIVE', send_message: 'IRREVERSIBLE_OR_COMMUNICATIVE', change_team_permission: 'IRREVERSIBLE_OR_COMMUNICATIVE' };
export const riskOf = (type: string): RiskLevel => ACTION_RISK[type] ?? 'IRREVERSIBLE_OR_COMMUNICATIVE';
export const maxRisk = (levels: RiskLevel[]): RiskLevel => levels.reduce<RiskLevel>((m, l) => (RISK_LEVELS.indexOf(l) > RISK_LEVELS.indexOf(m) ? l : m), 'READ_ONLY');
