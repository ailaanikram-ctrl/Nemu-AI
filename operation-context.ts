// Minimum approved context per operation (blueprint 14, 4). Only listed fields are ever sent; sensitive keys on the wrong operation are refused.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import type { ConsentKey } from '../wellbeing/wellbeing-privacy.ts';
import type { AiOperation } from './prompt-registry.ts';

export interface OpConfig { zone: 'PERSONAL_CORE' | 'WELLBEING_VAULT' | 'TEAM_WORKSPACE'; tools: string[]; textKey: string | null; consent: ConsentKey | null; coaching: boolean; offline: boolean; keys: string[] }
const C = ['commitment', 'language'];
export const OP_CONFIG: Record<AiOperation, OpConfig> = {
  capture_interpretation: { zone: 'PERSONAL_CORE', tools: [], textKey: 'text', consent: null, coaching: false, offline: true, keys: ['text', 'now', 'tz', 'language'] },
  mind_unload: { zone: 'PERSONAL_CORE', tools: [], textKey: 'text', consent: null, coaching: true, offline: true, keys: ['text', 'now', 'tz', 'language'] },
  task_enrichment: { zone: 'PERSONAL_CORE', tools: ['get_commitment', 'get_deadline_analysis'], textKey: null, consent: null, coaching: true, offline: false, keys: C },
  first_step_generation: { zone: 'PERSONAL_CORE', tools: ['get_commitment', 'propose_first_step'], textKey: null, consent: null, coaching: true, offline: false, keys: C },
  task_breakdown: { zone: 'PERSONAL_CORE', tools: ['get_commitment', 'propose_first_step'], textKey: null, consent: null, coaching: true, offline: false, keys: C },
  wellbeing_checkin_interpretation: { zone: 'WELLBEING_VAULT', tools: [], textKey: 'text', consent: 'storeLocally', coaching: true, offline: false, keys: ['text', 'now', 'language'] },
  wellbeing_reflection: { zone: 'WELLBEING_VAULT', tools: ['get_user_approved_capacity'], textKey: null, consent: 'usePrivateInsights', coaching: true, offline: false, keys: ['observations', 'capacityLevel', 'dateRange', 'language'] },
  scheduling_preference_interpretation: { zone: 'PERSONAL_CORE', tools: ['get_calendar_range', 'get_free_slots'], textKey: 'text', consent: null, coaching: false, offline: false, keys: ['text', 'tz', 'language'] },
  plan_explanation: { zone: 'PERSONAL_CORE', tools: ['get_deadline_analysis', 'get_free_slots'], textKey: null, consent: null, coaching: true, offline: false, keys: ['plan', 'language'] },
  project_update_summary: { zone: 'TEAM_WORKSPACE', tools: ['get_project_summary', 'propose_project_update'], textKey: null, consent: null, coaching: false, offline: false, keys: ['project', 'commitments', 'language'] },
  wellbeing_share_summary: { zone: 'TEAM_WORKSPACE', tools: [], textKey: null, consent: null, coaching: false, offline: false, keys: ['availability', 'language'] },
};
const SENSITIVE = /^(mood|stress|sleep|wellbeing|capacity|capacityLevel|mentalLoad|mental_load|entries|reflection|checkin|medication|health|energy)$/i;
/** Secrets and card-like numbers never leave the device. Ordinary phone numbers a task needs are left alone. */
export function redactSecrets(s: string): string {
  return s.replace(/\b(?:\d[ -]?){13,19}\b/g, '[number removed]').replace(/\b(?:sk|pk|api|key|tok)[-_][A-Za-z0-9_-]{16,}\b/gi, '[secret removed]').replace(/\bBearer\s+[A-Za-z0-9._-]{16,}/gi, '[secret removed]').replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[secret removed]');
}
function clean(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return redactSecrets(v.slice(0, 8000));
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object' && depth < 5) return Object.fromEntries(Object.entries(v as object).slice(0, 60).map(([k, x]) => [k, clean(x, depth + 1)]));
  return v;
}
function sensitiveKey(v: unknown, depth = 0): string | null {
  if (!v || typeof v !== 'object' || depth > 5) return null;
  for (const [k, x] of Object.entries(v as object)) { if (SENSITIVE.test(k)) return k; const n = sensitiveKey(x, depth + 1); if (n) return n; }
  return null;
}
export function buildContext(op: AiOperation, input: Record<string, unknown>): Result<Record<string, unknown>> {
  const cfg = OP_CONFIG[op]; if (!cfg) return err('unknown_operation', `Unknown operation ${op}.`);
  const picked: Record<string, unknown> = {}; for (const k of cfg.keys) if (input[k] !== undefined) picked[k] = clean(input[k]);
  // Wellbeing-shaped data may only travel with wellbeing operations. Anywhere else is a trust-zone violation, not a silent drop.
  if (cfg.zone !== 'WELLBEING_VAULT' && op !== 'wellbeing_share_summary') { const bad = sensitiveKey(picked); if (bad) return err('zone_violation', `"${bad}" cannot be sent with ${op}.`); }
  return ok(picked);
}
export function collectIds(v: unknown, out = new Set<string>(), depth = 0): Set<string> {
  if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) out.add(v.toLowerCase());
  else if (Array.isArray(v) && depth < 8) v.forEach((x) => collectIds(x, out, depth + 1));
  else if (v && typeof v === 'object' && depth < 8) Object.values(v as object).forEach((x) => collectIds(x, out, depth + 1));
  return out;
}
