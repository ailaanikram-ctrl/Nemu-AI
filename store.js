'use strict';
/* Simpanan tempatan Nemu. Satu kunci, satu bentuk data, migrasi dari kunci lama. */

const KEY = 'nemu.v1';
const LEGACY = ['nemu_tasks_v2', 'nemu_tasks', 'nemu-v10-outcomes', 'nemu-v3', 'tasks'];

const BLANK = {
  version: 2,
  tasks: [],
  countdowns: [],
  deleted: [],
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
          deleted: Array.isArray(data.deleted) ? data.deleted : [],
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

/** Catat padaman supaya peranti lain tidak menghidupkan semula item yang sudah dipadam. */
function tombstone(ids) {
  const at = new Date().toISOString();
  const cutoff = Date.now() - 90 * 864e5;
  const keep = state.deleted.filter((d) => Date.parse(d.at) > cutoff && !ids.includes(d.id));
  state.deleted = [...keep, ...ids.map((id) => ({ id, at }))];
}

const stamp = (x) => Date.parse(x && (x.updatedAt || x.createdAt)) || 0;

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
    const now = new Date().toISOString();
    state.tasks = [...fresh.map((t) => ({ ...t, updatedAt: t.updatedAt || now })), ...state.tasks];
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
    tombstone([id]);
    commit();
  },

  clearDone() {
    tombstone(state.tasks.filter((t) => t.status === 'done').map((t) => t.id));
    state.tasks = state.tasks.filter((t) => t.status !== 'done');
    commit();
  },

  addCountdown(countdown) {
    const id = `cd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    state.countdowns = [...state.countdowns, { ...countdown, id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
    commit();
    return id;
  },

  updateCountdown(id, patch) {
    const index = state.countdowns.findIndex((c) => c.id === id);
    if (index < 0) return null;
    state.countdowns[index] = { ...state.countdowns[index], ...patch, updatedAt: new Date().toISOString() };
    commit();
    return state.countdowns[index];
  },

  removeCountdown(id) {
    state.countdowns = state.countdowns.filter((c) => c.id !== id);
    tombstone([id]);
    commit();
  },

  saveSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    commit();
  },

  replaceAll(data) {
    if (!data || !Array.isArray(data.tasks)) throw new Error('Fail sandaran tidak sah.');
    const kept = new Set([...(data.tasks || []), ...(Array.isArray(data.countdowns) ? data.countdowns : [])].map((x) => x.id));
    const gone = [...state.tasks, ...state.countdowns].map((x) => x.id).filter((id) => !kept.has(id));
    state = {
      ...BLANK,
      ...data,
      countdowns: Array.isArray(data.countdowns) ? data.countdowns : [],
      deleted: Array.isArray(data.deleted) ? data.deleted : [],
      settings: { ...BLANK.settings, ...(data.settings || {}) }
    };
    if (gone.length) tombstone(gone);
    commit();
  },

  /** Gabung data awan ke dalam data tempatan: item terbaharu menang, padaman dihormati.
      Tetapan peranti (bahasa, tema, penggera) tidak disentuh. Pulang true jika ada perubahan. */
  merge(remote) {
    if (!remote || !Array.isArray(remote.tasks)) return false;
    const before = JSON.stringify([state.tasks, state.countdowns, state.deleted]);
    const tombs = new Map();
    for (const d of [...state.deleted, ...(Array.isArray(remote.deleted) ? remote.deleted : [])]) {
      const prev = tombs.get(d.id);
      if (!prev || Date.parse(d.at) > Date.parse(prev.at)) tombs.set(d.id, d);
    }
    const combine = (a, b) => {
      const byId = new Map();
      for (const x of [...a, ...b]) {
        if (!x || !x.id) continue;
        const prev = byId.get(x.id);
        if (!prev || stamp(x) > stamp(prev)) byId.set(x.id, x);
      }
      return [...byId.values()].filter((x) => {
        const d = tombs.get(x.id);
        return !d || stamp(x) > Date.parse(d.at);
      });
    };
    const cutoff = Date.now() - 90 * 864e5;
    state.tasks = combine(state.tasks, remote.tasks).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    state.countdowns = combine(state.countdowns, Array.isArray(remote.countdowns) ? remote.countdowns : [])
      .sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
    state.deleted = [...tombs.values()].filter((d) => Date.parse(d.at) > cutoff);
    if (JSON.stringify([state.tasks, state.countdowns, state.deleted]) === before) return false;
    commit();
    return true;
  },

  snapshot() { return structuredClone(state); },
};
