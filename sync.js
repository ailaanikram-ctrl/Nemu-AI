'use strict';
/* Enjin sync Nemu: tarik -> gabung -> tolak.
   Gabungan (bukan tindih) bermakna dua peranti boleh diubah secara berasingan tanpa kehilangan data. */
import { store } from './store.js';
import { getSession, pullSnapshot, pushSnapshot } from './supabase.js';

let applying = false;
let timer = null;
let running = null;
let status = { state: 'idle', at: null, error: null };
const listeners = new Set();

function setStatus(patch) {
  status = { ...status, ...patch };
  listeners.forEach((fn) => fn(status));
}

export function onSyncState(fn) { listeners.add(fn); fn(status); return () => listeners.delete(fn); }

/** Benar semasa gabungan menulis ke store, supaya ia tidak mencetus sync lagi. */
export function isApplying() { return applying; }

export function syncNow() {
  if (!getSession()) return Promise.resolve(false);
  if (running) return running;
  running = (async () => {
    setStatus({ state: 'syncing', error: null });
    try {
      const row = await pullSnapshot();
      if (row?.data) {
        applying = true;
        try { store.merge(row.data); } finally { applying = false; }
      }
      await pushSnapshot(store.snapshot());
      setStatus({ state: 'ok', at: new Date().toISOString() });
      return true;
    } catch (error) {
      setStatus({ state: 'error', error: error.message });
      throw error;
    } finally {
      running = null;
    }
  })();
  return running;
}

export function scheduleSync(ms = 2500) {
  if (!getSession()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow().catch(() => {}); }, ms);
}
