// Three stages, then bands (blueprint 9). Deterministic: the same inputs always give the same answer.
import type { Commitment } from '../domain/schemas.ts';
import { checkEligibility } from './eligibility.ts';
import { obligationPressure } from './obligation-pressure.ts';
import type { PressureLevel } from './obligation-pressure.ts';
import { currentFit } from './current-fit.ts';
import { startability } from './startability.ts';
import type { Startability } from './startability.ts';
import { makeSnapshot } from './decision-snapshot.ts';
import type { Band, DecisionSnapshot } from './decision-snapshot.ts';
import type { PriorityContext } from './types.ts';

export interface Evaluation { commitment: Commitment; snapshot: DecisionSnapshot; level: PressureLevel; startability: Startability; deadlineMs: number | null }
const LEVEL_RANK: Record<PressureLevel, number> = { critical: 4, high: 3, medium: 2, low: 1, none: 0 };

export function evaluate(c: Commitment, ctx: PriorityContext): Evaluation {
  const s = startability(c, ctx.steps ?? []), el = checkEligibility(c, ctx);
  if (!el.eligible) return { commitment: c, snapshot: makeSnapshot(c.id, ctx, el.excluded === 'inactive' ? null : 'blocked', el.reasons, el.excluded), level: 'none', startability: s, deadlineMs: null };
  const op = obligationPressure(c, ctx), fit = currentFit(c, ctx, s), soon = op.assessment.remainingMs !== null && op.assessment.remainingMs <= 3 * 864e5;
  let band: Band;
  if (op.level === 'critical' || op.level === 'high') band = fit.fit === 'good' && el.timeNow ? 'act_now' : 'plan_today';
  else if (op.level === 'medium') band = soon ? 'plan_today' : 'upcoming';
  else if (op.level === 'low') band = op.assessment.deadlineMs !== null ? 'upcoming' : 'can_wait';
  else band = 'can_wait';
  return { commitment: c, snapshot: makeSnapshot(c.id, ctx, band, [...op.reasons, ...fit.reasons]), level: op.level, startability: s, deadlineMs: op.assessment.deadlineMs };
}
const order = (a: Evaluation, b: Evaluation) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || (a.deadlineMs ?? Infinity) - (b.deadlineMs ?? Infinity)
  || a.commitment.createdAt.localeCompare(b.commitment.createdAt) || a.commitment.id.localeCompare(b.commitment.id);

export interface Recommendation { now: Evaluation | null; next: Evaluation[]; all: Evaluation[] }
/** One Now (only if something genuinely fits) and up to three Next. Never the full inventory. */
export function recommend(commitments: Commitment[], ctx: PriorityContext): Recommendation {
  const blocksCount = ctx.blocksCount ?? new Map<string, number>(), byId = ctx.commitmentsById ?? new Map(commitments.map((c) => [c.id, c]));
  if (!ctx.blocksCount) for (const c of commitments) if (!c.deletedAt && !['completed', 'released', 'deleted'].includes(c.status)) for (const id of c.blockedByIds) blocksCount.set(id, (blocksCount.get(id) ?? 0) + 1);
  const full: PriorityContext = { ...ctx, blocksCount, commitmentsById: byId };
  const all = commitments.map((c) => evaluate(c, full));
  const live = all.filter((e) => e.snapshot.recommendation !== null);
  const acts = live.filter((e) => e.snapshot.recommendation === 'act_now').sort(order), plans = live.filter((e) => e.snapshot.recommendation === 'plan_today').sort(order);
  return { now: acts[0] ?? null, next: [...acts.slice(1), ...plans].slice(0, 3), all: live };
}
