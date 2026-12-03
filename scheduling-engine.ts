// Deterministic scheduler (blueprint 11). Same inputs, same plan. Work that cannot fit is always reported, never hidden.
import { ceilMinutes, dateInZone } from '../utils/dates.ts';
import { DEFAULT_RULES } from '../deadlines/schedulable-capacity.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import { effectiveDeadline } from '../deadlines/time-remaining.ts';
import type { CalEvent, Commitment, Rec, Step, Unscheduled, WorkBlock } from '../domain/schemas.ts';
import { order, recommend } from '../priority/priority-engine.ts';
import type { Evaluation } from '../priority/priority-engine.ts';
import type { PriorityContext } from '../priority/types.ts';
import { limitsFor } from './capacity-engine.ts';
import { findFreeSlots } from './free-slot-finder.ts';
import { splitMinutes } from './task-splitter.ts';
import type { Proposed } from './constraint-validator.ts';

export interface ScheduleInput { now: Date; tz: string; rules?: PlanningRules; commitments: Commitment[]; steps: Step[]; events: CalEvent[]; blocks: WorkBlock[];
  ctx: PriorityContext; profile?: Rec | null; horizonDays?: number; replaceTentative?: boolean; leadMinutes?: number }
export interface ScheduleResult { proposed: Proposed[]; unscheduled: Unscheduled[]; cancelBlockIds: string[]; evidence: string[]; contingencyKeptMinutes: number }
const LIVE = ['tentative', 'approved', 'active'], FINISHED = ['completed', 'released', 'deleted'], mins = (a: number, b: number) => (b - a) / 6e4;

export function schedule(i: ScheduleInput): ScheduleResult {
  const rules = i.rules ?? DEFAULT_RULES, tz = i.tz, now = i.now.getTime(), limits = limitsFor(i.ctx.capacityLevel, i.profile);
  const cancelIds = (i.replaceTentative ?? true) ? i.blocks.filter((b) => b.status === 'tentative' && Date.parse(b.endsAt) > now).map((b) => b.id) : [];
  const kept = i.blocks.filter((b) => LIVE.includes(b.status) && !cancelIds.includes(b.id));
  const byId = new Map(i.commitments.map((c) => [c.id, c])), horizonEnd = now + (i.horizonDays ?? 7) * 864e5, start0 = ceilMinutes(now + (i.leadMinutes ?? 10) * 60000, 5); // leave a short lead so a plan is not stale the moment it is applied
  const rec = recommend(i.commitments, { ...i.ctx, now: i.now, tz, steps: i.steps, commitmentsById: byId });
  const wanted = (e: Evaluation) => ['act_now', 'plan_today', 'upcoming'].includes(e.snapshot.recommendation ?? '') || e.snapshot.excludedReason === 'blocked';
  const evs = rec.all.filter(wanted).sort(order), cand = new Map(evs.map((e) => [e.commitment.id, e]));
  let slots = findFreeSlots({ from: start0, to: horizonEnd, tz, rules, events: i.events, blocks: kept })
    .map((s) => ({ startMs: ceilMinutes(s.startMs, 5), endMs: s.endMs })).filter((s) => mins(s.startMs, s.endMs) >= rules.minBlockMinutes);
  const totalFree = slots.reduce((s, x) => s + mins(x.startMs, x.endMs), 0); let budget = Math.floor(totalFree * (1 - rules.contingencyPercent / 100)), used = 0;
  const dayMin = new Map<string, number>(), dayHigh = new Map<string, number>();
  for (const b of kept) { const d = dateInZone(new Date(b.startsAt), tz); dayMin.set(d, (dayMin.get(d) ?? 0) + mins(Date.parse(b.startsAt), Date.parse(b.endsAt))); if (byId.get(b.commitmentId)?.energyRequired === 'high') dayHigh.set(d, (dayHigh.get(d) ?? 0) + 1); }
  const placed = new Map<string, { endMs: number; complete: boolean }>(), proposed: Proposed[] = [], unscheduled: Unscheduled[] = [], evidence: string[] = [];

  const fail = (c: Commitment, reason: string, left: number | null, endMs = 0) => { placed.set(c.id, { endMs, complete: false }); unscheduled.push({ commitmentId: c.id, title: c.title, reason, minutesLeft: left }); };
  function place(e: Evaluation, visiting: Set<string>): void {
    const c = e.commitment; if (placed.has(c.id)) return;
    if (visiting.has(c.id)) return fail(c, 'blocked_by_other_work', null); // dependency cycle: shown, not scheduled
    visiting.add(c.id);
    let earliest = start0;
    for (const id of c.blockedByIds) {
      const b = byId.get(id); if (!b || b.deletedAt || FINISHED.includes(b.status)) continue;
      const be = cand.get(id); if (!be) return fail(c, 'blocked_by_other_work', null);
      place(be, visiting); const p = placed.get(id); if (!p || !p.complete) return fail(c, 'blocked_by_other_work', null);
      earliest = Math.max(earliest, p.endMs);
    }
    if (c.estimatedMinutes === null) return fail(c, 'needs_estimate', null); // never invent a size
    const have = kept.filter((b) => b.commitmentId === c.id), planned = have.reduce((s, b) => s + mins(Date.parse(b.startsAt), Date.parse(b.endsAt)), 0);
    const remaining = Math.max(0, c.estimatedMinutes - c.actualMinutes) - planned;
    if (remaining <= 0) { placed.set(c.id, { endMs: Math.max(0, ...have.map((b) => Date.parse(b.endsAt))), complete: true }); return; }
    const dl = effectiveDeadline(c, tz)?.ms ?? Infinity, chunks = splitMinutes(remaining, limits.preferredBlockMinutes, rules.minBlockMinutes);
    let lastEnd = earliest, capped = false, done = 0, placedMin = 0;
    for (const chunk of chunks) {
      let ok = false;
      for (let s = 0; s < slots.length && !ok; s++) {
        const slot = slots[s], start = ceilMinutes(Math.max(slot.startMs, lastEnd), 5), end = start + chunk * 60000;
        if (end > slot.endMs || end > dl || budget - used < chunk) continue;
        const day = dateInZone(new Date(start), tz), high = c.energyRequired === 'high';
        if ((dayMin.get(day) ?? 0) + chunk > limits.focusMinutes || (high && (dayHigh.get(day) ?? 0) >= limits.maxDemandingBlocks)) { capped = true; continue; }
        proposed.push({ commitmentId: c.id, startMs: start, endMs: end, tz }); used += chunk; placedMin += chunk; done++;
        dayMin.set(day, (dayMin.get(day) ?? 0) + chunk); if (high) dayHigh.set(day, (dayHigh.get(day) ?? 0) + 1);
        const after = end + (high ? limits.recoveryBufferMinutes * 60000 : 0), repl = [];
        if (start - slot.startMs >= rules.minBlockMinutes * 60000) repl.push({ startMs: slot.startMs, endMs: start });
        if (slot.endMs - after >= rules.minBlockMinutes * 60000) repl.push({ startMs: after, endMs: slot.endMs });
        slots.splice(s, 1, ...repl); lastEnd = end; ok = true;
      }
      if (!ok) break;
    }
    const left = remaining - placedMin;
    if (done === chunks.length) { placed.set(c.id, { endMs: lastEnd, complete: true }); evidence.push(`${c.title}: ${remaining} minutes scheduled in ${done} block${done === 1 ? '' : 's'}.`); }
    else fail(c, capped ? 'capacity_limited' : dl <= horizonEnd ? 'no_free_time_before_deadline' : 'no_free_time_in_horizon', left, lastEnd);
  }
  for (const e of evs) place(e, new Set());
  for (const e of rec.all) if (e.snapshot.excludedReason === 'missing_context' && e.commitment.estimatedMinutes !== null) fail(e.commitment, 'missing_context', null);
  return { proposed, unscheduled, cancelBlockIds: cancelIds, evidence, contingencyKeptMinutes: totalFree - used };
}
