// Free working minutes before a deadline, after removing busy time, protected time and a contingency buffer.
import { addDays, dateInZone, zonedIso } from '../utils/dates.ts';

export interface Interval { startMs: number; endMs: number }
export interface PlanningRules { dayStart: string; dayEnd: string; protectedDaily: { start: string; end: string }[]; contingencyPercent: number; minBlockMinutes: number }
/** Hours outside dayStart..dayEnd are treated as protected sleep. These defaults are product settings, not facts. */
export const DEFAULT_RULES: PlanningRules = { dayStart: '08:00', dayEnd: '21:00', protectedDaily: [{ start: '12:30', end: '13:30' }], contingencyPercent: 15, minBlockMinutes: 15 };
export const at = (date: string, hm: string, tz: string) => Date.parse(zonedIso(date, +hm.slice(0, 2), +hm.slice(3, 5), tz));

/** Fixed events, existing work blocks and travel buffers are passed in as `busy` intervals. */
export function freeIntervals(from: number, to: number, tz: string, rules: PlanningRules, busy: Interval[]): Interval[] {
  const out: Interval[] = [], last = dateInZone(new Date(to), tz); let day = dateInZone(new Date(from), tz);
  for (let i = 0; i < 120 && day <= last; i++, day = addDays(day, 1)) {
    const s = Math.max(from, at(day, rules.dayStart, tz)), e = Math.min(to, at(day, rules.dayEnd, tz)); if (e <= s) continue;
    const blocks = [...busy, ...rules.protectedDaily.map((p) => ({ startMs: at(day, p.start, tz), endMs: at(day, p.end, tz) }))]
      .filter((b) => b.endMs > s && b.startMs < e).sort((a, b) => a.startMs - b.startMs);
    let cur = s; for (const b of blocks) { if (b.startMs > cur) out.push({ startMs: cur, endMs: b.startMs }); cur = Math.max(cur, b.endMs); }
    if (cur < e) out.push({ startMs: cur, endMs: e });
  }
  return out.filter((x) => (x.endMs - x.startMs) / 6e4 >= rules.minBlockMinutes);
}
export function schedulableCapacityMinutes(o: { now: Date; deadlineMs: number; tz: string; rules?: PlanningRules; busy?: Interval[] }): number {
  const r = o.rules ?? DEFAULT_RULES, total = freeIntervals(o.now.getTime(), o.deadlineMs, o.tz, r, o.busy ?? []).reduce((s, x) => s + (x.endMs - x.startMs) / 6e4, 0);
  return Math.floor(total * (1 - r.contingencyPercent / 100));
}
