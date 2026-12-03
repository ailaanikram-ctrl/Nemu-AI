// Daily limits from the user's own CapacityProfile (never a diagnosis). Defaults are product settings, not facts.
import { dateInZone } from '../utils/dates.ts';
import type { Rec, WorkBlock } from '../domain/schemas.ts';
import type { CapacityLevel } from '../priority/types.ts';

export interface CapacityLimits { focusMinutes: number; preferredBlockMinutes: number; maxDemandingBlocks: number; recoveryBufferMinutes: number }
export const DEFAULT_LIMITS: Record<CapacityLevel, CapacityLimits> = {
  strong: { focusMinutes: 360, preferredBlockMinutes: 60, maxDemandingBlocks: 4, recoveryBufferMinutes: 10 },
  normal: { focusMinutes: 300, preferredBlockMinutes: 45, maxDemandingBlocks: 3, recoveryBufferMinutes: 10 },
  limited: { focusMinutes: 180, preferredBlockMinutes: 30, maxDemandingBlocks: 2, recoveryBufferMinutes: 15 },
  recovery: { focusMinutes: 90, preferredBlockMinutes: 20, maxDemandingBlocks: 1, recoveryBufferMinutes: 20 } };
/** The user's own profile values win; otherwise the level's defaults; otherwise "normal". */
export function limitsFor(level: CapacityLevel | null, profile?: Rec | null): CapacityLimits {
  const d = DEFAULT_LIMITS[(profile?.level as CapacityLevel | undefined) ?? level ?? 'normal'], n = (k: string, f: number) => (typeof profile?.[k] === 'number' ? (profile[k] as number) : f);
  return { focusMinutes: n('focusCapacityMinutes', d.focusMinutes), preferredBlockMinutes: n('preferredBlockMinutes', d.preferredBlockMinutes),
    maxDemandingBlocks: n('maximumDemandingBlocks', d.maxDemandingBlocks), recoveryBufferMinutes: n('recoveryBufferMinutes', d.recoveryBufferMinutes) };
}
export function dayPlannedMinutes(blocks: WorkBlock[], date: string, tz: string): number {
  return blocks.filter((b) => ['tentative', 'approved', 'active'].includes(b.status) && dateInZone(new Date(b.startsAt), tz) === date)
    .reduce((s, b) => s + (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 6e4, 0);
}
