// Zvířata obcházejí keře, pařezy a kmeny: node --test tests/js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SLOPE, clearRow, depthOf, freeX, reach } from '../../web/obstacles.js';
import { depthScale } from '../../web/backdrops/landscape.js';

const ASPECT = 9 / 16;
const ROOT = new URL('../../', import.meta.url);

/* render.js importuje absolutní cesty serveru (/web/…), v Node se přepíšou na soubory. */
async function sceneOf(key, layout) {
  const src = readFileSync(new URL(`scenes/${key}/render.js`, ROOT), 'utf-8')
    .replaceAll("from '/web/", `from '${new URL('web/', ROOT)}`);
  const def = (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default;
  return { def, solids: (await import(new URL(`web/backdrops/${layout}.layout.js`, ROOT))).SOLIDS };
}

// délka největšího tvora v nejbližším plánu (podíl šířky): kůň a kráva, housenka, velociraptor, manta;
// kdo je delší, má vlastní dráhu
const SCENES = { les: ['forest', 0.26], dvorek: ['dvorek', 0.26], louka: ['louka', 0.19], cretaceous: ['cretaceous', 0.36], aquarium: ['aquarium', 0.44] };
const LONG = { snake: 0.37, apatosaurus3d: 0.465 };
const bodyOn = (item, body) => {
  const long = Object.keys(LONG).find((k) => item.species === k || (item.only || []).includes(k) || (item.name || '').startsWith(k));
  return long ? LONG[long] : body;
};

test('louka: na trasy a dráhy pro ostatní had nesmí', async () => {
  const { def } = await sceneOf('louka', 'louka');
  for (const p of def.paths) assert.ok(p.species || (p.except || []).includes('snake'), p.name);
  for (const b of def.bands.filter((v) => v.lanes && v.name !== 'snakeTrail')) assert.ok(b.except.includes('snake'), b.name);
});

test('křída: apatosaurus smí jen na dráhu u vody a na zadní břeh', async () => {
  const { def } = await sceneOf('cretaceous', 'cretaceous');
  for (const p of def.paths) assert.ok((p.except || []).includes('apatosaurus3d'), p.name);
  assert.ok(def.bands.find((b) => b.name === 'shore').except.includes('apatosaurus3d'));
});

/* Projde čáru po malých krocích a vrátí, kam zvíře opravdu šláplo. */
function walk(points, solids, body) {
  const sides = new Map(), steps = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [p, q] = [points[i], points[i + 1]];
    for (let k = 0; k < 400; k++) {
      const x = p.x + (q.x - p.x) * k / 400, want = p.y + (q.y - p.y) * k / 400;
      const b = body * depthScale(want);
      steps.push({ x, want, b, row: clearRow(solids, x, want, want, b, ASPECT, depthScale, sides) });
    }
  }
  return steps;
}

function checkClear(steps, solids, name) {
  const side = new Map();
  for (const s of steps) {
    assert.ok(Math.abs(s.row - s.want) < 0.045, `${name}: velká zajížďka u x=${s.x.toFixed(2)} (${(s.row - s.want).toFixed(3)})`);
    for (const o of solids) {
      const r = reach(o, s.b, ASPECT, depthScale);
      if (Math.abs(s.x - o.x) >= r.x) { side.delete(o); continue; }
      const where = `${name}: x=${s.x.toFixed(2)} y=${s.want.toFixed(3)} u překážky ${o.x}/${o.row}`;
      assert.ok(Math.abs(s.row - o.row) >= r.row * 0.95, `${where} jde skrz`);
      const now = Math.sign(s.want - o.row);
      if (side.has(o)) assert.equal(now, side.get(o), `${where} trasa překážku protíná`);
      side.set(o, now);
    }
  }
}

for (const [key, [layout, body]] of Object.entries(SCENES)) {
  test(`${key}: žádná dráha nevede skrz překážku`, async () => {
    const { def, solids } = await sceneOf(key, layout);
    for (const band of def.bands.filter((b) => b.lanes)) {
      for (const y of band.rows || band.lanes) checkClear(walk([{ x: -0.25, y }, { x: 1.25, y }], solids, bodyOn(band, body)), solids, `dráha ${y}`);
    }
  });
  test(`${key}: žádná trasa nevede skrz překážku`, async () => {
    const { def, solids } = await sceneOf(key, layout);
    for (const p of def.paths || []) {
      checkClear(walk(p.loop ? [...p.points, p.points[0]] : p.points, solids, bodyOn(p, body)), solids, p.name);
    }
  });
  test(`${key}: jídlo nespadne do překážky`, async () => {
    const { def, solids } = await sceneOf(key, layout);
    if (def.food && def.food.sink) return;
    for (let x = 0.05; x < 0.96; x += 0.05) {
      for (const row of [0.845, 0.875, 0.905]) {
        const at = freeX(solids, x, row, 0.05, ASPECT, depthScale);
        assert.ok(solids.every((o) => {
          const r = reach(o, 0.05, ASPECT, depthScale);
          return Math.abs(row - o.row) >= r.row || Math.abs(at - o.x) >= r.x;
        }), `x=${x} y=${row}`);
      }
    }
  });
}

test('odsun k překážce zvíře neprotlačí na druhou stranu', () => {
  const o = { x: 0.5, row: 0.85, half: 0.1, deep: 0.04 }, sides = new Map();
  let last = 0.82;
  for (let x = 0.1; x < 0.9; x += 0.002) {
    const want = x > 0.25 ? 0.87 : 0.82;          // uhýbá jinému zvířeti dopředu
    const row = clearRow([o], x, 0.82, want, 0.2, ASPECT, depthScale, sides);
    if (Math.abs(x - 0.5) < reach(o, 0.2, ASPECT, depthScale).x) assert.ok(row < o.row, `x=${x}`);
    last = row;
  }
  assert.ok(last > 0.86, 'za překážkou se vrátí, kam ho odsun vede');
});

test('bližší řádek je ve 3D vrstvě vždy blíž k divákovi', () => {
  assert.ok(Math.abs(depthOf(0.6, 1000) - depthOf(0.5, 1000) - SLOPE * 100) < 1e-6);
});
