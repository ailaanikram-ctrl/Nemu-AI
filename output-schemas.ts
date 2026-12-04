// One strict output schema per operation (blueprint 14). Every fact carries value, origin and sourceText; the model can never claim "confirmed".
import { ENERGY, WELLBEING_CATEGORIES } from '../../domain/enums.ts';
import { wellbeingValueError } from '../../domain/schemas.ts';
import type { WellbeingCategory } from '../../domain/schemas.ts';
import { validateAiPayload, validateCandidate } from '../../capture/types.ts';
import { validateFirstStep } from '../../priority/startability.ts';
import { isUuid } from '../../utils/ids.ts';
import type { AiOperation } from '../prompt-registry.ts';

export const AI_ORIGINS = ['extracted', 'inferred', 'suggested', 'unknown'] as const;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
type Check = (v: unknown) => string | null;
const str = (min: number, max: number): Check => (v) => (typeof v === 'string' && v.trim().length >= min && v.length <= max ? null : `must be text of ${min} to ${max} characters`);
const int = (min: number, max: number): Check => (v) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? null : `must be a whole number from ${min} to ${max}`);
const oneOf = (l: readonly string[]): Check => (v) => (typeof v === 'string' && l.includes(v) ? null : `must be one of ${l.join(', ')}`);
const list = (c: Check, max: number): Check => (v) => { if (!Array.isArray(v) || v.length > max) return `must be a list of at most ${max}`; for (const x of v) { const e = c(x); if (e) return `item ${e}`; } return null; };

function fct(name: string, f: unknown, check: Check, o: { origins?: readonly string[]; required?: boolean } = {}): string | null {
  if (!isObj(f)) return `${name} must be a fact {value, origin, sourceText}`;
  for (const k of Object.keys(f)) if (!['value', 'origin', 'sourceText'].includes(k)) return `${name}: unknown field ${k}`;
  if (!(o.origins ?? AI_ORIGINS).includes(f.origin as never)) return `${name}: origin must be one of ${(o.origins ?? AI_ORIGINS).join(', ')}`; // "confirmed" is never accepted from AI
  if (f.sourceText !== null && f.sourceText !== undefined && (typeof f.sourceText !== 'string' || f.sourceText.length > 500)) return `${name}: invalid sourceText`;
  if (f.value === null) return o.required ? `${name}: a value is required` : null;
  const e = check(f.value); return e ? `${name}: ${e}` : null;
}
const needsId = (o: Record<string, unknown>) => (isUuid(o.taskId) ? null : 'taskId must be a UUID');
const HM = /^([01]\d|2[0-3]):[0-5]\d$/, DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const PREF: Record<string, Check> = {
  protect_time: (v) => (isObj(v) && typeof v.start === 'string' && typeof v.end === 'string' && HM.test(v.start) && HM.test(v.end) && v.start < v.end ? null : 'must be {start,end} as HH:MM'),
  avoid_days: list(oneOf(DAYS), 7), prefer_time_of_day: oneOf(['morning', 'afternoon', 'evening']), max_blocks_per_day: int(1, 12), min_block_minutes: int(5, 180) };
const NOT_USER_AUTHORED = ['medication_reminder', 'appointment_reminder']; // reminders are written by the user, never by AI

export const PAYLOAD_KEYS: Record<AiOperation, string[]> = {
  capture_interpretation: ['candidates', 'clarifications'], mind_unload: ['suggestions', 'reflection'], task_enrichment: ['taskId', 'brief', 'estimatedMinutes', 'energyRequired', 'contextTags'],
  first_step_generation: ['taskId', 'step'], task_breakdown: ['taskId', 'steps'], wellbeing_checkin_interpretation: ['fields'], wellbeing_reflection: ['text', 'observations'],
  scheduling_preference_interpretation: ['preferences'], plan_explanation: ['text', 'referencedBlockIds'], project_update_summary: ['text', 'items'], wellbeing_share_summary: ['availability'] };

export function validatePayload(op: AiOperation, o: Record<string, unknown>): string | null {
  switch (op) {
    case 'capture_interpretation': return validateAiPayload(o);
    case 'mind_unload': {
      if (!Array.isArray(o.suggestions) || o.suggestions.length > 10) return 'suggestions must be a list of at most 10';
      for (const c of o.suggestions) { const e = validateCandidate(c, true); if (e) return e; if (!['commitment', 'waiting_item'].includes((c as { type: string }).type)) return 'suggestions may only be commitments or waiting items'; }
      return o.reflection === null || o.reflection === undefined || str(1, 600)(o.reflection) === null ? null : 'reflection must be null or short text';
    }
    case 'task_enrichment': return needsId(o) ?? fct('brief', o.brief, str(1, 240)) ?? fct('estimatedMinutes', o.estimatedMinutes, int(1, 1440)) ?? fct('energyRequired', o.energyRequired, oneOf(ENERGY))
      ?? fct('contextTags', o.contextTags, list(str(1, 40), 10));
    case 'first_step_generation': {
      if (!isObj(o.step)) return 'step is required'; const t = fct('step.title', o.step.title, str(3, 200), { origins: ['suggested', 'inferred'], required: true }); if (t) return t;
      const check = validateFirstStep((o.step.title as { value: string }).value); if (!check.ok) return `step.title is not a concrete first step (${check.reason})`;
      return needsId(o) ?? fct('step.estimatedMinutes', o.step.estimatedMinutes, int(2, 15), { origins: ['suggested', 'inferred'] });
    }
    case 'task_breakdown': {
      const id = needsId(o); if (id) return id; if (!Array.isArray(o.steps) || o.steps.length < 1 || o.steps.length > 10) return 'steps must be a list of 1 to 10';
      for (const [i, s] of o.steps.entries()) {
        if (!isObj(s)) return `step ${i} must be an object`;
        const e = fct(`steps[${i}].title`, s.title, str(3, 200), { origins: ['suggested', 'inferred'], required: true }) ?? fct(`steps[${i}].estimatedMinutes`, s.estimatedMinutes, int(2, 120), { origins: ['suggested', 'inferred'] }); if (e) return e;
        if (!Array.isArray(s.dependsOn) || s.dependsOn.some((d) => !Number.isInteger(d) || (d as number) < 0 || (d as number) >= i)) return `steps[${i}].dependsOn may only point to earlier steps`;
      }
      return validateFirstStep(((o.steps[0] as { title: { value: string } }).title).value).ok ? null : 'the first step is not concrete enough';
    }
    case 'wellbeing_checkin_interpretation': {
      if (!Array.isArray(o.fields) || o.fields.length < 1 || o.fields.length > 8) return 'fields must be a list of 1 to 8';
      for (const f of o.fields) {
        if (!isObj(f)) return 'each field must be an object'; if (!(WELLBEING_CATEGORIES as readonly string[]).includes(f.category as string) || NOT_USER_AUTHORED.includes(f.category as string)) return `category ${String(f.category)} is not allowed`;
        const e = wellbeingValueError(f.category as WellbeingCategory, f.value); if (e) return e; if (!['extracted', 'inferred'].includes(f.origin as string)) return 'origin must be extracted or inferred';
        if (f.sourceText !== null && str(1, 500)(f.sourceText) !== null) return 'sourceText must be null or short text';
      } return null;
    }
    case 'wellbeing_reflection': return str(1, 600)(o.text) ?? list(str(1, 200), 3)(o.observations);
    case 'scheduling_preference_interpretation': {
      if (!Array.isArray(o.preferences) || o.preferences.length > 10) return 'preferences must be a list of at most 10';
      for (const p of o.preferences) { if (!isObj(p) || !PREF[p.kind as string]) return 'unknown preference kind'; const e = PREF[p.kind as string](p.value) ?? str(1, 300)(p.sourceText); if (e) return `${String(p.kind)}: ${e}`; }
      return null;
    }
    case 'plan_explanation': return str(1, 800)(o.text) ?? list((v) => (isUuid(v) ? null : 'must be a UUID'), 50)(o.referencedBlockIds);
    case 'project_update_summary': {
      const t = str(1, 800)(o.text); if (t) return t; if (!Array.isArray(o.items) || o.items.length > 30) return 'items must be a list of at most 30';
      for (const i of o.items) if (!isObj(i) || !isUuid(i.commitmentId) || str(1, 200)(i.status)) return 'each item needs a commitmentId and a short status'; return null;
    }
    case 'wellbeing_share_summary': return oneOf(['available', 'limited_availability', 'unavailable'])(o.availability);
  }
}
