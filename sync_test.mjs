import test from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { store } = await import('./store.js');
const T = (id, at, extra = {}) => ({ id, title: id, createdAt: at, updatedAt: at, status: 'open', ...extra });

test('item baharu dari awan ditambah, item tempatan kekal', () => {
  store.add(T('a', '2026-01-01T00:00:00Z'));
  store.merge({ tasks: [T('b', '2026-01-02T00:00:00Z')], countdowns: [], deleted: [] });
  assert.deepEqual(store.tasks.map((t) => t.id).sort(), ['a', 'b']);
});
test('versi terbaharu menang', () => {
  store.merge({ tasks: [T('a', '2026-01-01T00:00:00Z', { title: 'baru', updatedAt: '2030-01-01T00:00:00Z' })], countdowns: [], deleted: [] });
  assert.equal(store.tasks.find((t) => t.id === 'a').title, 'baru');
  store.merge({ tasks: [T('a', '2026-01-01T00:00:00Z', { title: 'lama', updatedAt: '2027-01-01T00:00:00Z' })], countdowns: [], deleted: [] });
  assert.equal(store.tasks.find((t) => t.id === 'a').title, 'baru');
});
test('padaman tempatan tidak dihidupkan semula oleh awan', () => {
  store.remove('b');
  store.merge({ tasks: [T('b', '2026-01-02T00:00:00Z')], countdowns: [], deleted: [] });
  assert.ok(!store.tasks.some((t) => t.id === 'b'));
});
test('padaman dari peranti lain dihormati', () => {
  store.merge({ tasks: [], countdowns: [], deleted: [{ id: 'a', at: '2031-01-01T00:00:00Z' }] });
  assert.ok(!store.tasks.some((t) => t.id === 'a'));
});
test('tetapan peranti tidak ditimpa', () => {
  store.saveSettings({ language: 'en' });
  store.merge({ tasks: [], countdowns: [], settings: { language: 'ms' }, deleted: [] });
  assert.equal(store.settings.language, 'en');
});
test('countdown digabung dan tiada perubahan pulang false', () => {
  const cd = { id: 'cd1', title: 'x', createdAt: '2026-02-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' };
  assert.equal(store.merge({ tasks: [], countdowns: [cd], deleted: [] }), true);
  assert.equal(store.merge({ tasks: [], countdowns: [cd], deleted: [] }), false);
});
