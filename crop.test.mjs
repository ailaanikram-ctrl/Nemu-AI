import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRect } from './crop.js';

const B = { w: 400, h: 300 };

test('clamp dalam bounds', () => {
  const r = clampRect({ x: -10, y: -10, w: 100, h: 75 }, B, null);
  assert.ok(r.x >= 0 && r.y >= 0);
});
test('kunci nisbah', () => {
  const r = clampRect({ x: 0, y: 0, w: 200, h: 50 }, B, 2);
  assert.ok(Math.abs(r.w / r.h - 2) < 0.01);
});
test('saiz minimum 48px', () => {
  const r = clampRect({ x: 0, y: 0, w: 10, h: 10 }, B, null);
  assert.ok(r.w >= 48 && r.h >= 48);
});
test('tidak keluar kanan/bawah', () => {
  const r = clampRect({ x: 390, y: 290, w: 200, h: 100 }, B, null);
  assert.ok(r.x + r.w <= B.w);
  assert.ok(r.y + r.h <= B.h);
});
