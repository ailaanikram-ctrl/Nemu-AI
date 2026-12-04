// Server cursor and per-entity server versions live in syncState (SYSTEM zone, never synced).
import { ok } from '../utils/results.ts';
import type { Result } from '../utils/results.ts';
import type { Database } from '../storage/database.ts';

export async function getCursor(db: Database): Promise<Result<number>> { const r = await db.transact('SYSTEM', (tx) => tx.get<{ value: number }>('syncState', 'cursor')); return r.ok ? ok(r.value?.value ?? 0) : r; }
export const setCursor = (db: Database, v: number) => db.transact('SYSTEM', async (tx) => { await tx.put('syncState', { id: 'cursor', value: v }); });
export async function getVersion(db: Database, type: string, id: string): Promise<Result<number>> { const r = await db.transact('SYSTEM', (tx) => tx.get<{ value: number }>('syncState', `ver:${type}:${id}`)); return r.ok ? ok(r.value?.value ?? 0) : r; }
export const setVersion = (db: Database, type: string, id: string, v: number) => db.transact('SYSTEM', async (tx) => { await tx.put('syncState', { id: `ver:${type}:${id}`, value: v }); });
