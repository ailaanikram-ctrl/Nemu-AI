// Hard constraints (blueprint 11): events, deadline, planning hours, protected rest, dependency order, minimum session, timezone.
import { dateInZone, isValidTimezone } from '../utils/dates.ts';
import { at } from '../deadlines/schedulable-capacity.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import { effectiveDeadline } from '../deadlines/time-remaining.ts';
import type { CalEvent, Commitment, WorkBlock } from '../domain/schemas.ts';

export interface Proposed { commitmentId: string; startMs: number; endMs: number; tz: string }
export type ViolationCode = 'bad_timezone' | 'too_short' | 'in_the_past' | 'outside_planning_hours' | 'protected_time' | 'overlaps_event' | 'overlaps_block' | 'after_deadline' | 'dependency_order' | 'moves_fixed' | 'missing_block';
export interface Violation { code: ViolationCode; message: string; index?: number }
const FINISHED = ['completed', 'released', 'deleted'], overlap = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

export function validateBlocks(o: { proposed: Proposed[]; events: CalEvent[]; blocks: WorkBlock[]; commitments: Map<string, Commitment>; rules: PlanningRules; now?: Date; ignoreBlockIds?: Set<string> }): Violation[] {
  const v: Violation[] = [], live = o.blocks.filter((b) => ['tentative', 'approved', 'active'].includes(b.status) && !o.ignoreBlockIds?.has(b.id));
  o.proposed.forEach((p, i) => {
    const add = (code: ViolationCode, message: string) => v.push({ code, message, index: i });
    if (!isValidTimezone(p.tz)) return add('bad_timezone', 'That timezone is not valid.');
    if ((p.endMs - p.startMs) / 6e4 < o.rules.minBlockMinutes) add('too_short', `A work block must be at least ${o.rules.minBlockMinutes} minutes.`);
    if (o.now && p.startMs < o.now.getTime()) add('in_the_past', 'A work block cannot start in the past.');
    const day = dateInZone(new Date(p.startMs), p.tz);
    if (dateInZone(new Date(p.endMs - 1), p.tz) !== day || p.startMs < at(day, o.rules.dayStart, p.tz) || p.endMs > at(day, o.rules.dayEnd, p.tz)) add('outside_planning_hours', 'That time is outside your planning hours.');
    if (o.rules.protectedDaily.some((r) => overlap(p.startMs, p.endMs, at(day, r.start, p.tz), at(day, r.end, p.tz)))) add('protected_time', 'That time is protected.');
    if (o.events.some((e) => overlap(p.startMs, p.endMs, Date.parse(e.startsAt), Date.parse(e.endsAt)))) add('overlaps_event', 'This overlaps a fixed event.');
    if (live.some((b) => overlap(p.startMs, p.endMs, Date.parse(b.startsAt), Date.parse(b.endsAt))) || o.proposed.some((q, j) => j !== i && overlap(p.startMs, p.endMs, q.startMs, q.endMs))) add('overlaps_block', 'This overlaps another work block.');
    const c = o.commitments.get(p.commitmentId), dl = c ? effectiveDeadline(c, p.tz) : null;
    if (dl && p.endMs > dl.ms) add('after_deadline', 'This block ends after the deadline.');
    for (const id of c?.blockedByIds ?? []) {
      const b = o.commitments.get(id); if (!b || b.deletedAt || FINISHED.includes(b.status)) continue;
      const ends = [...live.filter((x) => x.commitmentId === id).map((x) => Date.parse(x.endsAt)), ...o.proposed.filter((x) => x.commitmentId === id).map((x) => x.endMs)];
      if (!ends.length || Math.max(...ends) > p.startMs) add('dependency_order', `This must come after "${b.title}".`);
    }
  });
  return v;
}
