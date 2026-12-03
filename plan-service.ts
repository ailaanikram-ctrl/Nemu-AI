// Plan lifecycle: propose -> approve -> execute -> verify -> undo (blueprint 11 and 15).
// Every step is one all-or-nothing transaction. Success is only reported after the saved result is read back and checked.
import { AppFail, err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import { planSchema, workBlockSchema } from '../domain/schemas.ts';
import type { CalEvent, Commitment, Plan, PlanAction, Rec, Step, WorkBlock } from '../domain/schemas.ts';
import type { Database, Rec as DbRec, ZonedTx } from '../storage/database.ts';
import { DEFAULT_RULES } from '../deadlines/schedulable-capacity.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import type { PriorityContext } from '../priority/types.ts';
import type { Autonomy } from '../policy/approval-policy.ts';
import { canExecute } from '../policy/action-authorizer.ts';
import { compilePlan } from './plan-compiler.ts';
import { validatePlan } from './plan-validator.ts';
import type { Violation } from './constraint-validator.ts';

export interface ProposeInput { ownerId: string; ctx: PriorityContext; autonomy?: Autonomy; profile?: Rec | null; rules?: PlanningRules; horizonDays?: number }
const same = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export class PlanService {
  db: Database; clock: () => string; tz: string;
  constructor(db: Database, clock: () => string = nowIso, tz = 'Asia/Kuching') { this.db = db; this.clock = clock; this.tz = tz; }

  private async emit(tx: ZonedTx, entity: string, store: 'plans' | 'workBlocks', rec: { id: string; [k: string]: unknown } | Plan | WorkBlock, op: 'create' | 'update', base = 0) {
    await tx.put(store, rec as unknown as DbRec); await tx.enqueue({ entityType: entity, entityId: rec.id, operation: op, payload: rec, baseVersion: base });
  }
  private async state(tx: ZonedTx) {
    return { events: await tx.list<CalEvent>('events'), blocks: await tx.list<WorkBlock>('workBlocks'), commitments: await tx.list<Commitment>('commitments'), steps: await tx.list<Step>('steps') };
  }
  /** Read-only until saved as a proposal. Saving a proposal changes no calendar item. */
  propose(i: ProposeInput): Promise<Result<Plan>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const s = await this.state(tx);
      const r = compilePlan({ now: i.ctx.now, tz: this.tz, rules: i.rules, commitments: s.commitments, steps: s.steps, events: s.events, blocks: s.blocks, ctx: i.ctx, profile: i.profile,
        horizonDays: i.horizonDays, ownerId: i.ownerId, autonomy: i.autonomy ?? 1, clock: this.clock });
      if (!r.ok) throw new AppFail(r.error.code, r.error.message, r.error.details);
      await this.emit(tx, 'plan', 'plans', r.value, 'create'); return r.value;
    });
  }
  approve(planId: string, version: number): Promise<Result<Plan>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const p = await tx.get<Plan>('plans', planId); if (!p) throw new AppFail('not_found', 'That plan was not found.');
      if (p.status !== 'proposed') throw new AppFail('not_proposed', `A ${p.status} plan cannot be approved.`);
      if (p.version !== version) throw new AppFail('stale_version', 'The plan changed after you looked at it. Review the new version.');
      const next: Plan = { ...p, status: 'approved', approvedAt: this.clock(), approvedVersion: p.version, updatedAt: this.clock() };
      await this.emit(tx, 'plan', 'plans', next, 'update', p.version); return next;
    });
  }
  /** Any content change bumps the version and drops the old approval. */
  edit(planId: string, patch: { actions?: PlanAction[]; goal?: string }): Promise<Result<Plan>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const p = await tx.get<Plan>('plans', planId); if (!p) throw new AppFail('not_found', 'That plan was not found.');
      if (!['proposed', 'approved'].includes(p.status)) throw new AppFail('not_editable', `A ${p.status} plan cannot be edited.`);
      const next: Plan = { ...p, ...patch, version: p.version + 1, status: 'proposed', approvedAt: null, approvedVersion: null, updatedAt: this.clock() };
      const v = planSchema.parse(next); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
      await this.emit(tx, 'plan', 'plans', next, 'update', p.version); return next;
    });
  }
  /** Returns violations (and a needs_attention plan) instead of changing anything when the calendar has moved on. */
  execute(planId: string, rules: PlanningRules = DEFAULT_RULES): Promise<Result<{ plan: Plan; violations: Violation[] }>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const p = await tx.get<Plan>('plans', planId); if (!p) throw new AppFail('not_found', 'That plan was not found.');
      const auth = canExecute(p); if (!auth.ok) throw new AppFail(auth.code, auth.message);
      const s = await this.state(tx), violations = validatePlan(p, { ...s, rules, now: new Date(this.clock()) });
      if (violations.length) {
        const next: Plan = { ...p, status: 'needs_attention', risks: [...p.risks, 'The calendar changed. Your Nemu plan is safe and nothing was changed.'], updatedAt: this.clock() };
        await this.emit(tx, 'plan', 'plans', next, 'update', p.version); return { plan: next, violations };
      }
      const byId = new Map(s.blocks.map((b) => [b.id, b])), at = this.clock(), created: WorkBlock[] = [], cancelled: { id: string; previousStatus: string }[] = [];
      const userApproved = p.status === 'approved', blockStatus = !userApproved && p.autonomy >= 2 ? 'tentative' : 'approved';
      const results = [];
      for (const [index, a] of p.actions.entries()) {
        if (a.type === 'create_work_block') {
          const b: WorkBlock = { id: newId(), ownerId: p.ownerId, commitmentId: a.commitmentId!, planId: p.id, startsAt: a.startsAt!, endsAt: a.endsAt!, timezone: a.timezone!, mobility: 'flexible',
            privacyScope: 'private', status: blockStatus, externalProvider: null, externalId: null, createdAt: at, updatedAt: at };
          const v = workBlockSchema.parse(b); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
          await this.emit(tx, 'workBlock', 'workBlocks', b, 'create'); created.push(b); results.push({ index, status: 'verified' as const, blockId: b.id });
        } else {
          const b = byId.get(a.blockId!)!; cancelled.push({ id: b.id, previousStatus: b.status });
          await this.emit(tx, 'workBlock', 'workBlocks', { ...b, status: 'cancelled', updatedAt: at }, 'update'); results.push({ index, status: 'verified' as const, blockId: b.id });
        }
      }
      for (const b of created) { const back = await tx.get<WorkBlock>('workBlocks', b.id); if (!back || !same(back.startsAt, b.startsAt) || !same(back.endsAt, b.endsAt) || back.status !== blockStatus) throw new AppFail('verification_failed', 'Your Nemu plan is safe. Nothing was changed.'); }
      for (const c of cancelled) if ((await tx.get<WorkBlock>('workBlocks', c.id))?.status !== 'cancelled') throw new AppFail('verification_failed', 'Your Nemu plan is safe. Nothing was changed.');
      const next: Plan = { ...p, status: 'active', executionResults: results, undoData: { createdBlockIds: created.map((b) => b.id), cancelled, undone: false }, updatedAt: at };
      await this.emit(tx, 'plan', 'plans', next, 'update', p.version); return { plan: next, violations: [] };
    });
  }
  /** Full-plan Undo: removes what the plan created and restores what it replaced. */
  undo(planId: string): Promise<Result<Plan>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const p = await tx.get<Plan>('plans', planId); if (!p) throw new AppFail('not_found', 'That plan was not found.');
      if (p.undoData?.undone) throw new AppFail('already_undone', 'This plan was already undone.');
      if (p.status !== 'active' || !p.undoData) throw new AppFail('not_undoable', 'Only an applied plan can be undone.');
      const at = this.clock(), blocks = new Map((await tx.list<WorkBlock>('workBlocks')).map((b) => [b.id, b]));
      if (p.undoData.createdBlockIds.some((id) => ['active', 'completed'].includes(blocks.get(id)?.status ?? ''))) throw new AppFail('undo_blocked', 'Some of these blocks have already been worked on, so the plan cannot be undone as a whole.');
      for (const id of p.undoData.createdBlockIds) { const b = blocks.get(id); if (b) await this.emit(tx, 'workBlock', 'workBlocks', { ...b, status: 'cancelled', updatedAt: at }, 'update'); }
      for (const c of p.undoData.cancelled) { const b = blocks.get(c.id); if (b) await this.emit(tx, 'workBlock', 'workBlocks', { ...b, status: c.previousStatus as WorkBlock['status'], updatedAt: at }, 'update'); }
      const next: Plan = { ...p, status: 'cancelled', undoData: { ...p.undoData, undone: true }, updatedAt: at };
      await this.emit(tx, 'plan', 'plans', next, 'update', p.version); return next;
    });
  }
}
export { err, ok };
