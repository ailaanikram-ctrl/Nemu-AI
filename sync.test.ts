import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDatabase } from '../../src/storage/database.ts';
import { CommitmentRepository } from '../../src/repositories/commitment-repository.ts';
import { SyncEngine } from '../../src/sync/sync-engine.ts';
import { MemoryLock, MemoryNotifier, WebLock, BroadcastNotifier } from '../../src/sync/sync-lock.ts';
import type { LocksApi, ChannelLike } from '../../src/sync/sync-lock.ts';
import { SyncScheduler } from '../../src/sync/connectivity.ts';
import { MAX_ATTEMPTS, classifyFailure, delayMs } from '../../src/sync/retry-policy.ts';
import { classifyConflict } from '../../src/sync/conflict-resolver.ts';
import type { Transport } from '../../src/sync/sync-types.ts';
import { handleSync, MemoryServerStore } from '../../supabase/functions/sync/handler.ts';
import { WellbeingPrivacy } from '../../src/wellbeing/wellbeing-privacy.ts';
import { SafetyService } from '../../src/wellbeing/safety-routing.ts';
import { CheckinService } from '../../src/wellbeing/checkin-service.ts';
import { err, ok } from '../../src/utils/results.ts';
import { OWNER } from '../fixtures/make.ts';

const OTHER = '22222222-2222-4222-8222-222222222222', T = { ms: Date.UTC(2026, 11, 4, 2, 0, 0) };
interface Flags { down?: boolean; pushDown?: boolean; loseResponse?: boolean; authFail?: boolean }
function transport(server: MemoryServerStore, user: string, flags: Flags = {}): Transport & { pushCalls: number; flags: Flags } {
  const t = { pushCalls: 0, flags,
    async push(req: { deviceId: string; mutations: unknown[] }) { t.pushCalls++; if (flags.down || flags.pushDown) return err('network', 'down'); if (flags.authFail) return err('not_signed_in', 'x');
      const r = await handleSync({ userId: user, path: '/push', body: req }, server); if (flags.loseResponse) { flags.loseResponse = false; return err('network', 'lost'); } return ok(r.body as { results: never[] }); },
    async pull(cursor: number, limit: number) { if (flags.down) return err('network', 'down'); const r = await handleSync({ userId: user, path: '/pull', body: { cursor, limit } }, server); return ok(r.body as { changes: never[]; nextCursor: number; hasMore: boolean }); } };
  return t as never;
}
function device(server: MemoryServerStore, user = OWNER, flags: Flags = {}, lock = new MemoryLock()) {
  const clock = () => new Date(T.ms).toISOString(), db = new MemoryDatabase({ deviceId: `dev-${Math.random()}`, clock }), privacy = new WellbeingPrivacy(db, clock), tr = transport(server, user, flags), notifier = new MemoryNotifier();
  const engine = new SyncEngine({ db, transport: tr, lock, now: () => T.ms, deviceId: 'd', notifier, consent: async () => { const c = await privacy.consent(); if (!c.ok) throw new Error('consent'); return c.value; } });
  return { db, privacy, tr, engine, notifier, commitments: new CommitmentRepository(db, clock), checkin: new CheckinService(db, privacy, new SafetyService(db, clock), clock), clock };
}
type D = ReturnType<typeof device>;
const add = async (d: D, title = 'Pay bills', o: object = {}) => { const r = await d.commitments.createFromInput({ ownerId: OWNER, title, ...o }); assert.ok(r.ok); return r.value; };
const sync = async (d: D) => { const r = await d.engine.syncOnce('manual_retry'); assert.ok(r.ok); return r.value; };
const status = async (d: D) => { const s = await d.engine.status(); assert.ok(s.ok); return s.value; };
const advance = (ms: number) => { T.ms += ms; };
const rows = (s: MemoryServerStore) => [...s.rows.entries()];

test('work offline, sync later: local writes never wait, states are calm', async () => {
  const s = new MemoryServerStore(), a = device(s, OWNER, { down: true }); await add(a, 'One'); await add(a, 'Two');
  const r1 = await sync(a); assert.ok(r1.retryLater && r1.pushed === 0); const st = await status(a); assert.equal(st.state, 'saved_on_device'); assert.equal(st.message, 'Saved on this device. Cloud sync is waiting.'); assert.equal(st.pending, 2);
  const calls = a.tr.pushCalls; await sync(a); assert.equal(a.tr.pushCalls, calls); // backoff: not due yet, so nothing is sent again
  advance(5000); a.tr.flags.down = false; const r2 = await sync(a); assert.equal(r2.pushed, 2); assert.equal(rows(s).length, 2); assert.ok(rows(s).every(([, v]) => v.version === 1));
  const done = await status(a); assert.deepEqual([done.state, done.message], ['synced', 'Synced.']);
});
test('a lost reply never creates a duplicate: the retry is recognised by operationId', async () => {
  const s = new MemoryServerStore(), a = device(s, OWNER, { loseResponse: true }); await add(a, 'Once only');
  const r1 = await sync(a); assert.ok(r1.retryLater); assert.equal(rows(s).length, 1); // the server DID apply it
  advance(5000); const r2 = await sync(a); assert.equal(r2.duplicates, 1); assert.equal(r2.pushed, 0); assert.equal(rows(s)[0][1].version, 1); assert.equal(s.ops.size, 1); assert.equal((await status(a)).state, 'synced');
});
test('several changes to one item go out in order, each on the right server version', async () => {
  const s = new MemoryServerStore(), a = device(s); const c = await add(a); await a.commitments.update(c.id, { title: 'Pay the bills' }); await a.commitments.update(c.id, { brief: 'Both electricity and water' });
  const r = await sync(a); assert.equal(r.pushed, 3); assert.equal(r.conflicts, 0); const row = rows(s)[0][1]; assert.equal(row.version, 3); assert.equal((row.record as { title: string }).title, 'Pay the bills');
});
test('a second device pulls everything, cursor advances, and our own echo is not re-applied', async () => {
  const s = new MemoryServerStore(), a = device(s), b = device(s); await add(a, 'From A'); const echo = await sync(a); assert.equal(echo.pulled, 0);
  const r = await sync(b); assert.equal(r.pulled, 1); const l = await b.commitments.list(); assert.ok(l.ok && l.value[0].title === 'From A'); assert.equal((await sync(b)).pulled, 0);
  assert.equal((await b.db.transact('SYSTEM', (tx) => tx.list('mutations'))).ok && ((await b.db.transact('SYSTEM', (tx) => tx.list('mutations'))) as { value: unknown[] }).value.length, 0); // pulling queues nothing back
  assert.deepEqual([(await status(b)).state], ['synced']);
});
test('conflict: a real difference becomes a calm question; keep theirs or keep mine', async () => {
  const s = new MemoryServerStore(), a = device(s), b = device(s); const c = await add(a, 'Report'); await sync(a); await sync(b);
  await a.commitments.update(c.id, { title: 'Report v2 (A)' }); await sync(a); await b.commitments.update(c.id, { title: 'Report v2 (B)' });
  const r = await sync(b); assert.equal(r.conflicts, 1); const st = await status(b); assert.deepEqual([st.state, st.conflicts], ['needs_attention', 1]);
  const list = await b.engine.conflicts.list(); assert.ok(list.ok && list.value.length === 1); const card = b.engine.conflicts.describe(list.value[0]);
  assert.equal(card.title, 'This changed on two devices.'); assert.match(card.body, /"Report v2 \(B\)" was edited on both devices/); assert.deepEqual(card.options.map((o) => o.choice), ['keep_mine', 'keep_theirs']); assert.ok(card.fields.includes('title'));
  assert.ok((await b.engine.conflicts.resolve(card.id, 'keep_theirs')).ok); const mine = await b.commitments.get(c.id); assert.ok(mine.ok && mine.value?.title === 'Report v2 (A)');
  assert.equal((await sync(b)).conflicts, 0); assert.equal((await status(b)).state, 'synced');
  // keep mine: rebase and send
  await b.commitments.update(c.id, { title: 'Report final (B)' }); await a.commitments.update(c.id, { title: 'Report final (A)' }); await sync(a); const r2 = await sync(b); assert.equal(r2.conflicts, 1);
  const l2 = await b.engine.conflicts.list(); assert.ok(l2.ok); assert.ok((await b.engine.conflicts.resolve(l2.value[0].id, 'keep_mine')).ok); const r3 = await sync(b); assert.equal(r3.pushed, 1);
  assert.equal((rows(s).find(([k]) => k.includes('commitment'))![1].record as { title: string }).title, 'Report final (B)');
});
test('conflict kinds: deadline, completion versus deletion, identical edits resolve themselves', async () => {
  const s = new MemoryServerStore(), a = device(s), b = device(s); const c = await add(a, 'Essay'); await sync(a); await sync(b);
  await a.commitments.update(c.id, { deadlineDate: '2026-12-10' }); await sync(a); await b.commitments.update(c.id, { deadlineDate: '2026-12-12' }); await sync(b);
  const l = await b.engine.conflicts.list(); assert.ok(l.ok && l.value[0].kind === 'deadline'); assert.match(b.engine.conflicts.describe(l.value[0]).body, /The date for "Essay" is different on each device/); await b.engine.conflicts.resolve(l.value[0].id, 'keep_theirs');
  await a.commitments.complete(c.id); await sync(a); await b.commitments.softDelete(c.id); await sync(b); const l2 = await b.engine.conflicts.list(); assert.ok(l2.ok && l2.value[0].kind === 'completion_vs_deletion');
  assert.match(b.engine.conflicts.describe(l2.value[0]).body, /finished on one device and deleted on another/); await b.engine.conflicts.resolve(l2.value[0].id, 'keep_theirs');
  const d = await add(a, 'Same edit'); await sync(a); await sync(b); await a.commitments.update(d.id, { brief: 'Same' }); await sync(a); await b.commitments.update(d.id, { brief: 'Same' }); const same = await sync(b); assert.equal(same.conflicts, 0); assert.equal((await status(b)).state, 'synced');
  assert.equal(classifyConflict('commitment', { a: 1, version: 1 }, { a: 1, version: 2 }).same, true); assert.equal(classifyConflict('workBlock', { a: 1 }, { a: 2 }).kind, 'work_block'); assert.equal(classifyConflict('plan', { status: 'approved' }, { status: 'proposed' }).kind, 'plan_approval');
});
test('a pulled change that collides with a pending local edit is a question, not an overwrite', async () => {
  const s = new MemoryServerStore(), a = device(s), b = device(s, OWNER, { pushDown: true }); const c = await add(a, 'Plan trip'); await sync(a); b.tr.flags.pushDown = false; await sync(b); b.tr.flags.pushDown = true;
  await a.commitments.update(c.id, { title: 'Plan trip (A)' }); await sync(a); await b.commitments.update(c.id, { title: 'Plan trip (B)' });
  const r = await sync(b); assert.ok(r.retryLater); b.tr.flags.pushDown = false; // the push is still waiting out its backoff, so this sync only PULLS
  const callsBefore = b.tr.pushCalls, r2 = await sync(b); assert.equal(b.tr.pushCalls, callsBefore); assert.equal(r2.conflicts, 1);
  const cs = await b.engine.conflicts.list(); assert.ok(cs.ok && cs.value.length === 1 && cs.value[0].operationId === null); const mine = await b.commitments.get(c.id); assert.ok(mine.ok && mine.value?.title === 'Plan trip (B)'); // local text untouched
  assert.equal((await status(b)).state, 'needs_attention');
});
test('deletions are tombstones: the other device hides the item but can recover it', async () => {
  const s = new MemoryServerStore(), a = device(s), b = device(s); const c = await add(a, 'Temporary'); await sync(a); await sync(b); await a.commitments.softDelete(c.id); await sync(a);
  const r = await sync(b); assert.equal(r.pulled, 1); const vis = await b.commitments.list(); assert.ok(vis.ok && vis.value.length === 0); const del = await b.commitments.listDeleted(); assert.ok(del.ok && del.value.length === 1);
});
test('no cross-user access: separate cursors, no reads, no writes, no forged owner', async () => {
  const s = new MemoryServerStore(), a = device(s, OWNER), x = device(s, OTHER); const c = await add(a, 'Private to A'); await sync(a);
  const r = await sync(x); assert.equal(r.pulled, 0); const l = await x.commitments.list(); assert.ok(l.ok && l.value.length === 0);
  const bad = await handleSync({ userId: OTHER, path: '/push', body: { deviceId: 'x', mutations: [{ operationId: crypto.randomUUID(), entityType: 'commitment', entityId: c.id, operation: 'update', baseVersion: 1, payload: { ...c, title: 'hacked' } }] } }, s);
  assert.equal((bad.body as { results: { status: string; code: string }[] }).results[0].code, 'forbidden'); // payload names OWNER, not the caller
  const forged = await handleSync({ userId: OTHER, path: '/push', body: { deviceId: 'x', mutations: [{ operationId: crypto.randomUUID(), entityType: 'commitment', entityId: c.id, operation: 'update', baseVersion: 1, payload: { ...c, ownerId: OTHER } }] } }, s);
  assert.equal((forged.body as { results: { code: string }[] }).results[0].code, 'not_found'); assert.equal((rows(s).find(([k]) => k.startsWith(OWNER))![1].record as { title: string }).title, 'Private to A');
  assert.equal((await handleSync({ userId: null, path: '/pull', body: {} }, s)).status, 401);
});
test('server validation: unknown types, bad payloads, mismatched ids, too many changes', async () => {
  const s = new MemoryServerStore(), push = (m: object[]) => handleSync({ userId: OWNER, path: '/push', body: { deviceId: 'd', mutations: m } }, s), res = async (m: object) => ((await push([m])).body as { results: { code?: string }[] }).results[0].code;
  const base = { operationId: crypto.randomUUID(), entityId: crypto.randomUUID(), operation: 'create', baseVersion: 0 };
  assert.equal(await res({ ...base, entityType: 'sql', payload: {} }), 'unknown_entity'); assert.equal(await res({ ...base, entityType: 'commitment', payload: { id: base.entityId, title: '' } }), 'invalid_payload');
  assert.equal(await res({ ...base, operationId: crypto.randomUUID(), entityType: 'commitment', payload: { id: crypto.randomUUID() } }), 'invalid_payload'); assert.equal(await res({ ...base, operationId: 'nope', entityType: 'commitment', payload: {} }), 'invalid');
  assert.equal((await push(Array(51).fill(base))).status, 400); assert.equal((await handleSync({ userId: OWNER, path: '/pull', body: { cursor: -1 } }, s)).status, 400); assert.equal((await handleSync({ userId: OWNER, path: '/nope', body: {} }, s)).status, 404);
});
test('pull is paginated by a monotonic cursor', async () => {
  const s = new MemoryServerStore(), a = device(s); for (let i = 0; i < 5; i++) await add(a, `Item ${i}`); await sync(a);
  const p1 = await handleSync({ userId: OWNER, path: '/pull', body: { cursor: 0, limit: 2 } }, s) as { body: { changes: { seq: number }[]; nextCursor: number; hasMore: boolean } }; assert.equal(p1.body.changes.length, 2); assert.ok(p1.body.hasMore);
  const p2 = await handleSync({ userId: OWNER, path: '/pull', body: { cursor: p1.body.nextCursor, limit: 10 } }, s) as typeof p1; assert.equal(p2.body.changes.length, 3); assert.ok(!p2.body.hasMore); assert.ok(p2.body.changes[0].seq > p1.body.nextCursor);
});
test('private wellbeing is only sent while private sync is allowed, checked again at send time', async () => {
  const s = new MemoryServerStore(), a = device(s); await a.privacy.setConsent('storeLocally', true); await a.privacy.setConsent('syncPrivately', true);
  const r = await a.checkin.recordMind(OWNER, { mood: 'low' }); assert.ok(r.ok && r.value.saved); await a.privacy.setConsent('syncPrivately', false); // changed their mind before it was sent
  await add(a, 'A normal task'); const s1 = await sync(a); assert.equal(s1.pushed, 1); assert.equal(rows(s).filter(([k]) => k.includes('wellbeing')).length, 0);
  await a.privacy.setConsent('syncPrivately', true); const s2 = await sync(a); assert.equal(s2.pushed, 1); assert.equal(rows(s).filter(([k]) => k.includes('wellbeingEntry')).length, 1);
  const b = device(s); const pulled = await sync(b); assert.equal(rows(s).length, 2); assert.equal(pulled.pulled, 1); // b has no storeLocally consent, so the wellbeing row is NOT stored there
  const w = await b.db.transact('WELLBEING_VAULT', (tx) => tx.list('wellbeingEntries')); assert.ok(w.ok && w.value.length === 0);
});
test('conflict cards never show private wellbeing content', async () => {
  const s = new MemoryServerStore(), a = device(s); const card = a.engine.conflicts.describe({ id: 'c', operationId: null, entityType: 'wellbeingEntry', entityId: 'e', kind: 'other', diffFields: ['value', 'note'], serverVersion: 2,
    serverRecord: { value: 'very_low', note: 'secret' }, localRecord: { value: 'good' }, createdAt: '', status: 'open' }); assert.deepEqual(card.fields, []); assert.ok(!JSON.stringify(card).includes('secret') && !/very_low|good/.test(JSON.stringify(card)));
});
test('one sync loop per origin: concurrent tabs do not both sync', async () => {
  const s = new MemoryServerStore(), a = device(s); await add(a); const [r1, r2] = await Promise.all([a.engine.syncOnce('foreground'), a.engine.syncOnce('foreground')]);
  assert.ok(r1.ok && r2.ok); assert.deepEqual([r1.value.skipped, r2.value.skipped].sort(), [false, true]); assert.equal(a.tr.pushCalls, 1);
  let holder = false; const locks: LocksApi = { async request(_n, o, cb) { if (holder && o.ifAvailable) return cb(null); holder = true; try { return await cb({}); } finally { holder = false; } } };
  const wl = new WebLock(locks); const [x, y] = await Promise.all([wl.runExclusive(async () => { await new Promise((r) => setTimeout(r, 5)); return 1; }), wl.runExclusive(async () => 2)]); assert.deepEqual([x.ran, y.ran].sort(), [false, true]);
});
test('other tabs are told when data changed', async () => {
  const s = new MemoryServerStore(), a = device(s); let pings = 0; a.notifier.subscribe(() => pings++); await add(a); await sync(a); assert.equal(pings, 1); await sync(a); assert.equal(pings, 1); // nothing changed, no ping
  const sent: unknown[] = []; const ch: ChannelLike = { postMessage: (m) => sent.push(m), onmessage: null }; const bn = new BroadcastNotifier(ch); let got = 0; bn.subscribe(() => got++); bn.notify(); ch.onmessage?.({}); assert.equal(sent.length, 1); assert.equal(got, 1);
});
test('triggers: a burst of edits becomes one sync; "online" is only a hint; manual Retry always tries', async () => {
  const timers: { fn: () => void; ms: number; id: number }[] = []; let id = 0, runs: string[] = [], online = true;
  const sch = new SyncScheduler(async (t) => { runs.push(t); }, { setTimer: (fn, ms) => { const t = { fn, ms, id: ++id }; timers.push(t); return t.id; }, clearTimer: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1); }, online: () => online, debounceMs: 1500 });
  sch.request('local_write'); sch.request('local_write'); sch.request('local_write'); assert.equal(timers.length, 1); assert.equal(timers[0].ms, 1500); timers[0].fn(); await Promise.resolve(); assert.deepEqual(runs, ['local_write']);
  sch.request('app_start'); await Promise.resolve(); assert.deepEqual(runs, ['local_write', 'app_start']); online = false; sch.request('online_hint'); sch.request('foreground'); await Promise.resolve(); assert.equal(runs.length, 2);
  sch.request('manual_retry'); await Promise.resolve(); assert.equal(runs.at(-1), 'manual_retry');
});
test('retry policy: backoff, cap, failure classes, too many attempts, sign-in needed', async () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => delayMs(n)), [1000, 2000, 4000, 8000]); assert.equal(delayMs(30), 15 * 60000); assert.equal(delayMs(2, (n) => n + 1), 2001);
  assert.deepEqual(['network', 'rate_limited', 'not_signed_in', 'rejected'].map(classifyFailure), ['retry', 'retry', 'auth', 'permanent']);
  const s = new MemoryServerStore(), a = device(s, OWNER, { down: true }); await add(a); for (let i = 0; i < MAX_ATTEMPTS + 1; i++) { await sync(a); advance(20 * 60000); }
  const st = await status(a); assert.deepEqual([st.state, st.failed], ['needs_attention', 1]);
  const s2 = new MemoryServerStore(), b = device(s2, OWNER, { authFail: true }); await add(b); const r = await sync(b); assert.ok(r.authNeeded); const bs = await status(b); assert.deepEqual([bs.state, bs.pending, bs.failed], ['needs_attention', 1, 0]); // the change is kept
  b.tr.flags.authFail = false; await b.engine.clearAuthNeeded(); assert.equal((await sync(b)).pushed, 1); assert.equal((await status(b)).state, 'synced');
});
test('a rejected change is surfaced, never retried forever; finished entries can be pruned', async () => {
  const s = new MemoryServerStore(), a = device(s); const c = await add(a); const bad = await a.db.transact('SYSTEM', async (tx) => { const m = (await tx.list<{ operationId: string; payload: Record<string, unknown> }>('mutations'))[0]; await tx.put('mutations', { ...m, payload: { ...m.payload, title: '' } } as never); });
  assert.ok(bad.ok); const r = await sync(a); assert.equal(r.rejected, 1); assert.equal((await status(a)).state, 'needs_attention'); assert.ok(c);
  const good = device(s); for (let i = 0; i < 4; i++) await add(good, `P${i}`); await sync(good); const pr = await good.engine.outbox.pruneDone(2); assert.ok(pr.ok && pr.value === 2);
});
