// Private insights (blueprint 12.6): date range, entry count, neutral wording, "association is not causation",
// and the user can Hide, Stop using a field, or Delete related data.
import { err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { DEFAULT_TZ, dateInZone } from '../utils/dates.ts';
import type { WellbeingEntry, WorkBlock } from '../domain/schemas.ts';
import type { Database } from '../storage/database.ts';
import { INSIGHT_DISCLAIMER, isCalm } from './language-guard.ts';
import type { SafetyService } from './safety-routing.ts';
import type { WellbeingPrivacy } from './wellbeing-privacy.ts';

export interface Insight { id: string; field: 'mental_load' | 'energy'; dateRange: { from: string; to: string }; entryCount: number; text: string; disclaimer: string }
const DAY = (e: WellbeingEntry, tz: string) => dateInZone(new Date(e.recordedAt), tz);

export function buildInsights(entries: WellbeingEntry[], blocks: WorkBlock[], o: { from: string; to: string; tz?: string; minDays?: number; stopped?: string[]; hidden?: string[] }): Insight[] {
  const tz = o.tz ?? DEFAULT_TZ, min = o.minDays ?? 5, out: Insight[] = [], range = { from: o.from, to: o.to };
  const inRange = entries.filter((e) => !e.deletedAt && DAY(e, tz) >= o.from && DAY(e, tz) <= o.to && !o.stopped?.includes(e.category));
  const perDay = (cat: string) => { const m = new Map<string, WellbeingEntry>(); for (const e of inRange.filter((x) => x.category === cat).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))) m.set(DAY(e, tz), e); return m; };
  const load = perDay('mental_load');
  if (load.size >= min) {
    const heavy = [...load].filter(([, e]) => ['heavy', 'overloaded'].includes(e.value as string)).map(([d]) => d);
    const busy = heavy.filter((d) => blocks.filter((b) => ['tentative', 'approved', 'active', 'completed'].includes(b.status) && dateInZone(new Date(b.startsAt), tz) === d).length > 4);
    if (heavy.length) out.push({ id: `mental_load_vs_blocks:${o.from}:${o.to}`, field: 'mental_load', dateRange: range, entryCount: load.size, disclaimer: INSIGHT_DISCLAIMER,
      text: `From ${load.size} entries between ${o.from} and ${o.to}: heavy or overloaded mental load appeared on ${heavy.length} of ${load.size} recorded days, and ${busy.length} of those days had more than four planned blocks.` });
  }
  const energy = perDay('energy'), sleep = perDay('sleep_period');
  if (energy.size >= min) {
    const low = [...energy].filter(([, e]) => e.value === 'low').map(([d]) => d), short = low.filter((d) => typeof sleep.get(d)?.value === 'number' && (sleep.get(d)!.value as number) < 360);
    if (low.length) out.push({ id: `energy_vs_sleep:${o.from}:${o.to}`, field: 'energy', dateRange: range, entryCount: energy.size + sleep.size, disclaimer: INSIGHT_DISCLAIMER,
      text: `From ${energy.size + sleep.size} entries between ${o.from} and ${o.to}: low energy was recorded on ${low.length} of ${energy.size} days. On ${short.length} of those days, sleep was recorded as under 6 hours.` });
  }
  return out.filter((i) => !o.hidden?.includes(i.id) && isCalm(i.text));
}
export class InsightService {
  db: Database; privacy: WellbeingPrivacy; safety: SafetyService; clock: () => string; tz: string;
  constructor(db: Database, privacy: WellbeingPrivacy, safety: SafetyService, clock: () => string, tz = DEFAULT_TZ) { this.db = db; this.privacy = privacy; this.safety = safety; this.clock = clock; this.tz = tz; }
  async generate(range: { from: string; to: string }): Promise<Result<Insight[]>> {
    const c = await this.privacy.require('usePrivateInsights'); if (!c.ok) return c;
    const s = await this.safety.isSuspended(); if (!s.ok) return s; if (s.value) return err('coaching_suspended', 'Insights are paused. You can resume them any time.');
    const [stopped, hidden] = await Promise.all([this.privacy.stoppedFields(), this.privacy.hiddenInsights()]); if (!stopped.ok) return stopped; if (!hidden.ok) return hidden;
    const e = await this.db.transact('WELLBEING_VAULT', (tx) => tx.list<WellbeingEntry>('wellbeingEntries')); if (!e.ok) return e;
    const b = await this.db.transact('PERSONAL_CORE', (tx) => tx.list<WorkBlock>('workBlocks')); if (!b.ok) return b;
    return ok(buildInsights(e.value, b.value, { ...range, tz: this.tz, stopped: stopped.value, hidden: hidden.value }));
  }
}
