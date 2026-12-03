// Turns confirmed candidates into saved objects in ONE transaction: all saved, or nothing (blueprint 7, step 9).
import { AppFail } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { commitmentSchema, eventSchema, captureSchema } from '../domain/schemas.ts';
import type { Capture, Commitment, FieldOrigin, Rec } from '../domain/schemas.ts';
import type { Database, Rec as DbRec } from '../storage/database.ts';
import { buildCommitment } from '../repositories/commitment-repository.ts';
import { findDuplicates, isBlockingDuplicate } from './duplicate-detector.ts';
import type { Candidate } from './types.ts';

export interface Selection { index: number; title?: string; deadlineDate?: string | null; deadlineAt?: string | null; endsAt?: string;
  confirmInferred?: boolean; allowDuplicate?: boolean }
export interface ConfirmResult { commitmentIds: string[]; eventIds: string[]; notices: string[]; state: Capture['processingState'] }

export async function confirmCapture(d: { db: Database; clock: () => string }, captureId: string, selections: Selection[]) {
  const at = d.clock();
  return d.db.transact('PERSONAL_CORE', async (tx): Promise<ConfirmResult> => {
    const cap = await tx.get<Capture>('captures', captureId);
    if (!cap) throw new AppFail('not_found', `capture ${captureId} was not found`);
    if (['accepted', 'saved_as_reference', 'discarded'].includes(cap.processingState)) throw new AppFail('already_processed', 'This capture has already been handled.');
    if (cap.processingState !== 'ready_to_confirm') throw new AppFail('clarification_needed', 'Answer the open question before saving.');
    const interp = await tx.get<DbRec>('interpretations', captureId);
    if (!interp) throw new AppFail('not_interpreted', 'This capture has not been interpreted yet.');
    const cands = interp.candidates as Candidate[], existing = await tx.list<Commitment>('commitments');
    const seen = new Set<number>(), res: ConfirmResult = { commitmentIds: [], eventIds: [], notices: [], state: 'saved_as_reference' };
    const emit = async (store: 'commitments' | 'events', entity: string, rec: { id: string }) => {
      await tx.put(store, rec as unknown as DbRec); await tx.enqueue({ entityType: entity, entityId: rec.id, operation: 'create', payload: rec, baseVersion: 0 });
    };
    for (const sel of selections) {
      const c = cands[sel.index];
      if (!c || seen.has(sel.index)) throw new AppFail('bad_selection', `Selection ${sel.index} is not a valid, unique candidate.`);
      seen.add(sel.index);
      if (!['commitment', 'waiting_item', 'event'].includes(c.type)) continue; // TODO(Phase 5/8): route reflections, wellbeing and team updates to their own zones. Until then the raw capture is kept as a reference.
      const title = (sel.title ?? c.title.value).trim();
      const userDate = sel.deadlineDate !== undefined;
      const date = userDate ? sel.deadlineDate : c.deadlineDate.value;
      const dateAt = userDate ? sel.deadlineAt ?? null : c.deadlineAt.value;
      // Only the user's own facts or clearly extracted ones may be saved. Inferred/suggested values need an explicit yes.
      const unconfirmed = (c.deadlineDate.origin !== 'extracted' && c.deadlineDate.value !== null) || c.title.origin !== 'extracted';
      if (!userDate && unconfirmed && !sel.confirmInferred) throw new AppFail('confirmation_required', `Confirm "${title}" (suggested or assumed details) before saving.`, { index: sel.index });
      const dups = findDuplicates(title, existing).filter(isBlockingDuplicate);
      if (c.type !== 'event' && dups.length && !sel.allowDuplicate) throw new AppFail('possible_duplicate', `"${title}" looks like a task you already have.`, dups);
      const o = (f: { sourceText: string | null }): FieldOrigin => ({ origin: 'confirmed', sourceText: f.sourceText, confirmedAt: at });
      if (c.type === 'event') {
        if (!dateAt) throw new AppFail('event_needs_time', `"${title}" needs a start time before it can go on the calendar.`);
        const endsAt = sel.endsAt ?? new Date(Date.parse(dateAt) + 3600000).toISOString();
        if (!sel.endsAt) res.notices.push(`"${title}": no end time given, so it is shown as 1 hour.`);
        const ev: Rec = { id: newId(), ownerId: cap.ownerId, scope: 'personal', title, startsAt: dateAt, endsAt, timezone: 'Asia/Kuching', mobility: 'fixed', source: 'capture', externalProvider: null, externalId: null, createdAt: at, updatedAt: at };
        const v = eventSchema.parse(ev); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
        await emit('events', 'event', ev); res.eventIds.push(ev.id);
        continue;
      }
      const com = buildCommitment({ ownerId: cap.ownerId, title, brief: c.brief.value, link: c.link.value, sourceCaptureId: cap.id,
        status: c.type === 'waiting_item' ? 'waiting' : 'ready', waitingFor: c.waitingFor.value, deadlineDate: date ?? null, deadlineAt: dateAt, deadlineHasExplicitTime: dateAt !== null,
        fieldOrigins: { title: o(c.title), ...(date ? { deadlineDate: o(c.deadlineDate) } : {}), ...(c.link.value ? { link: o(c.link) } : {}) } }, at);
      const v = commitmentSchema.parse(com); if (!v.ok) throw new AppFail(v.error.code, v.error.message, v.error.details);
      await emit('commitments', 'commitment', com); res.commitmentIds.push(com.id);
    }
    res.state = res.commitmentIds.length + res.eventIds.length > 0 ? 'accepted' : 'saved_as_reference';
    const next = { ...cap, processingState: res.state, updatedAt: at };
    const cv = captureSchema.parse(next); if (!cv.ok) throw new AppFail(cv.error.code, cv.error.message, cv.error.details);
    await tx.put('captures', next as unknown as DbRec);
    await tx.enqueue({ entityType: 'capture', entityId: cap.id, operation: 'update', payload: next, baseVersion: 0 });
    return res;
  });
}
