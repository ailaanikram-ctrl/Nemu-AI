'use strict';
/* Nemu × Supabase — sync tipis tanpa library.
   Semua data localStorage kekal sebagai sumber utama.
   Supabase digunakan untuk backup/sync silang peranti sahaja. */

const URL  = 'https://jhpvoyxyctcnldngtfks.supabase.co';
const KEY  = 'sb_publishable_9P3nAspwJ-uvxoW32bcJFw_ln_2O17a';
const TABLE = 'nemu_snapshots';

/* ---- auth ---- */
let _session = null;

async function api(path, opts = {}) {
  const headers = {
    'apikey': KEY,
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (_session?.access_token) headers['Authorization'] = `Bearer ${_session.access_token}`;
  const res = await fetch(`${URL}${path}`, { ...opts, headers });
  if (!res.ok) throw new Error(await res.text());
  return res.status === 204 ? null : res.json();
}

export async function signUp(email, password) {
  const data = await api('/auth/v1/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  // Jika Supabase hanya hantar kod (belum ada sesi), kekalkan tiada sesi sehingga kod disahkan.
  const session = data?.session || data;
  _session = session?.access_token ? session : null;
  return data;
}

/** Sahkan kod OTP yang dihantar ke emel semasa pendaftaran. */
export async function verifyOtp(email, token) {
  const data = await api('/auth/v1/verify', {
    method: 'POST',
    body: JSON.stringify({ type: 'signup', email, token: String(token).replace(/\s+/g, '') }),
  });
  if (!data?.access_token) throw new Error('Kod tidak sah atau sudah tamat.');
  _session = data;
  return data;
}

export async function signIn(email, password) {
  const data = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  _session = data;
  return data;
}

export async function signOut() {
  await api('/auth/v1/logout', { method: 'POST' }).catch(() => {});
  _session = null;
}

export function getSession() { return _session; }

export function loadSession() {
  try {
    const raw = localStorage.getItem('nemu.sb.session');
    if (raw) _session = JSON.parse(raw);
  } catch { _session = null; }
}

export function persistSession() {
  if (_session) localStorage.setItem('nemu.sb.session', JSON.stringify(_session));
  else localStorage.removeItem('nemu.sb.session');
}

/* ---- sync ---- */

export async function pushSnapshot(snapshot) {
  if (!_session?.user?.id) throw new Error('Tidak log masuk.');
  const uid = _session.user.id;
  await api(`/rest/v1/${TABLE}?user_id=eq.${uid}`, {
    method: 'DELETE',
    headers: { 'Prefer': 'return=minimal' },
  });
  await api(`/rest/v1/${TABLE}`, {
    method: 'POST',
    headers: { 'Prefer': 'return=minimal' },
    body: JSON.stringify({ user_id: uid, data: snapshot, updated_at: new Date().toISOString() }),
  });
}

export async function pullSnapshot() {
  if (!_session?.user?.id) throw new Error('Tidak log masuk.');
  const rows = await api(`/rest/v1/${TABLE}?user_id=eq.${_session.user.id}&select=data,updated_at&limit=1`);
  return rows?.[0] ?? null;
}
