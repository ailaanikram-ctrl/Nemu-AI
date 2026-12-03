import type { Commitment } from '../domain/schemas.ts';
import { effectiveDeadline } from './time-remaining.ts';
import { deadlineCopy } from './deadline-copy.ts';
import { schedulableCapacityMinutes } from './schedulable-capacity.ts';
import type { Interval, PlanningRules } from './schedulable-capacity.ts';
import { DEFAULT_BANDS, pressureRatio, statusFromRatio, workRemaining } from './feasibility.ts';
import type { Bands, PressureStatus } from './feasibility.ts';

/** unknown_estimate: the user never gave a size, so no ratio is invented. */
export type DeadlineStatus = PressureStatus | 'overdue' | 'no_deadline' | 'unknown_estimate';
export interface DeadlineAssessment { status: DeadlineStatus; deadlineMs: number | null; remainingMs: number | null; workRemainingMinutes: number | null;
  capacityMinutes: number | null; pressureRatio: number | null; countdown: string | null }
export interface DeadlineContext { now: Date; tz: string; rules?: PlanningRules; busy?: Interval[]; bands?: Bands }

export function assessDeadline(c: Commitment, ctx: DeadlineContext): DeadlineAssessment {
  const d = effectiveDeadline(c, ctx.tz), countdown = deadlineCopy(c, ctx.now, ctx.tz);
  if (!d) return { status: 'no_deadline', deadlineMs: null, remainingMs: null, workRemainingMinutes: null, capacityMinutes: null, pressureRatio: null, countdown: null };
  const remainingMs = d.ms - ctx.now.getTime();
  if (remainingMs < 0) return { status: 'overdue', deadlineMs: d.ms, remainingMs, workRemainingMinutes: null, capacityMinutes: 0, pressureRatio: null, countdown };
  const capacity = schedulableCapacityMinutes({ now: ctx.now, deadlineMs: d.ms, tz: ctx.tz, rules: ctx.rules, busy: ctx.busy });
  if (c.estimatedMinutes === null) return { status: 'unknown_estimate', deadlineMs: d.ms, remainingMs, workRemainingMinutes: null, capacityMinutes: capacity, pressureRatio: null, countdown };
  const work = workRemaining(c.estimatedMinutes, c.actualMinutes), ratio = pressureRatio(work, capacity);
  return { status: statusFromRatio(ratio, ctx.bands ?? DEFAULT_BANDS), deadlineMs: d.ms, remainingMs, workRemainingMinutes: work, capacityMinutes: capacity, pressureRatio: ratio, countdown };
}
