// Browser-side client. It talks ONLY to your own protected endpoint: there is no model key here, and the Constitution and
// prompts are not here either (they are assembled on the server).
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { PROMPT_VERSION, SCHEMA_VERSION } from './prompt-registry.ts';
import type { AiOperation } from './prompt-registry.ts';

export interface AiRequest { operation: AiOperation; context: Record<string, unknown> }
export interface AiClient { call(req: AiRequest): Promise<Result<unknown>> }
export interface HttpClientOptions {
  endpoint: string; token: () => Promise<string | null>; fetchImpl?: typeof fetch; online?: () => boolean; timeoutMs?: number; retries?: number; sleep?: (ms: number) => Promise<void>;
}
const RETRYABLE = new Set([429, 502, 503, 504]);

export class HttpAiClient implements AiClient {
  o: Required<Omit<HttpClientOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };
  constructor(o: HttpClientOptions) {
    // Defaults apply when an option is missing OR explicitly undefined.
    this.o = { endpoint: o.endpoint, token: o.token, timeoutMs: o.timeoutMs ?? 20000, retries: o.retries ?? 2, online: o.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine)),
      sleep: o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))), fetchImpl: o.fetchImpl ?? fetch.bind(globalThis) };
  }
  async call(req: AiRequest): Promise<Result<unknown>> {
    if (!this.o.online()) return err('offline', 'You are offline. Nemu works without AI.');
    const token = await this.o.token(); if (!token) return err('not_signed_in', 'Sign in to use AI help. Nemu works without it.');
    for (let attempt = 0; attempt <= this.o.retries; attempt++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), this.o.timeoutMs);
      try {
        const r = await this.o.fetchImpl(this.o.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ operation: req.operation, promptVersion: PROMPT_VERSION, schemaVersion: SCHEMA_VERSION, context: req.context }), signal: ctl.signal });
        if (r.ok) return ok(await r.json());
        if (!RETRYABLE.has(r.status) || attempt === this.o.retries) return err(r.status === 401 ? 'not_signed_in' : r.status === 429 ? 'rate_limited' : 'provider_unavailable', `The AI service returned ${r.status}.`);
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') { if (attempt === this.o.retries) return err('timeout', 'The AI service took too long.'); }
        else if (attempt === this.o.retries) return err('network', 'Could not reach the AI service.');
      } finally { clearTimeout(timer); }
      await this.o.sleep(400 * 2 ** attempt); // backoff, then try again
    }
    return err('provider_unavailable', 'The AI service is unavailable.');
  }
}
