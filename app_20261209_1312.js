'use strict';
/* Nemu — Your smart task parser (PWA + Countdown) */

import { understand, toICS, nextOccurrence, VERSION } from './interpreter.js';
import { t, setLanguage, getCurrentLanguage } from './i18n.js';
import { DB } from './store.js';
import { Icons } from './icons.js';
import { crop } from './crop.js';

// SAMPLES — reduced to one example
const SAMPLES = {
  sales: 'Submit the daily sales update at 2 PM, 6 PM and 10 PM. Refer to the Daily Sales Record.'
};

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

// Theme
function detectPreferredTheme() {
  const stored = DB.get('theme');
  if (stored && stored !== 'auto') return stored;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(theme = 'auto') {
  const actual = theme === 'auto' ? detectPreferredTheme() : theme;
  document.documentElement.setAttribute('data-theme', actual);
  DB.set('theme', theme);
}

// Language
let detectedLanguage = DB.get('language') || 'ms';
setLanguage(detectedLanguage);

// Global State & Render
let tasks = DB.get('tasks') || [];
let settings = DB.get('settings') || { name: '', alarm: -15, theme: 'dark' };
let countdowns = DB.get('countdowns') || [];
let currentView = 'capture';

function render() {
  const v = VIEWS[currentView];
  if (v && v.render) v.render();
  updateNav();
}

function updateNav() {
  $$('.nav button').forEach(b => b.classList.toggle('active', b.dataset.view === currentView));
  $$('.mobilebar button').forEach(b => b.classList.toggle('active', b.dataset.view === currentView));
  $('#pageTitle').textContent = t(VIEWS[currentView].titleKey);
}

// View switcher
function switchView(viewName) {
  currentView = viewName;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === viewName));
  render();
}

function buildNav() {
  const side = $('#sideNav');
  const mobile = $('#mobileNav');
  ['capture', 'today', 'tasks', 'countdown', 'settings'].forEach(id => {
    const v = VIEWS[id];
    const btn = document.createElement('button');
    btn.dataset.view = id;
    btn.innerHTML = Icons[v.iconKey] + '<span>' + t(v.navKey) + '</span>';
    btn.onclick = () => switchView(id);
    side.appendChild(btn);

    const btn2 = document.createElement('button');
    btn2.dataset.view = id;
    btn2.innerHTML = Icons[v.iconKey] + '<span>' + t(v.navKey) + '</span>';
    btn2.onclick = () => switchView(id);
    mobile.appendChild(btn2);
  });
}

// CAPTURE VIEW
const VIEWS = {
  capture: {
    navKey: 'nav_capture', titleKey: 'nav_capture', iconKey: 'capture',
    render() {
      $('#preview').innerHTML = '';
      $$('.tags .btn').forEach(b => b.classList.remove('active'));
    }
  },
  today: {
    navKey: 'nav_today', titleKey: 'nav_today', iconKey: 'today',
    render: renderToday
  },
  tasks: {
    navKey: 'nav_tasks', titleKey: 'nav_tasks', iconKey: 'tasks',
    render: renderTasks
  },
  countdown: {
    navKey: 'nav_countdown', titleKey: 'nav_countdown', iconKey: 'countdown',
    render: renderCountdownView
  },
  settings: {
    navKey: 'nav_settings', titleKey: 'nav_settings', iconKey: 'settings',
    render: renderSettings
  }
};

$('#understand').onclick = async () => {
  const raw = $('#input').value.trim();
  if (!raw) return;

  const result = await understand(raw, { userName: settings.name });

  if (!result.actions || result.actions.length === 0) {
    $('#preview').innerHTML = `<div class="card"><p class="muted">${t('preview_no_action')}</p></div>`;
    return;
  }

  $('#preview').innerHTML = `
    <div class="card">
      <h3>${t('preview_found')} <b>${result.actions.length}</b> ${t('preview_tasks')}</h3>
      <p class="muted sm">${t('preview_check')}</p>
      ${result.objective ? `<p><b>${t('preview_objective')}</b> ${result.objective}</p>` : ''}
      ${result.noGuess?.length ? `<p class="muted sm">${t('preview_no_guess')} ${result.noGuess.join(', ')}</p>` : ''}
      <div id="actionList"></div>
      <div class="fields" style="margin-top:20px;">
        <label>${t('preview_include')}
          <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
            <input type="checkbox" id="bulkDue"> ${t('preview_bulk_due')}
          </label>
        </label>
        <label>
          <input type="datetime-local" id="bulkDueVal" style="margin-top:8px;">
        </label>
      </div>
      <p class="muted sm">${t('preview_bulk_note')}</p>
      <div class="actions">
        <button class="btn ghost" id="previewCancel">${t('preview_cancel')}</button>
        <button class="btn primary" id="previewSave">${t('preview_save')}</button>
      </div>
    </div>
  `;

  const list = $('#actionList');
  result.actions.forEach((a, i) => {
    const status = a.due ? 'ready' : 'needs_review';
    const badge = status === 'ready' ? `<span class="badge ok">${t('preview_ready')}</span>` : `<span class="badge medium">${t('preview_needs_review')}</span>`;
    list.innerHTML += `
      <div class="card" style="margin-bottom:12px;">
        <div style="display:flex;align-items:start;justify-content:space-between;">
          <div style="flex:1;">
            <div style="font-weight:600;">${a.title}</div>
            ${a.due ? `<div class="muted sm">${new Date(a.due).toLocaleString()}</div>` : ''}
            ${a.repeat && a.repeat !== 'none' ? `<div class="muted sm">${t('repeat_' + a.repeat)}</div>` : ''}
          </div>
          ${badge}
        </div>
      </div>
    `;
  });

  $('#previewCancel').onclick = () => { $('#preview').innerHTML = ''; };
  $('#previewSave').onclick = () => {
    const useBulk = $('#bulkDue')?.checked;
    const bulkVal = $('#bulkDueVal')?.value;

    result.actions.forEach(a => {
      if (useBulk && bulkVal && !a.due) {
        a.due = new Date(bulkVal).toISOString();
      }
      tasks.push({
        id: Date.now() + Math.random(),
        title: a.title,
        due: a.due || null,
        repeat: a.repeat || 'none',
        priority: a.priority || 'medium',
        done: false,
        owner: a.owner || settings.name || '',
        note: a.note || '',
        alarm: settings.alarm,
        source: raw,
        created: new Date().toISOString(),
        updated: new Date().toISOString()
      });
    });

    DB.set('tasks', tasks);
    $('#input').value = '';
    $('#preview').innerHTML = '';
    switchView('tasks');
  };
};

$('#clear').onclick = () => { $('#input').value = ''; $('#preview').innerHTML = ''; };

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && currentView === 'capture') {
    $('#understand').click();
  }
});

// TODAY VIEW
function renderToday() {
  const container = $('#todayList');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const todayTasks = tasks
    .filter(t => !t.done && t.due)
    .map(t => ({ ...t, dueDate: new Date(t.due) }))
    .filter(t => t.dueDate >= today)
    .sort((a, b) => a.dueDate - b.dueDate);

  if (todayTasks.length === 0) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-state-icon">${Icons.today}</div>
      <h3>${t('today_empty')}</h3>
    </div>`;
    return;
  }

  container.innerHTML = todayTasks.map(t => taskCard(t)).join('');
}

// TASKS VIEW
function renderTasks() {
  const counts = $('#counts');
  const list = $('#taskList');
  const filter = $('#filter').value || 'open';
  const search = $('#search').value.toLowerCase();

  const total = tasks.length;
  const open = tasks.filter(t => !t.done).length;
  const done = tasks.filter(t => t.done).length;
  const todayCount = tasks.filter(t => !t.done && t.due && new Date(t.due).toDateString() === new Date().toDateString()).length;

  counts.innerHTML = `
    <div class="metric"><div class="metric-num">${total}</div><div class="metric-label">${t('metric_total')}</div></div>
    <div class="metric"><div class="metric-num">${open}</div><div class="metric-label">${t('metric_open')}</div></div>
    <div class="metric"><div class="metric-num">${done}</div><div class="metric-label">${t('metric_done')}</div></div>
    <div class="metric"><div class="metric-num">${todayCount}</div><div class="metric-label">${t('metric_today')}</div></div>
  `;

  let filtered = tasks;
  if (filter === 'open') filtered = tasks.filter(t => !t.done);
  if (filter === 'done') filtered = tasks.filter(t => t.done);
  if (search) filtered = filtered.filter(t => t.title.toLowerCase().includes(search));

  if (filtered.length === 0) {
    const emptyKey = filter === 'done' ? 'tasks_empty_done' : search ? 'tasks_empty_search' : 'tasks_empty_open';
    list.innerHTML = `<div class="empty-state">
      <div class="empty-state-icon">${Icons.tasks}</div>
      <h3>${t(emptyKey)}</h3>
    </div>`;
    return;
  }

  list.innerHTML = filtered.map(t => taskCard(t)).join('');
}

function taskCard(task) {
  const dueStr = task.due ? new Date(task.due).toLocaleString() : t('task_no_date');
  const repeatStr = task.repeat && task.repeat !== 'none' ? t('repeat_' + task.repeat) : '';
  const priorityBadge = task.priority ? `<span class="badge ${task.priority}">${t('priority_' + task.priority)}</span>` : '';

  return `
    <div class="card">
      <div style="display:flex;align-items:start;justify-content:space-between;margin-bottom:8px;">
        <div style="flex:1;">
          <div style="font-weight:600;font-size:16px;${task.done ? 'text-decoration:line-through;opacity:0.6;' : ''}">${task.title}</div>
        </div>
        ${priorityBadge}
      </div>
      <div class="muted sm">${dueStr}</div>
      ${repeatStr ? `<div class="muted sm">${repeatStr}</div>` : ''}
      <div class="actions">
        <button class="btn ghost sm" onclick="toggleTask('${task.id}')">${task.done ? t('task_mark_open') : t('task_mark_done')}</button>
        <button class="btn ghost sm" onclick="deleteTask('${task.id}')">${t('task_delete')}</button>
      </div>
    </div>
  `;
}

window.toggleTask = (id) => {
  const task = tasks.find(t => t.id == id);
  if (task) {
    task.done = !task.done;
    task.updated = new Date().toISOString();
    DB.set('tasks', tasks);
    render();
  }
};

window.deleteTask = (id) => {
  tasks = tasks.filter(t => t.id != id);
  DB.set('tasks', tasks);
  render();
};

// COUNTDOWN VIEW
function renderCountdownView() {
  const container = $('#countdownList');

  if (countdowns.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">${Icons.countdown}</div>
        <h3>${t('countdown_empty')}</h3>
      </div>
      <button class="cd-add-btn" onclick="openCountdownModal()">${Icons.plus} ${t('countdown_add')}</button>
    `;
    return;
  }

  const cards = countdowns.map(cd => {
    const target = new Date(cd.date);
    const now = new Date();
    const diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));

    let daysText = '';
    let statusClass = '';
    if (diff === 0) {
      daysText = t('countdown_today');
      statusClass = 'today';
    } else if (diff > 0) {
      daysText = diff + ' ' + t('countdown_days_before');
    } else {
      daysText = Math.abs(diff) + ' ' + t('countdown_overdue');
      statusClass = 'overdue';
    }

    const bgStyle = cd.photoData
      ? `<div class="cd-bg" style="background-image:url('${cd.photoData}');background-position:${cd.photoPosition || 'center'};transform:scale(${cd.photoZoom || 1});"></div>`
      : `<div class="cd-gradient-bg" style="background:${cd.color}"></div>`;

    const repeatBadge = cd.repeat ? `<span class="cd-badge repeating">${Icons.repeat}</span>` : '';

    return `
      <div class="cd-card size-${cd.size || 'm'} ${statusClass}" onclick="openCountdownModal('${cd.id}')">
        ${bgStyle}
        <div class="cd-overlay"></div>
        <div class="cd-content">
          <div>
            <h3 class="cd-title">${cd.title}</h3>
            <div class="cd-meta-badges">${repeatBadge}</div>
          </div>
          <div>
            <div class="cd-days">${Math.abs(diff)}</div>
            <div class="cd-time">${daysText}</div>
          </div>
        </div>
        <div class="cd-actions">
          <button class="cd-icon-btn" onclick="event.stopPropagation();openCountdownModal('${cd.id}')">${Icons.edit}</button>
          <button class="cd-icon-btn danger" onclick="event.stopPropagation();deleteCountdown('${cd.id}')">${Icons.trash}</button>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="cd-list">${cards}</div>
    <button class="cd-add-btn" onclick="openCountdownModal()">${Icons.plus} ${t('countdown_add')}</button>
  `;
}

let modalState = {
  id: null,
  title: '',
  date: '',
  color: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  size: 'm',
  category: 'other',
  repeat: false,
  photoData: null,
  photoZoom: 1,
  photoPosition: 'center'
};

window.openCountdownModal = (id = null) => {
  if (id) {
    const cd = countdowns.find(c => c.id == id);
    if (cd) modalState = { ...cd };
  } else {
    modalState = { id: null, title: '', date: '', color: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', size: 'm', category: 'other', repeat: false, photoData: null, photoZoom: 1, photoPosition: 'center' };
  }

  renderCountdownModal();
};

window.deleteCountdown = (id) => {
  countdowns = countdowns.filter(c => c.id != id);
  DB.set('countdowns', countdowns);
  renderCountdownView();
};

function renderCountdownModal() {
  const modal = document.createElement('div');
  modal.className = 'cd-modal';
  modal.innerHTML = `
    <div class="cd-form">
      <div class="cd-form-header">
        <h2>${modalState.id ? t('countdown_edit') : t('countdown_add')}</h2>
        <button class="cd-form-close" id="closeModal">${Icons.x}</button>
      </div>
      <p class="cd-form-sub">${t('countdown_subtitle')}</p>

      <div class="cd-preview" id="cdPreview"></div>

      <label>${t('countdown_title_label')}
        <input type="text" id="cdTitle" value="${modalState.title}" placeholder="${t('countdown_title_placeholder')}">
      </label>

      <label>${t('countdown_date_label')}
        <input type="date" id="cdDate" value="${modalState.date}">
      </label>

      <div class="toggle-row">
        <div class="toggle-row-text">
          <div class="toggle-row-label">${t('countdown_repeat_label')}</div>
        </div>
        <button class="toggle-switch ${modalState.repeat ? 'on' : ''}" id="cdRepeatToggle" role="switch" aria-checked="${modalState.repeat}"></button>
      </div>

      <div class="cd-form-actions">
        <button class="btn ghost" id="cancelBtn">${t('countdown_cancel')}</button>
        <button class="btn primary" id="saveBtn">${t('countdown_save')}</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  $('#closeModal').onclick = () => modal.remove();
  $('#cancelBtn').onclick = () => modal.remove();

  $('#cdTitle').oninput = (e) => { modalState.title = e.target.value; updatePreview(); };
  $('#cdDate').onchange = (e) => { modalState.date = e.target.value; updatePreview(); };

  $('#cdRepeatToggle').onclick = () => {
    modalState.repeat = !modalState.repeat;
    const sw = $('#cdRepeatToggle');
    sw.classList.toggle('on', modalState.repeat);
    sw.setAttribute('aria-checked', String(modalState.repeat));
  };

  $('#saveBtn').onclick = () => {
    if (!modalState.title || !modalState.date) return;

    if (modalState.id) {
      const idx = countdowns.findIndex(c => c.id == modalState.id);
      if (idx >= 0) countdowns[idx] = { ...modalState };
    } else {
      countdowns.push({ ...modalState, id: Date.now() + Math.random() });
    }

    DB.set('countdowns', countdowns);
    modal.remove();
    renderCountdownView();
  };

  updatePreview();

  function updatePreview() {
    const target = modalState.date ? new Date(modalState.date) : new Date();
    const now = new Date();
    const diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));

    let daysText = '';
    if (diff === 0) daysText = t('countdown_today');
    else if (diff > 0) daysText = diff + ' ' + t('countdown_days_before');
    else daysText = Math.abs(diff) + ' ' + t('countdown_overdue');

    const bgStyle = modalState.photoData
      ? `<div class="cd-bg" style="background-image:url('${modalState.photoData}');background-position:${modalState.photoPosition};transform:scale(${modalState.photoZoom});"></div>`
      : `<div class="cd-gradient-bg" style="background:${modalState.color}"></div>`;

    $('#cdPreview').innerHTML = `
      ${bgStyle}
      <div class="cd-overlay"></div>
      <div class="cd-content">
        <div><h3 class="cd-title">${modalState.title || t('countdown_title_placeholder')}</h3></div>
        <div>
          <div class="cd-days">${Math.abs(diff)}</div>
          <div class="cd-time">${daysText}</div>
        </div>
      </div>
    `;
  }
}

// SETTINGS VIEW
function renderSettings() {
  const container = $('#settingsBody');
  container.innerHTML = `
    <div class="settings-section">
      <h3>${t('settings_language')}</h3>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-left">
            <div class="settings-row-icon">${Icons.settings}</div>
            <div class="settings-row-text">
              <div class="settings-row-title">${t('settings_language')}</div>
            </div>
          </div>
          <div class="settings-row-right">
            <select id="langSelect">
              <option value="ms" ${getCurrentLanguage() === 'ms' ? 'selected' : ''}>${t('settings_language_ms')}</option>
              <option value="en" ${getCurrentLanguage() === 'en' ? 'selected' : ''}>${t('settings_language_en')}</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <h3>${t('settings_theme')}</h3>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-left">
            <div class="settings-row-icon">${Icons.settings}</div>
            <div class="settings-row-text">
              <div class="settings-row-title">${t('settings_theme')}</div>
            </div>
          </div>
          <div class="settings-row-right">
            <select id="themeSelect">
              <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>${t('settings_theme_dark')}</option>
              <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>${t('settings_theme_light')}</option>
              <option value="auto" ${settings.theme === 'auto' ? 'selected' : ''}>${t('settings_theme_auto')}</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <h3>${t('settings_data')}</h3>
      <div class="settings-group">
        <div class="settings-row">
          <div class="settings-row-left">
            <div class="settings-row-text">
              <div class="settings-row-title">${t('settings_version')}</div>
              <div class="settings-row-sub">${VERSION}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  $('#langSelect').onchange = (e) => {
    setLanguage(e.target.value);
    updateStaticText();
    render();
  };

  $('#themeSelect').onchange = (e) => {
    settings.theme = e.target.value;
    DB.set('settings', settings);
    applyTheme(settings.theme);
  };
}

// Static text update
function updateStaticText() {
  const set = (sel, prop, val) => { const el = $(sel); if (el) el[prop] = val; };

  set('#captureH1', 'innerHTML', `${t('capture_title')}<br><span class="accent">${t('capture_subtitle')}</span>`);
  set('#captureDesc', 'textContent', t('capture_desc'));
  set('#captureLabel', 'textContent', t('capture_label'));
  set('#input', 'placeholder', t('capture_placeholder'));
  set('#understand', 'textContent', t('capture_understand'));
  set('#clear', 'textContent', t('capture_clear'));

  set('#todayH1', 'textContent', t('today_title'));
  set('#todayDesc', 'textContent', t('today_subtitle'));

  set('#tasksH1', 'textContent', t('tasks_title'));
  set('#searchLabel', 'textContent', t('tasks_search'));
  set('#search', 'placeholder', t('tasks_search_placeholder'));
  set('#filterLabel', 'textContent', t('tasks_filter'));
  $('#filter').innerHTML = `
    <option value="open">${t('tasks_filter_open')}</option>
    <option value="done">${t('tasks_filter_done')}</option>
    <option value="all">${t('tasks_filter_all')}</option>
  `;

  set('#countdownH1', 'textContent', t('countdown_title'));
  set('#countdownDesc', 'textContent', t('countdown_subtitle'));

  set('#settingsH1', 'textContent', t('settings_title'));

  const sb = $('#sampleBtns');
  if (sb) {
    sb.innerHTML = ['sales'].map(s => `<button class="btn ghost sm" data-sample="${s}">${t('sample_' + s)}</button>`).join('');
    $$('.btn[data-sample]').forEach(b => {
      b.onclick = () => {
        $('#input').value = SAMPLES[b.dataset.sample];
        $$('.btn[data-sample]').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      };
    });
  }
}

// Init
applyTheme(settings.theme);
buildNav();
updateStaticText();
render();

// Search & filter
$('#search').oninput = () => render();
$('#filter').onchange = () => render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
