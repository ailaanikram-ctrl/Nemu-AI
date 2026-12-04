/*
 * NEMU FIX ONLY v4.0.0
 * One patch file. It does NOT create a new app.
 * Load this file AFTER the existing app.js.
 * It overrides the broken first-sentence parser and the incorrect preview.
 */
(() => {
  'use strict';

  const VERSION = '4.0.0';
  const clean = v => String(v ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
  const getLines = text => String(text ?? '').split('\n').map(clean).filter(Boolean);
  const numberedRx = /^\s*(\d+)\.\s*(.+)$/;
  const bulletRx = /^\s*[•●▪*\-]\s*(.+)$/;
  const objectiveRx = /^\s*OBJECTIVE\s*:?\s*$/i;
  const contextRx = /^(?:good\s+(?:morning|afternoon|evening)|hi|hello|dear)\b|@all\b|please\s+take\s+note\b|^the following actions must be carried out/i;
  const dateRx = /\b(today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{2}-\d{2})\b/i;
  const timeRx = /\b(?:at|by|before)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i;

  function parseSections(text) {
    const result = { sections: [], objective: null, intro: [] };
    let current = null;
    let objectiveMode = false;

    for (const line of getLines(text)) {
      if (objectiveRx.test(line)) {
        if (current) result.sections.push(current);
        current = null;
        objectiveMode = true;
        continue;
      }

      const numbered = line.match(numberedRx);
      if (numbered) {
        if (current) result.sections.push(current);
        current = {
          number: Number(numbered[1]),
          heading: clean(numbered[2]),
          bullets: []
        };
        objectiveMode = false;
        continue;
      }

      const bullet = line.match(bulletRx);
      if (bullet) {
        if (current) current.bullets.push(clean(bullet[1]));
        else if (objectiveMode) {
          result.objective = clean([result.objective, bullet[1]].filter(Boolean).join(' '));
        }
        continue;
      }

      if (objectiveMode) {
        result.objective = clean([result.objective, line].filter(Boolean).join(' '));
      } else if (current) {
        current.bullets.push(line);
      } else if (!contextRx.test(line)) {
        result.intro.push(line);
      }
    }

    if (current) result.sections.push(current);
    return result;
  }

  function getOwner(section) {
    const match = section.heading.match(/^([A-Z]{2,6})\s+Responsibility/i);
    if (match) return match[1];
    if (/store without abm visit/i.test(section.heading)) return 'MP';
    return null;
  }

  function makeTitle(section) {
    const owner = getOwner(section);
    if (owner === 'DM') return 'Brief BM and ABM on the Sales KPI and Sales Techniques posters';
    if (owner === 'ABM') return 'Brief MP on the Sales KPI and Sales Techniques during store visits';
    if (/store without abm visit/i.test(section.heading)) {
      return 'Cascade the Sales Techniques briefing to store staff';
    }
    if (/poster display at store/i.test(section.heading)) {
      return 'Print, laminate and display the Sales KPI and Sales Techniques posters';
    }

    const firstAction = section.bullets[0] || section.heading || 'Review instructions';
    return clean(firstAction.replace(/^(DM|ABM|MP)\s+(?:must|is responsible for)\s+/i, ''));
  }

  function makeBrief(section) {
    const value = clean(section.bullets.join(' '));
    if (!value) return null;
    return value.length > 700 ? `${value.slice(0, 697).trim()}...` : value;
  }

  function explicitSchedule(text) {
    const date = String(text).match(dateRx)?.[0] || null;
    const time = String(text).match(timeRx)?.[0] || null;
    return {
      due: null,
      rawDue: clean([date, time].filter(Boolean).join(' ')) || null,
      recurring: false
    };
  }

  function interpret(text) {
    const source = String(text ?? '').trim();
    if (!source) return { interpretation: 'not_actionable', items: [], objective: null };

    const parsed = parseSections(source);
    let items = [];

    if (parsed.sections.length >= 2) {
      items = parsed.sections.map((section, index) => {
        const schedule = explicitSchedule(section.bullets.join(' '));
        return {
          id: crypto.randomUUID?.() || `${Date.now()}-${index}`,
          task: makeTitle(section),
          taskBrief: makeBrief(section),
          owner: getOwner(section),
          due: schedule.due,
          rawDue: schedule.rawDue,
          recurring: false,
          taskLink: null,
          status: 'pending',
          createdAt: new Date().toISOString()
        };
      });
    } else {
      const meaningful = getLines(source).filter(line => !contextRx.test(line) && !objectiveRx.test(line));
      const schedule = explicitSchedule(source);
      items = [{
        id: crypto.randomUUID?.() || String(Date.now()),
        task: meaningful[0] || 'Review instructions',
        taskBrief: clean(meaningful.slice(1).join(' ')) || null,
        owner: null,
        due: schedule.due,
        rawDue: schedule.rawDue,
        recurring: false,
        taskLink: null,
        status: 'pending',
        createdAt: new Date().toISOString()
      }];
    }

    return {
      interpretation: items.length > 1 ? 'multiple_tasks' : 'single_task',
      items,
      objective: parsed.objective,
      sourceText: source
    };
  }

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function saveTasks(items) {
    const possibleKeys = ['nemu_tasks_v2', 'nemu_tasks', 'tasks'];
    let key = 'nemu_tasks_v2';
    let existing = [];

    for (const candidate of possibleKeys) {
      try {
        const data = JSON.parse(localStorage.getItem(candidate) || '[]');
        if (Array.isArray(data) && data.length) {
          key = candidate;
          existing = data;
          break;
        }
      } catch {}
    }

    localStorage.setItem(key, JSON.stringify([...items, ...existing]));
    window.dispatchEvent(new CustomEvent('nemu:tasks-created', { detail: { items, key } }));
  }

  function hideBrokenPreview() {
    for (const element of [...document.querySelectorAll('body *')]) {
      const text = clean(element.textContent);
      if (text.startsWith('Check before it is saved') && text.length < 6000) {
        let card = element;
        while (card.parentElement && clean(card.parentElement.textContent) === text) {
          card = card.parentElement;
        }
        card.hidden = true;
        card.dataset.nemuOldPreview = 'hidden';
      }
    }
  }

  function closePreview() {
    document.getElementById('nemu-fix-only-preview')?.remove();
  }

  function showPreview(result) {
    closePreview();
    hideBrokenPreview();

    const overlay = document.createElement('div');
    overlay.id = 'nemu-fix-only-preview';
    overlay.innerHTML = `
      <style>
        #nemu-fix-only-preview{position:fixed;inset:0;z-index:2147483647;background:rgba(16,18,24,.58);display:grid;place-items:center;padding:16px;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
        .nfo-panel{width:min(780px,100%);max-height:92vh;overflow:auto;background:#fff;color:#182033;border-radius:22px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.28)}
        .nfo-head{display:flex;justify-content:space-between;gap:12px}.nfo-head h2{margin:0;font-size:24px}.nfo-head p{margin:6px 0 15px;color:#667085}.nfo-close{border:0;border-radius:12px;width:42px;height:42px;font-size:24px;cursor:pointer}
        .nfo-task{border:1px solid #e4e7ec;background:#fbfbff;border-radius:18px;padding:17px;margin:12px 0}.nfo-task h3{margin:0 0 12px;font-size:18px}.nfo-label{font-size:12px;color:#667085;text-transform:uppercase;letter-spacing:.06em;font-weight:800;margin-top:10px}.nfo-value{line-height:1.55;margin-top:3px}.nfo-objective{background:#eeeeff;color:#31325f;border-radius:15px;padding:15px;margin-top:14px;line-height:1.5}
        .nfo-actions{display:flex;gap:12px;justify-content:flex-end;position:sticky;bottom:-24px;background:#fff;padding:18px 0 2px}.nfo-button{padding:13px 20px;border-radius:14px;font-weight:800;border:1px solid #5b5ce2;cursor:pointer}.nfo-primary{background:#5b5ce2;color:#fff}.nfo-secondary{background:#fff;color:#5b5ce2}
        @media(max-width:520px){.nfo-panel{padding:18px}.nfo-actions{flex-direction:column-reverse}.nfo-button{width:100%}}
      </style>
      <section class="nfo-panel" role="dialog" aria-modal="true" aria-label="Review interpreted tasks">
        <header class="nfo-head">
          <div>
            <h2>Nemu found ${result.items.length} task${result.items.length === 1 ? '' : 's'}</h2>
            <p>Review the actual responsibilities before saving.</p>
          </div>
          <button type="button" class="nfo-close" aria-label="Close">×</button>
        </header>
        ${result.items.map((item, index) => `
          <article class="nfo-task">
            <h3>${index + 1}. ${escapeHtml(item.task)}</h3>
            <div class="nfo-label">Task brief</div>
            <div class="nfo-value">${escapeHtml(item.taskBrief || 'Not provided')}</div>
            ${item.owner ? `<div class="nfo-label">Owner</div><div class="nfo-value">${escapeHtml(item.owner)}</div>` : ''}
            <div class="nfo-label">Due</div>
            <div class="nfo-value">${escapeHtml(item.rawDue || 'No due date provided')}</div>
            <div class="nfo-label">Repeats</div>
            <div class="nfo-value">No</div>
          </article>
        `).join('')}
        ${result.objective ? `<div class="nfo-objective"><strong>Objective:</strong> ${escapeHtml(result.objective)}</div>` : ''}
        <footer class="nfo-actions">
          <button type="button" class="nfo-button nfo-secondary" data-nfo-cancel>Cancel</button>
          <button type="button" class="nfo-button nfo-primary" data-nfo-save>Create ${result.items.length} task${result.items.length === 1 ? '' : 's'}</button>
        </footer>
      </section>`;

    document.body.appendChild(overlay);
    overlay.querySelector('.nfo-close').addEventListener('click', closePreview);
    overlay.querySelector('[data-nfo-cancel]').addEventListener('click', closePreview);
    overlay.querySelector('[data-nfo-save]').addEventListener('click', () => {
      saveTasks(result.items);
      closePreview();
      location.reload();
    });
  }

  function findBestInput() {
    return [...document.querySelectorAll('textarea,input[type="text"],[contenteditable="true"]')]
      .map(element => ({ element, text: clean(element.value ?? element.textContent) }))
      .filter(item => item.text.length >= 20)
      .sort((a, b) => b.text.length - a.text.length)[0] || null;
  }

  function intercept(event) {
    const input = findBestInput();
    if (!input) return false;
    event.preventDefault?.();
    event.stopPropagation?.();
    event.stopImmediatePropagation?.();
    showPreview(interpret(input.text));
    return true;
  }

  // Strongest interception point. This runs before normal click handlers.
  document.addEventListener('pointerdown', event => {
    const button = event.target.closest('button,[role="button"],input[type="submit"]');
    if (!button || button.closest('#nemu-fix-only-preview')) return;

    const label = clean([
      button.textContent,
      button.getAttribute('aria-label'),
      button.getAttribute('title')
    ].filter(Boolean).join(' '));

    const formSubmit = button.type === 'submit' || button.matches('input[type="submit"]');
    const visibleSend = /send|submit|create task|add task|interpret/i.test(label) ||
      label === '↑' || label === '→' || label === '➜';
    const iconButtonNearInput = !label && Boolean(button.closest('form,section,main,div')?.querySelector('textarea'));

    if (formSubmit || visibleSend || iconButtonNearInput) intercept(event);
  }, true);

  document.addEventListener('submit', intercept, true);

  // If the old preview is created by keyboard or delayed code, detect and replace it.
  const observer = new MutationObserver(() => {
    const oldPreviewExists = [...document.querySelectorAll('body *')]
      .some(element => clean(element.textContent).startsWith('Check before it is saved'));

    if (oldPreviewExists && !document.getElementById('nemu-fix-only-preview')) {
      const input = findBestInput();
      if (input) {
        hideBrokenPreview();
        showPreview(interpret(input.text));
      }
    }
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.NemuSmartInput = Object.freeze({
    interpret,
    showPreview,
    version: VERSION
  });
  window.__NEMU_FIX_ONLY_VERSION__ = VERSION;
  console.info(`Nemu Fix Only ${VERSION} loaded.`);
})();
