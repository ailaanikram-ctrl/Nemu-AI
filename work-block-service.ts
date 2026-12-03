// Moving, missing and finishing blocks. Misses and moves feed the postponement diagnostic (blueprint 19).
import { AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { dateInZone, nowIso } from '../utils/dates.ts';
import { workBlockSchema } from '../domain/schemas.ts';
import type { CalEvent, Commitment, WorkBlock } from '../domain/schemas.ts';
import type { Database, Rec as DbRec, ZonedTx } from '../storage/database.ts';
import { DEFAULT_RULES } from '../deadlines/schedulable-capacity.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import { canMoveAutomatically } from './stability-cost.ts';
import { validateBlocks } from './constraint-validator.ts';
import type { Violation } from './constraint-validator.ts';

export class WorkBlockService {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string = nowIso) { this.db = db; this.clock = clock; }
  private async save(tx: ZonedTx, b: WorkBlock) {
    const v = workBlockSchema.parse(b); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
    await tx.put('workBlocks', b as unknown as DbRec); await tx.enqueue({ entityType: 'workBlock', entityId: b.id, operation: 'update', payload: b, baseVersion: 0 });
  }
  private async note(tx: ZonedTx, taskId: string, reason: 'rescheduled' | 'missed', from: string | null, to: string | null) {
    const rec = { id: newId(), taskId, at: this.clock(), fromDate: from, toDate: to, reason };
    await tx.put('postponements', rec); await tx.enqueue({ entityType: 'postponement', entityId: rec.id, operation: 'create', payload: rec, baseVersion: 0 });
  }
  private async block(tx: ZonedTx, id: string) { const b = await tx.get<WorkBlock>('workBlocks', id); if (!b) throw new AppFail('not_found', 'That work block was not found.'); return b; }

  /** actor "auto" may only move flexible/tentative blocks (preferred only if required). The user may always move their own blocks. */
  reschedule(id: string, to: { startsAt: string; endsAt: string }, o: { actor: 'user' | 'auto'; required?: boolean; rules?: PlanningRules; now?: Date } = { actor: 'user' }): Promise<Result<WorkBlock>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const b = await this.block(tx, id);
      if (!['tentative', 'approved'].includes(b.status)) throw new AppFail('invalid_state', `A ${b.status} block cannot be moved.`);
      if (o.actor === 'auto' && !canMoveAutomatically(b.mobility, o.required)) throw new AppFail('fixed_block', 'This block is never moved automatically.');
      const events = await tx.list<CalEvent>('events'), blocks = await tx.list<WorkBlock>('workBlocks'), cs = await tx.list<Commitment>('commitments');
      const v: Violation[] = validateBlocks({ proposed: [{ commitmentId: b.commitmentId, startMs: Date.parse(to.startsAt), endMs: Date.parse(to.endsAt), tz: b.timezone }], events, blocks, commitments: new Map(cs.map((c) => [c.id, c])),
        rules: o.rules ?? DEFAULT_RULES, now: o.now ?? new Date(this.clock()), ignoreBlockIds: new Set([id]) });
      if (v.length) throw new AppFail('conflict', v[0].message, v);
      const next = { ...b, ...to, updatedAt: this.clock() }; await this.save(tx, next);
      await this.note(tx, b.commitmentId, 'rescheduled', dateInZone(new Date(b.startsAt), b.timezone), dateInZone(new Date(to.startsAt), b.timezone)); return next;
    });
  }
  miss(id: string): Promise<Result<WorkBlock>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const b = await this.block(tx, id); if (!['tentative', 'approved', 'active'].includes(b.status)) throw new AppFail('invalid_state', `A ${b.status} block cannot be marked missed.`);
      const next = { ...b, status: 'missed' as const, updatedAt: this.clock() }; await this.save(tx, next);
      await this.note(tx, b.commitmentId, 'missed', dateInZone(new Date(b.startsAt), b.timezone), null); return next;
    });
  }
  /** Finishing a block adds its minutes to the commitment's actual time, so the deadline engine sees real progress. */
  complete(id: string): Promise<Result<{ block: WorkBlock; actualMinutes: number }>> {
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      const b = await this.block(tx, id); if (!['approved', 'active', 'tentative'].includes(b.status)) throw new AppFail('invalid_state', `A ${b.status} block cannot be completed.`);
      const c = await tx.get<Commitment>('commitments', b.commitmentId), at = this.clock(), minutes = Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 6e4);
      const next = { ...b, status: 'completed' as const, updatedAt: at }; await this.save(tx, next);
      let actual = 0;
      if (c) { const nc = { ...c, actualMinutes: c.actualMinutes + minutes, version: c.version + 1, updatedAt: at }; actual = nc.actualMinutes;
        await tx.put('commitments', nc as unknown as DbRec); await tx.enqueue({ entityType: 'commitment', entityId: c.id, operation: 'update', payload: nc, baseVersion: c.version }); }
      return { block: next, actualMinutes: actual };
    });
  }
}
