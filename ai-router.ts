// Runs ONE AI operation safely and returns a proposal, never an action (blueprint 13 flow, step 4).
// Order: safety first -> policy -> minimal context -> call -> validate -> otherwise fall back. It never touches storage,
// so a failure can never lose or change the original capture.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { interpretOffline } from '../capture/offline-interpreter.ts';
import { assessSafety } from '../wellbeing/safety-routing.ts';
import type { ResourceDirectory, SafetyRoute } from '../wellbeing/safety-routing.ts';
import type { Consent } from '../wellbeing/wellbeing-privacy.ts';
import { checkPolicy } from './ai-policy.ts';
import { validateAiOutput } from './ai-validator.ts';
import type { AiViolation, ToolCall } from './ai-validator.ts';
import { OP_CONFIG, buildContext, collectIds } from './operation-context.ts';
import type { AiClient } from './qwen-client.ts';
import { OPERATIONS } from './prompt-registry.ts';
import type { AiOperation } from './prompt-registry.ts';

export interface AiDeps { client?: AiClient | null; consent?: Consent; coachingSuspended?: boolean; shareApproved?: boolean; region?: string; directory?: ResourceDirectory; now: Date; tz: string }
export type AiOutcome =
  | { source: 'ai'; operation: AiOperation; output: Record<string, unknown>; toolCalls: ToolCall[] }
  | { source: 'offline'; operation: AiOperation; output: unknown | null; fallbackReason: string; violations?: AiViolation[] }
  | { source: 'blocked'; operation: AiOperation; reason: string; message: string; safety?: SafetyRoute };

export async function runAiOperation(op: AiOperation, input: Record<string, unknown>, d: AiDeps): Promise<Result<AiOutcome>> {
  if (!(OPERATIONS as readonly string[]).includes(op)) return err('unknown_operation', `Unknown operation ${op}.`);
  const cfg = OP_CONFIG[op], text = cfg.textKey && typeof input[cfg.textKey] === 'string' ? (input[cfg.textKey] as string) : '';
  // 1. urgent-support language is handled by Nemu's deterministic route. The model is never asked to decide it.
  if (text) { const s = assessSafety(text, { region: d.region, directory: d.directory, now: d.now }); if (s.urgent) return ok({ source: 'blocked', operation: op, reason: 'urgent_support', message: s.message ?? '', safety: s }); }
  // 2. consent, safety pause, team approval
  const pol = checkPolicy(op, { consent: d.consent, coachingSuspended: d.coachingSuspended, shareApproved: d.shareApproved });
  if (!pol.allowed) return ok({ source: 'blocked', operation: op, reason: pol.reason, message: pol.message });
  // 3. minimum approved context (wrong-zone data is refused here)
  const ctx = buildContext(op, { ...input, now: input.now ?? d.now.toISOString(), tz: input.tz ?? d.tz }); if (!ctx.ok) return ctx;
  const offline = (reason: string, violations?: AiViolation[]): Result<AiOutcome> => ok({ source: 'offline', operation: op, fallbackReason: reason, violations, output: cfg.offline && text ? interpretOffline(text, { now: d.now, tz: d.tz }) : null });
  if (!d.client) return offline('no_client');
  // 4. call the protected endpoint
  const res = await d.client.call({ operation: op, context: ctx.value });
  if (!res.ok) return offline(res.error.code);
  // 5. validate everything; ids may only come from the context we sent
  const v = validateAiOutput(res.value, { operation: op, sourceText: text || undefined, allowedEntityIds: collectIds(ctx.value), allowedTools: cfg.tools });
  if (!v.ok) return offline('invalid_output', v.violations);
  const { toolCalls, ...rest } = v.value;
  return ok({ source: 'ai', operation: op, output: rest, toolCalls: (toolCalls as ToolCall[] | undefined) ?? [] });
}
