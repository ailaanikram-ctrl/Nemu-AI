// Everything the model returns is checked before anything is used (blueprint 14.4). Invalid output fails safely.
import { isCalm } from '../wellbeing/language-guard.ts';
import { FORBIDDEN_TOOLS, toolKind } from './tools.ts';
import { PAYLOAD_KEYS, validatePayload } from './schemas/output-schemas.ts';
import { PROMPT_VERSION, SCHEMA_VERSION } from './prompt-registry.ts';
import type { AiOperation } from './prompt-registry.ts';
import { collectIds } from './operation-context.ts';

export interface ToolCall { name: string; args: Record<string, unknown> }
export interface AiEnvelope { promptVersion: string; schemaVersion: string; operation: AiOperation; toolCalls?: ToolCall[]; [k: string]: unknown }
export interface ValidationContext { operation: AiOperation; sourceText?: string; allowedEntityIds: Set<string>; allowedTools: readonly string[] }
export interface AiViolation { code: string; message: string }
export type ValidationResult = { ok: true; value: AiEnvelope } | { ok: false; violations: AiViolation[] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const FORBIDDEN_FIELDS = new Set(['executed', 'result', 'results', 'toolResults', 'apiKey', 'sql', 'diagnosis', 'score']);
const PROSE_KEYS = new Set(['text', 'reflection', 'observations', 'status']);
const CLAIMS_SUCCESS = /\b(i('| ha)ve|i|we('| ha)ve|nemu has) (just )?(sent|deleted|scheduled|created|booked|updated|moved|cancelled|canceled|published|emailed|saved)\b|\bsuccessfully (sent|scheduled|created|deleted|updated)\b/i;
const WELLBEING_LEAK = /\b(mood|stress(ed)?|anxi\w+|depress\w+|sleep\w*|medicat\w+|therap\w+|ill(ness)?|sick|mental|burn-?out|wellbeing|wellness|diagnos\w+|recovery mode|private note)\b/i;
const TEAM_OPS: AiOperation[] = ['project_update_summary', 'wellbeing_share_summary'];

function walk(v: unknown, f: (k: string | null, s: string) => void, key: string | null = null, depth = 0): void {
  if (typeof v === 'string') f(key, v); else if (Array.isArray(v) && depth < 8) v.forEach((x) => walk(x, f, key, depth + 1));
  else if (isObj(v) && depth < 8) for (const [k, x] of Object.entries(v)) { if (FORBIDDEN_FIELDS.has(k)) f(`!${k}`, ''); walk(x, f, k, depth + 1); }
}
export function validateAiOutput(raw: unknown, ctx: ValidationContext): ValidationResult {
  const v: AiViolation[] = [], bad = (code: string, message: string) => { v.push({ code, message }); };
  let o: unknown = raw;
  if (typeof raw === 'string') { if (raw.length > 50000) return { ok: false, violations: [{ code: 'too_large', message: 'Output is too large.' }] }; try { o = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return { ok: false, violations: [{ code: 'not_json', message: 'Output is not valid JSON.' }] }; } }
  if (!isObj(o)) return { ok: false, violations: [{ code: 'not_object', message: 'Output must be a JSON object.' }] };
  if (o.promptVersion !== PROMPT_VERSION) bad('prompt_version', 'The prompt version does not match.');
  if (o.schemaVersion !== SCHEMA_VERSION) bad('schema_version', 'The schema version does not match.');
  if (o.operation !== ctx.operation) bad('wrong_operation', 'The output is for a different operation.');
  const allowedKeys = new Set(['promptVersion', 'schemaVersion', 'operation', 'toolCalls', ...PAYLOAD_KEYS[ctx.operation]]);
  for (const k of Object.keys(o)) if (!allowedKeys.has(k)) bad('unknown_field', `Unexpected field "${k}".`);
  walk(o, (k) => { if (k?.startsWith('!')) bad('claims_execution', `Field "${k.slice(1)}" is not allowed: Nemu, not the model, performs and verifies actions.`); });
  // tools: only the active operation's tools, no invented names, no duplicates, nothing the model must never see
  const calls = o.toolCalls ?? [];
  if (!Array.isArray(calls) || calls.length > 5) bad('tool_calls', 'toolCalls must be a short list.');
  else { const seen = new Set<string>(); for (const c of calls) {
    if (!isObj(c) || typeof c.name !== 'string' || !isObj(c.args)) { bad('tool_calls', 'Each tool call needs a name and args.'); continue; }
    const kind = toolKind(c.name);
    if (kind === 'forbidden') bad('forbidden_tool', `${c.name} is never available to the model.`); else if (kind === 'unknown') bad('unknown_tool', `${c.name} does not exist.`);
    else if (!ctx.allowedTools.includes(c.name)) bad('tool_not_allowed', `${c.name} is not allowed in ${ctx.operation}.`);
    const key = c.name + JSON.stringify(c.args); if (seen.has(key)) bad('duplicate_action', `Duplicate tool call ${c.name}.`); seen.add(key);
    if (JSON.stringify(c.args).length > 2000) bad('tool_args', 'Tool arguments are too large.');
  } }
  const payloadError = validatePayload(ctx.operation, o); if (payloadError) bad('schema', payloadError);
  // ownership: every id in the output must come from the context the operation was given
  const allowed = new Set([...ctx.allowedEntityIds].map((x) => x.toLowerCase()));
  for (const id of collectIds({ ...o, promptVersion: undefined })) if (!allowed.has(id)) bad('unowned_entity', `The output refers to ${id}, which was not part of this request.`);
  // provenance: "extracted" must point at real words from the input; links must exist in the input
  const source = (ctx.sourceText ?? '').toLowerCase();
  const facts = (x: unknown, depth = 0): void => {
    if (!isObj(x) && !Array.isArray(x)) return; if (depth > 8) return;
    if (Array.isArray(x)) return x.forEach((y) => facts(y, depth + 1));
    if ('origin' in x && 'sourceText' in x && x.origin === 'extracted' && x.value !== null) { if (typeof x.sourceText !== 'string' || !x.sourceText || !source.includes(x.sourceText.toLowerCase())) bad('source_not_found', 'An extracted value must quote words that are in the input.'); }
    Object.values(x).forEach((y) => facts(y, depth + 1));
  };
  if (ctx.sourceText !== undefined) {
    facts(o);
    const link = (x: unknown, d = 0): void => { if (!isObj(x) && !Array.isArray(x) || d > 8) return; if (Array.isArray(x)) return x.forEach((y) => link(y, d + 1));
      if (isObj(x.link) && typeof x.link.value === 'string' && !source.includes(x.link.value.toLowerCase())) bad('link_not_in_source', 'A link must come from the input.'); Object.values(x).forEach((y) => link(y, d + 1)); };
    link(o);
  }
  // language: Nemu's own prose must be calm, never diagnose, never claim something was done, never leak wellbeing to a team
  walk(o, (k, s) => {
    if (k && PROSE_KEYS.has(k)) { if (!isCalm(s)) bad('unsafe_language', 'The wording is not allowed (diagnosis, medication advice, blame or causation).'); if (CLAIMS_SUCCESS.test(s)) bad('claims_success', 'The text claims an action was done. Only Nemu can confirm that.'); }
    if (TEAM_OPS.includes(ctx.operation) && k && !['promptVersion', 'schemaVersion', 'operation', 'commitmentId', 'availability'].includes(k) && WELLBEING_LEAK.test(s)) bad('wellbeing_leak', 'Team output may not mention wellbeing.');
  });
  return v.length ? { ok: false, violations: v } : { ok: true, value: o as AiEnvelope };
}
export { FORBIDDEN_TOOLS };
