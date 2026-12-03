import { freeIntervals } from '../deadlines/schedulable-capacity.ts';
import type { Interval, PlanningRules } from '../deadlines/schedulable-capacity.ts';
import type { CalEvent, WorkBlock } from '../domain/schemas.ts';

export interface SlotQuery { from: number; to: number; tz: string; rules: PlanningRules; events: CalEvent[]; blocks: WorkBlock[]; transitionBufferMinutes?: number; minMinutes?: number }
/** Free working time. Every event is busy (with a transition buffer around it); live work blocks are busy too. */
export function findFreeSlots(q: SlotQuery): Interval[] {
  const buf = (q.transitionBufferMinutes ?? 10) * 60000;
  const busy: Interval[] = [...q.events.map((e) => ({ startMs: Date.parse(e.startsAt) - buf, endMs: Date.parse(e.endsAt) + buf })),
    ...q.blocks.filter((b) => ['tentative', 'approved', 'active'].includes(b.status)).map((b) => ({ startMs: Date.parse(b.startsAt), endMs: Date.parse(b.endsAt) }))];
  return freeIntervals(q.from, q.to, q.tz, { ...q.rules, minBlockMinutes: q.minMinutes ?? q.rules.minBlockMinutes }, busy);
}
