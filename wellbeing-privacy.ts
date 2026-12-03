// Separate wellbeing consents, never one broad toggle (blueprint 18). Everything is off until the user turns it on.
import { AppFail, err, ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { getSetting, setSetting } from '../storage/settings.ts';
import type { Database } from '../storage/database.ts';
import { exportBackup, importBackup } from '../storage/backup.ts';
import type { Backup } from '../storage/backup.ts';
import type { WellbeingEntry } from '../domain/schemas.ts';
import type { CapacityLevel } from '../priority/types.ts';

export const CONSENT_KEYS = ['storeLocally', 'syncPrivately', 'usePersonalPlanning', 'usePrivateInsights', 'importWearable', 'includeInBackup', 'export'] as const;
export type ConsentKey = (typeof CONSENT_KEYS)[number];
export type Consent = Record<ConsentKey, boolean>;
export const NO_CONSENT: Consent = { storeLocally: false, syncPrivately: false, usePersonalPlanning: false, usePrivateInsights: false, importWearable: false, includeInBackup: false, export: false };
const SCOPE: Record<ConsentKey, string> = { storeLocally: 'store_local', syncPrivately: 'sync_private', usePersonalPlanning: 'personal_planning', usePrivateInsights: 'private_insights', importWearable: 'wearable_import', includeInBackup: 'backup', export: 'export' };
export const scopesFrom = (c: Consent): string[] => CONSENT_KEYS.filter((k) => c[k]).map((k) => SCOPE[k]);
const NEEDS: Record<ConsentKey, string> = { storeLocally: 'Turn on saving wellbeing notes on this device to keep this.', syncPrivately: 'Private sync for wellbeing is off.', usePersonalPlanning: 'Using wellbeing for your private planning is off.',
  usePrivateInsights: 'Private wellbeing insights are off.', importWearable: 'Wearable import is off.', includeInBackup: 'Including wellbeing in backups is off.', export: 'Exporting wellbeing data is off.' };

export class WellbeingPrivacy {
  db: Database; clock: () => string;
  constructor(db: Database, clock: () => string) { this.db = db; this.clock = clock; }
  async consent(): Promise<Result<Consent>> { const r = await getSetting<Partial<Consent>>(this.db, 'wellbeingConsent', {}); return r.ok ? ok({ ...NO_CONSENT, ...r.value }) : r; }
  async setConsent(key: ConsentKey, value: boolean): Promise<Result<Consent>> {
    if (!CONSENT_KEYS.includes(key)) return err('validation_failed', 'Unknown consent.');
    const c = await this.consent(); if (!c.ok) return c; const next = { ...c.value, [key]: value }, w = await setSetting(this.db, 'wellbeingConsent', next); return w.ok ? ok(next) : w;
  }
  async require(key: ConsentKey): Promise<Result<Consent>> { const c = await this.consent(); if (!c.ok) return c; return c.value[key] ? c : err('consent_required', NEEDS[key]); }
  async stoppedFields(): Promise<Result<string[]>> { return getSetting<string[]>(this.db, 'wellbeingStoppedFields', []); }
  async stopUsingField(category: string): Promise<Result<string[]>> { const s = await this.stoppedFields(); if (!s.ok) return s; const n = [...new Set([...s.value, category])]; const w = await setSetting(this.db, 'wellbeingStoppedFields', n); return w.ok ? ok(n) : w; }
  async allowField(category: string): Promise<Result<string[]>> { const s = await this.stoppedFields(); if (!s.ok) return s; const n = s.value.filter((x) => x !== category); const w = await setSetting(this.db, 'wellbeingStoppedFields', n); return w.ok ? ok(n) : w; }
  async hiddenInsights(): Promise<Result<string[]>> { return getSetting<string[]>(this.db, 'hiddenInsights', []); }
  async hideInsight(id: string): Promise<Result<string[]>> { const h = await this.hiddenInsights(); if (!h.ok) return h; const n = [...new Set([...h.value, id])]; const w = await setSetting(this.db, 'hiddenInsights', n); return w.ok ? ok(n) : w; }

  /** Delete related data: one category, or everything wellbeing. Pending (unsynced) copies of that data are purged from the outbox too. */
  async deleteData(o: { category?: string } = {}): Promise<Result<{ deleted: number }>> {
    const c = await this.consent(); if (!c.ok) return c; const ids = new Set<string>();
    const r = await this.db.transact('WELLBEING_VAULT', async (tx) => {
      const gone: { id: string; type: string }[] = [];
      for (const e of await tx.list<WellbeingEntry>('wellbeingEntries')) if (!o.category || e.category === o.category) { await tx.remove('wellbeingEntries', e.id); gone.push({ id: e.id, type: 'wellbeingEntry' }); }
      if (!o.category) { for (const s of ['capacityProfiles', 'recoverySessions'] as const) for (const x of await tx.list<{ id: string }>(s)) { await tx.remove(s, x.id); gone.push({ id: x.id, type: s === 'capacityProfiles' ? 'capacityProfile' : 'recoverySession' }); } }
      for (const g of gone) { ids.add(g.id); if (c.value.syncPrivately) await tx.enqueue({ entityType: g.type, entityId: g.id, operation: 'delete', payload: { id: g.id }, baseVersion: 0 }); }
    });
    if (!r.ok) return r;
    const p = await this.db.transact('SYSTEM', async (tx) => { for (const m of await tx.list<{ operationId: string; entityId: string; operation: string; status: string }>('mutations')) if (ids.has(m.entityId) && m.operation !== 'delete' && m.status !== 'done') await tx.remove('mutations', m.operationId); });
    return p.ok ? ok({ deleted: ids.size }) : p;
  }
  async exportData(): Promise<Result<{ entries: WellbeingEntry[] }>> {
    const c = await this.require('export'); if (!c.ok) return c;
    const r = await this.db.transact('WELLBEING_VAULT', async (tx) => (await tx.list<WellbeingEntry>('wellbeingEntries')).filter((e) => !e.deletedAt)); return r.ok ? ok({ entries: r.value }) : r;
  }
  async backup(o: { includeWellbeing: boolean }): Promise<Result<Backup>> {
    if (o.includeWellbeing) { const c = await this.require('includeInBackup'); if (!c.ok) return c; }
    return exportBackup(this.db, o, this.clock);
  }
  async restore(b: Backup): Promise<Result<{ imported: number; skipped: number }>> {
    if (b?.includesWellbeing) { const c = await this.require('storeLocally'); if (!c.ok) return c; }
    return importBackup(this.db, b);
  }
}
export type Availability = 'available' | 'limited_availability' | 'unavailable';
/** The ONLY wellbeing-derived thing a team may ever see: an approved availability state, never the reason (blueprint 4). */
export function projectAvailability(s: { capacityLevel: CapacityLevel | null; recoveryMode: string | null }, shareApproved: boolean): { state: Availability } | null {
  if (!shareApproved) return null;
  if (s.recoveryMode === 'essential_only' || s.recoveryMode === 'rest_focused') return { state: 'unavailable' };
  if (s.recoveryMode || s.capacityLevel === 'limited' || s.capacityLevel === 'recovery') return { state: 'limited_availability' };
  return { state: 'available' };
}
export { AppFail };
