import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDatabase } from '../../src/storage/database.ts';
import { CommitmentRepository } from '../../src/repositories/commitment-repository.ts';
import { PlanService } from '../../src/scheduling/plan-service.ts';
import { CaptureService } from '../../src/capture/capture-service.ts';
import { WellbeingPrivacy, CONSENT_KEYS, NO_CONSENT, projectAvailability, scopesFrom } from '../../src/wellbeing/wellbeing-privacy.ts';
import type { ConsentKey } from '../../src/wellbeing/wellbeing-privacy.ts';
import { CheckinService } from '../../src/wellbeing/checkin-service.ts';
import { SafetyService, assessSafety, resourcesFor } from '../../src/wellbeing/safety-routing.ts';
import type { ResourceDirectory } from '../../src/wellbeing/safety-routing.ts';
import { CapacityService, suggestCapacity } from '../../src/wellbeing/capacity-profile.ts';
import { RecoveryService, applyRecovery, recoveryPolicy } from '../../src/wellbeing/recovery-mode.ts';
import { InsightService, buildInsights } from '../../src/wellbeing/insight-engine.ts';
import { MindUnloadService } from '../../src/wellbeing/mind-unload-service.ts';
import { findViolations, isCalm } from '../../src/wellbeing/language-guard.ts';
import { deriveId, isUuid } from '../../src/utils/ids.ts';
import { DEFAULT_RULES } from '../../src/deadlines/schedulable-capacity.ts';
import { isoInZone } from '../../src/utils/dates.ts';
import type { WellbeingEntry, WorkBlock } from '../../src/domain/schemas.ts';
import { OWNER, NOW, TZ, ctx, mk, outbox } from '../fixtures/make.ts';

const FAKE: ResourceDirectory = { version: 'test', entries: [
  { name: 'TEST fresh', kind: 'crisis_line', phone: 'TEST-0001', url: null, sourceUrl: 'https://example.test/a', lastVerified: '2026-11-20T00:00:00Z', region: 'MY' },
  { name: 'TEST stale', kind: 'crisis_line', phone: 'TEST-0002', url: null, sourceUrl: 'https://example.test/b', lastVerified: '2025-01-01T00:00:00Z', region: 'MY' },
  { name: 'TEST unsourced', kind: 'crisis_line', phone: 'TEST-0003', url: null, sourceUrl: '', lastVerified: '2026-11-20T00:00:00Z', region: 'MY' },
  { name: 'TEST other region', kind: 'crisis_line', phone: 'TEST-0004', url: null, sourceUrl: 'https://example.test/c', lastVerified: '2026-11-20T00:00:00Z', region: 'SG' }] };
function wb(directory?: ResourceDirectory) {
  let n = 0; const clock = () => new Date(NOW.getTime() + n++ * 1000).toISOString(), db = new MemoryDatabase({ clock }), privacy = new WellbeingPrivacy(db, clock), safety = new SafetyService(db, clock);
  return { db, clock, privacy, safety, checkin: new CheckinService(db, privacy, safety, clock, { region: 'MY', directory }), cap: new CapacityService(db, privacy, safety, clock), rec: new RecoveryService(db, privacy, clock),
    ins: new InsightService(db, privacy, safety, clock), commitments: new CommitmentRepository(db, clock) };
}
type W = ReturnType<typeof wb>;
const allow = async (w: W, ...k: ConsentKey[]) => { for (const x of k) assert.ok((await w.privacy.setConsent(x, true)).ok); };
const vault = async (w: W) => { const r = await w.db.transact('WELLBEING_VAULT', (tx) => tx.list<WellbeingEntry>('wellbeingEntries')); assert.ok(r.ok); return r.value; };
const entry = (day: string, category: WellbeingEntry['category'], value: string | number): WellbeingEntry => ({ id: crypto.randomUUID(), ownerId: OWNER, recordedAt: `${day}T09:00:00+08:00`, category, value, unit: null, note: null, source: 'manual',
  consentScope: ['store_local'], retentionClass: 'standard', createdAt: `${day}T09:00:00+08:00`, updatedAt: `${day}T09:00:00+08:00`, deletedAt: null });

test('consents are separate and everything starts off', async () => {
  const w = wb(); const c = await w.privacy.consent(); assert.ok(c.ok); assert.deepEqual(c.value, NO_CONSENT); assert.equal(CONSENT_KEYS.length, 7);
  await allow(w, 'usePrivateInsights'); const d = await w.privacy.consent(); assert.ok(d.ok && d.value.usePrivateInsights && !d.value.storeLocally && !d.value.syncPrivately && !d.value.export);
  const need = await w.privacy.require('storeLocally'); assert.equal(!need.ok && need.error.code, 'consent_required'); assert.deepEqual(scopesFrom({ ...NO_CONSENT, storeLocally: true, syncPrivately: true }), ['store_local', 'sync_private']);
});
test('personal and team code cannot read the vault', async () => {
  const w = wb();
  for (const zone of ['PERSONAL_CORE', 'TEAM_WORKSPACE'] as const) for (const s of ['wellbeingEntries', 'capacityProfiles', 'recoverySessions'] as const) { const r = await w.db.transact(zone, (tx) => tx.list(s)); assert.equal(!r.ok && r.error.code, 'zone_violation'); }
});
test('check-in: nothing is saved without consent; all fields optional; values validated; private by default', async () => {
  const w = wb(); const no = await w.checkin.recordMind(OWNER, { mood: 'low' }); assert.ok(no.ok && !no.value.saved && /Nothing was saved/.test(no.value.message)); assert.equal((await vault(w)).length, 0);
  await allow(w, 'storeLocally');
  assert.equal((await w.checkin.recordMind(OWNER, {})).ok, false);
  const bad = await w.checkin.recordMind(OWNER, { mood: 'fantastic' }); assert.equal(!bad.ok && bad.error.code, 'validation_failed');
  const ok1 = await w.checkin.recordMind(OWNER, { mood: 'steady', stress: 'moderate' }); assert.ok(ok1.ok && ok1.value.saved && ok1.value.entries.length === 2);
  const h = await w.checkin.recordHealth(OWNER, { sleepMinutes: 420, energy: 'medium', waterGlasses: 5 }); assert.ok(h.ok && h.value.entries.length === 3);
  assert.equal((await outbox(w.db)).filter((m) => m.entityType === 'wellbeingEntry').length, 0); // not synced unless private sync is on
});
test('private sync queues wellbeing only when allowed, and records the scopes in effect', async () => {
  const w = wb(); await allow(w, 'storeLocally', 'syncPrivately'); const r = await w.checkin.recordMind(OWNER, { focus: 'limited' }); assert.ok(r.ok && r.value.entries[0].consentScope.includes('sync_private'));
  assert.equal((await outbox(w.db)).filter((m) => m.entityType === 'wellbeingEntry').length, 1);
});
test('Stop using this field: that field is no longer recorded', async () => {
  const w = wb(); await allow(w, 'storeLocally'); await w.privacy.stopUsingField('stress');
  const r = await w.checkin.recordMind(OWNER, { mood: 'good', stress: 'high' }); assert.ok(r.ok && r.value.entries.map((e) => e.category).join() === 'mood' && /switched off/.test(r.value.message));
  await w.privacy.allowField('stress'); const r2 = await w.checkin.recordMind(OWNER, { stress: 'low' }); assert.ok(r2.ok && r2.value.saved);
});
test('Delete related data removes the data and its unsent copies from the outbox', async () => {
  const w = wb(); await allow(w, 'storeLocally', 'syncPrivately'); await w.checkin.recordMind(OWNER, { mood: 'low', stress: 'high' });
  const d = await w.privacy.deleteData({ category: 'mood' }); assert.ok(d.ok && d.value.deleted === 1); assert.deepEqual((await vault(w)).map((e) => e.category), ['stress']);
  const mut = (await outbox(w.db)).filter((m) => m.entityType === 'wellbeingEntry'); assert.equal(mut.filter((m) => m.operation === 'create').length, 1); // only stress is still waiting to sync
  const del = mut.find((m) => m.operation === 'delete'); assert.ok(del && Object.keys(del.payload as object).join() === 'id'); // the delete carries no private content
  await w.privacy.deleteData(); assert.equal((await vault(w)).length, 0); assert.equal((await outbox(w.db)).filter((m) => m.entityType === 'wellbeingEntry' && m.operation !== 'delete').length, 0);
});
test('export, backup and restore need their own consent', async () => {
  const w = wb(); await allow(w, 'storeLocally'); await w.checkin.recordMind(OWNER, { mood: 'good' });
  assert.equal((await w.privacy.exportData()).ok, false); const plain = await w.privacy.backup({ includeWellbeing: false }); assert.ok(plain.ok && !('wellbeingEntries' in plain.value.stores));
  const no = await w.privacy.backup({ includeWellbeing: true }); assert.equal(!no.ok && no.error.code, 'consent_required');
  await allow(w, 'includeInBackup', 'export'); const full = await w.privacy.backup({ includeWellbeing: true }); assert.ok(full.ok && full.value.stores.wellbeingEntries.length === 1);
  const ex = await w.privacy.exportData(); assert.ok(ex.ok && ex.value.entries.length === 1);
  const fresh = wb(); const blocked = await fresh.privacy.restore(JSON.parse(JSON.stringify(full.value))); assert.equal(!blocked.ok && blocked.error.code, 'consent_required');
  await allow(fresh, 'storeLocally'); const done = await fresh.privacy.restore(JSON.parse(JSON.stringify(full.value))); assert.ok(done.ok && done.value.imported === 1); assert.equal((await vault(fresh)).length, 1);
});
test('teams only ever get an approved availability state, never a reason', () => {
  assert.equal(projectAvailability({ capacityLevel: 'recovery', recoveryMode: 'gentle_day' }, false), null);
  assert.deepEqual(projectAvailability({ capacityLevel: 'normal', recoveryMode: null }, true), { state: 'available' }); assert.deepEqual(projectAvailability({ capacityLevel: 'limited', recoveryMode: null }, true), { state: 'limited_availability' });
  assert.deepEqual(projectAvailability({ capacityLevel: 'recovery', recoveryMode: 'essential_only' }, true), { state: 'unavailable' });
  assert.deepEqual(Object.keys(projectAvailability({ capacityLevel: 'recovery', recoveryMode: 'rest_focused' }, true)!), ['state']);
});
test('safety route: deterministic, no invented numbers, no diagnosis, no safety claim', () => {
  for (const t of ['I want to end my life', 'I feel like I want to die', 'thinking about suicide', 'Saya nak mati', 'rasa nak bunuh diri', "I don't want to live like this"]) assert.equal(assessSafety(t).urgent, true, t);
  for (const t of ['kill the process and restart', 'I am stressed about the deadline', 'This is killing my schedule', 'Buat laporan esok']) assert.equal(assessSafety(t).urgent, false, t);
  const s = assessSafety('I want to end my life', { region: 'MY', directory: { version: '0', entries: [] } });
  assert.ok(s.suspendCoaching && s.quickExit && s.resourcesMissing && s.resources.length === 0); assert.ok(!/\d{3}/.test(s.message ?? '')); assert.ok(isCalm(s.message ?? '')); assert.match(s.message ?? '', /emergency services or someone you trust/);
  const withDir = assessSafety('I want to end my life', { region: 'MY', directory: FAKE, now: NOW }); assert.deepEqual(withDir.resources.map((r) => r.name), ['TEST fresh']); assert.equal(withDir.resourcesMissing, false);
  assert.deepEqual(resourcesFor(FAKE, undefined, NOW), []);
});
test('urgent text still gets the safety route without consent, and ordinary coaching pauses until resumed', async () => {
  const w = wb(FAKE); const r = await w.checkin.recordMind(OWNER, { reflection: 'I want to end my life' });
  assert.ok(r.ok && !r.value.saved && r.value.safety?.urgent && r.value.safety.resources.length === 1); const s = await w.safety.isSuspended(); assert.ok(s.ok && s.value);
  await allow(w, 'usePersonalPlanning', 'usePrivateInsights');
  const c = await w.cap.suggest(); assert.equal(!c.ok && c.error.code, 'coaching_suspended'); const i = await w.ins.generate({ from: '2026-11-26', to: '2026-12-03' }); assert.equal(!i.ok && i.error.code, 'coaching_suspended');
  await w.safety.resume(); assert.ok((await w.cap.suggest()).ok);
});
test('capacity suggestion: deterministic levels, plain effect, never a diagnosis', () => {
  const t = '2026-12-03', e = (c: WellbeingEntry['category'], v: string) => entry(t, c, v), s = (...x: WellbeingEntry[]) => suggestCapacity(x, { today: t });
  assert.equal(s(e('mood', 'steady')), null);
  assert.equal(s(e('energy', 'high'), e('focus', 'strong'), e('mental_load', 'light'))?.suggestedLevel, 'strong'); assert.equal(s(e('energy', 'medium'), e('mood', 'steady'))?.suggestedLevel, 'normal');
  assert.equal(s(e('energy', 'low'), e('stress', 'high'))?.suggestedLevel, 'limited'); assert.equal(s(e('energy', 'low'), e('mental_load', 'overloaded'), e('stress', 'very_high'), e('focus', 'scattered'))?.suggestedLevel, 'recovery');
  const p = s(e('energy', 'low'), e('stress', 'high'))!; assert.ok(p.effect.length > 0 && isCalm([...p.effect, p.note].join(' '))); assert.match(p.note, /not a health assessment/);
});
test('capacity: applied only on acceptance, only with consent, and ignored if consent is withdrawn', async () => {
  const w = wb(); await allow(w, 'storeLocally'); assert.equal(!(await w.cap.suggest()).ok, true);
  await allow(w, 'usePersonalPlanning'); await w.checkin.recordMind(OWNER, { mood: 'low', mentalLoad: 'overloaded', stress: 'very_high', focus: 'scattered' });
  const sug = await w.cap.suggest(); assert.ok(sug.ok && sug.value?.suggestedLevel === 'recovery');
  const no = await w.cap.accept(OWNER, sug.value!, false); assert.equal(!no.ok && no.error.code, 'not_accepted'); const none = await w.cap.current(); assert.ok(none.ok && none.value === null);
  const yes = await w.cap.accept(OWNER, sug.value!, true); assert.ok(yes.ok && yes.value.origin === 'user_accepted_suggestion' && yes.value.level === 'recovery');
  const cur = await w.cap.current(); assert.ok(cur.ok && cur.value?.level === 'recovery'); await w.privacy.setConsent('usePersonalPlanning', false); const off = await w.cap.current(); assert.ok(off.ok && off.value === null);
});
test('Recovery Mode policy: hard commitments kept, rest protected, others paused (listed), reasons hidden', () => {
  const hard = mk({ title: 'Hard', commitmentStrength: 'hard' }), soft = mk({ title: 'Soft', commitmentStrength: 'personal' }), done = mk({ title: 'Done', status: 'completed' });
  const r = applyRecovery('essential_only', { rules: DEFAULT_RULES, ctx: ctx(), commitments: [hard, soft, done] });
  assert.deepEqual(r.paused.map((c) => c.title), ['Soft']); assert.deepEqual(r.commitments.map((c) => c.title), ['Hard', 'Done']); assert.equal(r.ctx.capacityLevel, 'recovery'); assert.equal(r.policy.notifications, 'minimal');
  assert.ok(r.rules.protectedDaily.some((p) => p.start === '14:00')); assert.equal(applyRecovery('gentle_day', { rules: DEFAULT_RULES, ctx: ctx(), commitments: [hard, soft] }).paused.length, 0);
  const p = recoveryPolicy('rest_focused'); assert.ok(p.preserveHardCommitments && p.moveFlexibleOnly && p.teamImpactVisible && p.teamReasonHidden && p.protect.join() === 'meals,rest,sleep');
});
test('a plan under Recovery Mode keeps hard work, pauses the rest, protects rest, and carries no wellbeing reason', async () => {
  const w = wb(); const hard = await w.commitments.createFromInput({ ownerId: OWNER, title: 'Hard thing', commitmentStrength: 'hard', importance: 'important', consequence: 'missed_submission', estimatedMinutes: 200, deadlineDate: '2026-12-08' });
  await w.commitments.createFromInput({ ownerId: OWNER, title: 'Optional thing', commitmentStrength: 'personal', estimatedMinutes: 30, deadlineDate: '2026-12-05' }); assert.ok(hard.ok);
  const p = await new PlanService(w.db, w.clock, TZ).propose({ ownerId: OWNER, ctx: ctx(), autonomy: 1, recovery: { mode: 'essential_only' } }); assert.ok(p.ok);
  const creates = p.value.actions.filter((a) => a.type === 'create_work_block'); assert.ok(creates.length > 0 && creates.every((a) => a.commitmentId === hard.value.id));
  const perDay = new Map<string, number>(); for (const a of creates) { const d = a.startsAt!.slice(0, 10); perDay.set(d, (perDay.get(d) ?? 0) + (Date.parse(a.endsAt!) - Date.parse(a.startsAt!)) / 6e4); const s = isoInZone(Date.parse(a.startsAt!), TZ).slice(11, 16); assert.ok(!(s >= '14:00' && s < '15:00')); }
  for (const m of perDay.values()) assert.ok(m <= 90); assert.match(p.value.risks[0], /paused/); assert.ok(!/recovery|mood|stress|wellbeing/i.test(JSON.stringify(p.value)));
});
test('Recovery sessions need consent and only one is active at a time', async () => {
  const w = wb(); const no = await w.rec.start(OWNER, 'gentle_day'); assert.equal(!no.ok && no.error.code, 'consent_required'); await allow(w, 'storeLocally');
  const a = await w.rec.start(OWNER, 'gentle_day'); assert.ok(a.ok); const b = await w.rec.start(OWNER, 'rest_focused'); assert.ok(b.ok);
  const cur = await w.rec.current(); assert.ok(cur.ok && cur.value?.id === b.value.id && cur.value.mode === 'rest_focused'); await w.rec.end(b.value.id); const none = await w.rec.current(); assert.ok(none.ok && none.value === null);
});
test('insights: date range, entry count, neutral wording, no causation; Hide and Stop using work', async () => {
  const days = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'], heavy = new Set(days.slice(0, 5));
  const entries = days.map((d) => entry(d, 'mental_load', heavy.has(d) ? 'heavy' : 'light'));
  const blocks = (d: string): WorkBlock[] => Array.from({ length: 5 }, (_, i) => ({ id: crypto.randomUUID(), ownerId: OWNER, commitmentId: crypto.randomUUID(), planId: null, startsAt: `${d}T${String(8 + i).padStart(2, '0')}:00:00+08:00`, endsAt: `${d}T${String(8 + i).padStart(2, '0')}:30:00+08:00`,
    timezone: TZ, mobility: 'flexible', privacyScope: 'private', status: 'approved', externalProvider: null, externalId: null, createdAt: d, updatedAt: d }));
  const out = buildInsights(entries, [...blocks('2026-11-27'), ...blocks('2026-11-29')], { from: '2026-11-26', to: '2026-12-03' }); assert.equal(out.length, 1); const i = out[0];
  assert.match(i.text, /8 entries between 2026-11-26 and 2026-12-03/); assert.match(i.text, /appeared on 5 of 8 recorded days/); assert.match(i.text, /2 of those days had more than four planned blocks/);
  assert.match(i.disclaimer, /not a diagnosis/); assert.match(i.disclaimer, /does not show that one thing caused another/); assert.ok(isCalm(i.text)); assert.equal(i.entryCount, 8);
  assert.equal(buildInsights(entries.slice(0, 4), [], { from: '2026-11-26', to: '2026-12-03' }).length, 0); // too little data: no insight
  assert.equal(buildInsights(entries, [], { from: '2026-11-26', to: '2026-12-03', hidden: [i.id] }).length, 0); assert.equal(buildInsights(entries, [], { from: '2026-11-26', to: '2026-12-03', stopped: ['mental_load'] }).length, 0);
  const w = wb(); const need = await w.ins.generate({ from: '2026-11-26', to: '2026-12-03' }); assert.equal(!need.ok && need.error.code, 'consent_required');
  await allow(w, 'usePrivateInsights'); await w.db.transact('WELLBEING_VAULT', async (tx) => { for (const e of entries) await tx.put('wellbeingEntries', e as never); });
  const g = await w.ins.generate({ from: '2026-11-26', to: '2026-12-03' }); assert.ok(g.ok && g.value.length === 1); await w.privacy.hideInsight(g.value[0].id);
  const h = await w.ins.generate({ from: '2026-11-26', to: '2026-12-03' }); assert.ok(h.ok && h.value.length === 0);
});
test('language guard blocks diagnosis, medication advice, blame, causation and unsafe claims', () => {
  const bad: [string, string][] = [['Too many tasks caused your anxiety.', 'causation'], ['You have depression.', 'diagnosis'], ['Stop taking your medication.', 'medication_advice'], ['You failed to manage your time.', 'judgment'],
    ['You keep procrastinating.', 'judgment'], ['Your productivity proves you are fine.', 'performance_or_health_claim'], ['You are safe now.', 'safety_claim']];
  for (const [t, code] of bad) assert.ok(findViolations(t).includes(code), t);
  for (const t of ['This no longer fits before Friday.', 'This has moved several times. What is getting in the way?', 'Nemu found three possible work blocks. Nothing changes until you confirm.', 'Completed. Undo', 'Saved on this device.']) assert.ok(isCalm(t), t);
});
test('mind unload: suggestions are not saved until picked; assumed dates need a yes; urgent text pauses coaching', async () => {
  const w = wb(), svc = new MindUnloadService(w.db, w.safety, w.checkin, w.clock);
  const u = await svc.unload('buy petrol, call Mum, pay bills Friday', NOW); assert.ok(u.ok && u.value.suggestions.length === 3 && u.value.suggestions.every((s) => s.title.origin === 'suggested'));
  const none = await w.commitments.list(); assert.ok(none.ok && none.value.length === 0);
  const made = await svc.confirm(OWNER, u.value.suggestions, [{ index: 2 }]); assert.ok(made.ok && made.value.length === 1 && made.value[0].deadlineDate === '2026-12-04' && made.value[0].fieldOrigins.title.origin === 'confirmed');
  const t = await svc.unload('Finish slides at 3pm', NOW); assert.ok(t.ok); const need = await svc.confirm(OWNER, t.value.suggestions, [{ index: 0 }]); assert.equal(!need.ok && need.error.code, 'confirmation_required');
  assert.ok((await svc.confirm(OWNER, t.value.suggestions, [{ index: 0, confirmInferred: true }])).ok);
  assert.equal((await svc.keepNote(OWNER, 'a private thought')).ok && !(await svc.keepNote(OWNER, 'a private thought') as { value: { saved: boolean } }).value.saved, true); // not kept without consent
  const urgent = await svc.unload('I want to end my life', NOW); assert.ok(urgent.ok && urgent.value.paused && urgent.value.suggestions.length === 0 && urgent.value.safety?.urgent);
  const later = await svc.unload('call Mum Friday', NOW); assert.ok(later.ok && later.value.paused && later.value.suggestions.length === 0);
});
test('a worry capture goes to the private vault only with consent, once, and never becomes a task', async () => {
  for (const consent of [false, true]) {
    const w = wb(), svc = new CaptureService({ db: w.db, clock: w.clock, wellbeing: { privacy: w.privacy, safety: w.safety } }); if (consent) await allow(w, 'storeLocally');
    const c = await svc.capture({ ownerId: OWNER, text: 'I am worried I might forget my interview documents.' }); assert.ok(c.ok); assert.ok((await svc.interpret(c.value.id, { now: NOW })).ok);
    const r = await svc.confirm(c.value.id, [{ index: 0 }]); assert.ok(r.ok); const v = await vault(w), tasks = await w.commitments.list(); assert.ok(tasks.ok && tasks.value.length === 0);
    if (consent) { assert.equal(v.length, 1); assert.equal(v[0].id, deriveId('wellbeing', c.value.id, '0')); assert.equal(v[0].category, 'private_note'); assert.ok(r.value.notices.includes('Saved as a private note.')); }
    else { assert.equal(v.length, 0); assert.match(r.value.notices.join(' '), /Not saved as a private note/); }
  }
});
test('urgent capture text returns the safety route during interpretation', async () => {
  const w = wb(FAKE), svc = new CaptureService({ db: w.db, clock: w.clock, wellbeing: { privacy: w.privacy, safety: w.safety, region: 'MY', directory: FAKE } });
  const c = await svc.capture({ ownerId: OWNER, text: 'Saya nak mati' }); assert.ok(c.ok); const r = await svc.interpret(c.value.id, { now: NOW }); assert.ok(r.ok && r.value.safety?.urgent && r.value.safety.resources.length === 1);
  const s = await w.safety.isSuspended(); assert.ok(s.ok && s.value);
});
test('derived ids are deterministic UUID-shaped values', () => {
  assert.equal(deriveId('a', 'b'), deriveId('a', 'b')); assert.notEqual(deriveId('a', 'b'), deriveId('a', 'c')); assert.notEqual(deriveId('ab', ''), deriveId('a', 'b')); assert.ok(isUuid(deriveId('x', '1')));
});
