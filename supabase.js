'use strict';
/* Nemu × Supabase — sync tipis tanpa library.
   Semua data localStorage kekal sebagai sumber utama.
   Supabase digunakan untuk backup/sync silang peranti sahaja.

   NOTA: API keys telah dialihkan ke environment variables untuk keselamatan.
   Sila buat fail .env berdasarkan .env.example */

// Environment variables - akan dimuat dari .env atau build process
const URL  = import.meta.env?.VITE_SUPABASE_URL || '';
const KEY  = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';
const TABLE = 'nemu_snapshots';

// Validation - pastikan API keys ada sebelum guna
function validateConfig() {
  if (!URL || !KEY) {
    console.warn('[supabase.js] Supabase credentials not configured. Cloud sync disabled.');
    return false;
  }
  return true;
}

/* ---- auth ---- */
let _session = null;

async function api(path, opts = {}) {
  try {
    if (!validateConfig()) {
      throw new Error('[supabase.js] Supabase not configured. Please set environment variables.');
    }

    // Validate URL construction
    if (!URL || typeof URL !== 'string' || !URL.startsWith('https://')) {
      throw new Error(`[supabase.js] Invalid SUPABASE_URL: "${URL}"`);
    }
    if (!path || typeof path !== 'string') {
      throw new Error(`[supabase.js] Invalid path: "${path}"`);
    }

    const fullUrl = `${URL}${path}`;
    console.log(`[supabase.js] API call: ${opts.method || 'GET'} ${fullUrl}`);

    const headers = {
      'apikey': KEY,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    };

    if (_session?.access_token) {
      headers['Authorization'] = `Bearer ${_session.access_token}`;
    }

    console.log('[supabase.js] Request headers:', JSON.stringify(Object.keys(headers)));
    if (opts.body) {
      console.log('[supabase.js] Request body length:', opts.body.length);
    }

    const res = await fetch(fullUrl, { ...opts, headers });

    console.log(`[supabase.js] Response status: ${res.status}`);

    if (!res.ok) {
      const errorText = await res.text();
      console.error(`[supabase.js] API error: ${res.status} ${errorText}`);
      throw new Error(errorText);
    }

    const result = res.status === 204 ? null : await res.json();
    console.log('[supabase.js] API call successful');
    return result;
  } catch (error) {
    console.error('[supabase.js] api() caught error:', error);
    throw error;
  }
}

export async function signUp(email, password) {
  const data = await api('/auth/v1/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  _session = data?.session || data;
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
  try {
    console.log('[supabase.js] pushSnapshot() called');

    if (!validateConfig()) {
      throw new Error('[supabase.js] Supabase not configured');
    }

    if (!_session?.user?.id) {
      console.error('[supabase.js] pushSnapshot: No session or user ID');
      throw new Error('Tidak log masuk.');
    }

    const uid = _session.user.id;
    console.log('[supabase.js] User ID:', uid);

    if (!snapshot || typeof snapshot !== 'object') {
      throw new Error(`[supabase.js] Invalid snapshot: ${typeof snapshot}`);
    }

    // Step 1: Delete existing snapshot
    console.log('[supabase.js] Deleting existing snapshot');
    await api(`/rest/v1/${TABLE}?user_id=eq.${uid}`, {
      method: 'DELETE',
      headers: { 'Prefer': 'return=minimal' },
    });

    // Step 2: Insert new snapshot
    console.log('[supabase.js] Inserting new snapshot');
    const timestamp = new Date().toISOString();

    const payload = {
      user_id: uid,
      data: snapshot,
      updated_at: timestamp
    };

    await api(`/rest/v1/${TABLE}`, {
      method: 'POST',
      headers: { 'Prefer': 'return=minimal' },
      body: JSON.stringify(payload),
    });

    console.log('[supabase.js] pushSnapshot completed successfully');
  } catch (error) {
    console.error('[supabase.js] pushSnapshot failed:', error);
    throw error;
  }
}

export async function pullSnapshot() {
  try {
    console.log('[supabase.js] pullSnapshot() called');

    if (!validateConfig()) {
      throw new Error('[supabase.js] Supabase not configured');
    }

    if (!_session?.user?.id) {
      console.error('[supabase.js] pullSnapshot: No session or user ID');
      throw new Error('Tidak log masuk.');
    }

    const userId = _session.user.id;
    const rows = await api(`/rest/v1/${TABLE}?user_id=eq.${userId}&select=data,updated_at&limit=1`);

    const result = rows?.[0] ?? null;
    console.log('[supabase.js] pullSnapshot completed');
    return result;
  } catch (error) {
    console.error('[supabase.js] pullSnapshot failed:', error);
    throw error;
  }
}

// Export validation function untuk check dari app
export function isConfigured() {
  return validateConfig();
}
