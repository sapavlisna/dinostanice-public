// Zvířata se míjejí, aniž by se prolnula nebo třásla: node --test tests/js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ramp, rowGap, settle } from '../../web/crowd.js';

const ASPECT = 9 / 16, DT = 1 / 60;
const body = (id, x, y, more) => ({ id, x, y, len: 0.2, lo: 0.77, hi: 0.965, free: 1, ...more });
const rowsAt = (list, met = new Map()) => { settle(list, met, ASPECT); return list.map((b) => b.row); };

/* Nechá zvířata jít po drahách a vrátí řádky, které jim vyšly v každém kroku. */
function run(make, seconds, met = new Map()) {
  const out = [];
  for (let t = 0; t < seconds; t += DT) out.push(rowsAt(make(t), met));
  return out;
}

function flips(rows, k) {
  let n = 0, was = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = rows[i][k] - rows[i - 1][k];
    if (Math.abs(d) < 1e-5) continue;
    if (was * d < 0) n++;
    was = d;
  }
  return n;
}

test('odstup nabíhá plynule', () => {
  assert.equal(ramp(0.1, 0.2, 0.3), 1);
  assert.equal(ramp(0.3, 0.2, 0.3), 0);
  assert.ok(ramp(0.299, 0.2, 0.3) < 0.001);
});

test('dva proti sobě na téže dráze se rozestoupí a vrátí se zpátky', () => {
  const make = (t) => [body('a', 0.1 + 0.05 * t, 0.87), body('b', 0.9 - 0.05 * t, 0.87)];
  const rows = run(make, 16);
  const mid = rows[Math.round(8 / DT)];
  assert.ok(Math.abs(mid[0] - mid[1]) > 0.95 * rowGap(make(0)[0], make(0)[1], ASPECT));
  for (const y of rows[rows.length - 1]) assert.ok(Math.abs(y - 0.87) < 1e-6);
  for (const k of [0, 1]) {
    assert.ok(flips(rows, k) <= 1, 'uhne se jednou tam a jednou zpátky');
    for (let i = 1; i < rows.length; i++) assert.ok(Math.abs(rows[i][k] - rows[i - 1][k]) < 0.002, 'bez skoku');
  }
});

test('na hranici doteku se odstup nezapíná a nevypíná', () => {
  // vzdálenost se chvěje kolem místa, kde se začíná uhýbat
  for (const at of [0.19, 0.24, 0.29]) {
    const met = new Map();
    const rows = run((t) => [body('a', 0.4, 0.87), body('b', 0.4 + at + 0.0005 * Math.sin(t * 90), 0.87)], 3, met);
    for (let i = 1; i < rows.length; i++) assert.ok(Math.abs(rows[i][0] - rows[i - 1][0]) < 0.0004, `krok ${i} při ${at}`);
  }
});

test('strana se během setkání nemění, i když si dráhy vymění pořadí o kousek', () => {
  const met = new Map();
  const rows = run((t) => [body('a', 0.4, 0.87 + 0.004 * Math.sin(t * 3)), body('b', 0.5, 0.87)], 8, met);
  const side = Math.sign(rows[0][1] - rows[0][0]);
  for (const r of rows) assert.equal(Math.sign(r[1] - r[0]), side);
});

test('na cestičce k divákovi se uhýbá do strany', () => {
  const list = [body('a', 0.45, 0.8, { up: true }), body('b', 0.45, 0.82, { up: true })];
  settle(list, new Map(), ASPECT);
  assert.ok(Math.abs(list[0].side - list[1].side) > 0.15);
});

test('nevejdou se vedle sebe: vrátí je jako těsnou dvojici', () => {
  const lane = { lo: 0.80, hi: 0.81 };
  assert.equal(settle([body('a', 0.4, 0.8, lane), body('b', 0.5, 0.8, lane)], new Map(), ASPECT).length, 1);
  assert.equal(settle([body('a', 0.4, 0.87), body('b', 0.5, 0.87)], new Map(), ASPECT).length, 0);
});

test('ryby nad sebou si do hloubky neuhýbají', () => {
  const fish = (id, z) => body(id, 0.5, 0.83, { z, tall: 0.1, lo: 0.7, hi: 0.98 });
  const far = rowsAt([fish('a', 0.2), fish('b', 0.5)]), near = rowsAt([fish('a', 0.4), fish('b', 0.42)]);
  assert.ok(Math.abs(far[0] - far[1]) < 1e-9);
  assert.ok(Math.abs(near[0] - near[1]) > 0.04);
});

test('překážka má přednost a druhý kvůli ní uhne víc', () => {
  const clear = (row) => Math.max(row, 0.9);
  const [a, b] = rowsAt([body('a', 0.4, 0.92, { clear }), body('b', 0.45, 0.91)]);
  assert.ok(a >= 0.9);
  assert.ok(Math.abs(a - b) > 0.045);
});

test('přeskok za okrajem s ostatními nehne', () => {
  const still = (x, seen) => rowsAt([body('a', 0.95, 0.87), body('b', x, 0.87, { seen, len: 0.5 })])[0];
  assert.ok(Math.abs(still(1.24, 0) - still(-0.24, 0)) < 1e-9);
});
