// Mobility controls (blueprint 11): fixed never moves automatically; preferred only if required; flexible within contract; tentative freely.
export type Mobility = 'fixed' | 'preferred' | 'flexible' | 'tentative';
export const MOVE_COST: Record<Mobility, number> = { fixed: Infinity, preferred: 100, flexible: 10, tentative: 0 };
export const canMoveAutomatically = (m: Mobility, required = false): boolean => m === 'flexible' || m === 'tentative' || (m === 'preferred' && required);
export const stabilityCost = (moved: { mobility: Mobility }[]): number => moved.reduce((s, b) => s + MOVE_COST[b.mobility], 0);
