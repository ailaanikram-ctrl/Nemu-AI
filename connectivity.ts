// Sync triggers (blueprint 16). "online" is only a HINT: the engine always tries and handles failure.
export type SyncTrigger = 'local_write' | 'app_start' | 'foreground' | 'online_hint' | 'manual_retry' | 'background_sync';
export interface SchedulerOptions { setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (h: unknown) => void; debounceMs?: number; online?: () => boolean }

export class SyncScheduler {
  run: (t: SyncTrigger) => Promise<unknown>; o: Required<SchedulerOptions>; timer: unknown = null; running = false; again: SyncTrigger | null = null;
  constructor(run: (t: SyncTrigger) => Promise<unknown>, o: SchedulerOptions = {}) {
    this.run = run; this.o = { setTimer: o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)), clearTimer: o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)), debounceMs: o.debounceMs ?? 1500, online: o.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine)) };
  }
  /** A local write waits briefly so a burst of edits becomes one sync. Everything else starts now. A manual Retry always tries. */
  request(t: SyncTrigger): void {
    if (this.timer !== null) { this.o.clearTimer(this.timer); this.timer = null; }
    if (t === 'local_write') { this.timer = this.o.setTimer(() => { this.timer = null; void this.start(t); }, this.o.debounceMs); return; }
    if (t !== 'manual_retry' && !this.o.online()) return;
    void this.start(t);
  }
  private async start(t: SyncTrigger): Promise<void> {
    if (this.running) { this.again = t; return; } // coalesce: one more run after this one
    this.running = true;
    try { await this.run(t); } finally { this.running = false; const n = this.again; this.again = null; if (n) await this.start(n); }
  }
}
