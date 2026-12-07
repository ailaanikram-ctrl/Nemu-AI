'use strict';
/* Nemu × Supabase: klien nipis tanpa library.
   localStorage kekal sebagai sumber utama; Supabase hanya untuk sandaran dan sync silang peranti.
   Kunci "publishable" memang selamat di klien kerana RLS (lihat supabase.sql) mengunci data setiap pengguna. */

const SB_URL = 'https://jhpvoyxyctcnldngtfks.supabase.co';
const SB_KEY = 'sb_publishable_9P3nAspwJ-uvxoW32bcJFw_ln_2O17a';
const TABLE = 'nemu_snapshots';
const SESSION_KEY = 'nemu.sb.session';
const EXPIRED = 'Sesi tamat. Log masuk semula.';

let _session = null;
let _refreshing = null;

function save() {
  try {
    if (_session) localStorage.setItem(SESSION_KEY, JSON.stringify(_session));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* storan penuh atau dilarang */ }
}

function adopt(data) {
  if (!data || !data.access_token) return null;
  _session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: data.user || _session?.user,
  };
  save();
  return _session;
}

async function readError(res) {
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    return j.msg || j.message || j.error_description || j.error || text;
  } catch { return text || res.statusText; }
}

/** Token akses tamat dalam ~1 jam; tanpa ini sync senyap-senyap gagal selepas sejam. */
function refresh() {
  if (_refreshing) return _refreshing;
  if (!_session?.refresh_token) return Promise.reject(new Error(EXPIRED));
  _refreshing = (async () => {
    const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: _session.refresh_token }),
    });
    if (!res.ok) {
      if (res.status >= 400 && res.status < 500) { _session = null; save(); }
      throw new Error(EXPIRED);
    }
    adopt(await res.json());
  })().finally(() => { _refreshing = null; });
  return _refreshing;
}

async function api(path, opts = {}, canRetry = true) {
  const publicAuth = ['/auth/v1/signup', '/auth/v1/token', '/auth/v1/otp', '/auth/v1/verify'].some((p) => path.startsWith(p));
  if (!publicAuth && _session?.expires_at && _session.expires_at - 60 < Date.now() / 1000) await refresh();
  const headers = { apikey: SB_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (!publicAuth && _session?.access_token) headers.Authorization = `Bearer ${_session.access_token}`;
  const res = await fetch(`${SB_URL}${path}`, { ...opts, headers });
  if (res.status === 401 && canRetry && !publicAuth && _session) {
    await refresh();
    return api(path, opts, false);
  }
  if (!res.ok) throw new Error(await readError(res));
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/* ---- auth ---- */

export async function signUp(email, password) {
  const data = await api('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
  const session = adopt(data?.session || data);
  // Jika "Confirm email" dihidupkan di Supabase, tiada sesi diberi sehingga emel disahkan.
  return { needsConfirm: !session, user: data?.user || null };
}

export async function signIn(email, password) {
  const data = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  adopt(data);
  return data;
}

/** Hantar kod sekali guna ke emel. Pengguna baharu dicipta automatik. */
export async function sendOtp(email) {
  await api('/auth/v1/otp', { method: 'POST', body: JSON.stringify({ email, create_user: true }) });
}

/** Sahkan kod 6-8 digit; jika betul, sesi terus dibuat. */
export async function verifyOtp(email, token) {
  const data = await api('/auth/v1/verify', {
    method: 'POST',
    body: JSON.stringify({ type: 'email', email, token: String(token).replace(/\s+/g, '') }),
  });
  if (!adopt(data)) throw new Error('Kod tidak sah atau sudah tamat.');
  return data;
}

export async function signOut() {
  await api('/auth/v1/logout', { method: 'POST' }).catch(() => {});
  _session = null;
  save();
}

export function getSession() { return _session?.access_token ? _session : null; }

export function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    _session = raw ? JSON.parse(raw) : null;
  } catch { _session = null; }
}

export function persistSession() { save(); }

/* ---- data ---- */

/** Satu baris setiap pengguna. Upsert satu langkah: tiada tetingkap di mana data awan kosong. */
export async function pushSnapshot(snapshot) {
  const uid = getSession()?.user?.id;
  if (!uid) throw new Error('Tidak log masuk.');
  await api(`/rest/v1/${TABLE}?on_conflict=user_id`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: uid, data: snapshot, updated_at: new Date().toISOString() }),
  });
}

export async function pullSnapshot() {
  const uid = getSession()?.user?.id;
  if (!uid) throw new Error('Tidak log masuk.');
  const rows = await api(`/rest/v1/${TABLE}?user_id=eq.${uid}&select=data,updated_at&limit=1`);
  return rows?.[0] ?? null;
}
