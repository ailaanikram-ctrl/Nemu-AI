// Tasks view model (blueprint 6.4). Act now / Plan today need the Phase 3 priority engine and are not built yet.
import type { Commitment } from '../../domain/schemas.ts';

export type TaskSectionId = 'upcoming' | 'waiting' | 'someday' | 'completed' | 'released' | 'deleted';
export interface TaskSection { id: TaskSectionId; label: string; items: Commitment[] }
const dueKey = (c: Commitment) => c.deadlineAt ?? (c.deadlineDate ? c.deadlineDate + 'T23:59:59' : '9999');

export function buildTasks(all: Commitment[]): TaskSection[] {
  const s: Record<TaskSectionId, Commitment[]> = { upcoming: [], waiting: [], someday: [], completed: [], released: [], deleted: [] };
  for (const c of all) {
    if (c.deletedAt || c.status === 'deleted') s.deleted.push(c);
    else if (c.status === 'completed') s.completed.push(c);
    else if (c.status === 'released') s.released.push(c);
    else if (c.status === 'waiting') s.waiting.push(c);
    else if (c.deadlineDate || c.deadlineAt) s.upcoming.push(c);
    else s.someday.push(c);
  }
  s.upcoming.sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  const label: Record<TaskSectionId, string> = { upcoming: 'Upcoming', waiting: 'Waiting', someday: 'Someday / flexible', completed: 'Completed', released: 'Released', deleted: 'Deleted (recoverable)' };
  return (Object.keys(s) as TaskSectionId[]).map((id) => ({ id, label: label[id], items: s[id] }));
}
