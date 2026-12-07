'use strict';
/* Nemu interpreter — satu enjin tunggal.
   Menggantikan 9 parser bertindih dari dump lama.
   Prinsip: JANGAN cipta tarikh, masa atau pautan yang tiada dalam teks asal. */

export const VERSION = '1.0.0';

/* ---------- kamus ---------- */

const DAYS = {
  sunday: 0, sun: 0, ahad: 0, monday: 1, mon: 1, isnin: 1,
  tuesday: 2, tue: 2, tues: 2, selasa: 2, wednesday: 3, wed: 3, rabu: 3,
  thursday: 4, thu: 4, thur: 4, khamis: 4, friday: 5, fri: 5, jumaat: 5,
  saturday: 6, sat: 6, sabtu: 6,
};

const MONTHS = {
  jan: 0, january: 0, januari: 0, feb: 1, february: 1, februari: 1,
  mar: 2, march: 2, mac: 2, apr: 3, april: 3, may: 4, mei: 4,
  jun: 5, june: 5, jul: 6, july: 6, julai: 6, aug: 7, august: 7, ogos: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, oktober: 9,
  nov: 10, november: 10, dec: 11, december: 11, dis: 11, disember: 11,
};

const VERBS_EN = ['submit', 'send', 'prepare', 'review', 'check', 'confirm', 'buy', 'pay', 'book',
  'call', 'email', 'update', 'complete', 'finish', 'calculate', 'record', 'monitor', 'collect',
  'upload', 'download', 'print', 'laminate', 'display', 'apply', 'register', 'attend', 'clean',
  'repair', 'replace', 'order', 'deliver', 'explain', 'guide', 'brief', 'conduct', 'train',
  'share', 'approve', 'schedule', 'verify', 'install', 'create', 'draft', 'publish', 'renew',
  'sign', 'arrange', 'inspect', 'count', 'reconcile', 'audit', 'escalate', 'cascade', 'follow up'];

const VERBS_MS = ['hantar', 'serah', 'sediakan', 'semak', 'sahkan', 'beli', 'bayar', 'tempah',
  'hubungi', 'kemas kini', 'siapkan', 'kira', 'rekod', 'pantau', 'ambil', 'muat naik', 'cetak',
  'lamina', 'pamer', 'mohon', 'daftar', 'hadir', 'bersihkan', 'baiki', 'ganti', 'pesan',
  'terangkan', 'bimbing', 'taklimat', 'latih', 'kongsi', 'luluskan', 'jadualkan', 'pastikan',
  'pasang', 'cipta', 'draf', 'terbitkan', 'perbaharui', 'tandatangan', 'susulan', 'buka', 'tutup'];

const VERBS = [...VERBS_EN, ...VERBS_MS].sort((a, b) => b.length - a.length);
const rx = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const VERB_RE = new RegExp('\\b(' + VERBS.map(rx).join('|') + ')\\b', 'i');
const VERB_ALL_RE = new RegExp('\\b(' + VERBS.map(rx).join('|') + ')\\b', 'gi');
const SEPARATOR_END = /(?:^|[,;]\s*|\s+(?:and|then|next|also|dan|kemudian|seterusnya|serta)\s+)$/i;

const NOISE_LINE = /^(?:good\s+(?:morning|afternoon|evening)|hi|hello|dear\b|salam\b|@all\b|please\s+take\s+note|attention\b|moving forward|thank you|thanks|regards|sila ambil maklum|untuk makluman|mulai sekarang|the following actions must be carried out)/i;
const NOISE_PREFIX = /^(?:please|kindly|tolong|sila)\s+/i;
const REMIND_PREFIX = /^(?:remind me to|remember to|don'?t forget to|i need to|i have to|need to|ingatkan saya untuk)\s+/i;
const ROLE_MUST = /^((?:[A-Z]{2,6}|manager|supervisor|staff|team|cashier|admin(?:istrator)?|pengurus|kakitangan|pasukan)(?:\s*(?:,|and|&|dan)\s*(?:[A-Z]{2,6}|staff|team))*)\s+(?:must|should|needs? to|is responsible for|perlu|mesti|hendaklah)\s+/i;
const PURPOSE = /\s+(?:to ensure|so that|in order to|untuk memastikan|supaya)\b[\s\S]*$/i;

const SECTION_RE = /^(\d{1,2})[.)]\s*(.+)$/;
const BULLET_RE = /^[-*\u2022\u25cf\u25aa]\s*(.+)$/;
const OBJECTIVE_RE = /^(?:objective|tujuan|matlamat)\s*:?\s*$/i;

const TIME_RE = /\b(?:at|by|before|pukul|jam)?\s*(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?|pagi|petang|malam)\b|\b(?:at|by|before|pukul|jam)\s+(\d{1,2}):([0-5]\d)\b/gi;
const EOD_RE = /\b(?:eod|end of day|hujung hari)\b/i;

const REPEATS = [
  [/\b(every day|daily|each day|setiap hari|harian)\b/i, 'Daily'],
  [/\b(every weekday|weekdays|hari bekerja)\b/i, 'Weekdays'],
  [/\b(every week|weekly|setiap minggu|mingguan)\b/i, 'Weekly'],
  [/\b(every month|monthly|setiap bulan|bulanan)\b/i, 'Monthly'],
  [/\b(every year|yearly|annually|setiap tahun|tahunan)\b/i, 'Yearly'],
];

const URGENT = /\b(urgent|asap|immediately|critical|now|segera|kritikal|secepat mungkin)\b/i;
const IMPORTANT = /\b(important|must|mandatory|deadline|due|penting|wajib|mesti|tarikh akhir)\b/i;
const RELAXED = /\b(no rush|whenever|when free|optional|someday|bila sempat|bila lapang)\b/i;

/* ---------- utiliti ---------- */

export function clean(value) {
  return String(value ?? '')
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const squash = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sentenceCase = (v) => (v ? v[0].toUpperCase() + v.slice(1) : v);

function lines(text) {
  return String(text || '').split('\n').map(squash).filter(Boolean);
}

function sentences(text) {
  return String(text || '')
    .split(/\n|(?<=[.!?])\s+/)
    .map((s) => squash(s).replace(/^[-*\u2022]\s*/, ''))
    .filter((s) => s.length > 2);
}

/** Buang pembuka sosial ("Dear MPs," / "Moving forward,") tetapi kekalkan tindakan selepasnya. */
function stripOpener(line) {
  let text = squash(line);
  for (let i = 0; i < 3; i += 1) {
    const next = text
      .replace(/^(?:dear\s+[^,.]{1,40}[,.]|hi\b[,.]?|hello\b[,.]?|salam\b[,.]?|@all\b[,.]?)\s*/i, '')
      .replace(/^(?:moving forward|going forward|effective (?:today|immediately)|mulai (?:sekarang|hari ini))\s*[,.]?\s*/i, '')
      .replace(/^(?:please\s+take\s+note|attention|sila ambil maklum|untuk makluman)\s*[,:.]?\s*/i, '')
      .replace(/^(?:the following actions must be carried out)\s*[,:.]?\s*/i, '');
    if (next === text) break;
    text = squash(next);
  }
  return text;
}

/** Baris tanpa tindakan selepas pembuka dibuang dibuang sepenuhnya. */
const isNoise = (line) => {
  const body = stripOpener(line);
  return !body || (NOISE_LINE.test(line) && !VERB_RE.test(body));
};

/** Ayat arahan bermula dengan kata kerja. Ini membezakan "Record the sale" (tindakan)
    daripada "Refer to the Daily Sales Record" (rujukan), di mana "record" ialah kata nama. */
function leadsWithAction(line) {
  const body = stripOpener(squash(line))
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(NOISE_PREFIX, '')
    .replace(REMIND_PREFIX, '')
    .replace(ROLE_MUST, '')
    .replace(/^(?:during|before|after|when|if|semasa|sebelum|selepas|apabila|jika)\b[^,]{0,40},\s*/i, '')
    .replace(/^(?:all\s+)?(?:managers?|supervisors?|staff|team|cashiers?|admin(?:istrators?)?|pengurus|kakitangan|pasukan)\s+/i, '')
    .replace(/^(?:[A-Z]{2,6}\s+)+/, '')
    .replace(/^(?:must|should|needs? to|perlu|mesti|hendaklah|kindly|tolong|sila)\s+/i, '');
  const first = body.split(/\s+/).slice(0, 2).join(' ');
  return VERB_RE.test(first);
}

/** Hanya frasa "tiada tindakan" yang jelas. Jangan tolak tugasan sebenar. */
const NO_ACTION_RE = /^(?:fyi\b|for your information\b|just (?:fyi|info)\b|no action (?:is )?(?:needed|required)\b|sekadar makluman\b|untuk makluman\b)/i;

/* ---------- masa dan tarikh ---------- */

export function parseTimes(text) {
  const source = String(text || '');
  const found = [];
  TIME_RE.lastIndex = 0;
  let m;
  while ((m = TIME_RE.exec(source)) !== null) {
    let hour;
    let minute;
    let meridiem = '';
    if (m[1] !== undefined) {
      hour = Number(m[1]);
      minute = Number(m[2] || 0);
      meridiem = (m[3] || '').toLowerCase().replace(/\./g, '');
    } else {
      hour = Number(m[4]);
      minute = Number(m[5]);
    }
    if (!Number.isFinite(hour) || hour > 23 || minute > 59) continue;
    if (['pm', 'petang', 'malam'].includes(meridiem) && hour < 12) hour += 12;
    if (['am', 'pagi'].includes(meridiem) && hour === 12) hour = 0;
    found.push({ hour, minute, label: squash(m[0]).replace(/^(?:at|by|before|pukul|jam)\s*/i, '') });
  }
  if (EOD_RE.test(source) && !found.some((t) => t.hour === 22)) {
    found.push({ hour: 22, minute: 0, label: '10:00 PM (EOD)' });
  }
  return [...new Map(found.map((t) => [`${t.hour}:${t.minute}`, t])).values()];
}

/** Hanya tarikh yang benar-benar disebut. Tiada sebutan = null. */
export function parseDate(text, now = new Date()) {
  const source = String(text || '');
  const lower = source.toLowerCase();
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  const none = { date: null, raw: null, origin: 'unknown', ambiguous: false };

  const iso = lower.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return { date: isoDate(d), raw: iso[0], origin: 'extracted', ambiguous: false };
  }

  if (/\b(day after tomorrow|lusa)\b/.test(lower)) {
    base.setDate(base.getDate() + 2);
    return { date: isoDate(base), raw: 'lusa', origin: 'extracted', ambiguous: false };
  }
  if (/\b(tomorrow|esok)\b/.test(lower)) {
    base.setDate(base.getDate() + 1);
    return { date: isoDate(base), raw: 'tomorrow', origin: 'extracted', ambiguous: false };
  }
  if (/\b(today|tonight|hari ini|malam ini)\b/.test(lower)) {
    return { date: isoDate(base), raw: 'today', origin: 'extracted', ambiguous: false };
  }

  for (const [name, index] of Object.entries(MONTHS)) {
    const dm = lower.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + name + '(?:\\s+(20\\d{2}))?\\b'));
    if (dm) {
      const year = Number(dm[2] || base.getFullYear());
      const d = new Date(year, index, Number(dm[1]));
      if (!dm[2] && d < base) d.setFullYear(year + 1);
      return { date: isoDate(d), raw: dm[0], origin: 'extracted', ambiguous: false };
    }
  }

  // "next week" / "minggu depan" terlalu kabur: jangan teka.
  if (/\b(next week|next month|minggu depan|bulan depan|sometime|nanti|kemudian|later|soon)\b/.test(lower)) {
    return { ...none, raw: lower.match(/\b(next week|next month|minggu depan|bulan depan|sometime|nanti|kemudian|later|soon)\b/)[0], origin: 'vague' };
  }

  for (const [name, dow] of Object.entries(DAYS)) {
    if (new RegExp('\\b(?:next\\s+)?' + name + '(?:\\s+depan)?\\b').test(lower)) {
      const d = new Date(base);
      const delta = (dow - d.getDay() + 7) % 7 || 7;
      d.setDate(d.getDate() + delta);
      return { date: isoDate(d), raw: name, origin: 'extracted', ambiguous: false };
    }
  }

  // 12/11 boleh jadi 12 Nov atau 11 Dis. Ambil d/m tetapi tandakan untuk disemak.
  const slash = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}))?\b/);
  if (slash) {
    const day = Number(slash[1]);
    const month = Number(slash[2]);
    if (day <= 31 && month <= 12) {
      const year = Number(slash[3] || base.getFullYear());
      const d = new Date(year, month - 1, day);
      if (!slash[3] && d < base) d.setFullYear(year + 1);
      return { date: isoDate(d), raw: slash[0], origin: 'inferred', ambiguous: day <= 12 && month <= 12 };
    }
  }

  return none;
}

function combine(dateStr, time) {
  try {
    if (!dateStr || !time) return null;

    // Validate time object
    if (typeof time.hour !== 'number' || typeof time.minute !== 'number') {
      console.error('[interpreter.js] combine: Invalid time object', time);
      return null;
    }

    if (time.hour < 0 || time.hour > 23 || time.minute < 0 || time.minute > 59) {
      console.error('[interpreter.js] combine: Time out of range', time);
      return null;
    }

    const [y, m, d] = dateStr.split('-').map(Number);

    // Validate date components
    if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) {
      console.error('[interpreter.js] combine: Invalid date components', { y, m, d });
      return null;
    }

    const date = new Date(y, m - 1, d, time.hour, time.minute, 0, 0);

    // Validate resulting date
    if (isNaN(date.getTime())) {
      console.error('[interpreter.js] combine: Invalid Date created', { y, m, d, time });
      return null;
    }

    return date.toISOString();
  } catch (error) {
    console.error('[interpreter.js] combine failed:', error);
    console.error('[interpreter.js] Error name:', error.name);
    console.error('[interpreter.js] Error message:', error.message);
    console.error('[interpreter.js] Error stack:', error.stack);
    console.error('[interpreter.js] Input:', { dateStr, time });
    return null;
  }
}

/* ---------- pengelasan ---------- */

function repeatOf(text) {
  for (const [re, label] of REPEATS) if (re.test(text)) return label;
  return 'Does not repeat';
}

function priorityOf(text, dueAt, now = new Date()) {
  let score = 1;
  if (URGENT.test(text)) score = 3;
  else if (IMPORTANT.test(text)) score = 2;
  if (RELAXED.test(text)) score = 0;
  if (dueAt) {
    const hours = (Date.parse(dueAt) - now.getTime()) / 36e5;
    if (hours < 0) score += 2;
    else if (hours <= 24) score += 1;
  }
  return ['Low', 'Medium', 'High', 'Critical', 'Critical', 'Critical'][Math.min(score, 5)];
}

function ownerOf(heading) {
  const h = String(heading || '');
  const role = h.match(/^([A-Z]{2,6})\s+(?:responsibility|responsibilities|tanggungjawab)/i);
  if (role) return role[1].toUpperCase();
  const must = h.match(ROLE_MUST);
  if (must) return squash(must[1]);
  if (/store without abm visit/i.test(h)) return 'MP';
  return null;
}

function checklistFor(text) {
  const out = [];
  if (/\b(refer|rujuk|record|sheet|source|rekod)\b/i.test(text)) out.push('Semak maklumat rujukan');
  if (/\b(target|sasaran)\b/i.test(text)) out.push('Pastikan sasaran betul');
  if (/\b(calculate|formula|balance|kira|baki)\b/i.test(text)) out.push('Kira dan sahkan hasil');
  if (/\b(submit|send|hantar|serah)\b/i.test(text)) out.push('Hantar kemas kini akhir');
  if (/\b(review|check|verify|semak|sahkan)\b/i.test(text)) out.push('Semak ketepatan');
  if (/\b(approve|approval|luluskan|kelulusan)\b/i.test(text)) out.push('Dapatkan kelulusan');
  return [...new Set(out)].slice(0, 5);
}

/* ---------- tajuk ---------- */

function stripTemporal(value) {
  return String(value || '')
    .replace(TIME_RE, ' ')
    .replace(/\b(?:and|,)?\s*(?:eod|end of day|hujung hari)\b/gi, ' ')
    .replace(/\b(today|tonight|tomorrow|day after tomorrow|hari ini|malam ini|esok|lusa)\b/gi, ' ')
    .replace(/\b(?:next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|fri|sat|ahad|isnin|selasa|rabu|khamis|jumaat|sabtu)(?:\s+depan)?\b/gi, ' ')
    .replace(/\b20\d{2}-\d{1,2}-\d{1,2}\b/g, ' ')
    .replace(/\b(every day|daily|setiap hari|harian|weekly|monthly|yearly|setiap minggu|setiap bulan)\b/gi, ' ');
}

export function toTitle(value, max = 80) {
  let text = stripOpener(squash(value))
    .replace(/^[-*\u2022\d.)\s]+/, '')
    .replace(NOISE_PREFIX, '')
    .replace(REMIND_PREFIX, '')
    .replace(ROLE_MUST, '')
    .replace(PURPOSE, '');
  text = stripTemporal(text);
  text = squash(text)
    .replace(/\b(?:must|should|needs? to|perlu|mesti|hendaklah)\b\s*/gi, '')
    .replace(/^(?:to\s+)?(?:ensure|make sure|pastikan)\s+/i, 'Confirm ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')   // kurungan yang jadi kosong selepas masa dibuang
    .replace(/\s*,(?=\s*,)/g, '')        // koma berturut
    .replace(/\s+([,.;:!?])/g, '$1');

  // Hujung ayat boleh tinggal ", and ." selepas masa dibuang. Kemas sampai stabil.
  for (let i = 0; i < 4; i += 1) {
    const next = squash(text)
      .replace(/[,:;.!…\s-]+$/, '')
      .replace(/\s+(?:and|then|next|also|or|dan|atau|kemudian|seterusnya|serta)$/i, '')
      .replace(/\s+(?:at|by|before|on|pukul|jam|pada)$/i, '');
    if (next === text) break;
    text = next;
  }
  text = squash(text);
  if (!text) return 'Review instructions';
  if (text.length > max) {
    const cut = text.slice(0, max + 1);
    const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf(','));
    text = (at > max * 0.5 ? cut.slice(0, at) : text.slice(0, max)).replace(/[,:;\s-]+$/, '') + '\u2026';
  }
  return sentenceCase(text);
}

function briefOf(value, max = 400) {
  const text = squash(String(value || '').replace(/^[-*\u2022\d.)\s]+/, ''));
  if (!text) return null;
  return text.length > max ? text.slice(0, max - 1).trim() + '\u2026' : text;
}

/* ---------- struktur input ---------- */

function parseSections(text) {
  const result = { sections: [], objective: null, intro: [] };
  let current = null;
  let inObjective = false;

  for (const line of lines(text)) {
    if (OBJECTIVE_RE.test(line)) {
      if (current) result.sections.push(current);
      current = null;
      inObjective = true;
      continue;
    }
    const section = line.match(SECTION_RE);
    if (section) {
      if (current) result.sections.push(current);
      current = { number: Number(section[1]), heading: squash(section[2]), bullets: [] };
      inObjective = false;
      continue;
    }
    const bullet = line.match(BULLET_RE);
    const body = bullet ? squash(bullet[1]) : line;
    if (inObjective) {
      result.objective = squash([result.objective, body].filter(Boolean).join(' '));
    } else if (current) {
      current.bullets.push(body);
    } else if (bullet) {
      result.sections.push({ number: result.sections.length + 1, heading: body, bullets: [], flat: true });
    } else if (!isNoise(line)) {
      result.intro.push(line);
    }
  }
  if (current) result.sections.push(current);
  return result;
}

/** Pecah satu baris yang mengandungi beberapa kata kerja tindakan.
    Hanya pecah apabila kata kerja dipisahkan oleh koma atau "dan"/"and", supaya
    "Buy milk and eggs" kekal satu tugasan. */
function splitClauses(line) {
  const text = squash(String(line || '').replace(PURPOSE, ''));
  VERB_ALL_RE.lastIndex = 0;
  const verbs = [...text.matchAll(VERB_ALL_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  if (verbs.length < 2) return [text];

  const starts = [verbs[0].start];
  for (let i = 1; i < verbs.length; i += 1) {
    const between = text.slice(verbs[i - 1].end, verbs[i].start);
    if (SEPARATOR_END.test(between)) starts.push(verbs[i].start);
  }
  if (starts.length < 2) return [text];

  const parts = [];
  for (let i = 0; i < starts.length; i += 1) {
    const part = text.slice(starts[i], starts[i + 1] ?? text.length)
      .replace(/^[,;\s]+/, '')
      .replace(/[,;\s]+(?:and|then|next|also|dan|kemudian|seterusnya|serta)?[,;\s]*$/i, '')
      .trim();
    if (part.length > 2) parts.push(part);
  }
  if (!parts.length) return [text];

  // "Print and laminate the poster" -> bahagian pertama hanya kata kerja tunggal tanpa objek.
  // Pinjam objek daripada klausa berikutnya supaya tajuk masih bermakna.
  const objectOf = (clause) => squash(String(clause).replace(VERB_RE, '')).replace(/^(?:it|them|this|that|ini|itu)\b/i, '').trim();
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!objectOf(parts[i])) {
      const borrowed = objectOf(parts[i + 1]);
      if (borrowed) parts[i] = `${parts[i].trim()} ${borrowed}`;
    }
  }
  return parts;
}

/* ---------- API utama ---------- */

function buildTask(input) {
  const { source, titleSource, brief, owner, now, globalDate, time, timeLabel } = input;
  const local = parseDate(titleSource || source, now);
  let date = local.date || globalDate.date;
  let dateRaw = local.date ? local.raw : globalDate.raw;
  let dateOrigin = local.date ? local.origin : globalDate.origin;
  const warnings = [];

  // Jam tanpa tarikh: ambil hari ini, atau esok jika jam itu sudah lepas. Ini anggapan, bukan fakta.
  if (!date && time) {
    const candidate = new Date(now);
    candidate.setHours(time.hour, time.minute, 0, 0);
    if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
    date = isoDate(candidate);
    dateRaw = dateRaw || (candidate.getDate() === now.getDate() ? 'today' : 'tomorrow');
    dateOrigin = 'inferred';
    warnings.push('Hanya jam diberi, tiada hari. Nemu andaikan hari terdekat. Sahkan jika perlu.');
  }

  const dueAt = combine(date, time);
  const text = `${titleSource || ''} ${source}`;

  if (!date && !time) warnings.push('Tiada tarikh atau masa dalam teks. Nemu tidak menciptanya.');
  if (date && !time) warnings.push('Ada tarikh tetapi tiada masa. Peringatan guna masa lalai anda.');
  if ((local.ambiguous || globalDate.ambiguous) && date) warnings.push(`"${dateRaw}" boleh bermaksud dua tarikh berbeza. Sahkan dahulu.`);
  if (globalDate.origin === 'vague' && !date) warnings.push(`"${globalDate.raw}" terlalu kabur untuk ditetapkan. Pilih tarikh sebenar.`);

  let title = toTitle(titleSource || source);
  if (timeLabel) title += ' \u00b7 ' + timeLabel;

  return {
    id: (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`),
    title,
    brief: brief || null,
    owner: owner || null,
    dueDate: date,
    dueAt,
    rawDue: squash([dateRaw, timeLabel].filter(Boolean).join(' ')) || null,
    dateOrigin,
    repeat: repeatOf(text),
    priority: priorityOf(text, dueAt, now),
    checklist: checklistFor(`${titleSource || ''} ${brief || ''} ${source}`),
    labels: [...String(text).matchAll(/#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1]),
    warnings,
    sourceText: source,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
}

export function understand(raw, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const source = clean(raw);
  if (!source) {
    return { tasks: [], objective: null, warnings: ['Masukkan teks dahulu.'], needsReview: true, shape: 'empty', source: '' };
  }

  const parsed = parseSections(source);
  const globalDate = parseDate(source, now);
  const tasks = [];
  let shape = 'single';

  if (parsed.sections.length >= 2) {
    shape = 'structured';
    for (const section of parsed.sections) {
      const body = section.bullets.join('. ');
      const titleSource = section.flat || !section.bullets.length ? section.heading : (section.bullets[0] || section.heading);
      const owner = ownerOf(section.heading);
      const times = parseTimes(`${section.heading} ${body}`);
      const scope = `${section.heading}. ${body}`.trim();
      if (times.length > 1) {
        for (const time of times) {
          tasks.push(buildTask({ source: scope, titleSource, brief: briefOf(body || section.heading), owner, now, globalDate, time, timeLabel: time.label }));
        }
      } else {
        tasks.push(buildTask({ source: scope, titleSource, brief: briefOf(body || null), owner, now, globalDate, time: times[0] || null, timeLabel: null }));
      }
    }
  } else {
    const meaningful = sentences(source)
      .filter((line) => !isNoise(line) && !OBJECTIVE_RE.test(line))
      .map(stripOpener)
      .filter(Boolean);
    // Utamakan baris yang benar-benar mengandungi tindakan sebagai tajuk.
    const actionFirst = meaningful.filter(leadsWithAction);
    if (actionFirst.length) {
      const index = meaningful.indexOf(actionFirst[0]);
      if (index > 0) meaningful.splice(index, 1), meaningful.unshift(actionFirst[0]);
    }
    const head = meaningful[0] || source;
    const clauses = splitClauses(head).filter((c) => VERB_RE.test(c));
    const times = parseTimes(source);
    const support = briefOf(meaningful.slice(1).join('. '));

    // Beberapa ayat, masing-masing dengan tindakan sendiri: setiap satu tugasan berasingan.
    const standalone = meaningful.filter(leadsWithAction);
    if (standalone.length > 1) {
      shape = 'multi';
      for (const line of standalone) {
        for (const clause of splitClauses(line).filter((c) => VERB_RE.test(c))) {
          const localTimes = parseTimes(clause);
          const localDate = parseDate(clause, now);
          tasks.push(buildTask({
            source: line,
            titleSource: clause,
            brief: null,
            owner: ownerOf(line),
            now,
            globalDate: localDate.date ? localDate : { date: null, raw: null, origin: 'unknown', ambiguous: false },
            time: localTimes[0] || null,
            timeLabel: null,
          }));
        }
      }
    } else if (clauses.length > 1) {
      shape = 'multi';
      for (const clause of clauses) {
        const localTimes = parseTimes(clause);
        tasks.push(buildTask({ source, titleSource: clause, brief: support, owner: ownerOf(head), now, globalDate, time: localTimes[0] || (times.length === 1 ? times[0] : null), timeLabel: null }));
      }
    } else if (times.length > 1) {
      shape = 'checkpoints';
      for (const time of times) {
        tasks.push(buildTask({ source, titleSource: head, brief: support, owner: ownerOf(head), now, globalDate, time, timeLabel: time.label }));
      }
    } else {
      tasks.push(buildTask({ source, titleSource: head, brief: support, owner: ownerOf(head), now, globalDate, time: times[0] || null, timeLabel: null }));
    }
  }

  // Teks tanpa kata kerja tindakan bukan tugasan. Katakan begitu, jangan cipta tugasan palsu.
  if (tasks.length === 1 && NO_ACTION_RE.test(stripOpener(source)) && !parseTimes(source).length && !globalDate.date) {
    return {
      tasks: [],
      objective: parsed.objective,
      warnings: ['Nemu tidak nampak tindakan dalam teks ini. Simpan sebagai nota atau tulis apa yang perlu dibuat.'],
      needsReview: true,
      shape: 'note',
      source,
    };
  }

  const warnings = [...new Set(tasks.flatMap((t) => t.warnings))];
  return {
    tasks,
    objective: parsed.objective,
    warnings,
    needsReview: tasks.some((t) => t.warnings.length > 0),
    shape,
    source,
  };
}

/* ---------- jam penggera kalendar (.ics) ---------- */

const icsEscape = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const icsStamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

const RRULE = {
  Daily: 'RRULE:FREQ=DAILY',
  Weekdays: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  Weekly: 'RRULE:FREQ=WEEKLY',
  Monthly: 'RRULE:FREQ=MONTHLY',
  Yearly: 'RRULE:FREQ=YEARLY',
};

export function toICS(task, options = {}) {
  const at = task.dueAt || (task.dueDate ? combine(task.dueDate, { hour: 9, minute: 0 }) : null);
  if (!at) return null;
  const start = new Date(at);
  const end = new Date(start.getTime() + 30 * 60000);
  const alarm = Number(options.alarmMinutes ?? task.alarmMinutes ?? 15);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nemu//Task Alarm//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${task.id}@nemu.local`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsEscape(task.title)}`,
    `DESCRIPTION:${icsEscape(task.brief || task.sourceText || '')}`,
    RRULE[task.repeat] || '',
    'BEGIN:VALARM', 'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('Nemu: ' + task.title)}`,
    `TRIGGER:${alarm > 0 ? '-PT' + alarm + 'M' : 'PT0M'}`,
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n') + '\r\n';
}

export function nextOccurrence(iso, repeat) {
  try {
    console.log('[interpreter.js] nextOccurrence called:', { iso, repeat });

    if (!iso || !RRULE[repeat]) {
      console.log('[interpreter.js] nextOccurrence: No iso or invalid repeat');
      return null;
    }

    // Validate ISO string
    if (typeof iso !== 'string' || iso.length < 10) {
      console.error('[interpreter.js] nextOccurrence: Invalid iso string', iso);
      return null;
    }

    const d = new Date(iso);

    // Validate parsed date
    if (isNaN(d.getTime())) {
      console.error('[interpreter.js] nextOccurrence: Invalid Date from iso', iso);
      return null;
    }

    console.log('[interpreter.js] nextOccurrence: Base date:', d.toISOString());

    if (repeat === 'Daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'Weekdays') {
      do {
        d.setDate(d.getDate() + 1);
      } while (d.getDay() === 0 || d.getDay() === 6);
    }
    else if (repeat === 'Weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'Monthly') d.setMonth(d.getMonth() + 1);
    else if (repeat === 'Yearly') d.setFullYear(d.getFullYear() + 1);

    // Validate result
    if (isNaN(d.getTime())) {
      console.error('[interpreter.js] nextOccurrence: Invalid Date after calculation');
      return null;
    }

    const result = d.toISOString();
    console.log('[interpreter.js] nextOccurrence result:', result);
    return result;
  } catch (error) {
    console.error('[interpreter.js] nextOccurrence failed:', error);
    console.error('[interpreter.js] Error name:', error.name);
    console.error('[interpreter.js] Error message:', error.message);
    console.error('[interpreter.js] Error stack:', error.stack);
    console.error('[interpreter.js] Input:', { iso, repeat });
    return null;
  }
}
