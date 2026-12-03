// Re-checks a plan against the CURRENT calendar before it is applied. A plan can go stale.
import type { CalEvent, Commitment, Plan, WorkBlock } from '../domain/schemas.ts';
import type { PlanningRules } from '../deadlines/schedulable-capacity.ts';
import { canMoveAutomatically } from './stability-cost.ts';
import { validateBlocks } from './constraint-validator.ts';
import type { Proposed, Violation } from './constraint-validator.ts';

export function validatePlan(plan: Plan, s: { events: CalEvent[]; blocks: WorkBlock[]; commitments: Commitment[]; rules: PlanningRules; now: Date }): Violation[] {
  const v: Violation[] = [], ignore = new Set<string>(), byId = new Map(s.blocks.map((b) => [b.id, b]));
  plan.actions.forEach((a, index) => {
    if (a.type !== 'cancel_work_block') return;
    const b = byId.get(a.blockId!);
    if (!b) return void v.push({ code: 'missing_block', message: 'A block this plan would change no longer exists.', index });
    if (!canMoveAutomatically(b.mobility)) return void v.push({ code: 'moves_fixed', message: 'A fixed block is never moved automatically.', index });
    ignore.add(b.id);
  });
  const creates = plan.actions.filter((a) => a.type === 'create_work_block');
  const proposed: Proposed[] = creates.map((a) => ({ commitmentId: a.commitmentId!, startMs: Date.parse(a.startsAt!), endMs: Date.parse(a.endsAt!), tz: a.timezone! }));
  return [...v, ...validateBlocks({ proposed, events: s.events, blocks: s.blocks, commitments: new Map(s.commitments.map((c) => [c.id, c])), rules: s.rules, now: s.now, ignoreBlockIds: ignore })];
}
