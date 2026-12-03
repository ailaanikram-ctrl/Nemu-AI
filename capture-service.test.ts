import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, outbox, OWNER } from '../fixtures/make.ts';
import { CaptureService } from '../../src/capture/capture-service.ts';
import { interpretOffline } from '../../src/capture/offline-interpreter.ts';
import { buildInbox } from '../../src/ui/inbox/inbox-model.ts';
import { buildTasks } from '../../src/ui/tasks/tasks-model.ts';

const NOW = new Date('2026-12-03T02:00:00Z');
function svc(ai?: ConstructorParameters<typeof CaptureService>[0]['ai']) { const s = setup(); return { ...s, svc: new CaptureService({ db: s.db, clock: s.clock, ai }) }; }
async function ready(x: ReturnType<typeof svc>, text: string) {
  const c = await x.svc.capture({ ownerId: OWNER, text }); assert.ok(c.ok);
  const i = await x.svc.interpret(c.value.id, { now: NOW }); assert.ok(i.ok); return c.value.id;
}

test('capture to commitment: preview, confirm, provenance kept', async () => {
  const x = svc(); const id = await ready(x, 'Submit assignment Friday');
  const r = await x.svc.confirm(id, [{ index: 0 }]); assert.ok(r.ok && r.value.state === 'accepted' && r.value.commitmentIds.length === 1);
  const list = await x.commitments.list(); assert.ok(list.ok);
  const c = list.value[0]; assert.equal(c.deadlineDate, '2026-12-04'); assert.equal(c.deadlineAt, null); assert.equal(c.deadlineHasExplicitTime, false);
  assert.equal(c.sourceCaptureId, id); assert.equal(c.fieldOrigins.deadlineDate.origin, 'confirmed'); assert.equal(c.fieldOrigins.deadlineDate.sourceText, 'Friday');
});
test('confirming twice cannot duplicate anything', async () => {
  const x = svc(); const id = await ready(x, 'Pay bills Friday');
  assert.ok((await x.svc.confirm(id, [{ index: 0 }])).ok);
  const again = await x.svc.confirm(id, [{ index: 0 }]); assert.equal(!again.ok && again.error.code, 'already_processed');
  const l = await x.commitments.list(); assert.ok(l.ok && l.value.length === 1);
});
test('a brain dump creates several tasks in one all-or-nothing save', async () => {
  const x = svc(); const id = await ready(x, '- buy petrol\n- call Mum\n- pay bills Friday');
  const r = await x.svc.confirm(id, [{ index: 0 }, { index: 1 }, { index: 2 }]); assert.ok(r.ok && r.value.commitmentIds.length === 3);
  const bad = await ready(x, '- file taxes\n- book flight'); const f = await x.svc.confirm(bad, [{ index: 0 }, { index: 9 }]);
  assert.equal(!f.ok && f.error.code, 'bad_selection'); const l = await x.commitments.list(); assert.ok(l.ok && l.value.length === 3);
});
test('AI failing keeps the capture and falls back to the offline reader', async () => {
  const x = svc(async () => { throw new Error('network down'); });
  const c = await x.svc.capture({ ownerId: OWNER, text: 'Call Mum Friday' }); assert.ok(c.ok);
  const r = await x.svc.interpret(c.value.id, { useAi: true, now: NOW }); assert.ok(r.ok && r.value.aiFailed && !r.value.usedAi && r.value.interpretation.engine === 'offline');
  const saved = await x.captures.get(c.value.id); assert.ok(saved.ok && saved.value?.originalContent === 'Call Mum Friday' && saved.value.processingState === 'ready_to_confirm');
});
test('invalid AI output is rejected and the offline result is used', async () => {
  const good = interpretOffline('Call Mum', { now: NOW }).candidates[0];
  const x = svc(async () => ({ candidates: [{ ...good, deadlineDate: { value: 'next-ish', origin: 'inferred', sourceText: null } }] }));
  const c = await x.svc.capture({ ownerId: OWNER, text: 'Call Mum' }); assert.ok(c.ok);
  const r = await x.svc.interpret(c.value.id, { useAi: true, now: NOW }); assert.ok(r.ok && r.value.aiFailed && r.value.interpretation.engine === 'offline');
});
test('an AI-invented date is never saved without an explicit confirmation', async () => {
  const base = interpretOffline('Finish report', { now: NOW }).candidates[0];
  const ai = { ...base, deadlineDate: { value: '2026-12-10', origin: 'inferred', sourceText: null } };
  const x = svc(async () => ({ candidates: [ai] }));
  const c = await x.svc.capture({ ownerId: OWNER, text: 'Finish report' }); assert.ok(c.ok);
  const i = await x.svc.interpret(c.value.id, { useAi: true, now: NOW }); assert.ok(i.ok && i.value.usedAi);
  const no = await x.svc.confirm(c.value.id, [{ index: 0 }]); assert.equal(!no.ok && no.error.code, 'confirmation_required');
  const l0 = await x.commitments.list(); assert.ok(l0.ok && l0.value.length === 0);
  assert.ok((await x.svc.confirm(c.value.id, [{ index: 0, confirmInferred: true }])).ok);
});
test('clarification: nothing saves until the user answers', async () => {
  const x = svc(); const id = await ready(x, 'Finish report next week');
  const blocked = await x.svc.confirm(id, [{ index: 0 }]); assert.equal(!blocked.ok && blocked.error.code, 'clarification_needed');
  assert.ok((await x.svc.resolveClarification(id, { candidateIndex: 0, deadlineDate: '2026-12-11' })).ok);
  const r = await x.svc.confirm(id, [{ index: 0 }]); assert.ok(r.ok);
  const l = await x.commitments.list(); assert.ok(l.ok && l.value[0].deadlineDate === '2026-12-11' && l.value[0].fieldOrigins.deadlineDate.origin === 'confirmed');
});
test('possible duplicate is blocked unless the user allows it', async () => {
  const x = svc(); await x.commitments.createFromInput({ ownerId: OWNER, title: 'Pay bills' });
  const id = await ready(x, 'Pay the bills');
  const p = await x.svc.preview(id); assert.ok(p.ok && p.value.duplicates[0].length === 1);
  const dup = await x.svc.duplicateCaptureIds(); assert.ok(dup.ok && dup.value.has(id));
  const blocked = await x.svc.confirm(id, [{ index: 0 }]); assert.equal(!blocked.ok && blocked.error.code, 'possible_duplicate');
  assert.ok((await x.svc.confirm(id, [{ index: 0, allowDuplicate: true }])).ok);
});
test('a worry saves no task and no wellbeing record: the raw capture is kept', async () => {
  const x = svc(); const id = await ready(x, 'I am worried I might forget my interview documents.');
  const r = await x.svc.confirm(id, [{ index: 0 }]); assert.ok(r.ok && r.value.state === 'saved_as_reference' && r.value.commitmentIds.length === 0);
  const l = await x.commitments.list(); assert.ok(l.ok && l.value.length === 0);
  const w = await x.db.transact('WELLBEING_VAULT', (tx) => tx.list('wellbeingEntries')); assert.ok(w.ok && w.value.length === 0);
});
test('the suggested task from a worry needs an explicit yes', async () => {
  const x = svc(); const id = await ready(x, 'I am worried I might forget my interview documents.');
  const no = await x.svc.confirm(id, [{ index: 1 }]); assert.equal(!no.ok && no.error.code, 'confirmation_required');
  assert.ok((await x.svc.confirm(id, [{ index: 1, confirmInferred: true }])).ok);
});
test('events need a start time; an assumed end time is disclosed', async () => {
  const x = svc(); const noTime = await ready(x, 'Interview next Monday'); assert.ok(noTime);
  const id = await ready(x, 'Esok jumpa Dr Lim 8 malam');
  const r = await x.svc.confirm(id, [{ index: 0, confirmInferred: true }]); assert.ok(r.ok && r.value.eventIds.length === 1 && r.value.notices.length === 1);
});
test('rejecting an interpretation keeps the raw capture', async () => {
  const x = svc(); const id = await ready(x, 'Pay bills Friday'); assert.ok((await x.svc.discard(id)).ok);
  const c = await x.captures.get(id); assert.ok(c.ok && c.value?.processingState === 'discarded' && c.value.originalContent === 'Pay bills Friday');
});
test('Inbox and Tasks view models', async () => {
  const x = svc(); await ready(x, 'Pay the bills Friday'); await ready(x, 'Finish report next week');
  const c = await x.svc.capture({ ownerId: OWNER, text: 'just saved' }); assert.ok(c.ok);
  const caps = await x.captures.list(); assert.ok(caps.ok);
  const inbox = buildInbox(caps.value); const n = (id: string) => inbox.find((s) => s.id === id)!.items.length;
  assert.equal(n('ready_to_confirm'), 1); assert.equal(n('needs_clarification'), 1); assert.equal(n('captured'), 1);
  const a = await x.commitments.createFromInput({ ownerId: OWNER, title: 'A', deadlineDate: '2026-12-05' }); const b = await x.commitments.createFromInput({ ownerId: OWNER, title: 'B', deadlineDate: '2026-12-04' });
  const w = await x.commitments.createFromInput({ ownerId: OWNER, title: 'W', status: 'waiting' }); const s = await x.commitments.createFromInput({ ownerId: OWNER, title: 'S' });
  assert.ok(a.ok && b.ok && w.ok && s.ok); const all = await x.commitments.list(); assert.ok(all.ok);
  const tasks = buildTasks(all.value); const t = (id: string) => tasks.find((q) => q.id === id)!.items.map((i) => i.title);
  assert.deepEqual(t('upcoming'), ['B', 'A']); assert.deepEqual(t('waiting'), ['W']); assert.deepEqual(t('someday'), ['S']);
});
test('every saved change is queued once for sync', async () => {
  const x = svc(); const id = await ready(x, 'Pay bills Friday'); await x.svc.confirm(id, [{ index: 0 }]);
  const kinds = (await outbox(x.db)).map((m) => `${m.entityType}:${m.operation}`).sort();
  assert.deepEqual(kinds, ['capture:create', 'capture:update', 'capture:update', 'capture:update', 'commitment:create', 'interpretation:create']);
});
