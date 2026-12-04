// May this operation run at all right now? Consent, safety pause and team-sharing approval are checked BEFORE any request is built.
import type { Consent } from '../wellbeing/wellbeing-privacy.ts';
import { OP_CONFIG } from './operation-context.ts';
import type { AiOperation } from './prompt-registry.ts';

export type PolicyDecision = { allowed: true } | { allowed: false; reason: 'consent_required' | 'coaching_suspended' | 'share_not_approved'; message: string };
export function checkPolicy(op: AiOperation, s: { consent?: Consent; coachingSuspended?: boolean; shareApproved?: boolean }): PolicyDecision {
  const cfg = OP_CONFIG[op];
  if (cfg.zone === 'WELLBEING_VAULT' && cfg.consent && !s.consent?.[cfg.consent]) return { allowed: false, reason: 'consent_required', message: 'This needs a wellbeing permission you have not turned on.' };
  if (op === 'wellbeing_share_summary' && s.shareApproved !== true) return { allowed: false, reason: 'share_not_approved', message: 'Sharing availability has not been approved.' };
  if (cfg.coaching && s.coachingSuspended) return { allowed: false, reason: 'coaching_suspended', message: 'Suggestions are paused. You can resume them any time.' };
  return { allowed: true };
}
