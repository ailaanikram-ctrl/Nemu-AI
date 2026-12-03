import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import type { Result } from '../utils/results.ts';
import { workBlockSchema, planSchema, postponementSchema } from '../domain/schemas.ts';
import type { Plan, PostponementRec, WorkBlock } from '../domain/schemas.ts';
import type { Database } from '../storage/database.ts';
import { Repository } from './repository.ts';

export const LIVE_BLOCK = ['tentative', 'approved', 'active'];
export class WorkBlockRepository extends Repository<WorkBlock> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'workBlocks', entity: 'workBlock', schema: workBlockSchema, versioned: false }, clock); }
  createBlock(i: Pick<WorkBlock, 'ownerId' | 'commitmentId' | 'startsAt' | 'endsAt'> & Partial<WorkBlock>): Promise<Result<WorkBlock>> {
    const at = this.clock();
    return this.create({ id: newId(), planId: null, timezone: 'Asia/Kuching', mobility: 'flexible', privacyScope: 'private', status: 'approved', externalProvider: null, externalId: null, createdAt: at, updatedAt: at, ...i });
  }
  async forCommitment(id: string): Promise<Result<WorkBlock[]>> { const r = await this.list(); return r.ok ? { ok: true, value: r.value.filter((b) => b.commitmentId === id) } : r; }
}
export class PlanRepository extends Repository<Plan> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'plans', entity: 'plan', schema: planSchema, versioned: true }, clock); }
}
export class PostponementRepository extends Repository<PostponementRec> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'postponements', entity: 'postponement', schema: postponementSchema, versioned: false }, clock); }
  async forTask(taskId: string): Promise<Result<PostponementRec[]>> { const r = await this.list(); return r.ok ? { ok: true, value: r.value.filter((p) => p.taskId === taskId) } : r; }
  record(taskId: string, reason: PostponementRec['reason'], fromDate: string | null, toDate: string | null) { return this.create({ id: newId(), taskId, at: this.clock(), fromDate, toDate, reason }); }
}
