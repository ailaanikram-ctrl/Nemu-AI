// Small local settings (SYSTEM zone). Never synced, never holds wellbeing content.
import { ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import type { Database } from './database.ts';

export async function getSetting<T>(db: Database, id: string, fallback: T): Promise<Result<T>> {
  const r = await db.transact('SYSTEM', (tx) => tx.get<{ id: string; value: T }>('settings', id));
  return r.ok ? ok(r.value ? r.value.value : fallback) : r;
}
export function setSetting<T>(db: Database, id: string, value: T): Promise<Result<void>> {
  return db.transact('SYSTEM', async (tx) => { await tx.put('settings', { id, value }); });
}
