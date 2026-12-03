// Mind unload: a calm brain dump. Nothing becomes a task until the user picks it, and the raw words are only kept
// as a private note if the user chooses (and has allowed it).
import { err, ok, AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { DEFAULT_TZ } from '../utils/dates.ts';
import { commitmentSchema } from '../domain/schemas.ts';
import type { Commitment } from '../domain/schemas.ts';
import type { Database, Rec as DbRec } from '../storage/database.ts';
import { interpretOffline } from '../capture/offline-interpreter.ts';
import type { Candidate } from '../capture/types.ts';
import { buildCommitment } from '../repositories/commitment-repository.ts';
import { assessSafety } from './safety-routing.ts';
import type { ResourceDirectory, SafetyRoute, SafetyService } from './safety-routing.ts';
import type { CheckinResult, CheckinService } from './checkin-service.ts';

export interface UnloadResult { suggestions: Candidate[]; safety: SafetyRoute | null; paused: boolean }
export class MindUnloadService {
  db: Database; safety: SafetyService; checkin: CheckinService; clock: () => string; region?: string; directory?: ResourceDirectory; tz: string;
  constructor(db: Database, safety: SafetyService, checkin: CheckinService, clock: () => string, o: { region?: string; directory?: ResourceDirectory; tz?: string } = {}) {
    this.db = db; this.safety = safety; this.checkin = checkin; this.clock = clock; this.region = o.region; this.directory = o.directory; this.tz = o.tz ?? DEFAULT_TZ;
  }
  async unload(text: string, now?: Date): Promise<Result<UnloadResult>> {
    const s = assessSafety(text, { region: this.region, directory: this.directory, now: now ?? new Date(this.clock()) });
    if (s.urgent) { const a = await this.safety.activate(); if (!a.ok) return a; return ok({ suggestions: [], safety: s, paused: true }); } // support first, no coaching
    const sus = await this.safety.isSuspended(); if (!sus.ok) return sus; if (sus.value) return ok({ suggestions: [], safety: null, paused: true });
    const r = interpretOffline(text, { now: now ?? new Date(this.clock()), tz: this.tz });
    return ok({ suggestions: r.candidates.filter((c) => c.type === 'commitment' || c.type === 'waiting_item').map((c) => ({ ...c, title: { ...c.title, origin: 'suggested' as const } })), safety: null, paused: false });
  }
  keepNote(ownerId: string, text: string): Promise<Result<CheckinResult>> { return this.checkin.recordMind(ownerId, { reflection: text }); }
  /** Picking a suggestion is the confirmation. Dates the reader only assumed need an explicit confirmInferred. All-or-nothing. */
  async confirm(ownerId: string, suggestions: Candidate[], picks: { index: number; title?: string; confirmInferred?: boolean }[]): Promise<Result<Commitment[]>> {
    const at = this.clock(), made: Commitment[] = [];
    for (const p of picks) {
      const c = suggestions[p.index]; if (!c) return err('bad_selection', `Item ${p.index} does not exist.`);
      const date = c.deadlineDate.value, weak = c.deadlineDate.origin === 'inferred' || c.deadlineDate.origin === 'suggested';
      if (date && weak && !p.confirmInferred) return err('confirmation_required', 'Confirm the assumed date first.', { index: p.index });
      const keepDate = !!date && (!weak || !!p.confirmInferred), dateAt = keepDate ? c.deadlineAt.value : null, o = { origin: 'confirmed' as const, sourceText: c.title.sourceText, confirmedAt: at };
      const com = buildCommitment({ ownerId, title: (p.title ?? c.title.value).trim(), brief: c.brief.value, link: c.link.value, status: c.type === 'waiting_item' ? 'waiting' : 'ready', waitingFor: c.waitingFor.value,
        deadlineDate: keepDate ? date : null, deadlineAt: dateAt, deadlineHasExplicitTime: dateAt !== null, fieldOrigins: { title: o, ...(keepDate ? { deadlineDate: o } : {}) } }, at);
      const v = commitmentSchema.parse(com); if (!v.ok) return v; made.push(com);
    }
    return this.db.transact('PERSONAL_CORE', async (tx) => {
      for (const c of made) { await tx.put('commitments', c as unknown as DbRec); await tx.enqueue({ entityType: 'commitment', entityId: c.id, operation: 'create', payload: c, baseVersion: 0 }); }
      return made;
    });
  }
}
export { AppFail };
