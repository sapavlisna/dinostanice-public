// Život ve vesmíru, hostina u překvapení a výbuch sopky: node --test tests/js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../../web/cosmos.js';
import { SEATS, seatGuests, swoop } from '../../web/feast.js';
import { eruptionAt } from '../../web/backdrops/eruption.js';
import { depthScale } from '../../web/backdrops/landscape.js';
import { EARTH, HOPS, SOLIDS } from '../../web/backdrops/vesmir.layout.js';

const ROOT = new URL('../../', import.meta.url), ASPECT = 9 / 16, DT = 1 / 30;
const src = readFileSync(new URL('scenes/vesmir/render.js', ROOT), 'utf-8')
  .replaceAll("from '/web/", `from '${new URL('web/', ROOT)}`);
const cfg = (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default.motions.space;
const KEYS = JSON.parse(readFileSync(new URL('scenes/vesmir/scene.json', ROOT), 'utf-8')).creatures.map((c) => c.key);

function rng(seed) {
  let a = seed;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

function run(seconds, { fresh = false, seed = 7, keys = KEYS, each = () => {} } = {}) {
  const rnd = rng(seed), space = C.createSpace(cfg, ASPECT);
  const cast = keys.map((key) => { const a = { key, dir: 1 }; C.arrive(space, a, 0, rnd, fresh); return a; });
  for (let now = DT; now < seconds; now += DT) {
    for (const a of cast) C.step(space, a, now, DT, rnd);
    each({ now, space, cast });
  }
  return { space, cast };
}

test('každý druh má povahu a nikdo se neztratí z obrazovky', () => {
  for (const k of KEYS) assert.ok(cfg.ways[k], k);
  const seen = new Map();
  run(240, { each: ({ now, cast }) => {
    for (const { key, sp } of cast) {
      assert.ok(Number.isFinite(sp.x + sp.y + sp.row + sp.bank + sp.turn), key);
      if (now > 12 && sp.way !== 'flyby') assert.ok(sp.x > 0.02 && sp.x < 0.98 && sp.y > 0.05 && sp.y < 0.95, `${key} ${sp.x} ${sp.y}`);
      if (!sp.hidden && sp.x > 0 && sp.x < 1) seen.set(key, (seen.get(key) || 0) + DT);
    }
  } });
  for (const k of KEYS) assert.ok(seen.get(k) > 60, `${k} je vidět jen ${seen.get(k)} s`);
});

test('nový tvor přiletí zleva a do deseti vteřin je celý vidět', () => {
  const start = run(DT * 2, { fresh: true });
  for (const a of start.cast) assert.ok(a.sp.x < 0, a.key);
  const later = run(10, { fresh: true });
  for (const a of later.cast) if (a.sp.way !== 'flyby') assert.ok(a.sp.x > 0.08, `${a.key} ${a.sp.x}`);
});

test('družice zalétá za Zemi a zase před ni', () => {
  const y = EARTH.row - EARTH.up * depthScale(EARTH.row), rad = EARTH.rad * depthScale(EARTH.row) * ASPECT, deep = EARTH.rad * depthScale(EARTH.row) / 4.4;
  let behind = 0, front = 0;
  run(80, { keys: ['satelit'], each: ({ cast }) => {
    const s = cast[0].sp;
    if (Math.hypot(s.x - EARTH.x, (s.y - y) * ASPECT) > rad) return;
    assert.ok(Math.abs(s.row - EARTH.row) > deep, `prochází Zemí: ${s.row}`);
    if (s.row < EARTH.row) behind++; else front++;
  } });
  assert.ok(behind > 30 && front > 30);
});

test('skokani neskáčou skrz věci na Měsíci', () => {
  for (const row of HOPS) for (const o of SOLIDS) assert.ok(Math.abs(row - o.row) > o.deep * depthScale(o.row) / 4.4 + 0.02, `${row} u ${o.x}/${o.row}`);
});

test('k prachu se volní letci i skokani slétnou a zamávají', () => {
  const f = { x: 0.45, y: 0.36, ready: true, gone: false }, near = new Set(), waved = new Set();
  run(40, { each: ({ now, space, cast }) => {
    if (Math.abs(now - 20) < DT / 2) C.treat(space, f);
    if (now < 26) return;
    for (const { key, sp } of cast) {
      if (Math.abs(sp.x - f.x) < 0.25) near.add(key);
      if (sp.wave > 0.9 && near.has(key)) waved.add(key);
    }
  } });
  for (const k of ['planeta', 'ufo', 'hvezda', 'kosmonaut', 'mimozemstan']) assert.ok(near.has(k) && waved.has(k), k);
});

test('odcházející zmizí za okrajem', () => {
  const { space, cast } = run(20);
  for (const a of cast) { a.exiting = true; a.dir = a.sp.x > 0.5 ? 1 : -1; }
  const out = new Set();
  for (let now = 20; now < 45; now += DT) for (const a of cast) {
    if (out.has(a)) continue;
    C.step(space, a, now, DT);
    if (a.sp.x > 1.3 || a.sp.x < -0.3) out.add(a);
  }
  assert.equal(out.size, cast.length, cast.filter((a) => !out.has(a)).map((a) => a.key).join());
});

test('hosté obsadí různá místa čelem k jídlu a nikdo navíc', () => {
  const rnd = rng(3), f = { x: 0.45, y: 0.88 };
  for (let k = 0; k < 200; k++) {
    const list = Array.from({ length: 1 + Math.floor(rnd() * 9) }, (_, i) => ({ a: i, x: rnd(), half: 0.05 + 0.12 * rnd(), row: rnd() < 0.1 ? 0.8 : null }));
    const out = seatGuests(f, list, 0.76, 0.955);
    assert.equal(out.length, Math.min(SEATS, list.length));
    for (const s of out) {
      assert.equal(Math.sign(f.x - s.x), s.dir);
      assert.ok(s.y >= 0.76 && s.y <= 0.955);
      for (const q of out) if (q !== s && list[q.a].row == null && list[s.a].row == null) assert.ok(q.dir !== s.dir || Math.abs(q.y - s.y) > 0.02);
    }
  }
});

test('letec popadne jídlo a plynule se vrátí do své výšky', () => {
  for (const [x, dir] of [[0.1, 1], [0.44, -1], [0.9, 1], [0.46, 1]]) {
    const p = swoop({ x, y: 0.2 }, { x: 0.45, y: 0.8 }, dir), g = p.at(p.grabAt), end = p.at(p.time);
    assert.ok(Math.abs(g.x - 0.45) < 1e-9 && Math.abs(g.y - 0.8) < 1e-9 && Math.abs(end.y - 0.2) < 1e-9);
    let last = p.at(0);
    for (let t = DT; t < p.time; t += DT) {
      const q = p.at(t);
      assert.ok(Math.hypot(q.x - last.x, q.y - last.y) < 0.045, `skok v ${t}`);
      last = q;
    }
  }
});

test('sopka vybuchne jednou za cyklus a mezitím má klid', () => {
  let bursts = 0, busy = 0, on = false;
  for (let t = 0; t < 1700; t += 0.25) {
    const E = eruptionAt(t);
    if (E) { busy += 0.25; assert.ok(E.power >= 0 && E.power <= 1 && E.heat >= 0 && E.heat <= 1); }
    if (E && !on) bursts++;
    on = !!E;
  }
  assert.equal(bursts, 10);
  assert.ok(busy / 1700 < 0.3);
});
