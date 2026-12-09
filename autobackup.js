'use strict';
/* Nemu — sandaran automatik.
   Setiap 3 saat Nemu semak sama ada data berubah. Jika berubah, satu salinan penuh
   disimpan dalam localStorage dengan nama nemu_autobackup_YYYYMMDD_HHMMSS.
   Hanya 10 salinan terkini disimpan, dan jumlah saiznya dihadkan supaya
   simpanan utama (nemu.v1) sentiasa ada ruang. */

import { store } from './store.js';

const PREFIX = 'nemu_autobackup_';
const LATEST_KEY = 'nemu_latest_backup';
const INTERVAL_MS = 3000;
const MAX_BACKUPS = 10;
// Had localStorage paling ketat (Safari) kira-kira 2.5 juta aksara untuk semua kunci.
// Salinan hanya guna ruang yang berbaki, dan sentiasa tinggalkan ruang untuk data utama berkembang
// (contohnya foto baharu pada Tarikh Penting), supaya simpanan utama tidak pernah gagal kerana salinan.
const SAFE_TOTAL_CHARS = 2000000;
const MIN_RESERVE_CHARS = 600000;

/** Jumlah aksara yang digunakan oleh kunci selain salinan automatik. */
function otherUsage() {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || key.startsWith(PREFIX)) continue;
    total += key.length + (localStorage.getItem(key) || '').length;
  }
  return total;
}

function stamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nemu:autobackup'));
}

class AutoBackup {
  constructor() {
    this.interval = INTERVAL_MS;
    this.timerId = null;
    this.isRunning = false;
    this.dirty = true;
    this.lastDataJson = null;
    this.unsubscribe = null;
    this.full = false;
  }

  getTimestamp() {
    return stamp();
  }

  createBackup() {
    try {
      return { version: '1.0', timestamp: new Date().toISOString(), data: store.snapshot() };
    } catch (error) {
      console.error('[autobackup] create failed:', error);
      return null;
    }
  }

  /** Kunci salinan, terbaru dahulu. Nama mengandungi tarikh dan masa, jadi susunan abjad ialah susunan masa. */
  listBackups() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    return keys.sort().reverse();
  }

  cleanOldBackups(keep = MAX_BACKUPS) {
    for (const key of this.listBackups().slice(Math.max(0, keep))) localStorage.removeItem(key);
  }

  saveBackup() {
    const backup = this.createBackup();
    if (!backup) return false;

    const dataJson = JSON.stringify(backup.data);
    if (dataJson === this.lastDataJson) return false; // tiada perubahan sejak salinan terakhir

    const key = PREFIX + stamp();
    const json = JSON.stringify(backup);
    const other = otherUsage();
    const reserve = Math.max(MIN_RESERVE_CHARS, Math.round(other / 2));
    const room = SAFE_TOTAL_CHARS - other - reserve;
    const keep = Math.min(MAX_BACKUPS, Math.floor(room / (key.length + json.length)));

    if (keep < 1) {
      // Tiada ruang selamat: buang salinan supaya data utama tidak terjejas.
      this.dropAll();
      this.full = true;
      return true;
    }

    try {
      this.cleanOldBackups(keep - 1);
      localStorage.setItem(key, json);
      localStorage.setItem(LATEST_KEY, key);
      this.lastDataJson = dataJson;
      this.full = false;
      return true;
    } catch (error) {
      // Ruang penuh: utamakan data sebenar, bukan salinan.
      console.warn('[autobackup] save failed, copies removed to free space:', error);
      this.dropAll();
      this.full = true;
      return true;
    }
  }

  dropAll() {
    this.cleanOldBackups(0);
    localStorage.removeItem(LATEST_KEY);
    this.lastDataJson = null;
  }

  readLatestDataJson() {
    try {
      const key = localStorage.getItem(LATEST_KEY);
      const raw = key ? localStorage.getItem(key) : null;
      return raw ? JSON.stringify(JSON.parse(raw).data) : null;
    } catch {
      return null;
    }
  }

  loadBackup(backupKey) {
    try {
      const raw = localStorage.getItem(backupKey);
      if (!raw) return null;
      const backup = JSON.parse(raw);
      store.replaceAll(backup.data);
      return backup;
    } catch (error) {
      console.error('[autobackup] restore failed:', error);
      return null;
    }
  }

  loadLatestBackup() {
    const key = localStorage.getItem(LATEST_KEY);
    return key ? this.loadBackup(key) : null;
  }

  /** Muat turun data semasa sebagai nemu_backup_YYYYMMDD_HHMMSS.json.
      Formatnya sama dengan sandaran biasa, jadi boleh dipulihkan melalui Tetapan. */
  downloadBackup() {
    const filename = `nemu_backup_${stamp()}.json`;
    const blob = new Blob([JSON.stringify(store.snapshot(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return filename;
  }

  tick() {
    if (!this.dirty) return;
    this.dirty = false;
    if (this.saveBackup()) notify();
  }

  start() {
    if (this.isRunning || typeof localStorage === 'undefined') return;
    this.isRunning = true;
    if (!this.unsubscribe) this.unsubscribe = store.subscribe(() => { this.dirty = true; });
    this.lastDataJson = this.readLatestDataJson();
    this.dirty = true;
    this.tick();
    this.timerId = setInterval(() => this.tick(), this.interval);
    notify();
  }

  stop() {
    if (!this.isRunning) return;
    clearInterval(this.timerId);
    this.timerId = null;
    this.isRunning = false;
    notify();
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      interval: this.interval,
      backupCount: this.listBackups().length,
      latestBackup: localStorage.getItem(LATEST_KEY),
      full: this.full,
    };
  }
}

export const autoBackup = new AutoBackup();

// Mula 2 saat selepas halaman siap dimuat supaya tidak melambatkan permulaan.
if (typeof window !== 'undefined') {
  const begin = () => setTimeout(() => autoBackup.start(), 2000);
  if (document.readyState === 'complete') begin();
  else window.addEventListener('load', begin, { once: true });
}
