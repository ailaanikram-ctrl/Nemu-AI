export const MAX_ATTEMPTS = 8, MAX_DELAY_MS = 15 * 60000;
/** Exponential backoff: 1s, 2s, 4s ... capped at 15 minutes. `jitter` is injectable so tests stay deterministic. */
export const delayMs = (attempt: number, jitter: (ms: number) => number = (n) => n): number => Math.min(jitter(1000 * 2 ** Math.max(0, attempt - 1)), MAX_DELAY_MS);
export type FailureClass = 'retry' | 'auth' | 'permanent';
export function classifyFailure(code: string): FailureClass {
  if (['network', 'timeout', 'provider_unavailable', 'rate_limited', 'offline', 'server_error'].includes(code)) return 'retry';
  if (['not_signed_in', 'unauthorized'].includes(code)) return 'auth';
  return 'permanent';
}
