// Date-only values and instants are different things (blueprint 5). Never turn "Friday" into a time.
export const DEFAULT_TZ = 'Asia/Kuching';
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export function isValidDate(s: string): boolean {
  const m = DATE.exec(s); if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
export function isValidInstant(s: string): boolean {
  if (!INSTANT.test(s) || !isValidDate(s.slice(0, 10))) return false;
  return +s.slice(11, 13) <= 23 && +s.slice(14, 16) <= 59 && !Number.isNaN(Date.parse(s));
}
export function isValidTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}
/** Calendar date (YYYY-MM-DD) of an instant in a timezone. */
export const dateInZone = (at: Date, tz: string = DEFAULT_TZ): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
export const nowIso = (): string => new Date().toISOString();

export const weekdayOf = (d: string): number => new Date(d + 'T00:00:00Z').getUTCDay();
export function addDays(d: string, n: number): string { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function offsetMin(tz: string, ms: number): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const g = (k: string) => +p.find((x) => x.type === k)!.value;
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ms) / 60000);
}
/** Local wall-clock time in a timezone as an ISO instant with offset, e.g. 2026-12-04T17:00:00+08:00. */
export function zonedIso(date: string, h: number, m: number, tz: string = DEFAULT_TZ): string {
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m);
  const off = offsetMin(tz, guess - offsetMin(tz, guess) * 60000), a = Math.abs(off), pad = (n: number) => String(n).padStart(2, '0');
  return `${date}T${pad(h)}:${pad(m)}:00${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
