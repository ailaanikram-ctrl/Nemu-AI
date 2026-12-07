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
  try {
    const state = structuredClone(BLANK);
    for (const key of LEGACY) {
      let raw;
      try { raw = JSON.parse(localStorage.getItem(key) || 'null'); } catch { continue; }
      if (!raw) continue;
      const rows = Array.isArray(raw) ? raw : Array.isArray(raw.tasks) ? raw.tasks : [];
      for (const row of rows) {
        const title = row.title || row.task || row.t;
        if (!title) continue;

        // Safe timestamp creation
        let createdAt;
        try {
          createdAt = row.createdAt || new Date().toISOString();
        } catch (dateError) {
          console.error('[store.js] migrate: Date creation failed', dateError);
          createdAt = row.createdAt || null;
        }

        // Safe dueAt conversion
        let dueAt = row.dueAt || row.due || null;
        if (typeof row.d === 'number') {
          try {
            dueAt = new Date(row.d).toISOString();
          } catch (dateError) {
            console.error('[store.js] migrate: Date conversion failed for row.d', dateError);
            dueAt = null;
          }
        }

        state.tasks.push({
          id: row.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          title: String(title).slice(0, 200),
          brief: row.brief || row.taskBrief || row.b || null,
          owner: row.owner || null,
          dueDate: row.dueDate || null,
          dueAt: dueAt,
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
          createdAt: createdAt,
          migratedFrom: key,
        });
      }
    }
    if (state.tasks.length) write(state);
    return state;
  } catch (error) {
    console.error('[store.js] migrate failed:', error);
    console.error('[store.js] Error name:', error.name);
    console.error('[store.js] Error message:', error.message);
    console.error('[store.js] Error stack:', error.stack);
    return structuredClone(BLANK);
  }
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
    try {
      const index = state.tasks.findIndex((t) => t.id === id);
      if (index < 0) return null;

      let timestamp;
      try {
        timestamp = new Date().toISOString();
      } catch (dateError) {
        console.error('[store.js] update: Date creation failed', dateError);
        // Fallback: skip timestamp if Date fails
        state.tasks[index] = { ...state.tasks[index], ...patch };
        commit();
        return state.tasks[index];
      }

      state.tasks[index] = { ...state.tasks[index], ...patch, updatedAt: timestamp };
      commit();
      return state.tasks[index];
    } catch (error) {
      console.error('[store.js] update failed:', error);
      console.error('[store.js] Error name:', error.name);
      console.error('[store.js] Error message:', error.message);
      console.error('[store.js] Error stack:', error.stack);
      return null;
    }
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
    try {
      const id = `cd-${Date.now()}-${Math.random().toString(16).slice(2)}`;

      let timestamp;
      try {
        timestamp = new Date().toISOString();
      } catch (dateError) {
        console.error('[store.js] addCountdown: Date creation failed', dateError);
        // Fallback: skip createdAt if Date fails
        state.countdowns = [...state.countdowns, { ...countdown, id }];
        commit();
        return id;
      }

      state.countdowns = [...state.countdowns, { ...countdown, id, createdAt: timestamp }];
      commit();
      return id;
    } catch (error) {
      console.error('[store.js] addCountdown failed:', error);
      console.error('[store.js] Error name:', error.name);
      console.error('[store.js] Error message:', error.message);
      console.error('[store.js] Error stack:', error.stack);
      return null;
    }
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
