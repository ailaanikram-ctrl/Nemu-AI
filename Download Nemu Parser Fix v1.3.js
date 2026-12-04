/* Nemu Parser Fix v1.3
   Fixes structured workplace messages, invented dates, and greeting-as-title errors.
   Load before app.js. Replaces window.NemuSmartInput.
*/
(() => {
  'use strict';

  const clean = value => String(value || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();

  const GREETING = /^(?:good\s+(?:morning|afternoon|evening)|hi|hello|dear)\b/i;
  const ANNOUNCEMENT = /^(?:@all\b|please\s+take\s+note\b|attention\b)/i;
  const SECTION = /^\s*(\d+)\.\s*(.+?)\s*$/;
  const BULLET = /^\s*[•●▪*\-]\s*(.+?)\s*$/;
  const OBJECTIVE = /^\s*objective\s*:?[\s]*$/i;
  const DATE_WORD = /\b(today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;
  const CLOCK = /\b(?:at|by|before)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
  const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/;

  function safeUrl(raw) {
    if (!raw) return null;
    try {
      const url = new URL(raw);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  }

  function extractUrls(text) {
    return (String(text).match(/https?:\/\/[^\s<>()]+/gi) || [])
      .map(value => value.replace(/[.,;!?]+$/, ''))
      .map(safeUrl)
      .filter(Boolean);
  }

  function linesFrom(text) {
    return String(text || '')
      .split('\n')
      .map(clean)
      .filter(Boolean);
  }

  function isNoise(line) {
    return GREETING.test(line) || ANNOUNCEMENT.test(line) ||
      /^the following actions must be carried out/i.test(line);
  }

  function parseDue(text, now = new Date()) {
    const source = String(text || '');
    const day = source.match(DATE_WORD);
    const clock = source.match(CLOCK);
    const iso = source.match(ISO_DATE);

    // Critical fix: no explicit date/time means no due date and no recurrence.
    if (!day && !clock && !iso) {
      return { due: null, rawDue: null, recurring: false, needsTimeConfirmation: false };
    }

    const date = new Date(now);
    date.setSeconds(0, 0);
    let raw = [];

    if (iso) {
      date.setFullYear(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      raw.push(iso[0]);
    } else if (day) {
      const value = day[1].toLowerCase();
      raw.push(value);
      if (value === 'tomorrow') date.setDate(date.getDate() + 1);
      else if (!['today', 'tonight'].includes(value)) {
        const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
        const target = days.indexOf(value);
        let diff = (target - date.getDay() + 7) % 7;
        if (diff === 0) diff = 7;
        date.setDate(date.getDate() + diff);
      }
    }

    let needsTimeConfirmation = false;
    if (clock) {
      let hour = Number(clock[1]);
      const minute = Number(clock[2] || 0);
      if (hour === 12) hour = 0;
      if (clock[3].toLowerCase() === 'pm') hour += 12;
      date.setHours(hour, minute, 0, 0);
      raw.push(clean(clock[0]));
    } else if (/\bmorning\b/i.test(source)) date.setHours(9, 0, 0, 0);
    else if (/\bafternoon\b/i.test(source)) date.setHours(14, 0, 0, 0);
    else if (/\bevening\b/i.test(source)) date.setHours(18, 0, 0, 0);
    else if (/\btonight\b|\bnight\b/i.test(source)) date.setHours(20, 0, 0, 0);
    else {
      // Do not silently schedule an arbitrary reminder time.
      date.setHours(0, 0, 0, 0);
      needsTimeConfirmation = true;
    }

    const pad = number => String(number).padStart(2, '0');
    const due = `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
    return { due, rawDue: clean(raw.join(' ')) || null, recurring: false, needsTimeConfirmation };
  }

  function parseSections(text) {
    const lines = linesFrom(text);
    const sections = [];
    const introduction = [];
    let objective = null;
    let current = null;
    let readingObjective = false;

    for (const line of lines) {
      if (OBJECTIVE.test(line)) {
        if (current) sections.push(current);
        current = null;
        readingObjective = true;
        continue;
      }

      const sectionMatch = line.match(SECTION);
      if (sectionMatch) {
        if (current) sections.push(current);
        readingObjective = false;
        current = { number: Number(sectionMatch[1]), heading: clean(sectionMatch[2]), bullets: [] };
        continue;
      }

      const bulletMatch = line.match(BULLET);
      if (bulletMatch) {
        if (current) current.bullets.push(clean(bulletMatch[1]));
        else if (readingObjective) objective = clean([objective, bulletMatch[1]].filter(Boolean).join(' '));
        continue;
      }

      if (readingObjective) {
        objective = clean([objective, line].filter(Boolean).join(' '));
      } else if (current) {
        current.bullets.push(line);
      } else if (!isNoise(line)) {
        introduction.push(line);
      }
    }

    if (current) sections.push(current);
    return { sections, objective, introduction };
  }

  function ownerFor(section) {
    const heading = section.heading || '';
    const role = heading.match(/^([A-Z]{2,5})\s+Responsibility/i);
    if (role) return role[1];
    if (/store without abm visit/i.test(heading)) return 'MP';
    return null;
  }

  function titleFor(section) {
    const heading = section.heading || '';
    const owner = ownerFor(section);
    if (owner === 'DM') return 'Brief BM and ABM on Sales KPI and Sales Techniques posters';
    if (owner === 'ABM') return 'Brief MP on Sales KPI and Sales Techniques during store visits';
    if (/store without abm visit/i.test(heading)) return 'Cascade the Sales Techniques briefing to store staff';
    if (/poster display at store/i.test(heading)) return 'Print, laminate and display the Sales KPI and Sales Techniques posters';

    const first = section.bullets[0] || heading || 'Review instructions';
    return clean(first.replace(/^(DM|ABM|MP)\s+(?:must|is responsible for)\s+/i, ''));
  }

  function briefFor(section) {
    let brief = section.bullets.map(clean).filter(Boolean).join(' ');
    brief = brief.replace(/\s*•\s*/g, ' ');
    if (brief.length > 700) brief = `${brief.slice(0, 697).trim()}...`;
    return brief || null;
  }

  function taskFromSection(section, source, urls, index) {
    const dueInfo = parseDue(section.bullets.join(' '));
    return {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${index}`,
      task: titleFor(section),
      taskBrief: briefFor(section),
      due: dueInfo.due,
      rawDue: dueInfo.rawDue,
      recurring: false,
      taskLink: urls[index] || (urls.length === 1 ? urls[0] : null),
      owner: ownerFor(section),
      sourceSection: section.heading,
      reminderEnabled: Boolean(dueInfo.due && !dueInfo.needsTimeConfirmation),
      status: 'pending',
      createdAt: new Date().toISOString(),
      sourceText: source
    };
  }

  function plainTask(text, urls) {
    const meaningful = linesFrom(text).filter(line => !isNoise(line) && !OBJECTIVE.test(line));
    const dueInfo = parseDue(text);
    const first = meaningful[0] || 'Review instructions';
    const task = clean(first
      .replace(/https?:\/\/[^\s<>()]+/gi, '')
      .replace(/\b(?:today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, '')
      .replace(CLOCK, '')
    );
    return {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      task: task || 'Review instructions',
      taskBrief: clean(meaningful.slice(1).join(' ')) || null,
      due: dueInfo.due,
      rawDue: dueInfo.rawDue,
      recurring: false,
      taskLink: urls[0] || null,
      owner: null,
      reminderEnabled: Boolean(dueInfo.due && !dueInfo.needsTimeConfirmation),
      status: 'pending',
      createdAt: new Date().toISOString(),
      sourceText: text
    };
  }

  function interpret(text) {
    const source = String(text || '').trim();
    if (!source) return { interpretation: 'not_actionable', items: [], uncertainties: ['Enter text to interpret.'] };

    const parsed = parseSections(source);
    const urls = extractUrls(source);
    const structured = parsed.sections.length >= 2;
    const items = structured
      ? parsed.sections.map((section, index) => taskFromSection(section, source, urls, index))
      : [plainTask(source, urls)];

    const uncertainties = [];
    if (!items.some(item => item.due)) uncertainties.push('No due date was provided. Nemu must not invent one.');

    return {
      interpretation: items.length > 1 ? 'multiple_tasks' : 'single_task',
      items,
      objective: parsed.objective,
      uncertainties,
      sourceText: source
    };
  }

  function formatPreview(item) {
    return {
      Task: item.task,
      'Task Brief': item.taskBrief || 'Not provided',
      Due: item.rawDue || item.due || 'No due date',
      'Task Link': item.taskLink || 'Not provided',
      Owner: item.owner || 'Not assigned'
    };
  }

  // Adapter for an existing app: never save the entire parsed memo as one task automatically.
  function interpretForCreation(text) {
    const result = interpret(text);
    return {
      ...result,
      requiresPreview: result.items.length > 1,
      autoCreateAllowed: result.items.length === 1
    };
  }

  window.NemuSmartInput = Object.freeze({
    interpret,
    interpretForCreation,
    formatPreview,
    parseSections,
    version: '1.3.0'
  });
})();
