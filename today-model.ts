// Today (blueprint 6.1): one Now, up to three Next, fixed items, capacity status, attention items. Never the full inventory.
import type { Commitment, Step } from '../../domain/schemas.ts';
import { recommend } from '../../priority/priority-engine.ts';
import type { Evaluation } from '../../priority/priority-engine.ts';
import { describeReasons } from '../../priority/reason-codes.ts';
import type { PriorityContext } from '../../priority/types.ts';
import { assessDeadline } from '../../deadlines/deadline-engine.ts';
import { schedulableCapacityMinutes } from '../../deadlines/schedulable-capacity.ts';
import { dateInZone, zonedIso } from '../../utils/dates.ts';
import { recoveryPlan } from '../../recovery/recovery-engine.ts';
import { postponementDiagnostic } from '../../recovery/postponement-diagnostic.ts';
import type { Postponement } from '../../recovery/postponement-diagnostic.ts';

export interface TodayItem { taskId: string; title: string; reasons: string[]; countdown: string | null; firstStep: string | null }
export interface FixedItem { title: string; startsAt: string; endsAt: string }
export type CapacityStatus = 'open' | 'manageable' | 'full' | 'overloaded';
export interface Attention { kind: 'past_due' | 'no_longer_fits' | 'moved_often' | 'clarify' | 'confirm'; taskId?: string; message: string }
export interface TodayModel { now: TodayItem | null; next: TodayItem[]; fixedToday: FixedItem[]; capacityStatus: CapacityStatus; needsAttention: Attention[]; quickCapture: true }
export interface TodayInput { commitments: Commitment[]; steps: Step[]; events: (FixedItem & { id: string })[]; ctx: PriorityContext; moves?: Postponement[]; inbox?: { needsClarification: number; readyToConfirm: number } }

const item = (e: Evaluation, ctx: PriorityContext): TodayItem => ({ taskId: e.commitment.id, title: e.commitment.title, reasons: describeReasons(e.snapshot.reasonCodes),
  countdown: assessDeadline(e.commitment, ctx).countdown, firstStep: e.startability.firstStep?.title ?? null });
export function capacityStatusOf(workMinutes: number, capacityMinutes: number): CapacityStatus {
  if (workMinutes <= 0) return 'open'; if (capacityMinutes <= 0) return 'overloaded';
  const r = workMinutes / capacityMinutes; return r <= 0.5 ? 'open' : r <= 0.8 ? 'manageable' : r <= 1 ? 'full' : 'overloaded';
}
export function buildToday(i: TodayInput): TodayModel {
  const busy = i.events.map((e) => ({ startMs: Date.parse(e.startsAt), endMs: Date.parse(e.endsAt) }));
  const ctx: PriorityContext = { ...i.ctx, steps: i.steps, busy: [...(i.ctx.busy ?? []), ...busy] };
  const rec = recommend(i.commitments, ctx), today = dateInZone(ctx.now, ctx.tz);
  const shown = [rec.now, ...rec.next].filter((e): e is Evaluation => e !== null);
  const work = shown.reduce((s, e) => s + (e.commitment.estimatedMinutes === null ? 0 : Math.max(0, e.commitment.estimatedMinutes - e.commitment.actualMinutes)), 0);
  const cap = schedulableCapacityMinutes({ now: ctx.now, deadlineMs: Date.parse(zonedIso(today, 23, 59, ctx.tz)), tz: ctx.tz, rules: ctx.rules, busy: ctx.busy });
  const attention: Attention[] = [];
  for (const e of rec.all) {
    const a = assessDeadline(e.commitment, ctx), plan = recoveryPlan(e.commitment, a, ctx.now, ctx.tz);
    if (plan) attention.push({ kind: a.status === 'overdue' ? 'past_due' : 'no_longer_fits', taskId: e.commitment.id, message: `${e.commitment.title}: ${plan.message}` });
    const d = postponementDiagnostic(e.commitment, i.moves ?? [], { now: ctx.now, startability: e.startability });
    if (d) attention.push({ kind: 'moved_often', taskId: e.commitment.id, message: `${e.commitment.title}: ${d.message}` });
  }
  if (i.inbox?.needsClarification) attention.push({ kind: 'clarify', message: `${i.inbox.needsClarification} saved note${i.inbox.needsClarification === 1 ? ' needs' : 's need'} one quick answer.` });
  if (i.inbox?.readyToConfirm) attention.push({ kind: 'confirm', message: `${i.inbox.readyToConfirm} saved note${i.inbox.readyToConfirm === 1 ? ' is' : 's are'} ready to confirm. Nothing is saved until you do.` });
  return { now: rec.now ? item(rec.now, ctx) : null, next: rec.next.map((e) => item(e, ctx)),
    fixedToday: i.events.filter((e) => dateInZone(new Date(e.startsAt), ctx.tz) === today).map(({ title, startsAt, endsAt }) => ({ title, startsAt, endsAt })).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    capacityStatus: capacityStatusOf(work, cap), needsAttention: attention, quickCapture: true };
}
