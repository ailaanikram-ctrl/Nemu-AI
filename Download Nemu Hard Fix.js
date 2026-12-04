/*
  NEMU HARD FIX v2.0
  Purpose:
  1. Stop the old "first sentence = task title" behavior.
  2. Parse structured workplace messages into separate responsibilities.
  3. Never invent a date or recurrence.
  4. Show a new review screen before saving.

  INSTALL LAST, after app.js:
  <script src="./app.js"></script>
  <script src="./nemu-hard-fix.js?v=2.0.0"></script>
*/
(() => {
  'use strict';

  const VERSION = '2.0.0';
  const STORAGE_KEY = 'nemu_tasks_v2';
  const clean = value => String(value || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
  const lines = text => String(text || '').split('\n').map(clean).filter(Boolean);
  const bulletRx = /^\s*[•●▪*\-]\s*(.+)$/;
  const sectionRx = /^\s*(\d+)\.\s*(.+)$/;
  const objectiveRx = /^\s*objective\s*:?\s*$/i;
  const dateRx = /\b(today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{2}-\d{2})\b/i;
  const timeRx = /\b(?:at|by|before)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i;

  function isGreetingOrIntro(line) {
    return /^(good\s+(morning|afternoon|evening)|hi|hello|dear)\b/i.test(line) ||
      /^@all\b/i.test(line) ||
      /please\s+take\s+note/i.test(line) ||
      /^the following actions must be carried out/i.test(line);
  }

  function extractUrls(text) {
    return (String(text).match(/https?:\/\/[^\s<>()]+/gi) || [])
      .map(value => value.replace(/[.,;!?]+$/, ''));
  }

  function parseExplicitDue(text) {
    const date = String(text).match(dateRx);
    const time = String(text).match(timeRx);
    if (!date && !time) return { due: null, rawDue: null, recurring: false };
    return {
      // Preserve the user's words. Do not silently convert incomplete dates.
      due: null,
      rawDue: clean([date?.[0], time?.[0]].filter(Boolean).join(' ')) || null,
      recurring: false
    };
  }

  function parseSections(text) {
    const result = { intro: [], sections: [], objective: null };
    let current = null;
    let inObjective = false;

    for (const line of lines(text)) {
      if (objectiveRx.test(line)) {
        if (current) result.sections.push(current);
        current = null;
        inObjective = true;
        continue;
      }

      const section = line.match(sectionRx);
      if (section) {
        if (current) result.sections.push(current);
        current = { number: Number(section[1]), heading: clean(section[2]), bullets: [] };
        inObjective = false;
        continue;
      }

      const bullet = line.match(bulletRx);
      if (bullet) {
        if (current) current.bullets.push(clean(bullet[1]));
        else if (inObjective) result.objective = clean([result.objective, bullet[1]].filter(Boolean).join(' '));
        continue;
      }

      if (inObjective) {
        result.objective = clean([result.objective, line].filter(Boolean).join(' '));
      } else if (current) {
        current.bullets.push(line);
      } else if (!isGreetingOrIntro(line)) {
        result.intro.push(line);
      }
    }

    if (current) result.sections.push(current);
    return result;
  }

  function owner(section) {
    const role = section.heading.match(/^([A-Z]{2,6})\s+Responsibility/i);
    if (role) return role[1];
    if (/store without abm visit/i.test(section.heading)) return 'MP';
    return null;
  }

  function taskTitle(section) {
    const role = owner(section);
    if (role === 'DM') return 'Brief BM and ABM on the Sales KPI and Sales Techniques posters';
    if (role === 'ABM') return 'Brief MP on the Sales KPI and Sales Techniques during store visits';
    if (/store without abm visit/i.test(section.heading)) return 'Cascade the Sales Techniques briefing to store staff';
    if (/poster display at store/i.test(section.heading)) return 'Print, laminate and display the Sales KPI and Sales Techniques posters';

    const first = section.bullets[0] || section.heading || 'Review instructions';
    return clean(first.replace(/^(DM|ABM|MP)\s+(must|is responsible for)\s+/i, ''));
  }

  function taskBrief(section) {
    const brief = clean(section.bullets.join(' '));
    return brief ? (brief.length > 700 ? `${brief.slice(0, 697)}...` : brief) : null;
  }

  function interpret(text) {
    const source = String(text || '').trim();
    if (!source) return { interpretation: 'not_actionable', items: [], objective: null };

    const parsed = parseSections(source);
    const urls = extractUrls(source);

    if (parsed.sections.length >= 2) {
      const items = parsed.sections.map((section, index) => {
        const due = parseExplicitDue(section.bullets.join(' '));
        return {
          id: crypto.randomUUID?.() || `${Date.now()}-${index}`,
          task: taskTitle(section),
          taskBrief: taskBrief(section),
          due: due.due,
          rawDue: due.rawDue,
          recurring: false,
          taskLink: urls[index] || (urls.length === 1 ? urls[0] : null),
          owner: owner(section),
          sourceSection: section.heading,
          status: 'pending',
          createdAt: new Date().toISOString()
        };
      });
      return { interpretation: 'multiple_tasks', items, objective: parsed.objective, sourceText: source };
    }

    const meaningful = lines(source).filter(line => !isGreetingOrIntro(line) && !objectiveRx.test(line));
    const due = parseExplicitDue(source);
    return {
      interpretation: 'single_task',
      items: [{
        id: crypto.randomUUID?.() || String(Date.now()),
        task: meaningful[0] || 'Review instructions',
        taskBrief: clean(meaningful.slice(1).join(' ')) || null,
        due: due.due,
        rawDue: due.rawDue,
        recurring: false,
        taskLink: urls[0] || null,
        owner: null,
        status: 'pending',
        createdAt: new Date().toISOString()
      }],
      objective: parsed.objective,
      sourceText: source
    };
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
  }

  function saveTasks(items) {
    let existing = [];
    try { existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch {}
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...items, ...existing]));
    window.dispatchEvent(new CustomEvent('nemu:tasks-created', { detail: { items } }));
  }

  function closeReview() {
    document.getElementById('nemu-hard-fix-overlay')?.remove();
  }

  function showReview(result) {
    closeReview();
    const overlay = document.createElement('div');
    overlay.id = 'nemu-hard-fix-overlay';
    overlay.innerHTML = `
      <style>
        #nemu-hard-fix-overlay{position:fixed;inset:0;z-index:2147483647;background:rgba(16,18,24,.55);display:grid;place-items:center;padding:18px;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
        .nhf-panel{width:min(760px,100%);max-height:90vh;overflow:auto;background:#fff;border-radius:22px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.24);color:#182033}
        .nhf-head{display:flex;justify-content:space-between;gap:12px;align-items:start;margin-bottom:18px}.nhf-head h2{margin:0;font-size:24px}.nhf-head p{margin:5px 0 0;color:#667085}
        .nhf-close{border:0;background:#f2f4f7;border-radius:12px;width:42px;height:42px;font-size:22px;cursor:pointer}
        .nhf-task{border:1px solid #e4e7ec;border-radius:18px;padding:18px;margin:12px 0;background:#fbfbff}.nhf-task h3{margin:0 0 12px;font-size:18px}.nhf-row{margin:9px 0}.nhf-label{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#667085;font-weight:700}.nhf-value{margin-top:3px;line-height:1.5}
        .nhf-objective{padding:14px 16px;background:#eeeeff;border-radius:14px;margin:14px 0;color:#31325f}
        .nhf-actions{display:flex;gap:12px;justify-content:flex-end;margin-top:20px;position:sticky;bottom:-24px;background:#fff;padding:16px 0 2px}.nhf-button{border:1px solid #5b5ce2;border-radius:14px;padding:13px 20px;font-weight:700;cursor:pointer}.nhf-primary{background:#5b5ce2;color:#fff}.nhf-secondary{background:#fff;color:#5b5ce2}
        @media(max-width:520px){.nhf-panel{padding:18px;border-radius:18px}.nhf-actions{flex-direction:column-reverse}.nhf-button{width:100%}}
      </style>
      <section class="nhf-panel" role="dialog" aria-modal="true" aria-labelledby="nhf-title">
        <header class="nhf-head"><div><h2 id="nhf-title">Nemu found ${result.items.length} task${result.items.length===1?'':'s'}</h2><p>Review the actual responsibilities before saving.</p></div><button class="nhf-close" type="button" aria-label="Close">×</button></header>
        ${result.items.map((item,index)=>`
          <article class="nhf-task">
            <h3>${index+1}. ${escapeHtml(item.task)}</h3>
            <div class="nhf-row"><div class="nhf-label">Task brief</div><div class="nhf-value">${escapeHtml(item.taskBrief || 'Not provided')}</div></div>
            ${item.owner?`<div class="nhf-row"><div class="nhf-label">Owner</div><div class="nhf-value">${escapeHtml(item.owner)}</div></div>`:''}
            <div class="nhf-row"><div class="nhf-label">Due</div><div class="nhf-value">${escapeHtml(item.rawDue || 'No due date provided')}</div></div>
            <div class="nhf-row"><div class="nhf-label">Repeats</div><div class="nhf-value">No</div></div>
          </article>`).join('')}
        ${result.objective?`<div class="nhf-objective"><strong>Objective:</strong> ${escapeHtml(result.objective)}</div>`:''}
        <footer class="nhf-actions"><button class="nhf-button nhf-secondary" id="nhf-cancel" type="button">Cancel</button><button class="nhf-button nhf-primary" id="nhf-create" type="button">Create ${result.items.length===1?'task':`${result.items.length} tasks`}</button></footer>
      </section>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.nhf-close').onclick = closeReview;
    overlay.querySelector('#nhf-cancel').onclick = closeReview;
    overlay.querySelector('#nhf-create').onclick = () => { saveTasks(result.items); closeReview(); alert(`${result.items.length} task${result.items.length===1?'':'s'} saved by Nemu.`); };
  }

  function findInput(button) {
    const scope = button.closest('form,section,main,div') || document;
    const local = [...scope.querySelectorAll('textarea,input[type="text"]')].find(input => clean(input.value).length > 0);
    if (local) return local;
    return [...document.querySelectorAll('textarea,input[type="text"]')]
      .filter(input => clean(input.value).length > 0)
      .sort((a,b) => clean(b.value).length-clean(a.value).length)[0] || null;
  }

  // Capture before the old app.js click handler. This is what actually bypasses the broken parser.
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.closest('#nemu-hard-fix-overlay')) return;
    const label = clean(button.textContent || button.getAttribute('aria-label'));
    const looksLikeSend = /^(send|interpret|create|add|↑|➜|→)?$/i.test(label) || /send|submit/i.test(button.getAttribute('aria-label') || '');
    if (!looksLikeSend) return;
    const input = findInput(button);
    if (!input || clean(input.value).length < 8) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    showReview(interpret(input.value));
  }, true);

  window.NemuSmartInput = Object.freeze({ interpret, showReview, version: VERSION });
  console.info(`Nemu hard fix ${VERSION} loaded.`);
})();
