// Tool policy (blueprint 14.3). Qwen may READ and may PROPOSE. It can never execute, and some tools do not exist for it at all.
export const READ_TOOLS = ['get_commitment', 'search_commitments', 'get_calendar_range', 'get_free_slots', 'get_deadline_analysis', 'get_project_summary', 'get_user_approved_capacity'] as const;
export const PROPOSAL_TOOLS = ['propose_commitment', 'propose_first_step', 'propose_work_blocks', 'propose_reschedule', 'propose_recovery_plan', 'propose_project_update'] as const;
/** Never exposed to the model, under any operation. */
export const FORBIDDEN_TOOLS = ['send_message', 'permanently_delete', 'change_medication', 'publish_health_data', 'change_team_permission', 'arbitrary_calendar_write', 'read_private_wellbeing_for_team', 'execute_sql'] as const;
export type ToolKind = 'read' | 'proposal' | 'forbidden' | 'unknown';
export function toolKind(name: string): ToolKind {
  if ((FORBIDDEN_TOOLS as readonly string[]).includes(name)) return 'forbidden';
  if ((READ_TOOLS as readonly string[]).includes(name)) return 'read';
  if ((PROPOSAL_TOOLS as readonly string[]).includes(name)) return 'proposal';
  return 'unknown';
}
