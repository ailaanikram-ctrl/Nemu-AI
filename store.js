'use strict';
/* Simpanan tempatan Nemu. Satu kunci, satu bentuk data, migrasi dari kunci lama. */

const KEY = 'nemu.v1';
const LEGACY = ['nemu_tasks_v2', 'nemu_tasks', 'nemu-v10-outcomes', 'nemu-v3', 'tasks'];

const BLANK = {
  version: 2,
  tasks: [],
  countdowns: [],
  settings: {
    theme: 'auto',
    language: 'ms',
    reminderTime: '09:00',
    alarmMinutes: 15,
    name: ''
  }
};

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.tasks)) {
        return {
          ...BLANK,
          ...data,
          countdowns: Array.isArray(data.countdowns) ? data.countdowns : [],
          settings: { ...BLANK.settings, ...(data.settings || {}) }
        };
      }
    }
  } catch (error) { /* data rosak: mula semula tanpa membuang yang lama */ }
  return migrate();
}

/** Baca data dari versi Nemu lama sekali sahaja, supaya tugasan tidak hilang. */
function migrate() {
  const state = structuredClone(BLANK);
  for (const key of LEGACY) {
    let raw;
    try { raw = JSON.parse(localStorage.getItem(key) || 'null'); } catch { continue; }
    if (!raw) continue;
    const rows = Array.isArray(raw) ? raw : Array.isArray(raw.tasks) ? raw.tasks : [];
    for (const row of rows) {
      const title = row.title || row.task || row.t;
      if (!title) continue;
      state.tasks.push({
        id: row.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        title: String(title).slice(0, 200),
        brief: row.brief || row.taskBrief || row.b || null,
        owner: row.owner || null,
        dueDate: row.dueDate || null,
        dueAt: row.dueAt || row.due || (typeof row.d === 'number' ? new Date(row.d).toISOString() : null),
        rawDue: row.rawDue || null,
        dateOrigin: 'extracted',
        repeat: row.repeat || 'Does not repeat',
        priority: row.priority || 'Medium',
        checklist: Array.isArray(row.checklist) ? row.checklist : [],
        checklistDone: Array.isArray(row.checklistDone) ? row.checklistDone : [],
        labels: Array.isArray(row.labels) ? row.labels : [],
        warnings: [],
        sourceText: row.sourceText || row.source || '',
        status: row.status === 'done' || row.done ? 'done' : 'open',
        createdAt: row.createdAt || new Date().toISOString(),
        migratedFrom: key,
      });
    }
  }
  if (state.tasks.length) write(state);
  return state;
}

function write(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    return false;
  }
}

let state = read();
const listeners = new Set();

function commit() {
  write(state);
  for (const fn of listeners) fn(state);
}

export const store = {
  subscribe(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn); },
  get tasks() { return state.tasks; },
  get countdowns() { return state.countdowns; },
  get settings() { return state.settings; },

  add(tasks) {
    const incoming = Array.isArray(tasks) ? tasks : [tasks];
    const fresh = incoming.filter((t) => t && t.title && !state.tasks.some((x) => x.id === t.id));
    if (!fresh.length) return [];
    state.tasks = [...fresh, ...state.tasks];
    commit();
    return fresh;
  },

  update(id, patch) {
    const index = state.tasks.findIndex((t) => t.id === id);
    if (index < 0) return null;
    state.tasks[index] = { ...state.tasks[index], ...patch, updatedAt: new Date().toISOString() };
    commit();
    return state.tasks[index];
  },

  remove(id) {
    state.tasks = state.tasks.filter((t) => t.id !== id);
    commit();
  },

  clearDone() {
    state.tasks = state.tasks.filter((t) => t.status !== 'done');
    commit();
  },

  addCountdown(countdown) {
    const id = `cd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    state.countdowns = [...state.countdowns, { ...countdown, id, createdAt: new Date().toISOString() }];
    commit();
    return id;
  },

  updateCountdown(id, patch) {
    const index = state.countdowns.findIndex((c) => c.id === id);
    if (index < 0) return null;
    state.countdowns[index] = { ...state.countdowns[index], ...patch };
    commit();
    return state.countdowns[index];
  },

  removeCountdown(id) {
    state.countdowns = state.countdowns.filter((c) => c.id !== id);
    commit();
  },

  saveSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    commit();
  },

  replaceAll(data) {
    if (!data || !Array.isArray(data.tasks)) throw new Error('Fail sandaran tidak sah.');
    state = {
      ...BLANK,
      ...data,
      countdowns: Array.isArray(data.countdowns) ? data.countdowns : [],
      settings: { ...BLANK.settings, ...(data.settings || {}) }
    };
    commit();
  },

  snapshot() { return structuredClone(state); },
};
