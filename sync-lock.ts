// One sync loop per origin (Web Locks) and tab-to-tab change notification (BroadcastChannel). Both are small interfaces so they can be tested.
export type LockResult<T> = { ran: true; value: T } | { ran: false };
export interface SyncLock { runExclusive<T>(fn: () => Promise<T>): Promise<LockResult<T>> }
export class MemoryLock implements SyncLock {
  held = false;
  async runExclusive<T>(fn: () => Promise<T>): Promise<LockResult<T>> { if (this.held) return { ran: false }; this.held = true; try { return { ran: true, value: await fn() }; } finally { this.held = false; } }
}
export interface LocksApi { request(name: string, opts: { ifAvailable: boolean }, cb: (lock: unknown | null) => Promise<unknown>): Promise<unknown> }
/** navigator.locks with ifAvailable: if another tab is already syncing, this tab simply skips. */
export class WebLock implements SyncLock {
  locks: LocksApi; name: string;
  constructor(locks: LocksApi, name = 'nemu-sync') { this.locks = locks; this.name = name; }
  async runExclusive<T>(fn: () => Promise<T>): Promise<LockResult<T>> {
    let out: LockResult<T> = { ran: false };
    await this.locks.request(this.name, { ifAvailable: true }, async (lock) => { if (!lock) return; out = { ran: true, value: await fn() }; });
    return out;
  }
}
export interface ChangeNotifier { notify(): void; subscribe(fn: () => void): () => void }
export class MemoryNotifier implements ChangeNotifier {
  subs = new Set<() => void>();
  notify(): void { this.subs.forEach((f) => f()); }
  subscribe(fn: () => void): () => void { this.subs.add(fn); return () => this.subs.delete(fn); }
}
export interface ChannelLike { postMessage(m: unknown): void; onmessage: ((e: unknown) => void) | null }
export class BroadcastNotifier implements ChangeNotifier {
  ch: ChannelLike; subs = new Set<() => void>();
  constructor(ch: ChannelLike) { this.ch = ch; ch.onmessage = () => this.subs.forEach((f) => f()); } // other tabs' messages
  notify(): void { this.ch.postMessage({ type: 'nemu-changed' }); }
  subscribe(fn: () => void): () => void { this.subs.add(fn); return () => this.subs.delete(fn); }
}
