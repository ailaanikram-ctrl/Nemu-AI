// Offline interpretation (blueprint 7). Pure and deterministic: no AI, no network, no side effects.
// Rules: never invent a date, time or link; keep the user's words as sourceText; unclear dates become a question.
import { DEFAULT_TZ, addDays, dateInZone, isValidDate, weekdayOf, zonedIso } from '../utils/dates.ts';
import { fact, none } from './types.ts';
import type { Candidate, Clarification, InterpretationResult } from './types.ts';
import { classify } from './capture-classifier.ts';

const MONTHS: Record<string, number> = { jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, mac: 3, apr: 4, april: 4, may: 5, mei: 5, jun: 6, june: 6, jul: 7, july: 7, julai: 7,
  aug: 8, august: 8, ogos: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12, dis: 12, disember: 12 };
const WEEKDAYS: Record<string, number> = { sunday: 0, sun: 0, ahad: 0, monday: 1, mon: 1, isnin: 1, tuesday: 2, tue: 2, tues: 2, selasa: 2, wednesday: 3, wed: 3, rabu: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, khamis: 4, friday: 5, fri: 5, jumaat: 5, saturday: 6, sat: 6, sabtu: 6 };
const alt = (o: Record<string, number>) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const MONTH_RE = alt(MONTHS), WD_RE = alt(WEEKDAYS);
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const UNRESOLVED = new RegExp(`\\b(next (?:week|month|${WD_RE})|this week|end of (?:the )?(?:month|week|year)|soon|sometime|later|minggu depan|bulan depan|hujung bulan|hujung minggu|nanti)\\b`, 'i');
const pad = (n: number) => String(n).padStart(2, '0');

interface When { date: string | null; dateSource: string | null; dateOrigin: 'extracted' | 'inferred'; ambiguous: { a: number; b: number } | null; unresolved: string | null;
  hh: number | null; mm: number; timeSource: string | null; used: string[] }

/** Next occurrence of day/month on or after today (year omitted), or the given year. */
function dm(d: number, mo: number, y: number | undefined, today: string): string | null {
  const year = y === undefined ? +today.slice(0, 4) : y < 100 ? 2000 + y : y;
  let s = `${year}-${pad(mo)}-${pad(d)}`; if (!isValidDate(s)) return null;
  if (y === undefined && s < today) { s = `${year + 1}-${pad(mo)}-${pad(d)}`; if (!isValidDate(s)) return null; }
  return s;
}
export function parseWhen(text: string, today: string): When {
  const w: When = { date: null, dateSource: null, dateOrigin: 'extracted', ambiguous: null, unresolved: null, hh: null, mm: 0, timeSource: null, used: [] };
  const take = (d: string | null, src: string) => { if (d) { w.date = d; w.dateSource = src; w.used.push(src); } return !!d; };
  let m: RegExpExecArray | null;
  if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text)) && isValidDate(m[0])) take(m[0], m[0]);
  else if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\b(?:\\s+(\\d{4}))?`, 'i').exec(text)) && take(dm(+m[1], MONTHS[m[2].toLowerCase()], m[3] ? +m[3] : undefined, today), m[0])) { /* d Month */ }
  else if ((m = new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'i').exec(text)) && take(dm(+m[2], MONTHS[m[1].toLowerCase()], m[3] ? +m[3] : undefined, today), m[0])) { /* Month d */ }
  else if ((m = /\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/.exec(text)) && take(dm(+m[1], +m[2], m[3] ? +m[3] : undefined, today), m[0])) {
    // Malaysia reads day/month. If both could be a month, ask instead of guessing (a wrong deadline is a serious mistake).
    if (+m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]) { w.ambiguous = { a: +m[1], b: +m[2] }; w.dateOrigin = 'inferred'; }
  } else if ((m = /\b(day after tomorrow|tomorrow|tonight|today|esok|lusa|hari ini|malam ini)\b/i.exec(text))) {
    const k = m[1].toLowerCase(); take(addDays(today, /tomorrow$|esok/.test(k) && k !== 'day after tomorrow' ? 1 : /day after|lusa/.test(k) ? 2 : 0), m[0]);
  } else if (!UNRESOLVED.test(text) && (m = new RegExp(`\\b(${WD_RE})\\b`, 'i').exec(text))) {
    const diff = ((WEEKDAYS[m[1].toLowerCase()] - weekdayOf(today) + 7) % 7) || 7; take(addDays(today, diff), m[0]); // upcoming day, never today
  }
  if (!w.date) { const u = UNRESOLVED.exec(text); if (u) w.unresolved = u[0]; }

  const pm = (h: number, part: string | undefined) => { const p = (part ?? '').toLowerCase().replace(/\s/g, '');
    if (p === 'pagi') return h === 12 ? 0 : h; if (p === 'petang') return h < 12 ? h + 12 : h; if (p === 'malam') return h === 12 ? 0 : h < 12 ? h + 12 : h;
    if (p === 'tengahhari') return h === 12 ? 12 : h < 6 ? h + 12 : h; return h; };
  let t: RegExpExecArray | null;
  if ((t = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(text)) && +t[1] >= 1 && +t[1] <= 12) { w.hh = (+t[1] % 12) + (/pm/i.test(t[3]) ? 12 : 0); w.mm = +(t[2] ?? 0); }
  else if ((t = /\b(?:pukul|jam)\s*(\d{1,2})(?:[:.](\d{2}))?(?:\s*(pagi|tengah ?hari|petang|malam))?\b/i.exec(text)) && +t[1] <= 23) { w.hh = pm(+t[1], t[3]); w.mm = +(t[2] ?? 0); }
  else if ((t = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(pagi|petang|malam)\b/i.exec(text)) && +t[1] >= 1 && +t[1] <= 12) { w.hh = pm(+t[1], t[3]); w.mm = +(t[2] ?? 0); }
  else if ((t = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text))) { w.hh = +t[1]; w.mm = +t[2]; }
  if (t && w.hh !== null) { w.timeSource = t[0]; w.used.push(t[0]); }
  if (w.hh !== null && !w.date) { w.date = today; w.dateSource = w.timeSource; w.dateOrigin = 'inferred'; } // time with no day: assume today, but only as an inference
  return w;
}

export function splitCapture(text: string): string[] {
  const lines = text.split(/\r?\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((l) => l.length >= 2);
  if (lines.length >= 2) return lines.slice(0, 20);
  const one = lines[0] ?? text.trim();
  if (!/[.!?]\s+\S/.test(one) && !one.includes('?')) {
    const parts = one.split(/\s*(?:,|;|\bdan\b|\band\b)\s*/i).map((s) => s.trim()).filter((s) => s.length >= 3);
    if (parts.length >= 3) return parts.slice(0, 20);
  }
  return [one];
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function cleanTitle(text: string, used: string[]): { title: string; brief: string | null } {
  let s = text; for (const u of used) s = s.replace(u, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const parts = s.split(/(?<=[.!?])\s+/);
  const trim = (x: string) => x.replace(/[\s,;:.!?-]+$/, '').replace(/\b(by|on|at|before|due|pada|sebelum|menjelang|pukul|jam|untuk|for)\s*$/i, '').replace(/[\s,;:.!?-]+$/, '').replace(/^[\s,;:.-]+/, '').trim();
  const title = trim(parts[0] ?? '') || text.replace(/\s+/g, ' ').trim();
  return { title: cap(title).slice(0, 120), brief: parts.slice(1).join(' ').trim().slice(0, 240) || null };
}

export function interpretOffline(text: string, opts: { now: Date; tz?: string }): InterpretationResult {
  const tz = opts.tz ?? DEFAULT_TZ, today = dateInZone(opts.now, tz);
  const candidates: Candidate[] = [], issues: Clarification[] = [], unknowns = new Set<string>();
  for (const part of splitCapture(text)) {
    const lm = /\bhttps?:\/\/[^\s<>"']+/i.exec(part); // only http(s): javascript: and other schemes are never extracted
    const link = lm ? lm[0].replace(/[.,;:!?)]+$/, '') : null;
    const body = lm ? part.replace(lm[0], ' ').replace(/\s+/g, ' ').trim() : part.trim();
    const when = parseWhen(body, today);
    const cls = classify(body, { hasLink: !!link, hasExplicitTime: when.hh !== null, hasDate: !!when.date });
    const idx = candidates.length;
    const date = when.date ? fact(when.date, when.dateOrigin, when.dateSource) : none();
    const at = when.date && when.hh !== null ? fact(zonedIso(when.date, when.hh, when.mm, tz), when.dateOrigin, when.timeSource) : none();
    const dated = cls.type === 'commitment' || cls.type === 'event' || cls.type === 'waiting_item';
    const { title, brief } = dated ? cleanTitle(body, when.used) : cleanTitle(body, []);
    candidates.push({ type: cls.type, title: cls.type === 'waiting_item' ? fact(`Waiting for ${cls.waitingFor}`.slice(0, 120), 'extracted', body) : fact(title || body.slice(0, 120) || 'Link', 'extracted', body),
      brief: brief ? fact(brief) : none(), deadlineDate: dated ? date : none(), deadlineAt: dated ? at : none(), link: link ? fact(link, 'extracted', link) : none(),
      waitingFor: cls.waitingFor ? fact(cls.waitingFor, 'extracted', body) : none(), requiresConfirmation: true });
    if (cls.suggestedTitle) { // suggestion from a worry: separate, flagged as suggested
      candidates.push({ type: 'commitment', title: fact(cls.suggestedTitle, 'suggested', body), brief: none(), deadlineDate: none(), deadlineAt: none(), link: none(), waitingFor: none(), requiresConfirmation: true });
    }
    if (dated) {
      if (when.ambiguous) issues.push({ kind: 'date_format', severity: 'serious', candidateIndex: idx, sourceText: when.dateSource ?? '',
        question: `Does "${when.dateSource}" mean ${when.ambiguous.a} ${MONTH_NAMES[when.ambiguous.b - 1]} or ${when.ambiguous.b} ${MONTH_NAMES[when.ambiguous.a - 1]}?` });
      else if (when.unresolved) issues.push({ kind: 'deadline', severity: 'blocking', candidateIndex: idx, sourceText: when.unresolved, question: `Which day do you mean by "${when.unresolved}"?` });
      if (cls.type !== 'event') unknowns.add('estimate');
      if (!when.date) unknowns.add('deadline');
    }
  }
  // At most one blocking question, plus a second only when it prevents a serious mistake (blueprint 7).
  const first = issues[0], second = issues.slice(1).find((i) => i.severity === 'serious');
  return { candidates, clarifications: [first, second].filter((x): x is Clarification => !!x), unknowns: [...unknowns] };
}
