// Mind check-in and Health basics. Every field is optional. No streaks, no scores (blueprint 6.5, 12).
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { nowIso } from '../utils/dates.ts';
import { wellbeingEntrySchema } from '../domain/schemas.ts';
import type { WellbeingCategory, WellbeingEntry } from '../domain/schemas.ts';
import type { Database, Rec } from '../storage/database.ts';
import { assessSafety } from './safety-routing.ts';
import type { ResourceDirectory, SafetyRoute } from './safety-routing.ts';
import type { SafetyService } from './safety-routing.ts';
import { scopesFrom } from './wellbeing-privacy.ts';
import type { WellbeingPrivacy } from './wellbeing-privacy.ts';

export interface MindInput { mood?: string; mentalLoad?: string; stress?: string; focus?: string; tags?: string[]; reflection?: string }
export interface HealthInput { sleepMinutes?: number; sleepQuality?: string; energy?: string; movementMinutes?: number; meals?: string; waterGlasses?: number; caffeine?: string; physicalNote?: string }
export interface CheckinResult { saved: boolean; entries: WellbeingEntry[]; safety: SafetyRoute | null; message: string }
type Row = { category: WellbeingCategory; value: string | number; unit?: string; note?: string; tags?: string[] };

export class CheckinService {
  db: Database; privacy: WellbeingPrivacy; safety: SafetyService; clock: () => string; region?: string; directory?: ResourceDirectory;
  constructor(db: Database, privacy: WellbeingPrivacy, safety: SafetyService, clock: () => string = nowIso, o: { region?: string; directory?: ResourceDirectory } = {}) {
    this.db = db; this.privacy = privacy; this.safety = safety; this.clock = clock; this.region = o.region; this.directory = o.directory;
  }
  recordMind(ownerId: string, i: MindInput): Promise<Result<CheckinResult>> {
    const rows: Row[] = [];
    if (i.mood) rows.push({ category: 'mood', value: i.mood, tags: i.tags }); if (i.mentalLoad) rows.push({ category: 'mental_load', value: i.mentalLoad });
    if (i.stress) rows.push({ category: 'stress', value: i.stress }); if (i.focus) rows.push({ category: 'focus', value: i.focus });
    if (i.reflection?.trim()) rows.push({ category: 'private_note', value: i.reflection.trim() });
    return this.save(ownerId, rows, i.reflection ?? '');
  }
  recordHealth(ownerId: string, i: HealthInput): Promise<Result<CheckinResult>> {
    const rows: Row[] = [];
    if (i.sleepMinutes !== undefined) rows.push({ category: 'sleep_period', value: i.sleepMinutes, unit: 'minutes' }); if (i.sleepQuality) rows.push({ category: 'sleep_quality', value: i.sleepQuality });
    if (i.energy) rows.push({ category: 'energy', value: i.energy }); if (i.movementMinutes !== undefined) rows.push({ category: 'movement', value: i.movementMinutes, unit: 'minutes' });
    if (i.meals?.trim()) rows.push({ category: 'meal', value: i.meals.trim() }); if (i.waterGlasses !== undefined) rows.push({ category: 'water', value: i.waterGlasses, unit: 'glasses' });
    if (i.caffeine?.trim()) rows.push({ category: 'caffeine', value: i.caffeine.trim() }); if (i.physicalNote?.trim()) rows.push({ category: 'physical_state', value: i.physicalNote.trim() });
    return this.save(ownerId, rows, i.physicalNote ?? '');
  }
  /** Reminders are written by the user. Nemu never writes, suggests or changes medication or treatment. */
  addReminder(ownerId: string, kind: 'medication_reminder' | 'appointment_reminder', text: string): Promise<Result<CheckinResult>> { return this.save(ownerId, [{ category: kind, value: text.trim() }], ''); }

  private async save(ownerId: string, rows: Row[], freeText: string): Promise<Result<CheckinResult>> {
    if (!rows.length) return err('empty_checkin', 'Add at least one thing to save. Every field is optional.');
    // The safety route is checked first and does not depend on consent or storage.
    const safety = assessSafety(freeText, { region: this.region, directory: this.directory, now: new Date(this.clock()) });
    if (safety.urgent) { const a = await this.safety.activate(); if (!a.ok) return a; }
    const c = await this.privacy.consent(); if (!c.ok) return c;
    if (!c.value.storeLocally) return ok({ saved: false, entries: [], safety: safety.urgent ? safety : null, message: 'Nothing was saved. Turn on saving wellbeing notes on this device if you want to keep this.' });
    const stopped = await this.privacy.stoppedFields(); if (!stopped.ok) return stopped;
    const kept = rows.filter((r) => !stopped.value.includes(r.category)), skipped = rows.length - kept.length;
    if (!kept.length) return ok({ saved: false, entries: [], safety: safety.urgent ? safety : null, message: 'Those fields are switched off, so nothing was saved.' });
    const at = this.clock(), scopes = scopesFrom(c.value);
    const entries: WellbeingEntry[] = kept.map((r) => ({ id: newId(), ownerId, recordedAt: at, category: r.category, value: r.value, unit: r.unit ?? null, note: r.note ?? null, ...(r.tags?.length ? { tags: r.tags } : {}),
      source: 'manual', consentScope: scopes, retentionClass: 'standard', createdAt: at, updatedAt: at, deletedAt: null }));
    for (const e of entries) { const v = wellbeingEntrySchema.parse(e); if (!v.ok) return err(v.error.code, v.error.message, v.error.details); }
    const w = await this.db.transact('WELLBEING_VAULT', async (tx) => {
      for (const e of entries) { await tx.put('wellbeingEntries', e as unknown as Rec); if (c.value.syncPrivately) await tx.enqueue({ entityType: 'wellbeingEntry', entityId: e.id, operation: 'create', payload: e, baseVersion: 0 }); } // not synced unless the user allowed private sync
    });
    if (!w.ok) return w;
    return ok({ saved: true, entries, safety: safety.urgent ? safety : null, message: skipped ? 'Saved on this device. Some fields are switched off and were left out.' : 'Saved on this device.' });
  }
}
