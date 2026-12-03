// Calendar views (blueprint 6.2): Agenda, Day, Week, Month. Four distinct object kinds, each with a text label
// so colour is never the only distinction.
import { addDays, dateInZone, weekdayOf } from '../../utils/dates.ts';
import type { CalEvent, Commitment, WorkBlock } from '../../domain/schemas.ts';

export type CalKind = 'event' | 'work_block' | 'deadline' | 'reminder';
export interface CalItem { kind: CalKind; label: 'Fixed event' | 'Event' | 'Work block' | 'Deadline' | 'Reminder'; title: string; date: string; startsAt: string | null; endsAt: string | null; allDay: boolean; sourceId: string }
const FINISHED = ['completed', 'released', 'deleted'];

export function calendarItems(i: { events: CalEvent[]; blocks: WorkBlock[]; commitments: Commitment[]; tz: string }): CalItem[] {
  const out: CalItem[] = [], title = new Map(i.commitments.map((c) => [c.id, c.title])), day = (iso: string) => dateInZone(new Date(iso), i.tz);
  for (const e of i.events) out.push({ kind: 'event', label: e.mobility === 'fixed' ? 'Fixed event' : 'Event', title: e.title, date: day(e.startsAt), startsAt: e.startsAt, endsAt: e.endsAt, allDay: false, sourceId: e.id });
  for (const b of i.blocks) if (['tentative', 'approved', 'active', 'completed'].includes(b.status)) out.push({ kind: 'work_block', label: 'Work block', title: title.get(b.commitmentId) ?? 'Work block', date: day(b.startsAt), startsAt: b.startsAt, endsAt: b.endsAt, allDay: false, sourceId: b.id });
  for (const c of i.commitments) {
    if (c.deletedAt || FINISHED.includes(c.status)) continue;
    if (c.deadlineAt) out.push({ kind: 'deadline', label: 'Deadline', title: c.title, date: day(c.deadlineAt), startsAt: c.deadlineAt, endsAt: null, allDay: false, sourceId: c.id });
    else if (c.deadlineDate) out.push({ kind: 'deadline', label: 'Deadline', title: c.title, date: c.deadlineDate, startsAt: null, endsAt: null, allDay: true, sourceId: c.id });
    if (c.remindAt) out.push({ kind: 'reminder', label: 'Reminder', title: c.title, date: day(c.remindAt), startsAt: c.remindAt, endsAt: null, allDay: false, sourceId: c.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || Number(b.allDay) - Number(a.allDay) || (a.startsAt ?? '').localeCompare(b.startsAt ?? '') || a.title.localeCompare(b.title));
}
export const dayView = (items: CalItem[], date: string) => ({ date, items: items.filter((x) => x.date === date) });
/** Agenda lists only days that have something. Default view on small screens. */
export const agendaView = (items: CalItem[], from: string, days: number) => Array.from({ length: days }, (_, n) => dayView(items, addDays(from, n))).filter((d) => d.items.length);
export function weekView(items: CalItem[], anyDate: string, weekStartsOn = 1) {
  const start = addDays(anyDate, -((weekdayOf(anyDate) - weekStartsOn + 7) % 7));
  return Array.from({ length: 7 }, (_, n) => dayView(items, addDays(start, n)));
}
export function monthView(items: CalItem[], year: number, month: number, weekStartsOn = 1) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`, start = addDays(first, -((weekdayOf(first) - weekStartsOn + 7) % 7)), weeks = [];
  for (let w = 0; w < 6; w++) {
    const row = Array.from({ length: 7 }, (_, d) => { const date = addDays(start, w * 7 + d), its = items.filter((x) => x.date === date);
      return { date, inMonth: date.slice(0, 7) === first.slice(0, 7), counts: { event: its.filter((x) => x.kind === 'event').length, work_block: its.filter((x) => x.kind === 'work_block').length,
        deadline: its.filter((x) => x.kind === 'deadline').length, reminder: its.filter((x) => x.kind === 'reminder').length } }; });
    if (w >= 4 && !row.some((c) => c.inMonth)) break; weeks.push(row);
  }
  return weeks;
}
