// Routes a confirmed reflection / wellbeing capture into the private vault, only with consent (closes the Phase 2 TODO).
// The vault id is derived from the capture, so a retry can never create a duplicate note.
import { ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { deriveId } from '../utils/ids.ts';
import { wellbeingEntrySchema } from '../domain/schemas.ts';
import type { WellbeingEntry } from '../domain/schemas.ts';
import type { Database, Rec } from '../storage/database.ts';
import { assessSafety } from './safety-routing.ts';
import type { ResourceDirectory, SafetyRoute, SafetyService } from './safety-routing.ts';
import { scopesFrom } from './wellbeing-privacy.ts';
import type { WellbeingPrivacy } from './wellbeing-privacy.ts';

export interface WellbeingEnv { privacy: WellbeingPrivacy; safety: SafetyService; region?: string; directory?: ResourceDirectory }
export async function routeToVault(env: WellbeingEnv, db: Database, clock: () => string, o: { ownerId: string; captureId: string; index: number; text: string }): Promise<Result<{ stored: boolean; notice: string; safety: SafetyRoute | null }>> {
  const safety = assessSafety(o.text, { region: env.region, directory: env.directory, now: new Date(clock()) }), s = safety.urgent ? safety : null;
  if (s) { const a = await env.safety.activate(); if (!a.ok) return a; }
  const c = await env.privacy.consent(); if (!c.ok) return c;
  if (!c.value.storeLocally) return ok({ stored: false, safety: s, notice: 'Not saved as a private note: saving wellbeing notes on this device is off. Your original text stays in your capture.' });
  const at = clock(), e: WellbeingEntry = { id: deriveId('wellbeing', o.captureId, String(o.index)), ownerId: o.ownerId, recordedAt: at, category: 'private_note', value: o.text.trim().slice(0, 5000), unit: null, note: null,
    source: 'manual', consentScope: scopesFrom(c.value), retentionClass: 'standard', createdAt: at, updatedAt: at, deletedAt: null };
  const v = wellbeingEntrySchema.parse(e); if (!v.ok) return v;
  const w = await db.transact('WELLBEING_VAULT', async (tx) => {
    if (await tx.get('wellbeingEntries', e.id)) return; // already routed
    await tx.put('wellbeingEntries', e as unknown as Rec); if (c.value.syncPrivately) await tx.enqueue({ entityType: 'wellbeingEntry', entityId: e.id, operation: 'create', payload: e, baseVersion: 0 });
  });
  return w.ok ? ok({ stored: true, safety: s, notice: 'Saved as a private note.' }) : w;
}
