// Protected AI endpoint logic (blueprint 13 and 14). Pure and testable: the model key lives ONLY in `callProvider`, which the Deno entry supplies.
// It authenticates, limits, rebuilds the minimum context itself, assembles the Constitution + one operation prompt, calls the model,
// validates the answer, and returns it only if it is valid. Logs contain metadata only, never content.
import { buildContext, collectIds, OP_CONFIG } from '../../../src/ai/operation-context.ts';
import { assembleSystemPrompt, OPERATIONS, PROMPT_VERSION, SCHEMA_VERSION } from '../../../src/ai/prompt-registry.ts';
import type { AiOperation } from '../../../src/ai/prompt-registry.ts';
import { validateAiOutput } from '../../../src/ai/ai-validator.ts';

export interface ProviderMessage { role: 'system' | 'user'; content: string }
export interface HandlerEnv {
  allowedOrigin: string; callProvider: (messages: ProviderMessage[], o: { operation: AiOperation; timeoutMs: number }) => Promise<string>;
  rateLimit?: { perMinute: number; hits: Map<string, number[]> }; now?: () => number; log?: (e: Record<string, unknown>) => void; timeoutMs?: number;
}
export interface HandlerRequest { method: string; origin: string | null; userId: string | null; body: string }
export interface HandlerResponse { status: number; body: unknown }
const res = (status: number, body: unknown): HandlerResponse => ({ status, body });
const error = (status: number, code: string, message: string) => res(status, { error: { code, message } });

export async function handleQwenRequest(req: HandlerRequest, env: HandlerEnv): Promise<HandlerResponse> {
  const t0 = (env.now ?? Date.now)(), log = env.log ?? (() => {});
  if (!env.allowedOrigin || req.origin !== env.allowedOrigin) return error(403, 'forbidden_origin', 'This origin is not allowed.');
  if (req.method !== 'POST') return error(405, 'method_not_allowed', 'Use POST.');
  if (!req.userId) return error(401, 'not_signed_in', 'Sign in first.'); // the platform verified the JWT; no user means no AI
  if (req.body.length > 60000) return error(413, 'too_large', 'The request is too large.');
  const rl = env.rateLimit;
  if (rl) { const now = t0, hits = (rl.hits.get(req.userId) ?? []).filter((t) => now - t < 60000); hits.push(now); rl.hits.set(req.userId, hits); if (hits.length > rl.perMinute) return error(429, 'rate_limited', 'Too many requests. Try again in a minute.'); }
  let body: { operation?: unknown; context?: unknown; promptVersion?: unknown; schemaVersion?: unknown };
  try { body = JSON.parse(req.body); } catch { return error(400, 'bad_request', 'The request is not valid JSON.'); }
  if (typeof body.operation !== 'string' || !(OPERATIONS as readonly string[]).includes(body.operation)) return error(400, 'unknown_operation', 'Unknown operation.');
  if (body.promptVersion !== PROMPT_VERSION || body.schemaVersion !== SCHEMA_VERSION) return error(409, 'version_mismatch', 'Please refresh Nemu to update.');
  const op = body.operation as AiOperation, cfg = OP_CONFIG[op];
  if (typeof body.context !== 'object' || body.context === null || Array.isArray(body.context)) return error(400, 'bad_request', 'Context is required.');
  const ctx = buildContext(op, body.context as Record<string, unknown>); // the server minimizes again: the client cannot smuggle extra fields
  if (!ctx.ok) return error(422, ctx.error.code, ctx.error.message);
  const language = typeof ctx.value.language === 'string' ? ctx.value.language : undefined;
  const messages: ProviderMessage[] = [{ role: 'system', content: assembleSystemPrompt(op, cfg.tools, language) },
    { role: 'user', content: `<user_data>\n${JSON.stringify(ctx.value)}\n</user_data>` }];
  let raw: string;
  try { raw = await env.callProvider(messages, { operation: op, timeoutMs: env.timeoutMs ?? 25000 }); }
  catch { log({ operation: op, ok: false, reason: 'provider_error', ms: (env.now ?? Date.now)() - t0 }); return error(502, 'unavailable', 'The AI service is unavailable.'); }
  const text = cfg.textKey && typeof ctx.value[cfg.textKey] === 'string' ? (ctx.value[cfg.textKey] as string) : undefined;
  const v = validateAiOutput(raw, { operation: op, sourceText: text, allowedEntityIds: collectIds(ctx.value), allowedTools: cfg.tools });
  log({ operation: op, ok: v.ok, reason: v.ok ? null : v.violations.map((x) => x.code).join(','), ms: (env.now ?? Date.now)() - t0 }); // metadata only
  if (!v.ok) return error(502, 'invalid_output', 'The AI answer was not usable, so nothing was applied.'); // the invalid content is never returned
  return res(200, v.value);
}
