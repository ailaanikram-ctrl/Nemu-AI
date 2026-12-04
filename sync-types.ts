import type { Result } from '../utils/results.ts';
import type { StoreName } from '../storage/database.ts';

export type EntityType = 'capture' | 'commitment' | 'step' | 'event' | 'workBlock' | 'plan' | 'postponement' | 'interpretation' | 'wellbeingEntry' | 'capacityProfile' | 'recoverySession';
export const ENTITY_STORE: Record<EntityType, StoreName> = { capture: 'captures', commitment: 'commitments', step: 'steps', event: 'events', workBlock: 'workBlocks', plan: 'plans', postponement: 'postponements',
  interpretation: 'interpretations', wellbeingEntry: 'wellbeingEntries', capacityProfile: 'capacityProfiles', recoverySession: 'recoverySessions' };
export const isEntityType = (t: string): t is EntityType => t in ENTITY_STORE;
/** Private wellbeing types: only ever sent while "sync privately" is on. */
export const WELLBEING_TYPES: string[] = ['wellbeingEntry', 'capacityProfile', 'recoverySession'];
export interface PushMutation { operationId: string; entityType: string; entityId: string; operation: 'create' | 'update' | 'delete'; payload: unknown; baseVersion: number }
export type PushStatus = 'applied' | 'duplicate' | 'conflict' | 'rejected';
export interface PushResult { operationId: string; status: PushStatus; newVersion?: number; serverVersion?: number; serverRecord?: unknown; code?: string; message?: string }
export interface Change { entityType: string; entityId: string; version: number; deleted: boolean; record: unknown | null; seq: number }
/** The network boundary. Authentication is the transport's job; the engine never sees tokens. */
export interface Transport {
  push(req: { deviceId: string; mutations: PushMutation[] }): Promise<Result<{ results: PushResult[] }>>;
  pull(cursor: number, limit: number): Promise<Result<{ changes: Change[]; nextCursor: number; hasMore: boolean }>>;
}
