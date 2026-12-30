/* Lesní mýtina: malovaná obloha a země, před nimi 3D les.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - obloha, mraky, kopce a země s cestičkou jsou namalované (landscape.js),
     - les v dálce, tráva a kvítí jsou z kit3d.js, jednou vykreslené do obrázku (`bake`),
     - keře, pařezy, kmeny a stromy z forest.layout.js stojí živě ve 3D vrstvě mezi
       zvířaty (`scenery`), takže zvíře projde před nimi, nebo za nimi,
     - ptáci na větvích, paprsky a listí se kreslí navrch (`drawFront`). */

import * as Kit from './kit3d.js';
import { ITEMS, SOLIDS, branchPoint, trailHalf, trailX } from './forest.layout.js';
import { HORIZON, clamp, clouds, contact, depthScale, drawClouds, lerp, makeCanvas, mix, path, pixelRatio, rgba, ridge, sky, turf,
         vignette, waveFn } from './landscape.js';

const SEED = 20261017;
const GROUND_TOP = 0.485;
const SUN = { x: 0.74, y: 0.155 };

// stejné slunce jako scenes/les/render.js: předkreslená tráva a živé keře stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xcfe2ff, ground: 0x5c5b3a, intensity: 1.05 },
  sun: { color: 0xfff0d4, intensity: 2.1, position: [0.62, 1.35, 0.95] },
  fill: { color: 0x9fc4e8, intensity: 0.5, position: [-0.8, 0.3, 0.6] },
};

const P = {
  SKY: { top: [64, 134, 204], mid: [140, 200, 236], low: [204, 230, 238], haze: [250, 240, 212], ground: [156, 192, 104] },
  RIDGE_FAR: [150, 178, 196], RIDGE_NEAR: [112, 150, 148],
  TURF: { far: [128, 168, 84], mid: [106, 152, 66], near: [78, 124, 50], light: [176, 210, 100], dark: [44, 86, 36] },
  PATH: { far: [206, 184, 138], near: [186, 150, 102], dark: [124, 94, 62], light: [226, 202, 156] },
  AUTUMN: [[222, 164, 52], [206, 118, 44]],
  FLOWERS: [[252, 252, 246], [250, 214, 64], [236, 120, 156]],
  FOG: 0xcfe0c4,
};

const SPECIES = {
  konadra: { top: [102, 128, 112], belly: [250, 214, 60], head: [24, 24, 30], cheek: [250, 250, 250], wing: [70, 94, 108], tail: [70, 94, 108], beak: [30, 30, 30] },
  cervenka: { top: [142, 102, 68], belly: [238, 232, 218], head: [142, 102, 68], cheek: [236, 112, 52], wing: [116, 82, 56], tail: [116, 82, 56], beak: [40, 30, 24], breast: [236, 112, 52] },
  modrinka: { top: [124, 172, 100], belly: [250, 226, 84], head: [236, 240, 246], cheek: [250, 250, 250], wing: [66, 118, 204], tail: [66, 118, 204], beak: [40, 40, 44], cap: [60, 120, 210] },
  sojka: { top: [206, 152, 132], belly: [226, 186, 168], head: [206, 152, 132], cheek: [230, 200, 186], wing: [40, 40, 50], tail: [40, 40, 50], beak: [40, 36, 36], patch: [58, 132, 226] },
  vrabec: { top: [152, 108, 66], belly: [222, 212, 198], head: [140, 90, 58], cheek: [238, 232, 222], wing: [120, 84, 52], tail: [120, 84, 52], beak: [60, 48, 40] },
};

function ell(g, x, y, rx, ry, rot, col) {
  g.fillStyle = rgba(col, 1);
  g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2); g.fill();
}

// Pták v profilu; (x,y) = nohy při sezení / střed těla za letu, s = délka těla.
// pose: f směr pohledu, flap úhel křídla, fly, tilt (rad), turn 0..1 (hlava
// otočená přes rameno), peck 0..1 (předklon), tailUp 0..1
function drawBird(g, x, y, s, sp, pose) {
  const f = pose.f;
  g.save();
  g.translate(x, y);
  if (pose.fly) {
    g.rotate(pose.tilt * f);
    const a = pose.flap;
    g.fillStyle = rgba(mix(sp.wing, [0, 0, 0], 0.25), 1);
    g.beginPath();
    g.moveTo(-s * 0.02 * f, -s * 0.06);
    g.quadraticCurveTo(-s * 0.35 * f, -s * (0.45 * a + 0.1), -s * 0.20 * f - a * s * 0.05 * f, -s * (0.78 * a));
    g.quadraticCurveTo(-s * 0.06 * f, -s * (0.3 * a), s * 0.18 * f, -s * 0.04);
    g.closePath(); g.fill();
    ell(g, 0, 0, s * 0.40, s * 0.17, 0, sp.top);
    ell(g, 0, s * 0.05, s * 0.34, s * 0.11, 0, sp.belly);
    g.fillStyle = rgba(sp.tail, 1);
    g.beginPath();
    g.moveTo(-s * 0.30 * f, -s * 0.04); g.lineTo(-s * 0.74 * f, -s * 0.10); g.lineTo(-s * 0.74 * f, s * 0.07); g.lineTo(-s * 0.30 * f, s * 0.06);
    g.closePath(); g.fill();
    ell(g, s * 0.36 * f, -s * 0.07, s * 0.15, s * 0.13, 0, sp.head);
    ell(g, s * 0.40 * f, -s * 0.03, s * 0.08, s * 0.06, 0, sp.cheek);
    g.fillStyle = rgba(sp.beak, 1);
    g.beginPath();
    g.moveTo(s * 0.47 * f, -s * 0.10); g.lineTo(s * 0.62 * f, -s * 0.06); g.lineTo(s * 0.47 * f, -s * 0.02);
    g.closePath(); g.fill();
    g.fillStyle = 'rgb(18,18,20)';
    g.beginPath(); g.arc(s * 0.41 * f, -s * 0.10, Math.max(0.8, s * 0.025), 0, Math.PI * 2); g.fill();
    g.fillStyle = rgba(sp.wing, 1);
    g.beginPath();
    g.moveTo(s * 0.10 * f, -s * 0.08);
    g.quadraticCurveTo(-s * 0.22 * f, -s * (0.55 * a + 0.1), -s * 0.34 * f - a * s * 0.06 * f, -s * (0.86 * a));
    g.quadraticCurveTo(-s * 0.14 * f, -s * (0.34 * a), s * 0.30 * f, -s * 0.02);
    g.closePath(); g.fill();
    if (sp.patch) {
      g.fillStyle = rgba(sp.patch, 1);
      g.beginPath(); g.ellipse(-s * 0.10 * f, -s * (0.34 * a + 0.06), s * 0.08, s * 0.05, 0, 0, Math.PI * 2); g.fill();
    }
  } else {
    const peck = pose.peck || 0;
    g.strokeStyle = 'rgb(90,70,56)';
    g.lineWidth = Math.max(1, s * 0.05);
    g.lineCap = 'round';
    for (const o of [-0.04, 0.10]) {
      g.beginPath(); g.moveTo(o * s * f, -s * 0.12); g.lineTo(o * s * f, 0); g.stroke();
      g.beginPath(); g.moveTo(o * s * f - s * 0.06 * f, 0); g.lineTo(o * s * f + s * 0.07 * f, 0); g.stroke();
    }
    g.save();
    g.translate(0, -s * 0.28);
    g.rotate((-0.28 + peck * 0.45) * f);
    g.fillStyle = rgba(sp.tail, 1);
    const tu = pose.tailUp || 0;
    g.beginPath();
    g.moveTo(-s * 0.26 * f, -s * 0.02);
    g.lineTo(-s * 0.74 * f, s * (0.10 - tu * 0.16));
    g.lineTo(-s * 0.72 * f, s * (0.20 - tu * 0.16));
    g.lineTo(-s * 0.24 * f, s * 0.12);
    g.closePath(); g.fill();
    ell(g, 0, 0, s * 0.38, s * 0.27, 0, sp.top);
    ell(g, s * 0.04 * f, s * 0.10, s * 0.31, s * 0.16, 0, sp.belly);
    if (sp.breast) ell(g, s * 0.22 * f, s * 0.04, s * 0.17, s * 0.19, 0, sp.breast);
    ell(g, -s * 0.06 * f, -s * 0.02, s * 0.25, s * 0.15, 0.2 * f, sp.wing);
    g.restore();
    const look = pose.turn || 0;
    const k = 1 - look * 1.6;
    const hx = s * 0.30 * f, hy = -s * (0.52 - peck * 0.12);
    ell(g, hx, hy, s * 0.17, s * 0.16, 0, sp.head);
    if (sp.cap) ell(g, hx - s * 0.01 * f, hy - s * 0.07, s * 0.15, s * 0.08, 0, sp.cap);
    ell(g, hx + s * 0.05 * f * k, hy + s * 0.05, s * 0.09, s * 0.07, 0, sp.cheek);
    g.fillStyle = rgba(sp.beak, 1);
    const bx = hx + s * 0.14 * f * k;
    g.beginPath();
    g.moveTo(bx, hy - s * 0.03);
    g.lineTo(bx + s * 0.15 * f * k, hy + s * 0.02);
    g.lineTo(bx, hy + s * 0.05);
    g.closePath(); g.fill();
    g.fillStyle = 'rgb(18,18,20)';
    g.beginPath(); g.arc(hx + s * 0.07 * f * k, hy - s * 0.02, Math.max(0.9, s * 0.032), 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(hx + s * 0.08 * f * k, hy - s * 0.035, Math.max(0.4, s * 0.011), 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

// Rozvrh ptáka je čistá funkce času: pryč → přílet → sedí → odlet. Nepotřebuje
// stav, takže po restartu scény se plynule rozjede.
const FLY_IN = 3.4, FLY_OUT = 2.8;

function curve(sx, sy, cx, cy, ex, ey, e) {
  const k = 1 - e;
  return [k * k * sx + 2 * k * e * cx + e * e * ex, k * k * sy + 2 * k * e * cy + e * e * ey,
          2 * k * (cx - sx) + 2 * e * (ex - cx), 2 * k * (cy - sy) + 2 * e * (ey - cy)];
}

function birdState(b, t, W, H, spots) {
  const total = b.away + FLY_IN + b.sit + FLY_OUT;
  const u = ((t + b.off) % total + total) % total;
  const sp = spots[b.spot];
  const px = sp.x * W, py = sp.y * H;
  if (u < b.away) return null;
  if (u < b.away + FLY_IN) {
    const p = (u - b.away) / FLY_IN;
    const e = 1 - Math.pow(1 - p, 2.2);
    const sx = b.fromX * W, sy = b.fromY * H;
    const [x, y, dx, dy] = curve(sx, sy, lerp(sx, px, 0.55), Math.min(sy, py) - H * 0.12, px, py, e);
    const land = clamp((p - 0.82) / 0.18, 0, 1);
    return { x, y, pose: { f: dx >= 0 ? 1 : -1, fly: true,
                           flap: Math.sin(t * lerp(13, 20, land) + b.ph) * (1 - land * 0.35) * 0.9 + 0.1,
                           tilt: clamp(Math.atan2(dy, Math.abs(dx)) * 0.7 - land * 0.5, -0.7, 0.8) } };
  }
  if (u < b.away + FLY_IN + b.sit) {
    const q = u - b.away - FLY_IN;
    const look = Math.max(0, Math.sin(q * b.lookRate + b.ph) - 0.55) / 0.45;
    const peck = Math.max(0, Math.sin(q * b.peckRate + b.ph * 2) - 0.8) / 0.2;
    const tail = Math.max(0, Math.sin(q * 1.7 + b.ph) - 0.7) / 0.3;
    const hop = Math.max(0, Math.sin(q * 0.6 + b.ph * 3) - 0.97) / 0.03;
    return { x: px, y: py - hop * H * 0.006,
             pose: { f: sp.face * b.mirror, fly: false, turn: look, peck, tailUp: tail } };
  }
  const p = (u - b.away - FLY_IN - b.sit) / FLY_OUT;
  const ex = b.toX * W, ey = b.toY * H;
  const [x, y, dx, dy] = curve(px, py, lerp(px, ex, 0.4), Math.min(py, ey) - H * 0.10, ex, ey, p * p);
  return { x, y, pose: { f: dx >= 0 ? 1 : -1, fly: true, flap: Math.sin(t * 17 + b.ph) * 0.9 + 0.1,
                         tilt: clamp(Math.atan2(dy, Math.abs(dx)) * 0.7, -0.7, 0.8) } };
}

// ---------------------------------------------------------------- factory

const LOOK = {
  berries: { cols: Kit.PALETTE.GREENS, berries: '#d4262b' },
  green: { cols: Kit.PALETTE.DEEP },
  lime: { cols: Kit.PALETTE.LIME },
};

const MAKE = {
  bush: (r, it) => Kit.bush(r, { w: it.w, h: it.h, ...LOOK[it.look] }),
  stump: (r, it) => Kit.stump(r, it),
  log: (r, it) => Kit.log(r, { len: it.w, rad: it.h }),
  rock: (r, it) => Kit.rock(r, it),
  mushrooms: (r, it) => Kit.mushrooms(r, { h: it.h, n: 4 }),
  spruce: (r, it) => Kit.spruce(r, it),
  oak: (r, it) => Kit.broadleaf(r, { h: it.h, crown: it.w, trunk: 0.024, leaves: 6500, clear: 0.40 }),
  birch: (r, it) => Kit.broadleaf(r, { h: it.h, crown: it.w, trunk: 0.017, leaves: 5000, birch: true, cols: Kit.PALETTE.LIME }),
  fern: (r, it) => Kit.fern(r, { size: it.h }),
  giant: (r, it) => Kit.giant(r, { top: it.h, trunk: it.w, lean: it.lean, leafy: it.leafy,
    branches: it.branches.map((b) => ({ ...b, at: (u) => branchPoint(it, b, u) })) }),
};

// vysoké věci se k divákovi skoro nenaklánějí, jinak by koruna visela nad předními drahami
const TALL = { spruce: 0.08, oak: 0.08, birch: 0.08, giant: 0.03 };
const placed = (it) => ({ x: it.x, row: it.row, tilt: TALL[it.kind] });

const onTrail = (x, row, k = 1) => Math.abs(x - trailX(row)) < trailHalf(row) * k;

/* Tráva kolem cestičky; `n` trsů, hustota roste s dálkou (řádky se tam zužují). */
function meadow(r, n, from, to, k) {
  const out = [];
  while (out.length < n) {
    const row = lerp(from, to, Math.pow(r(), 1.15)), x = -0.02 + r() * 1.04;
    if (onTrail(x, row, k + r() * 0.16)) continue;
    const t = 0.72 + 0.4 * r(), warm = 0.9 + 0.25 * r();
    out.push({ x, row, scale: 0.6 + 0.7 * r(), ry: r() * 6.28, tone: [t * warm, t, t * 0.85] });
  }
  return out;
}

export function create() {
  function buildLand(W, H, rand) {
    const dpr = pixelRatio();
    const c = makeCanvas(W * dpr, H * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    const haze = P.SKY.haze;
    ridge(g, W, { w: waveFn(rand, 4, 3.1 / W, 0.55), h: H * 0.105, base: H * (HORIZON + 0.012), col: mix(P.RIDGE_FAR, haze, 0.40), haze });
    ridge(g, W, { w: waveFn(rand, 5, 5.3 / W, 0.52), h: H * 0.070, base: H * (HORIZON + 0.060), col: mix(P.RIDGE_NEAR, haze, 0.18), haze });
    turf(g, W, H, GROUND_TOP, P.TURF, rand);
    path(g, W, H, { from: 0.525, cx: trailX, half: trailHalf, ...P.PATH }, rand);

    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, fog: { color: P.FOG, near: 0.535, far: 0.425 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), { GREENS, DEEP, LIME, GOLD } = Kit.PALETTE;
        const trees = [
          Kit.spruce(r, { h: 0.50, w: 0.14, tiers: 13, per: 22 }), Kit.broadleaf(r, { leafLen: 0.24, h: 0.40, crown: 0.13, leaves: 2000, clear: 0.3 }),
          Kit.spruce(r, { h: 0.42, w: 0.13, tiers: 11, per: 20 }), Kit.broadleaf(r, { leafLen: 0.24, h: 0.44, crown: 0.11, leaves: 1800, birch: true, cols: LIME }),
          Kit.spruce(r, { h: 0.56, w: 0.155, tiers: 14, per: 24 }), Kit.broadleaf(r, { leafLen: 0.24, h: 0.36, crown: 0.12, leaves: 1900, cols: DEEP, clear: 0.3 }),
          Kit.broadleaf(r, { leafLen: 0.24, h: 0.36, crown: 0.12, leaves: 1800, cols: GOLD, clear: 0.35 }),
        ];
        const wood = [];
        for (const [row, n, k] of [[0.448, 60, 0.75], [0.466, 60, 0.85], [0.484, 54, 0.95], [0.502, 48, 1.05], [0.517, 40, 1.15]]) {
          for (let i = 0; i < n; i++) {
            const x = (i + r()) / n * 1.06 - 0.03, t = 0.8 + 0.35 * r();
            wood.push({ x, row: row + (r() - 0.5) * 0.012, scale: k * (0.75 + 0.5 * r()), ry: r() * 6.28, tilt: 0.08, tone: [t, t, t] });
          }
        }
        // podzimní strom jen občas
        Kit.scatter(scene, mat, trees, wood.sort(() => r() - 0.5).filter((s, i) => i % 7 !== 6 || r() < 0.3), W, H, depthScale, true);
        const under = [];
        for (let i = 0; i < 90; i++) under.push({ x: r(), row: 0.518 + r() * 0.008, scale: 0.5 + r() * 0.5, ry: r() * 6 });
        Kit.scatter(scene, mat, [Kit.bush(r, { w: 0.12, h: 0.08, leaves: 500 }), Kit.fern(r, { size: 0.09 }),
                                 Kit.bush(r, { w: 0.10, h: 0.07, leaves: 450, cols: DEEP })], under, W, H, depthScale, true);
        const blades = [GREENS, DEEP, GREENS, LIME, GREENS].map((cols) => Kit.grass(r, { h: 0.042, n: 13, spread: 0.05, cols }));
        Kit.scatter(scene, mat, blades, meadow(r, 9000, 0.522, 1.02, 0.86), W, H, depthScale, true);
        const small = [['daisy', 0.013], ['bell', 0.012], ['daisy', 0.011], ['dandelion', 0.012], ['clover', 0.013]]
          .map(([kind, size]) => Kit.flower(r, kind, { h: 0.045 + r() * 0.02, size, lean: 0.004 }));
        const bloom = waveFn(r, 3, 9, 0.6);
        Kit.scatter(scene, mat, small, meadow(r, 1500, 0.54, 1.0, 1.0).filter((s) => bloom(s.x * 1.6 + s.row * 3) > 0.1)
          .map((s) => ({ ...s, ry: 0, tone: [1, 1, 1] })), W, H, depthScale, true);
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    for (const s of SOLIDS) contact(g, W, H, s);
    return c;
  }

  function perchSpots(aspect) {
    const out = [];
    for (const it of ITEMS) {
      for (const b of it.branches || []) {
        for (const f of [0.48, 0.82]) {
          const p = Kit.onScreen(placed(it), branchPoint(it, b, f), aspect, depthScale);
          out.push({ x: p.x, y: p.y - 0.008, row: it.row, face: b.dx });
        }
      }
    }
    return out;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED);
    const far = clouds(W, H, rand, { count: 8, y0: 0.05, y1: 0.15, size: 0.11, alpha: 0.30, flat: true, band: [0, 0.23] });
    const near = clouds(W, H, rand, { count: 6, y0: 0.13, y1: 0.29, size: 0.17, alpha: 0.62, flat: false, band: [0.02, 0.37] });
    const spots = perchSpots(H / W);
    const names = Object.keys(SPECIES);
    const order = spots.map((_, i) => i).sort(() => rand() - 0.5);
    const birds = [];
    for (let i = 0; i < 8; i++) {
      const spot = order[i];
      const fromLeft = spots[spot].x < 0.5 ? rand() < 0.7 : rand() < 0.3;
      const away = 14 + rand() * 30, sit = 12 + rand() * 20;
      birds.push({ spot, sp: SPECIES[names[i % names.length]], away, sit,
                   off: rand() * (away + sit + FLY_IN + FLY_OUT), ph: rand() * 6.28,
                   mirror: rand() < 0.2 ? -1 : 1,
                   fromX: fromLeft ? -0.06 : 1.06, fromY: 0.10 + rand() * 0.22,
                   toX: rand() < 0.5 ? -0.06 : 1.06, toY: 0.05 + rand() * 0.2,
                   lookRate: 1.1 + rand() * 0.8, peckRate: 0.9 + rand() * 0.9 });
    }

    const flies = [];
    for (let i = 0; i < 5; i++) {
      flies.push({ cx: 0.15 + rand() * 0.7, cy: 0.58 + rand() * 0.25, ax: 0.05 + rand() * 0.10, ay: 0.02 + rand() * 0.04,
                   sp: 0.12 + rand() * 0.10, ph: rand() * 6.28, col: [P.FLOWERS[1], P.FLOWERS[2], [250, 250, 250], [255, 150, 60], [130, 170, 250]][i] });
    }
    const motes = [];
    for (let i = 0; i < 46; i++) {
      motes.push({ x: rand(), y: 0.35 + rand() * 0.6, sp: 0.004 + rand() * 0.01, dr: rand() * 6.28, r: 0.6 + rand() * 1.6, ph: rand() * 6.28 });
    }
    const leaves = [];
    for (let i = 0; i < 7; i++) {
      leaves.push({ x: rand(), p: rand(), sp: 0.012 + rand() * 0.012, sw: 0.02 + rand() * 0.03,
                    ph: rand() * 6.28, col: [P.AUTUMN[0], P.AUTUMN[1], [170, 190, 70]][i % 3] });
    }


    return { W, H, sky: sky(W, H, P.SKY, SUN), far, near, land: buildLand(W, H, rand), vig: vignette(W, H, 'rgba(14,30,12,0.30)'),
             spots, birds, claims: new Map(), flies, motes, leaves };
  }

  // Sluneční paprsky skrz koruny: široké šikmé pruhy z obzoru vpravo nahoře,
  // pomalu se přelévá jejich průhlednost.
  function drawRays(ctx, W, H, t, S) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sx = S.sky.sunX, sy = S.sky.sunY;
    for (let i = 0; i < 6; i++) {
      const a = 0.30 + i * 0.19;
      const spread = 0.045 + (i % 3) * 0.02;
      const al = 0.035 + 0.025 * Math.sin(t * 0.18 + i * 1.7);
      const g = ctx.createLinearGradient(sx, sy, sx - Math.cos(a) * W * 0.7, sy + Math.sin(a) * H * 1.1);
      g.addColorStop(0, 'rgba(255,244,200,' + al * 1.6 + ')');
      g.addColorStop(1, 'rgba(255,244,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - Math.cos(a - spread) * W * 1.3, sy + Math.sin(a - spread) * H * 2.2);
      ctx.lineTo(sx - Math.cos(a + spread) * W * 1.3, sy + Math.sin(a + spread) * H * 2.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawLife(ctx, W, H, t, S) {
    ctx.save();
    for (const m of S.motes) {
      const y = ((m.y - t * m.sp) % 1 + 1) % 1 * 0.6 + 0.38;
      const x = (m.x + Math.sin(t * 0.2 + m.dr) * 0.02) * W;
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.3 + m.ph);
      ctx.fillStyle = 'rgba(255,248,210,1)';
      ctx.beginPath(); ctx.arc(x, y * H, H * 0.0014 * m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const f of S.flies) {
      const u = t * f.sp + f.ph;
      const x = (f.cx + Math.sin(u) * f.ax + Math.sin(u * 2.3) * f.ax * 0.3) * W;
      const y = (f.cy + Math.sin(u * 1.4) * f.ay) * H;
      const flap = Math.abs(Math.sin(t * 9 + f.ph));
      const s = H * 0.011;
      ctx.fillStyle = rgba(f.col, 0.95);
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + sg * s * 0.45 * flap, y, s * 0.55 * (0.25 + flap * 0.75), s * 0.8, sg * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(40,30,24,0.9)';
      ctx.fillRect(x - s * 0.06, y - s * 0.45, s * 0.12, s * 0.9);
    }
    for (const l of S.leaves) {
      const p = (l.p + t * l.sp) % 1;
      const x = (l.x + Math.sin(t * 0.6 + l.ph) * l.sw * 2) * W;
      const y = (0.12 + p * 0.85) * H;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 0.8 + l.ph) * 1.1);
      ctx.globalAlpha = Math.sin(Math.PI * p) * 0.9;
      ctx.fillStyle = rgba(l.col, 1);
      ctx.beginPath();
      ctx.ellipse(0, 0, H * 0.008, H * 0.0035, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.sky.canvas, 0, 0);
    drawClouds(ctx, W, t, state.far, 0.0016);
    drawClouds(ctx, W, t, state.near, 0.0034);
    ctx.drawImage(state.land, 0, 0, W, H);
  }

  function drawFront(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    for (const b of state.birds) {
      if ((state.claims.get(b.spot) || 0) > t) continue;
      const st = birdState(b, t, W, H, state.spots);
      if (st) drawBird(ctx, st.x, st.y, H * 0.036, b.sp, st.pose);
    }
    drawRays(ctx, W, H, t, state);
    drawLife(ctx, W, H, t, state);
    ctx.drawImage(state.vig, 0, 0);
  }

  // 3D věci mezi zvířaty; geometrie patří scéně, ta ji po výměně krajiny uklidí
  function scenery() {
    const r = Kit.rng(SEED + 7);
    const items = ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), ...placed(it) }));
    const { GREENS, DEEP } = Kit.PALETTE;
    for (const cols of [GREENS, DEEP]) {
      items.push({ geometry: Kit.grass(r, { h: 0.055, n: 11, spread: 0.05, cols }), spots: meadow(r, 130, 0.58, 1.0, 1.05), cast: false });
    }
    return items;
  }

  // Místa k sezení pro vybarvené ptáky ze scény: `free` = nikdo tam teď ani
  // během příštích pár vteřin nesedí. `claim` místo zabere (dvojrozměrný pták
  // tam do té doby nechodí).
  function perches(t) {
    if (!state) return [];
    return state.spots.map((sp, i) => ({
      x: sp.x, y: sp.y, row: sp.row, face: sp.face,
      free: !((state.claims.get(i) || 0) > t)
        && !state.birds.some(b => b.spot === i
          && (birdState(b, t, state.W, state.H, state.spots) || birdState(b, t + 6, state.W, state.H, state.spots))),
    }));
  }

  function claim(i, until) {
    if (state) state.claims.set(i, until);
  }

  return { draw, drawFront, sun: SUN, depthScale, perches, claim, scenery, solids: SOLIDS };
}
