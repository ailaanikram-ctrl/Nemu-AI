// Capture interpretation model: every meaningful field carries provenance (blueprint 14.2).
import { CANDIDATE_TYPES, ORIGINS } from '../domain/enums.ts';
import type { Origin } from '../domain/schemas.ts';
import { isValidDate, isValidInstant } from '../utils/dates.ts';

export type CandidateType = (typeof CANDIDATE_TYPES)[number];
export interface Fact<T> { value: T; origin: Origin; sourceText: string | null }
export interface Candidate {
  type: CandidateType; title: Fact<string>; brief: Fact<string | null>; deadlineDate: Fact<string | null>; deadlineAt: Fact<string | null>;
  link: Fact<string | null>; waitingFor: Fact<string | null>; requiresConfirmation: boolean;
}
export interface Clarification { kind: 'deadline' | 'date_format'; severity: 'blocking' | 'serious'; candidateIndex: number; question: string; sourceText: string }
export interface InterpretationResult { candidates: Candidate[]; clarifications: Clarification[]; unknowns: string[] }

export const fact = <T>(value: T, origin: Origin = 'extracted', sourceText: string | null = null): Fact<T> => ({ value, origin, sourceText });
export const none = (): Fact<null> => fact(null, 'unknown');

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const KEYS = ['type', 'title', 'brief', 'deadlineDate', 'deadlineAt', 'link', 'waitingFor', 'requiresConfirmation'];
const SAFE_URL = /^https?:\/\/[^\s<>"']+$/i;

/** Validates a candidate. AI output (fromAi) can never claim `confirmed`: only the user confirms (blueprint 14.4). */
export function validateCandidate(c: unknown, fromAi = false): string | null {
  if (!isObj(c)) return 'candidate must be an object';
  for (const k of Object.keys(c)) if (!KEYS.includes(k)) return `unknown field ${k}`;
  if (!(CANDIDATE_TYPES as readonly string[]).includes(c.type as string)) return 'unknown candidate type';
  if (typeof c.requiresConfirmation !== 'boolean') return 'requiresConfirmation must be true or false';
  for (const k of KEYS.slice(1, 7)) {
    const f = c[k]; if (!isObj(f)) return `${k} must be a fact`;
    if (!(ORIGINS as readonly string[]).includes(f.origin as string)) return `${k}: invalid origin`;
    if (fromAi && f.origin === 'confirmed') return `${k}: AI cannot mark a fact as confirmed`;
    if (f.sourceText !== null && (typeof f.sourceText !== 'string' || f.sourceText.length > 500)) return `${k}: invalid sourceText`;
    const v = f.value;
    if (k === 'title') { if (typeof v !== 'string' || v.trim().length < 1 || v.length > 120) return 'title must be 1 to 120 characters'; continue; }
    if (v === null) continue;
    if (typeof v !== 'string') return `${k} must be text or null`;
    if (k === 'brief' && v.length > 240) return 'brief is too long';
    if (k === 'waitingFor' && v.length > 200) return 'waitingFor is too long';
    if (k === 'deadlineDate' && !isValidDate(v)) return 'deadlineDate must be a real date';
    if (k === 'deadlineAt' && !isValidInstant(v)) return 'deadlineAt must be an ISO date-time with timezone';
    if (k === 'link' && (v.length > 2000 || !SAFE_URL.test(v))) return 'link must be an http or https address';
  }
  return null;
}
const CLAR_KINDS = ['deadline', 'date_format'], SEVERITY = ['blocking', 'serious'];
/** Validates a whole AI payload before anything is used. */
export function validateAiPayload(raw: unknown): string | null {
  if (!isObj(raw)) return 'payload must be an object';
  if (JSON.stringify(raw).length > 50000) return 'payload is too large';
  if (!Array.isArray(raw.candidates) || raw.candidates.length < 1 || raw.candidates.length > 20) return 'candidates must be a list of 1 to 20';
  for (const c of raw.candidates) { const e = validateCandidate(c, true); if (e) return e; }
  const cl = raw.clarifications ?? [];
  if (!Array.isArray(cl) || cl.length > 2) return 'at most two clarifications are allowed';
  for (const q of cl) if (!isObj(q) || !CLAR_KINDS.includes(q.kind as string) || !SEVERITY.includes(q.severity as string) || !Number.isInteger(q.candidateIndex)
    || (q.candidateIndex as number) < 0 || (q.candidateIndex as number) >= raw.candidates.length || typeof q.question !== 'string' || q.question.length > 300) return 'invalid clarification';
  return null;
}
