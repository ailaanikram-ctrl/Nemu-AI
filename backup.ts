// Backup and restore. Wellbeing data is a SEPARATE consent: it is excluded unless includeWellbeing is true (blueprint 18).
import { ok, err, AppFail } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import { nowIso } from '../utils/dates.ts';
import { SCHEMAS } from '../domain/schemas.ts';
import type { Database, Rec, StoreName } from './database.ts';

export const BACKUP_FORMAT = 'nemu-backup', BACKUP_VERSION = 1;
const PERSONAL: StoreName[] = ['captures', 'commitments', 'steps', 'events', 'workBlocks'];
const VAULT: StoreName[] = ['wellbeingEntries', 'capacityProfiles'];
export interface Backup { format: string; version: number; exportedAt: string; includesWellbeing: boolean; stores: Record<string, Rec[]> }
const entityOf = (s: StoreName) => s.replace(/ies$/, 'y').replace(/s$/, '');

export async function exportBackup(db: Database, opts: { includeWellbeing: boolean }, clock: () => string = nowIso): Promise<Result<Backup>> {
  const stores: Record<string, Rec[]> = {};
  const p = await db.transact('PERSONAL_CORE', async (tx) => { for (const s of PERSONAL) stores[s] = await tx.list(s); });
  if (!p.ok) return p;
  if (opts.includeWellbeing) { const w = await db.transact('WELLBEING_VAULT', async (tx) => { for (const s of VAULT) stores[s] = await tx.list(s); }); if (!w.ok) return w; }
  return ok({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: clock(), includesWellbeing: opts.includeWellbeing, stores });
}

/** All-or-nothing validation first: one bad record rejects the whole file and nothing is written. Re-importing is safe (idempotent). */
export async function importBackup(db: Database, input: unknown): Promise<Result<{ imported: number; skipped: number }>> {
  const b = input as Backup;
  if (!b || b.format !== BACKUP_FORMAT) return err('invalid_backup', 'This is not a Nemu backup file.');
  if (b.version > BACKUP_VERSION) return err('backup_too_new', 'This backup was made by a newer version of Nemu.');
  const problems: string[] = [];
  for (const [store, rows] of Object.entries(b.stores ?? {})) {
    const sc = SCHEMAS[store];
    if (!sc || ![...PERSONAL, ...VAULT].includes(store as StoreName)) { problems.push(`${store}: unknown store`); continue; }
    if (!Array.isArray(rows)) { problems.push(`${store}: must be a list`); continue; }
    rows.forEach((r, i) => { const v = sc.parse(r); if (!v.ok) problems.push(`${store}[${i}]: ${(v.error.details as string[]).join('; ')}`); });
  }
  if (problems.length) return err('invalid_backup', 'The backup file has invalid data. Nothing was imported.', problems);
  let imported = 0, skipped = 0;
  for (const [zone, names] of [['PERSONAL_CORE', PERSONAL], ['WELLBEING_VAULT', VAULT]] as const) {
    const r = await db.transact(zone, async (tx) => {
      for (const s of names) for (const rec of b.stores[s] ?? []) {
        const cur = await tx.get<Rec>(s, rec.id as string);
        if (cur && String(cur.updatedAt ?? '') >= String(rec.updatedAt ?? '')) { skipped++; continue; }
        await tx.put(s, rec);
        await tx.enqueue({ entityType: entityOf(s), entityId: rec.id as string, operation: cur ? 'update' : 'create', payload: rec, baseVersion: (cur?.version as number | undefined) ?? 0 });
        imported++;
      }
    });
    if (!r.ok) return r;
  }
  return ok({ imported, skipped });
}
