// Život raket na kosmodromu: node --test tests/js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../../web/rockets.js';
import { depthScale } from '../../web/backdrops/landscape.js';
import { ITEMS, PADS } from '../../web/backdrops/kosmodrom.layout.js';

const ROOT = new URL('../../', import.meta.url), ASPECT = 9 / 16, DT = 1 / 30;
const src = readFileSync(new URL('scenes/kosmodrom/render.js', ROOT), 'utf-8')
  .replaceAll("from '/web/", `from '${new URL('web/', ROOT)}`);
const cfg = (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default.motions.rocket;

function rng(seed) {
  let a = seed;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

function run(seconds, n, { seed = 7, each = () => {}, fresh = false } = {}) {
  const rnd = rng(seed), port = R.createPort(cfg, depthScale), cast = [];
  const add = (now, isNew, extra = {}) => { const a = { ...extra }; cast.push(a); R.arrive(port, a, now, rnd, isNew); return a; };
  for (let i = 0; i < n; i++) add(0, fresh);
  for (let now = 0; now < seconds; now += DT) {
    for (const a of cast) {
      if (a.gone) continue;
      R.step(port, a, now, DT, rnd);
      if (a.rk.gone) { a.gone = true; R.leave(port, a); }     // jako scéna
    }
    each({ now, port, cast, add });
  }
  return { port, cast };
}

test('na jedné rampě stojí nejvýš jedna raketa a odpočítává jen jedna', () => {
  const ground = new Set(['stand', 'count']);
  run(400, 9, { each: ({ now, cast }) => {
    const pads = cast.filter((a) => ground.has(a.rk.phase)).map((a) => a.rk.pad);
    assert.equal(new Set(pads).size, pads.length, `dvě rakety na rampě v čase ${now.toFixed(1)}`);
    assert.ok(cast.filter((a) => a.rk.phase === 'count').length <= 1);
  } });
});

test('každá raketa odstartuje, proletí mezi hvězdami a tahač ji zase přiveze', () => {
  const seen = new Map();
  run(500, 8, { each: ({ cast }) => cast.forEach((a, i) => seen.set(i, (seen.get(i) || new Set()).add(a.rk.phase))) });
  for (const [i, phases] of seen) for (const p of ['stand', 'count', 'lift', 'orbit', 'truck']) assert.ok(phases.has(p), `raketa ${i} nezažila ${p}`);
});

test('pohyb nikde neskočí, dokud je raketa vidět', () => {
  const was = new Map();
  run(300, 7, { each: ({ now, cast }) => cast.forEach((a, i) => {
    const r = a.rk, w = was.get(i);
    const seen = !r.hidden && r.x > -0.1 && r.x < 1.1 && r.y > -0.3;
    if (w && seen && w.seen) {
      assert.ok(Math.abs(r.x - w.x) < 0.012 && Math.abs(r.y - w.y) < 0.045, `skok ${w.phase}->${r.phase} v ${now.toFixed(2)}: ${(r.x - w.x).toFixed(3)} ${(r.y - w.y).toFixed(3)}`);
    }
    was.set(i, { x: r.x, y: r.y, phase: r.phase, seen });
  }) });
});

test('nová raketa přijede zleva na tahači, i když je plno, a do půl minuty stojí na rampě', () => {
  let guest = null, parked = 0;
  run(60, 8, { each: ({ now, add }) => {
    if (!guest && now > 5) { guest = add(now, true); assert.equal(guest.rk.phase, 'truck'); assert.ok(guest.rk.x < 0); }
    if (guest && !parked && guest.rk.phase === 'stand') parked = now;
  } });
  assert.ok(parked && parked < 35, `zaparkovala v ${parked}`);
});

test('po startu z tahače tahač odjede a rampu uvolní', () => {
  const { port, cast } = run(70, 1, { fresh: true });
  assert.equal(cast[0].rk.empty, null);
  assert.ok(port.pads.filter((p) => p.owner).length <= 1);
});

test('palivo odpálí nejbližší stojící raketu hned', () => {
  let fired = null, at = 0;
  run(30, 4, { each: ({ now, port }) => {
    if (!fired && now > 2 && !port.counting) { fired = R.fuel(port, 0.3); R.ignite(fired); at = now; }
    if (fired && now > at + 0.2 && now < at + 1) assert.equal(fired.rk.phase, 'count');
  } });
  assert.ok(fired);
});

test('odcházející raketa odletí a zmizí odkudkoli', () => {
  const { cast } = run(150, 7, { each: ({ now, cast: c }) => { if (now > 20 && now < 21) c.forEach((a) => { a.exiting = true; }); } });
  assert.ok(cast.every((a) => a.gone), cast.map((a) => a.rk.phase).join(' '));
});

test('věci nestojí na rampě ani na cestě tahače', () => {
  for (const it of ITEMS) {
    for (const p of PADS) {
      const wide = 0.17 * depthScale(p.row) * ASPECT, half = (it.w ? it.w * 0.45 : 0.055) * depthScale(it.row) * ASPECT;
      const near = Math.abs(it.x - p.x) < wide + half;
      assert.ok(!near || Math.abs(it.row - p.row) > 0.05, `${it.kind} ${it.x} překáží rampě ${p.x}`);
      assert.ok(Math.abs(it.row - p.road) > 0.035, `${it.kind} ${it.x} stojí na cestě`);
    }
  }
});

test('tahače na jedné cestě do sebe nevjedou', () => {
  let guests = 0, seen = 0;
  run(500, 7, { each: ({ now, cast, add }) => {
    if (now > 20 + guests * 30 && guests < 6) { add(now, true); guests++; }
    for (const road of new Set(PADS.map((p) => p.road))) {
      const cars = cast.map((a) => R.truckAt(a.rk)).filter((c) => c && c.x > -0.1 && c.x < 1.1 && Math.abs(c.row - road) < 0.02).map((c) => c.x).sort((p, q) => p - q);
      if (cars.length > 1) seen++;
      for (let i = 1; i < cars.length; i++) assert.ok(cars[i] - cars[i - 1] > 0.17, `srážka v ${now.toFixed(1)}: ${cars}`);
    }
  } });
  assert.ok(seen > 0, 'dva tahače na cestě se vůbec nepotkaly');
});
