import { ok, err } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { newId } from '../utils/ids.ts';
import { isoInZone } from '../utils/dates.ts';
import { planSchema } from '../domain/schemas.ts';
import type { Plan, PlanAction } from '../domain/schemas.ts';
import { approvalFor, planRisk } from '../policy/approval-policy.ts';
import type { Autonomy } from '../policy/approval-policy.ts';
import { schedule } from './scheduling-engine.ts';
import type { ScheduleInput } from './scheduling-engine.ts';

const WHY: Record<string, string> = { needs_estimate: 'it has no time estimate yet', no_free_time_before_deadline: 'there is no free time before its deadline', no_free_time_in_horizon: 'there is no free time in this period',
  capacity_limited: 'your daily limits are full', missing_context: 'it needs something you do not have right now', blocked_by_other_work: 'it waits for other work' };

/** Compile a draft Plan. It only PROPOSES: nothing changes until the plan is approved and executed. */
export function compilePlan(i: ScheduleInput & { ownerId: string; autonomy: Autonomy; clock: () => string }): Result<Plan> {
  if (i.autonomy === 0) return err('autonomy_manual', 'Planning is set to manual. Nothing was proposed.');
  const r = schedule(i), at = i.clock();
  const creates = r.proposed.map((p) => ({ type: 'create_work_block' as const, commitmentId: p.commitmentId, startsAt: isoInZone(p.startMs, p.tz), endsAt: isoInZone(p.endMs, p.tz), timezone: p.tz }));
  // Keep an existing tentative block that the new plan would recreate identically: no needless movement.
  const key = (c: string, s: string, e: string) => `${c}|${Date.parse(s)}|${Date.parse(e)}`, keep = new Set<string>();
  const unchanged = new Map(i.blocks.filter((b) => r.cancelBlockIds.includes(b.id)).map((b) => [key(b.commitmentId, b.startsAt, b.endsAt), b.id]));
  const newCreates = creates.filter((a) => { const k = key(a.commitmentId, a.startsAt, a.endsAt), id = unchanged.get(k); if (id) { keep.add(id); return false; } return true; });
  const cancels = r.cancelBlockIds.filter((id) => !keep.has(id)).map((blockId) => ({ type: 'cancel_work_block' as const, blockId }));
  const actions: PlanAction[] = [...cancels, ...newCreates];
  if (!actions.length && !r.unscheduled.length) return err('nothing_to_plan', 'Everything that needs time already has a block.');
  const risks = r.unscheduled.map((u) => `"${u.title}" could not be fully scheduled: ${WHY[u.reason] ?? u.reason}.`);
  risks.push(`About ${Math.max(0, Math.round(r.contingencyKeptMinutes))} minutes of free time are kept as a buffer.`);
  const risk = planRisk(actions, { changesToExistingBlocks: cancels.length });
  const plan: Plan = { id: newId(), ownerId: i.ownerId, scope: 'personal', version: 1, status: 'proposed', goal: `Schedule work for the next ${i.horizonDays ?? 7} days`, evidence: r.evidence, actions, risks,
    unscheduled: r.unscheduled, autonomy: i.autonomy, approvalRequirement: approvalFor(risk, i.autonomy), approvedAt: null, approvedVersion: null, executionResults: [], undoData: null, createdAt: at, updatedAt: at };
  const v = planSchema.parse(plan); return v.ok ? ok(plan) : v;
}
