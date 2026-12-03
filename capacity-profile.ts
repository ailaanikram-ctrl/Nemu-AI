// Wellbeing -> a private, suggested CapacityProfile (blueprint 12.4). Never a diagnosis; applied only after the user accepts.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { DEFAULT_TZ, addDays, dateInZone, nowIso } from '../utils/dates.ts';
import type { Rec, WellbeingEntry } from '../domain/schemas.ts';
import { capacityProfileSchema } from '../domain/schemas.ts';
import type { Database, Rec as DbRec } from '../storage/database.ts';
import type { CapacityLevel } from '../priority/types.ts';
import { DEFAULT_LIMITS } from '../scheduling/capacity-engine.ts';
import type { SafetyService } from './safety-routing.ts';
import type { WellbeingPrivacy } from './wellbeing-privacy.ts';

export interface CapacityProposal { suggestedLevel: CapacityLevel; effect: string[]; basis: { from: string; to: string; entryCount: number; signals: string[] }; note: string }
export const EFFECT: Record<CapacityLevel, string[]> = {
  strong: ['Longer work blocks are allowed.', 'Normal recovery time between blocks.'], normal: ['Standard planning settings.'],
  limited: ['Shorter work blocks.', 'More recovery time between blocks.', 'Fewer demanding blocks each day.', 'Nemu prefers minimum useful progress.'],
  recovery: ['Only hard commitments are planned.', 'Rest is protected.', 'Notifications are quiet.', 'Only the minimum necessary progress is planned.'] };
const NOTE = 'This is a planning suggestion based on what you entered. It is not a health assessment.';

/** Deterministic, from the user's own recent entries. Returns null when there is too little to go on. */
export function suggestCapacity(entries: WellbeingEntry[], o: { today: string; days?: number; tz?: string }): CapacityProposal | null {
  const tz = o.tz ?? DEFAULT_TZ, from = addDays(o.today, -((o.days ?? 3) - 1)), latest = new Map<string, WellbeingEntry>();
  for (const e of [...entries].filter((x) => !x.deletedAt).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))) { const d = dateInZone(new Date(e.recordedAt), tz); if (d >= from && d <= o.today) latest.set(e.category, e); }
  if (latest.size < 2) return null;
  const v = (c: string) => latest.get(c)?.value as string | undefined, signals: string[] = [];
  if (v('energy') === 'low') signals.push('low energy'); if (['heavy', 'overloaded'].includes(v('mental_load') ?? '')) signals.push('heavy mental load');
  if (['high', 'very_high'].includes(v('stress') ?? '')) signals.push('high stress'); if (['scattered', 'limited'].includes(v('focus') ?? '')) signals.push('limited focus');
  if (['low', 'very_low'].includes(v('mood') ?? '')) signals.push('low mood'); if (v('sleep_quality') === 'poor') signals.push('poor sleep');
  const positive = [v('energy') === 'high', v('focus') === 'strong', ['light', 'manageable'].includes(v('mental_load') ?? ''), v('stress') === 'low', ['good', 'very_good'].includes(v('mood') ?? '')].filter(Boolean).length;
  const level: CapacityLevel = signals.length >= 4 ? 'recovery' : signals.length >= 2 ? 'limited' : positive >= 3 && signals.length === 0 ? 'strong' : 'normal';
  return { suggestedLevel: level, effect: EFFECT[level], basis: { from, to: o.today, entryCount: latest.size, signals }, note: NOTE };
}
export class CapacityService {
  db: Database; privacy: WellbeingPrivacy; safety: SafetyService; clock: () => string; tz: string;
  constructor(db: Database, privacy: WellbeingPrivacy, safety: SafetyService, clock: () => string = nowIso, tz = DEFAULT_TZ) { this.db = db; this.privacy = privacy; this.safety = safety; this.clock = clock; this.tz = tz; }
  async suggest(): Promise<Result<CapacityProposal | null>> {
    const c = await this.privacy.require('usePersonalPlanning'); if (!c.ok) return c;
    const s = await this.safety.isSuspended(); if (!s.ok) return s; if (s.value) return err('coaching_suspended', 'Planning suggestions are paused. You can resume them any time.');
    const r = await this.db.transact('WELLBEING_VAULT', (tx) => tx.list<WellbeingEntry>('wellbeingEntries')); if (!r.ok) return r;
    return ok(suggestCapacity(r.value, { today: dateInZone(new Date(this.clock()), this.tz), tz: this.tz }));
  }
  /** The proposed effect is shown first; nothing is applied unless accepted is exactly true. */
  accept(ownerId: string, p: CapacityProposal, accepted: boolean): Promise<Result<Rec>> { return accepted === true ? this.write(ownerId, p.suggestedLevel, 'user_accepted_suggestion') : Promise.resolve(err('not_accepted', 'Nothing was changed.')); }
  setManual(ownerId: string, level: CapacityLevel): Promise<Result<Rec>> { return this.write(ownerId, level, 'user_selected'); }
  private async write(ownerId: string, level: CapacityLevel, origin: 'user_selected' | 'user_accepted_suggestion'): Promise<Result<Rec>> {
    const c = await this.privacy.require('usePersonalPlanning'); if (!c.ok) return c; const d = DEFAULT_LIMITS[level], at = this.clock();
    const rec = { id: newId(), ownerId, effectiveFrom: dateInZone(new Date(at), this.tz), effectiveUntil: null, level, focusCapacityMinutes: d.focusMinutes, preferredBlockMinutes: d.preferredBlockMinutes,
      maximumDemandingBlocks: d.maxDemandingBlocks, recoveryBufferMinutes: d.recoveryBufferMinutes, notificationTolerance: level === 'recovery' ? 'minimal' : level === 'limited' ? 'quiet' : 'normal', origin } as Rec;
    const v = capacityProfileSchema.parse(rec); if (!v.ok) return v;
    const w = await this.db.transact('WELLBEING_VAULT', async (tx) => { await tx.put('capacityProfiles', rec as unknown as DbRec); if (c.value.syncPrivately) await tx.enqueue({ entityType: 'capacityProfile', entityId: rec.id, operation: 'create', payload: rec, baseVersion: 0 }); });
    return w.ok ? ok(rec) : w;
  }
  /** The profile planning may use: null unless the user allows wellbeing to inform planning. */
  async current(): Promise<Result<Rec | null>> {
    const c = await this.privacy.consent(); if (!c.ok) return c; if (!c.value.usePersonalPlanning) return ok(null);
    const today = dateInZone(new Date(this.clock()), this.tz), r = await this.db.transact('WELLBEING_VAULT', (tx) => tx.list<Rec & { effectiveFrom: string; effectiveUntil: string | null; createdAt?: string }>('capacityProfiles')); if (!r.ok) return r;
    const live = r.value.filter((p) => p.effectiveFrom <= today && (!p.effectiveUntil || p.effectiveUntil >= today)).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    return ok(live.length ? live[live.length - 1] : null);
  }
}
