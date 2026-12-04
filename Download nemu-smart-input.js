/*
 * Nemu Smart Task Interpreter
 * Drop-in, dependency-free task/note parser for a browser PWA.
 *
 * Add before app.js:
 *   <script src="./nemu-smart-input.js"></script>
 *
 * Main API:
 *   const result = NemuSmartInput.interpret("Submit report Friday 5pm https://example.com");
 *   const saved = NemuSmartInput.save(result.items[0]);
 *   await NemuSmartInput.enableNotifications();
 *   NemuSmartInput.startReminderMonitor();
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'nemu_tasks_v2';
  const DEFAULT_HOUR = 9;

  const pad = n => String(n).padStart(2, '0');
  const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const clone = x => JSON.parse(JSON.stringify(x));

  function cleanText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function safeUrl(raw) {
    if (!raw) return null;
    try {
      const u = new URL(raw);
      return ['https:', 'http:'].includes(u.protocol) ? u.href : null;
    } catch { return null; }
  }

  function extractUrls(text) {
    const matches = text.match(/https?:\/\/[^\s<>()]+/gi) || [];
    return matches.map(x => x.replace(/[.,;!?]+$/, '')).filter(safeUrl);
  }

  function parseClock(text) {
    let m = text.match(/\b(?:at|before|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (m) {
      let h = Number(m[1]), min = Number(m[2] || 0);
      const part = m[3].toLowerCase();
      if (h === 12) h = 0;
      if (part === 'pm') h += 12;
      if (h < 24 && min < 60) return { hour: h, minute: min, raw: m[0].trim() };
    }
    m = text.match(/\b(?:at|before|by)\s*(\d{1,2}):(\d{2})\b/i);
    if (m) {
      const h = Number(m[1]), min = Number(m[2]);
      if (h < 24 && min < 60) return { hour: h, minute: min, raw: m[0].trim() };
    }
    return null;
  }

  function parseDateTime(text, now = new Date()) {
    const lower = text.toLowerCase();
    const time = parseClock(text);
    const date = new Date(now);
    date.setSeconds(0, 0);
    let found = false;
    let precision = 'none';
    let raw = null;

    if (/\btoday\b/.test(lower)) {
      found = true; precision = 'day'; raw = 'today';
    } else if (/\btonight\b/.test(lower)) {
      found = true; precision = 'part_of_day'; raw = 'tonight';
      date.setHours(20, 0, 0, 0);
    } else if (/\btomorrow\b/.test(lower)) {
      date.setDate(date.getDate() + 1);
      found = true; precision = 'day'; raw = 'tomorrow';
    } else {
      const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
      const index = weekdays.findIndex(day => new RegExp(`\\b${day}\\b`, 'i').test(text));
      if (index >= 0) {
        let diff = (index - date.getDay() + 7) % 7;
        if (diff === 0) diff = 7;
        date.setDate(date.getDate() + diff);
        found = true; precision = 'day'; raw = weekdays[index];
      }
    }

    const numeric = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (numeric) {
      date.setFullYear(Number(numeric[1]), Number(numeric[2])-1, Number(numeric[3]));
      found = true; precision = 'day'; raw = numeric[0];
    }

    if (/\bmorning\b/i.test(text) && !time) { date.setHours(9,0,0,0); precision = 'part_of_day'; }
    else if (/\bafternoon\b/i.test(text) && !time) { date.setHours(14,0,0,0); precision = 'part_of_day'; }
    else if (/\bevening\b/i.test(text) && !time) { date.setHours(18,0,0,0); precision = 'part_of_day'; }
    else if (/\bnight\b/i.test(text) && !time) { date.setHours(20,0,0,0); precision = 'part_of_day'; }
    else if (time) { date.setHours(time.hour, time.minute, 0, 0); precision = 'exact'; raw = [raw, time.raw].filter(Boolean).join(' '); }
    else if (found) date.setHours(DEFAULT_HOUR,0,0,0);

    return {
      due: found || time ? isoLocal(date) : null,
      rawDue: found || time ? cleanText(raw || time?.raw) : null,
      precision,
      inferredTime: Boolean(found && !time && precision === 'day')
    };
  }

  function removeMetadata(text, urls) {
    let out = text;
    urls.forEach(url => { out = out.replace(url, ' '); });
    out = out
      .replace(/\b(remind me|please remind me|i need to|i have to|need to|remember to|don't forget to|dont forget to)\b/gi, ' ')
      .replace(/\b(today|tonight|tomorrow|morning|afternoon|evening|night)\b/gi, ' ')
      .replace(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, ' ')
      .replace(/\b(?:at|before|by)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, ' ')
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/[.;]+$/g, ' ');
    return cleanText(out);
  }

  function titleCaseAction(text) {
    let t = cleanText(text).replace(/^[-,:]+|[-,:]+$/g, '').trim();
    if (!t) return 'Untitled task';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return t.length > 100 ? `${t.slice(0, 97).trim()}...` : t;
  }

  function splitIndependentTasks(text) {
    // Conservative: split only obvious lists. Ordinary "and" stays a single task.
    const hasListSignal = /[,;].*\b(and|then)\b/i.test(text) || /\b(?:also|separately)\b/i.test(text);
    if (!hasListSignal) return [text];
    const parts = text.split(/\s*(?:;|,\s*(?=[a-z])|\b(?:and then|also)\b)\s*/i).map(cleanText).filter(Boolean);
    return parts.length >= 2 && parts.length <= 8 ? parts : [text];
  }

  function deriveBrief(original, title) {
    const sentences = original.split(/[.!?]+/).map(cleanText).filter(Boolean);
    if (sentences.length > 1) return sentences.slice(1).join('. ').slice(0, 500);
    const condition = original.match(/\b(if|after|once|when|because|so that|make sure)\b.+$/i);
    if (condition && cleanText(condition[0]).toLowerCase() !== title.toLowerCase()) return cleanText(condition[0]).slice(0, 500);
    return null;
  }

  function interpret(input, options = {}) {
    const source = cleanText(input);
    if (!source) return { interpretation: 'not_actionable', items: [], uncertainties: ['Enter a task or note.'], sourceText: '' };

    const urls = extractUrls(source);
    const segments = splitIndependentTasks(source);
    const globalDue = parseDateTime(source, options.now || new Date());

    const items = segments.map((segment, i) => {
      const localDue = parseDateTime(segment, options.now || new Date());
      const dueInfo = localDue.due ? localDue : globalDue;
      const stripped = removeMetadata(segment, urls);
      const task = titleCaseAction(stripped || segment.replace(urls[0] || '', ''));
      return {
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${i}-${Math.random().toString(16).slice(2)}`,
        type: options.type === 'note' ? 'note' : 'task',
        task,
        taskBrief: deriveBrief(segment, task),
        due: options.type === 'note' ? null : dueInfo.due,
        rawDue: options.type === 'note' ? null : dueInfo.rawDue,
        duePrecision: options.type === 'note' ? 'none' : dueInfo.precision,
        taskLink: urls[i] || (segments.length === 1 ? urls[0] : null) || null,
        reminderEnabled: options.type !== 'note' && Boolean(dueInfo.due),
        status: 'pending',
        createdAt: new Date().toISOString(),
        sourceText: segment,
        confidence: stripped ? 0.88 : 0.55
      };
    });

    const uncertainties = [];
    if (globalDue.inferredTime) uncertainties.push(`No exact time was provided. Nemu used ${pad(DEFAULT_HOUR)}:00 as the reminder time; ask the user to confirm it.`);
    if (!globalDue.due && options.type !== 'note') uncertainties.push('No due date was provided.');
    if (items.some(x => x.task === 'Untitled task')) uncertainties.push('A clear task title could not be extracted.');

    return {
      interpretation: items.length > 1 ? 'multiple_tasks' : 'single_task',
      items,
      uncertainties,
      sourceText: source
    };
  }

  function improveNote(input) {
    const source = cleanText(input);
    if (!source) return { title: 'Untitled note', body: '', tags: [] };
    const firstSentence = source.split(/[.!?]/)[0].trim();
    const title = titleCaseAction(firstSentence.split(' ').slice(0, 8).join(' '));
    const tags = [...new Set((source.match(/#[\p{L}\p{N}_-]+/gu) || []).map(x => x.slice(1).toLowerCase()))];
    return { title, body: source, tags, createdAt: new Date().toISOString() };
  }

  function load() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
    catch { return []; }
  }

  function save(item) {
    const tasks = load();
    const safe = clone(item);
    if (!safe.task || !cleanText(safe.task)) throw new Error('Task title is required.');
    safe.task = cleanText(safe.task);
    safe.taskBrief = cleanText(safe.taskBrief) || null;
    safe.taskLink = safeUrl(safe.taskLink);
    tasks.unshift(safe);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    window.dispatchEvent(new CustomEvent('nemu:task-saved', { detail: clone(safe) }));
    return safe;
  }

  function update(id, patch) {
    const tasks = load();
    const index = tasks.findIndex(x => x.id === id);
    if (index < 0) throw new Error('Task not found.');
    tasks[index] = { ...tasks[index], ...clone(patch), updatedAt: new Date().toISOString() };
    if (patch.taskLink !== undefined) tasks[index].taskLink = safeUrl(patch.taskLink);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    return clone(tasks[index]);
  }

  async function enableNotifications() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.requestPermission();
  }

  async function notify(item) {
    if (!('serviceWorker' in navigator) || Notification.permission !== 'granted') return false;
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(item.task, {
      body: item.taskBrief || (item.rawDue ? `Due ${item.rawDue}` : 'Ready when you are.'),
      icon: './icon.svg',
      badge: './icon.svg',
      tag: `nemu-${item.id}`,
      data: { id: item.id, url: item.taskLink || './' }
    });
    return true;
  }

  function checkDue() {
    const now = Date.now();
    load().forEach(item => {
      if (!item.reminderEnabled || item.notifiedAt || !item.due || item.status !== 'pending') return;
      const due = new Date(item.due).getTime();
      if (Number.isFinite(due) && due <= now) {
        notify(item).then(ok => { if (ok) update(item.id, { notifiedAt: new Date().toISOString() }); });
      }
    });
  }

  let monitor = null;
  function startReminderMonitor(intervalMs = 30000) {
    stopReminderMonitor();
    checkDue();
    monitor = setInterval(checkDue, Math.max(10000, intervalMs));
    return () => stopReminderMonitor();
  }
  function stopReminderMonitor() { if (monitor) clearInterval(monitor); monitor = null; }

  function formatPreview(item) {
    return {
      Task: item.task,
      'Task Brief': item.taskBrief || 'Not provided',
      Due: item.rawDue || item.due || 'No due date',
      'Task Link': item.taskLink || 'Not provided'
    };
  }

  window.NemuSmartInput = Object.freeze({
    interpret, improveNote, formatPreview,
    load, save, update,
    enableNotifications, notify,
    startReminderMonitor, stopReminderMonitor,
    version: '1.0.0'
  });
})();
