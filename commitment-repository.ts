import { err } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import { commitmentSchema, stepSchema } from '../domain/schemas.ts';
import type { Commitment, Origin, Step } from '../domain/schemas.ts';
import type { Database } from '../storage/database.ts';
import { Repository } from './repository.ts';

export type NewCommitment = Partial<Commitment> & { ownerId: string; title: string };

/** Defaults keep unknown things unknown. Shared by createFromInput and the capture confirmation flow. */
export function buildCommitment(input: NewCommitment, at: string): Commitment {
  return { id: newId(), scope: 'personal', brief: null, link: null, status: 'ready', commitmentStrength: 'personal', importance: 'normal', consequence: 'unknown',
    energyRequired: 'unknown', estimatedMinutes: null, actualMinutes: 0, deadlineDate: null, deadlineAt: null, deadlineHasExplicitTime: false, plannedStart: null,
    plannedEnd: null, remindAt: null, waitingFor: null, blockedByIds: [], contextTags: [], sourceCaptureId: null, fieldOrigins: {}, createdAt: at, updatedAt: at,
    completedAt: null, releasedAt: null, deletedAt: null, version: 1, ...input };
}

export class CommitmentRepository extends Repository<Commitment> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'commitments', entity: 'commitment', schema: commitmentSchema, versioned: true }, clock); }

  /** Unknown values stay unknown (blueprint 14): nothing is invented. */
  createFromInput(input: NewCommitment): Promise<Result<Commitment>> { return this.create(buildCommitment(input, this.clock())); }
  complete(id: string, expectedVersion?: number) { return this.update(id, { status: 'completed', completedAt: this.clock() }, expectedVersion); }
  /** "Completed. Undo" (blueprint 19). */
  undoComplete(id: string) { return this.update(id, { status: 'ready', completedAt: null }); }
  release(id: string) { return this.update(id, { status: 'released', releasedAt: this.clock() }); }
  /** Deleted items stay recoverable (a tombstone for sync), never silently destroyed. */
  softDelete(id: string) { return this.update(id, { status: 'deleted', deletedAt: this.clock() }, undefined, 'delete'); }
  recover(id: string) { return this.update(id, { status: 'ready', deletedAt: null }); }
  async listDeleted(): Promise<Result<Commitment[]>> {
    const all = await this.list({ includeDeleted: true });
    return all.ok ? { ok: true, value: all.value.filter((c) => c.deletedAt) } : all;
  }
}

export class StepRepository extends Repository<Step> {
  constructor(db: Database, clock: () => string = nowIso) { super(db, { store: 'steps', entity: 'step', schema: stepSchema, versioned: false }, clock); }
  /** Suggested or inferred steps start un-accepted; only the user's own or accepted steps count (blueprint 5.4). */
  addStep(commitmentId: string, input: { title: string; estimatedMinutes?: number | null; requiredContext?: string[]; origin?: Origin }): Promise<Result<Step>> {
    const at = this.clock(), origin = input.origin ?? 'confirmed';
    return this.create({ id: newId(), commitmentId, title: input.title, estimatedMinutes: input.estimatedMinutes ?? null, requiredContext: input.requiredContext ?? [], origin,
      accepted: origin === 'confirmed' || origin === 'extracted', status: 'ready', dependsOnStepIds: [], completionEffect: null, createdAt: at, updatedAt: at });
  }
  acceptStep(id: string) { return this.update(id, { accepted: true, origin: 'confirmed' }); }
  async completeStep(id: string): Promise<Result<Step>> {
    const cur = await this.get(id); if (!cur.ok) return cur; if (!cur.value) return err('not_found', 'Step was not found');
    if (!cur.value.accepted) return err('step_not_accepted', 'Accept this suggested step before completing it.');
    return this.update(id, { status: 'completed' });
  }
  async forCommitment(commitmentId: string): Promise<Result<Step[]>> {
    const all = await this.list();
    return all.ok ? { ok: true, value: all.value.filter((s) => s.commitmentId === commitmentId) } : all;
  }
}
export const requireFound = <T>(r: Result<T | undefined>, what: string): Result<T> =>
  !r.ok ? r : r.value === undefined ? err('not_found', `${what} was not found`) : { ok: true, value: r.value };
