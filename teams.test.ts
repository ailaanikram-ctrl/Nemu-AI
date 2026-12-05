import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { MemoryDatabase } from '../../src/storage/database.ts';
import type { Result } from '../../src/utils/results.ts';
import { WorkspaceService, membershipId } from '../../src/teams/workspace-service.ts';
import { ProjectService } from '../../src/teams/project-service.ts';
import { SharedCommitmentService } from '../../src/teams/shared-commitment-service.ts';
import { DependencyService } from '../../src/teams/dependency-service.ts';
import { AuditService, recordAudit } from '../../src/teams/audit-service.ts';
import { ProjectionService, projectionId, suggestProgress } from '../../src/teams/projection-service.ts';
import { MATRIX, roleAllows } from '../../src/teams/permission-service.ts';
import { VERBS, ROLES } from '../../src/domain/enums.ts';
import { auditEventSchema, membershipSchema } from '../../src/domain/schemas.ts';
import type { Membership, SharedCommitment } from '../../src/domain/schemas.ts';
import { CommitmentRepository } from '../../src/repositories/commitment-repository.ts';
import { WorkBlockRepository } from '../../src/repositories/work-block-repository.ts';
import { projectAvailability } from '../../src/wellbeing/wellbeing-privacy.ts';
import { buildContext } from '../../src/ai/operation-context.ts';
import { validateAiOutput } from '../../src/ai/ai-validator.ts';
import { PROMPT_VERSION, SCHEMA_VERSION } from '../../src/ai/prompt-registry.ts';
import { collectIds } from '../../src/ai/operation-context.ts';

const U = { owner: 'a0000000-0000-4000-8000-000000000001', pm: 'a0000000-0000-4000-8000-000000000002', con: 'a0000000-0000-4000-8000-000000000003', view: 'a0000000-0000-4000-8000-000000000004',
  guest: 'a0000000-0000-4000-8000-000000000005', out: 'a0000000-0000-4000-8000-000000000006', other: 'a0000000-0000-4000-8000-000000000007' };
function val<T>(r: Result<T>): T { assert.ok(r.ok, JSON.stringify(!r.ok && r.error)); return r.value; }
const code = (r: Result<unknown>) => (r.ok ? null : r.error.code);
function world() {
  let n = 0; const clock = () => new Date(Date.UTC(2026, 11, 4, 2, 0, n++)).toISOString(), team = new MemoryDatabase({ clock, deviceId: 'server' });
  return { team, clock, ws: new WorkspaceService(team, clock), proj: new ProjectService(team, clock), sc: new SharedCommitmentService(team, clock), dep: new DependencyService(team, clock), audit: new AuditService(team, clock) };
}
type W = ReturnType<typeof world>;
async function setup(w: W, policy: 'members' | 'managers_only' = 'members') {
  const wsId = val(await w.ws.create(U.owner, 'Acme')).workspace.id;
  for (const [u, r] of [[U.pm, 'project_manager'], [U.con, 'contributor'], [U.view, 'viewer'], [U.guest, 'guest']] as const) val(await w.ws.invite(U.owner, wsId, u, r));
  const projectId = val(await w.proj.create(U.pm, wsId, { title: 'Launch', privacyPolicy: policy })).id; return { wsId, projectId };
}
const item = async (w: W, projectId: string, title: string, assigneeId: string | null = null, extra: object = {}) => val(await w.sc.create(U.pm, projectId, { title, assigneeId, ...extra }));
const events = async (w: W, wsId: string) => val(await w.audit.history(U.owner, wsId, { limit: 500 }));

test('permission matrix: deny by default, owners configure, managers manage work, others read', () => {
  for (const r of ROLES) for (const res of Object.keys(MATRIX[r])) for (const v of MATRIX[r][res as keyof (typeof MATRIX)[typeof r]] ?? []) assert.ok((VERBS as readonly string[]).includes(v));
  assert.ok(VERBS.every((v) => roleAllows('owner', v, 'project'))); assert.equal(roleAllows('owner', 'export', 'audit'), true); assert.equal(roleAllows('owner', 'delete', 'audit'), false); // history is append-only
  assert.ok(roleAllows('project_manager', 'assign', 'shared_commitment')); assert.equal(roleAllows('project_manager', 'configure', 'membership'), false); assert.equal(roleAllows('project_manager', 'read', 'audit'), true);
  for (const r of ['contributor', 'viewer'] as const) { assert.equal(roleAllows(r, 'read', 'shared_commitment'), true); for (const v of VERBS.filter((x) => x !== 'read')) assert.equal(roleAllows(r, v, 'shared_commitment'), false); assert.equal(roleAllows(r, 'read', 'audit'), false); }
  assert.equal(roleAllows('guest', 'read', 'membership'), false); assert.equal(roleAllows('guest', 'read', 'workspace'), false); assert.equal(roleAllows('viewer', 'read', 'nonsense' as never), false);
});
test('workspace lifecycle: owners manage membership, last owner protected, transfer is atomic, denials are audited', async () => {
  const w = world(), { wsId } = await setup(w); assert.equal(await w.ws.hasWorkspace(U.owner), true); assert.equal(await w.ws.hasWorkspace(U.out), false);
  assert.equal(code(await w.ws.invite(U.pm, wsId, U.out, 'contributor')), 'forbidden'); assert.equal(code(await w.ws.invite(U.owner, wsId, U.pm, 'viewer')), 'already_member');
  const denied = (await events(w, wsId)).find((e) => e.result === 'denied' && e.action === 'membership.invite'); assert.ok(denied && denied.actorId === U.pm && denied.beforeSnapshot === null && denied.afterSnapshot === null);
  assert.equal(code(await w.ws.changeRole(U.owner, wsId, U.owner, 'viewer')), 'last_owner'); assert.equal(code(await w.ws.removeMember(U.owner, wsId, U.owner)), 'last_owner'); assert.equal(code(await w.ws.removeMember(U.pm, wsId, U.con)), 'forbidden');
  assert.equal(val(await w.ws.changeRole(U.owner, wsId, U.view, 'contributor')).role, 'contributor');
  const t = val(await w.ws.transferOwnership(U.owner, wsId, U.pm)); assert.equal(t.ownerId, U.pm); const m = val(await w.ws.members(U.pm, wsId)); assert.equal(m.find((x) => x.userId === U.owner)?.role, 'project_manager'); assert.equal(m.find((x) => x.userId === U.pm)?.role, 'owner');
  assert.equal(code(await w.ws.invite(U.owner, wsId, U.out, 'viewer')), 'forbidden'); assert.ok(val(await w.ws.invite(U.pm, wsId, U.out, 'viewer')));
});
test('leaving or removal ends access, unassigns work, and a re-invite reuses the membership', async () => {
  const w = world(), { wsId, projectId } = await setup(w); const s = await item(w, projectId, 'Write copy', U.con); val(await w.sc.reportProgress(U.con, s.id, 'in_progress'));
  val(await w.ws.removeMember(U.con, wsId, U.con)); assert.equal(code(await w.proj.list(U.con, wsId)), 'forbidden'); assert.equal(code(await w.sc.reportProgress(U.con, s.id, 'completed')), 'forbidden');
  const l = val(await w.sc.list(U.pm, projectId)); assert.equal(l[0].assigneeId, null); assert.equal(l[0].sharedProgress, 'not_accepted'); assert.ok((await events(w, wsId)).some((e) => e.action === 'shared_commitment.unassigned_on_removal' && e.source === 'system'));
  const back = val(await w.ws.invite(U.owner, wsId, U.con, 'contributor')); assert.equal(back.id, membershipId(wsId, U.con)); assert.equal(back.removedAt, null);
});
test('tenant isolation: another workspace is invisible, and "missing" looks the same as "someone else\'s"', async () => {
  const w = world(), a = await setup(w); const w2 = val(await w.ws.create(U.other, 'Other Co')).workspace.id, p2 = val(await w.proj.create(U.other, w2, { title: 'Secret' })).id, s2 = val(await w.sc.create(U.other, p2, { title: 'Hidden task' })).id;
  const s1 = await item(w, a.projectId, 'Mine');
  for (const r of [await w.proj.list(U.pm, w2), await w.sc.list(U.pm, p2), await w.sc.update(U.pm, s2, { title: 'x' }), await w.proj.update(U.pm, p2, { title: 'x' }), await w.sc.create(U.pm, p2, { title: 'x' }),
    await w.sc.reportProgress(U.pm, s2, 'accepted'), await w.sc.assign(U.pm, s2, U.pm), await w.audit.history(U.pm, w2), await w.ws.members(U.pm, w2), await w.proj.summaryContext(U.pm, p2), await w.sc.archive(U.pm, s2)]) assert.equal(code(r), 'forbidden');
  assert.equal(code(await w.dep.add(U.pm, s1.id, s2)), 'invalid_dependency');
  const trail = val(await w.audit.history(U.other, w2)); assert.ok(trail.some((e) => e.result === 'denied' && e.actorId === U.pm)); // the victim workspace's owners can see the attempts
  const missing = await w.sc.update(U.pm, crypto.randomUUID(), { title: 'x' }), foreign = await w.sc.update(U.pm, s2, { title: 'x' }); assert.deepEqual(!missing.ok && missing.error, !foreign.ok && foreign.error);
  for (const r of [await w.proj.list(U.out, a.wsId), await w.sc.list(U.out, a.projectId), await w.ws.members(U.out, a.wsId)]) assert.equal(code(r), 'forbidden');
  val(await w.ws.invite(U.other, w2, U.pm, 'viewer')); assert.ok(val(await w.proj.list(U.pm, w2)).length === 1); assert.equal(code(await w.sc.create(U.pm, p2, { title: 'x' })), 'forbidden'); // a role in one workspace grants nothing in another
});
test('projects: managers create and change them; identity fields cannot be changed; archive hides', async () => {
  const w = world(), { wsId, projectId } = await setup(w);
  assert.equal(code(await w.proj.create(U.con, wsId, { title: 'No' })), 'forbidden'); assert.equal(code(await w.proj.create(U.view, wsId, { title: 'No' })), 'forbidden'); assert.equal(code(await w.proj.update(U.con, projectId, { title: 'x' })), 'forbidden');
  const u = val(await w.proj.update(U.pm, projectId, { title: 'Launch v2', workspaceId: crypto.randomUUID(), ownerId: U.out } as never)); assert.equal(u.title, 'Launch v2'); assert.equal(u.workspaceId, wsId); assert.equal(u.ownerId, U.pm);
  val(await w.proj.archive(U.pm, projectId)); assert.equal(val(await w.proj.list(U.owner, wsId)).length, 0); assert.equal(val(await w.proj.list(U.owner, wsId, { includeArchived: true })).length, 1);
  assert.equal(code(await w.sc.create(U.pm, projectId, { title: 'Late' })), 'project_archived');
  const ev = (await events(w, wsId)).find((e) => e.action === 'project.update'); assert.ok(ev && (ev.beforeSnapshot as { title: string }).title === 'Launch' && (ev.afterSnapshot as { title: string }).title === 'Launch v2');
});
test('shared commitments: who can create, change, assign; deadlines keep date-only separate from a time', async () => {
  const w = world(), { projectId } = await setup(w);
  assert.equal(code(await w.sc.create(U.con, projectId, { title: 'No' })), 'forbidden'); assert.equal(code(await w.sc.create(U.pm, projectId, { title: 'To viewer', assigneeId: U.view })), 'assignee_cannot_work'); assert.equal(code(await w.sc.create(U.pm, projectId, { title: 'To outsider', assigneeId: U.out })), 'assignee_cannot_work');
  const s = await item(w, projectId, 'Draft brief', U.con, { deadlineDate: '2026-12-10' }); assert.deepEqual([s.deadlineHasExplicitTime, s.deadlineAt, s.sharedProgress, s.version], [false, null, 'not_accepted', 1]);
  const t = val(await w.sc.update(U.pm, s.id, { deadlineAt: '2026-12-11T17:00:00+08:00' })); assert.deepEqual([t.deadlineHasExplicitTime, t.deadlineDate, t.version], [true, null, 2]); const d = val(await w.sc.update(U.pm, s.id, { deadlineDate: '2026-12-12' })); assert.deepEqual([d.deadlineAt, d.deadlineHasExplicitTime], [null, false]);
  assert.equal(val(await w.sc.update(U.pm, s.id, { deadlineDate: null })).deadlineDate, null); assert.equal(code(await w.sc.update(U.pm, s.id, { title: 'x' }, 1)), 'version_conflict'); assert.equal(code(await w.sc.update(U.con, s.id, { title: 'x' })), 'forbidden');
});
test('assignment gives progress reporting on your own item and NOTHING administrative', async () => {
  const w = world(), { wsId, projectId } = await setup(w); const mine = await item(w, projectId, 'Mine', U.con), notMine = await item(w, projectId, 'Not mine', U.guest);
  assert.equal(code(await w.sc.reportProgress(U.pm, mine.id, 'accepted')), 'forbidden'); assert.equal(code(await w.sc.reportProgress(U.owner, mine.id, 'accepted')), 'forbidden'); assert.equal(code(await w.sc.reportProgress(U.view, mine.id, 'accepted')), 'forbidden');
  assert.equal(code(await w.sc.reportProgress(U.con, notMine.id, 'accepted')), 'forbidden'); assert.equal(code(await w.sc.reportProgress(U.con, mine.id, 'not_accepted' as never)), 'invalid_progress');
  assert.equal(val(await w.sc.reportProgress(U.con, mine.id, 'accepted')).sharedProgress, 'accepted'); const done = val(await w.sc.reportProgress(U.con, mine.id, 'completed')); assert.deepEqual([done.status, done.sharedProgress], ['completed', 'completed']);
  const reopened = val(await w.sc.reportProgress(U.con, mine.id, 'in_progress')); assert.deepEqual([reopened.status, reopened.sharedProgress], ['open', 'in_progress']); assert.equal(val(await w.sc.reportProgress(U.guest, notMine.id, 'at_risk')).sharedProgress, 'at_risk');
  for (const r of [await w.sc.update(U.con, mine.id, { title: 'mine now' }), await w.sc.archive(U.con, mine.id), await w.sc.assign(U.con, mine.id, U.con), await w.sc.assign(U.con, notMine.id, U.con), await w.dep.add(U.con, mine.id, notMine.id), await w.proj.update(U.con, projectId, { title: 'x' }), await w.audit.history(U.con, wsId), await w.ws.invite(U.con, wsId, U.out, 'owner')]) assert.equal(code(r), 'forbidden');
  const re = val(await w.sc.assign(U.pm, mine.id, U.guest)); assert.deepEqual([re.assigneeId, re.sharedProgress], [U.guest, 'not_accepted']); val(await w.sc.archive(U.pm, mine.id)); assert.equal(code(await w.sc.reportProgress(U.guest, mine.id, 'completed')), 'forbidden');
});
test('visibility: guests and managers-only projects see only their own items; summaries are counts, never people', async () => {
  const w = world(), a = await setup(w), b = await setup(w, 'managers_only'); void b;
  for (const p of [a.projectId]) { await item(w, p, 'For con', U.con); await item(w, p, 'For guest', U.guest); await item(w, p, 'Unassigned'); }
  assert.equal(val(await w.sc.list(U.con, a.projectId)).length, 3); assert.equal(val(await w.sc.list(U.view, a.projectId)).length, 3); assert.deepEqual(val(await w.sc.list(U.guest, a.projectId)).map((s) => s.title), ['For guest']);
  const wsId2 = val(await w.ws.create(U.owner, 'Strict')).workspace.id; val(await w.ws.invite(U.owner, wsId2, U.pm, 'project_manager')); val(await w.ws.invite(U.owner, wsId2, U.con, 'contributor'));
  const p2 = val(await w.proj.create(U.pm, wsId2, { title: 'Quiet', privacyPolicy: 'managers_only' })).id; await item(w, p2, 'Con item', U.con); await item(w, p2, 'Other item');
  assert.deepEqual(val(await w.sc.list(U.con, p2)).map((s) => s.title), ['Con item']); assert.equal(val(await w.sc.list(U.pm, p2)).length, 2); assert.equal(val(await w.sc.progressSummary(U.con, p2)).total, 1);
  const sum = val(await w.sc.progressSummary(U.pm, a.projectId)); assert.deepEqual(Object.keys(sum).sort(), ['accepted', 'at_risk', 'completed', 'in_progress', 'not_accepted', 'total']); assert.equal(sum.total, 3);
});
test('dependencies: same project only, no loops, no duplicates, hidden titles stay hidden', async () => {
  const w = world(), { wsId, projectId } = await setup(w), A = await item(w, projectId, 'A', U.con), B = await item(w, projectId, 'B'), C = await item(w, projectId, 'C');
  assert.deepEqual(val(await w.dep.add(U.pm, B.id, A.id)).dependencyIds, [A.id]); const v = val(await w.dep.add(U.pm, B.id, A.id)).version; assert.equal(val(await w.dep.add(U.pm, B.id, A.id)).version, v);
  assert.equal(code(await w.dep.add(U.pm, B.id, B.id)), 'invalid_dependency'); assert.equal(code(await w.dep.add(U.pm, A.id, B.id)), 'dependency_cycle'); val(await w.dep.add(U.pm, C.id, B.id)); assert.equal(code(await w.dep.add(U.pm, A.id, C.id)), 'dependency_cycle');
  const p2 = val(await w.proj.create(U.pm, wsId, { title: 'Other project' })).id, X = await item(w, p2, 'X'); assert.equal(code(await w.dep.add(U.pm, B.id, X.id)), 'invalid_dependency'); assert.equal(code(await w.dep.add(U.con, B.id, C.id)), 'forbidden');
  const r = val(await w.dep.readiness(U.pm, B.id)); assert.deepEqual([r.ready, r.blockedBy.map((x) => x.title)], [false, ['A']]); val(await w.sc.reportProgress(U.con, A.id, 'completed')); assert.equal(val(await w.dep.readiness(U.pm, B.id)).ready, true);
  const gw = await item(w, p2, 'Guest item', U.guest), hidden = await item(w, p2, 'Hidden blocker'); val(await w.dep.add(U.pm, gw.id, hidden.id)); assert.deepEqual(val(await w.dep.readiness(U.guest, gw.id)).blockedBy.map((x) => x.title), ['Another item']);
  assert.ok(val(await w.dep.remove(U.pm, C.id, B.id)).dependencyIds.length === 0); val(await w.sc.archive(U.pm, hidden.id)); assert.equal(code(await w.dep.add(U.pm, gw.id, hidden.id)), 'invalid_dependency');
});
test('audit: every mutation leaves a record, only owners and managers can read it, it is append-only, and it never holds private data', async () => {
  const w = world(), { wsId, projectId } = await setup(w); const count = async () => (await events(w, wsId)).length; let n = await count();
  const s = await item(w, projectId, 'Audited', U.con); assert.equal(await count(), ++n);
  for (const op of [() => w.sc.update(U.pm, s.id, { title: 'Audited 2' }), () => w.sc.assign(U.pm, s.id, U.guest), () => w.sc.reportProgress(U.guest, s.id, 'accepted'), () => w.proj.update(U.pm, projectId, { outcome: 'x' }), () => w.ws.changeRole(U.owner, wsId, U.view, 'contributor'), () => w.sc.archive(U.pm, s.id)] as (() => Promise<Result<unknown>>)[]) { val(await op()); assert.equal(await count(), ++n); }
  assert.equal(code(await w.sc.update(U.con, s.id, { title: 'x' })), 'forbidden'); assert.equal(await count(), ++n); // a denied attempt is recorded too
  assert.ok(val(await w.audit.history(U.pm, wsId)).length > 0); for (const u of [U.con, U.view, U.guest, U.out]) assert.equal(code(await w.audit.history(u, wsId)), 'forbidden');
  const evs = await events(w, wsId); assert.ok(evs.every((e) => e.workspaceId === wsId && e.actorId && e.createdAt)); assert.ok(evs[0].createdAt >= evs[evs.length - 1].createdAt); assert.equal(val(await w.audit.history(U.owner, wsId, { entityId: s.id })).every((e) => e.entityId === s.id), true);
  for (const m of ['update', 'delete', 'remove', 'edit']) assert.equal(typeof (w.audit as unknown as Record<string, unknown>)[m], 'undefined');
  const e = val(await w.team.transact('TEAM_WORKSPACE', (tx) => recordAudit(tx, w.clock, { workspaceId: wsId, actorId: U.owner, action: 'test', entityType: 'x', entityId: crypto.randomUUID(), before: { title: 'ok', mood: 'low', nested: { sleep: 5 } }, after: { stress: 'high', title: 'ok2' } })));
  assert.deepEqual(e.beforeSnapshot, { title: 'ok', nested: {} }); assert.deepEqual(e.afterSnapshot, { title: 'ok2' }); assert.equal(auditEventSchema.parse({ ...e, beforeSnapshot: { mood: 'low' } }).ok, false);
});
test('team data never holds wellbeing: zone walls, no reason field, availability is an approved state only', async () => {
  const w = world(), { wsId } = await setup(w);
  for (const s of ['wellbeingEntries', 'capacityProfiles', 'recoverySessions', 'commitments', 'workBlocks', 'captures'] as const) assert.equal(code(await w.team.transact('TEAM_WORKSPACE', (tx) => tx.list(s))), 'zone_violation');
  const m = val(await w.ws.members(U.con, wsId)); assert.ok(m.every((x) => Object.keys(x).sort().join() === 'availability,role,userId'));
  assert.equal(code(await new ProjectionService(w.team, new MemoryDatabase(), w.clock).setAvailability(U.con, wsId, 'limited_availability', false)), 'not_approved'); const pr = new ProjectionService(w.team, new MemoryDatabase({ clock: w.clock }), w.clock);
  assert.equal(code(await pr.setAvailability(U.con, wsId, 'burnt_out' as never, true)), 'validation_failed'); assert.equal(code(await pr.setAvailability(U.out, wsId, 'available', true)), 'forbidden');
  const derived = projectAvailability({ capacityLevel: 'recovery', recoveryMode: 'essential_only' }, true)!; assert.equal(val(await pr.setAvailability(U.con, wsId, derived.state, true)).availability, 'unavailable');
  assert.equal(val(await w.ws.members(U.pm, wsId)).find((x) => x.userId === U.con)?.availability, 'unavailable'); assert.equal(val(await pr.setAvailability(U.con, wsId, null, true)).availability, null);
  const mem = val(await w.team.transact('TEAM_WORKSPACE', (tx) => tx.list<Membership>('memberships')))[0]; assert.equal(membershipSchema.parse({ ...mem, reason: 'burnout' }).ok, false); assert.equal(membershipSchema.parse({ ...mem, mood: 'low' }).ok, false);
  const dump = JSON.stringify(await w.team.transact('TEAM_WORKSPACE', async (tx) => ({ m: await tx.list('memberships'), a: await tx.list('auditEvents') }))); assert.ok(!/mood|stress|sleep|wellbeing|burnout|recovery|essential_only/i.test(dump));
});
test('projection: assigned work appears in my Personal Tasks, my private planning stays private, only a progress state goes back', async () => {
  const w = world(), { projectId } = await setup(w); const clock = w.clock, personal = new MemoryDatabase({ clock }), mine = new CommitmentRepository(personal, clock), blocks = new WorkBlockRepository(personal, clock), pr = new ProjectionService(w.team, personal, clock);
  const s = await item(w, projectId, 'Write launch copy', U.con, { deadlineDate: '2026-12-10' });
  assert.deepEqual(val(await pr.sync(U.con)), { projected: 1, released: 0 }); const list = val(await mine.list()); assert.equal(list.length, 1); const c = list[0]; assert.deepEqual([c.scope, c.sharedCommitmentId, c.deadlineDate, c.id], ['shared', s.id, '2026-12-10', projectionId(U.con, s.id)]);
  assert.deepEqual(val(await pr.sync(U.con)), { projected: 0, released: 0 }); assert.equal(val(await mine.list()).length, 1);
  val(await mine.update(c.id, { estimatedMinutes: 90, energyRequired: 'high' })); val(await w.sc.update(U.pm, s.id, { title: 'Write launch copy v2', deadlineDate: '2026-12-11' })); assert.equal(val(await pr.sync(U.con)).projected, 1);
  const after = val(await mine.get(c.id))!; assert.deepEqual([after.title, after.deadlineDate, after.estimatedMinutes, after.energyRequired], ['Write launch copy v2', '2026-12-11', 90, 'high']);
  val(await blocks.createBlock({ ownerId: U.con, commitmentId: c.id, startsAt: '2026-12-05T10:00:00+08:00', endsAt: '2026-12-05T10:45:00+08:00' }));
  const teamRec = JSON.stringify((await w.team.transact('TEAM_WORKSPACE', (tx) => tx.get<SharedCommitment>('sharedCommitments', s.id)) as { value: unknown }).value); assert.ok(!/estimatedMinutes|energyRequired|startsAt|workBlock|actualMinutes/.test(teamRec));
  val(await mine.complete(c.id)); assert.equal(val(await w.sc.list(U.pm, projectId))[0].sharedProgress, 'not_accepted'); // finishing privately does not tell the team by itself
  assert.equal(suggestProgress({ status: 'completed', actualMinutes: 0 }, 'comfortable'), 'completed'); assert.equal(suggestProgress({ status: 'ready', actualMinutes: 0 }, 'critical'), 'at_risk'); assert.equal(suggestProgress({ status: 'ready', actualMinutes: 20 }, 'watch'), 'in_progress'); assert.equal(suggestProgress({ status: 'ready', actualMinutes: 0 }, 'watch'), 'accepted');
  const rep = val(await pr.reportProgress(U.con, c.id, 'completed')); assert.deepEqual([rep.status, rep.sharedProgress], ['completed', 'completed']);
  const ev = (await events(w, s.workspaceId)).find((e) => e.action === 'shared_commitment.report_progress'); assert.deepEqual(Object.keys(ev!.afterSnapshot as object).sort(), ['sharedProgress', 'status']);
  const solo = val(await mine.createFromInput({ ownerId: U.con, title: 'Personal only' })); assert.equal(code(await pr.reportProgress(U.con, solo.id, 'accepted')), 'not_shared'); assert.equal(code(await pr.reportProgress(U.view, c.id, 'accepted')), 'not_shared');
});
test('projection follows reassignment and removal, and restores on reassignment back', async () => {
  const w = world(), { wsId, projectId } = await setup(w); const personal = new MemoryDatabase({ clock: w.clock }), mine = new CommitmentRepository(personal, w.clock), pr = new ProjectionService(w.team, personal, w.clock);
  const s = await item(w, projectId, 'Handover', U.con); await pr.sync(U.con); val(await w.sc.assign(U.pm, s.id, null)); assert.deepEqual(val(await pr.sync(U.con)), { projected: 0, released: 1 }); assert.equal(val(await mine.list())[0].status, 'released');
  val(await w.sc.assign(U.pm, s.id, U.con)); assert.equal(val(await pr.sync(U.con)).projected, 1); assert.equal(val(await mine.list())[0].status, 'ready'); val(await w.ws.removeMember(U.owner, wsId, U.con)); assert.equal(val(await pr.sync(U.con)).released, 1); assert.equal(val(await mine.list())[0].status, 'released');
});
test('AI team context contains only team data, respects visibility, and AI output about wellbeing is refused', async () => {
  const w = world(), { projectId } = await setup(w, 'managers_only'); const mine = await item(w, projectId, 'Ship copy', U.con), other = await item(w, projectId, 'Other item', U.guest);
  const pm = val(await w.proj.summaryContext(U.pm, projectId)), con = val(await w.proj.summaryContext(U.con, projectId)); assert.equal(pm.commitments.length, 2); assert.deepEqual(con.commitments.map((c) => c.id), [mine.id]); assert.equal(code(await w.proj.summaryContext(U.out, projectId)), 'forbidden');
  const ctx = val(buildContext('project_update_summary', pm) as Result<Record<string, unknown>>); const ids = collectIds(ctx), v = (text: string) => validateAiOutput({ promptVersion: PROMPT_VERSION, schemaVersion: SCHEMA_VERSION, operation: 'project_update_summary', text, items: [{ commitmentId: mine.id, status: 'on track' }] },
    { operation: 'project_update_summary', allowedEntityIds: ids, allowedTools: [] });
  assert.ok(v('Two items are on track.').ok); const bad = v('The guest is on sick leave and stressed.'); assert.ok(!bad.ok && bad.violations.some((x) => x.code === 'wellbeing_leak')); assert.ok(other);
});
test('Nemu does not rank or evaluate people: no such code in the team services', () => {
  const dir = new URL('../../src/teams/', import.meta.url).pathname;
  for (const f of readdirSync(dir)) { const code = readFileSync(dir + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); assert.ok(!/\b(rank\w*|score\w*|leaderboard|productivity|performance)\b/i.test(code), f); }
});
