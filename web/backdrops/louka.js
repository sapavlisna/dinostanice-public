/* Louka očima brouka: vpředu obří květiny a stébla, za nimi rozkvetlá louka až k obzoru.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - obloha, mraky, kopce s poli a země s pěšinou jsou namalované (landscape.js),
     - remízek na obzoru, tráva a drobné kvítí jsou z kit3d.js, jednou vykreslené
       do obrázku (`bake`),
     - květiny, stébla, kameny a houby z louka.layout.js stojí živě ve 3D vrstvě mezi
       brouky (`scenery`): brouk projde před stonkem, nebo za ním, a na hlavu květu
       si čmelák sedne,
     - pyl a chmýří se kreslí navrch (`drawFront`). */

import * as Kit from './kit3d.js';
import { ITEMS, SOLIDS, trailHalf, trailX } from './louka.layout.js';
import { HORIZON, clouds, contact, depthScale, drawClouds, lerp, makeCanvas, mix, path, pixelRatio, rgba, ridge, sky, turf,
         vignette, waveFn } from './landscape.js';

const SEED = 20260611;
const GROUND_TOP = 0.455;
const SUN = { x: 0.80, y: 0.13 };

// stejné slunce jako scenes/louka/render.js: předkreslená tráva a živé květiny stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xdcecff, ground: 0x6f8f3a, intensity: 1.15 },
  sun: { color: 0xfff4dc, intensity: 2.4, position: [0.7, 1.4, 0.9] },
  fill: { color: 0xa8d0f0, intensity: 0.55, position: [-0.8, 0.3, 0.6] },
};

const P = {
  SKY: { top: [44, 128, 214], mid: [120, 192, 240], low: [206, 234, 244], haze: [246, 246, 226], ground: [170, 206, 110] },
  RIDGE: [[140, 176, 190], [128, 178, 128], [134, 186, 88]],
  RAPE: [244, 216, 62], WHEAT: [226, 204, 124],
  TURF: { far: [146, 188, 86], mid: [112, 164, 62], near: [82, 134, 48], light: [186, 220, 104], dark: [48, 96, 34] },
  PATH: { far: [204, 178, 128], near: [156, 118, 78], dark: [98, 70, 44], light: [206, 178, 134] },
  FOG: 0xe2efcf,
};

const PLAIN = ['daisy', 'poppy', 'cornflower', 'puff', 'dandelion', 'clover', 'bell'];
const MAKE = {
  stalk: (r, it) => Kit.stalk(r, it),
  rock: (r, it) => Kit.rock(r, { ...it, tone: '#a79c8a', mossy: 0.5 }),
  mushrooms: (r, it) => Kit.mushrooms(r, { h: it.h, n: 3 }),
  strawberry: (r, it) => Kit.strawberry(r, { size: it.w }),
  reeds: (r, it) => Kit.reeds(r, { h: it.h, n: 14, spread: it.w }),
};
for (const kind of PLAIN) MAKE[kind] = (r, it) => Kit.flower(r, kind, { h: it.h, size: it.w, lean: it.lean });

const placed = (it) => ({ x: it.x, row: it.row, tilt: 0.12 });

/* Body mimo pěšinu; `power` pod 1 táhne hustotu dopředu, nad 1 do dálky. */
function field(r, n, from, to, k, power = 1.1) {
  const out = [];
  while (out.length < n) {
    const row = lerp(from, to, Math.pow(r(), power)), x = -0.02 + r() * 1.04;
    if (Math.abs(x - trailX(row)) < trailHalf(row) * (k + r() * 0.18)) continue;
    const t = 0.76 + 0.4 * r(), warm = 0.92 + 0.22 * r();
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
    const hills = [
      { w: waveFn(rand, 3, 2.2 / W, 0.5), h: H * 0.125, base: H * (HORIZON + 0.012), col: mix(P.RIDGE[0], haze, 0.42), haze },
      { w: waveFn(rand, 4, 3.8 / W, 0.5), h: H * 0.088, base: H * (HORIZON + 0.024), col: mix(P.RIDGE[1], haze, 0.24), haze },
      { w: waveFn(rand, 4, 5.6 / W, 0.5), h: H * 0.056, base: H * (HORIZON + 0.040), col: mix(P.RIDGE[2], haze, 0.10), haze },
    ];
    hills.forEach((R, i) => {
      g.save();
      ridge(g, W, R);
      if (i > 0) {               // lány řepky a obilí
        g.clip();
        for (let k = 0; k < 9; k++) {
          const px = rand() * W, pw = W * (0.04 + rand() * 0.07), py = R.base - R.h * (0.18 + rand() * 0.5), ph = R.h * 0.16;
          g.fillStyle = rgba(mix(rand() < 0.55 ? P.RAPE : P.WHEAT, haze, i === 1 ? 0.35 : 0.15), 0.75);
          g.beginPath();
          g.moveTo(px, py); g.lineTo(px + pw, py - ph * 0.3); g.lineTo(px + pw * 1.15, py + ph * 0.7); g.lineTo(px - pw * 0.1, py + ph);
          g.closePath();
          g.fill();
        }
      }
      g.restore();
    });
    turf(g, W, H, GROUND_TOP, P.TURF, rand);
    path(g, W, H, { from: 0.50, cx: trailX, half: trailHalf, ...P.PATH, stones: 1500 }, rand);

    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, fog: { color: P.FOG, near: 0.56, far: 0.41 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), { GREENS, LIME, DEEP } = Kit.PALETTE;
        const copse = waveFn(r, 3, 7, 0.6), trees = [];
        for (let i = 0; i < 150; i++) {
          const x = -0.03 + 1.06 * r();
          if (copse(x) < 0.12) continue;
          trees.push({ x, row: 0.452 + r() * 0.016, scale: 0.35 + r() * 0.35, ry: r() * 6, tilt: 0.08 });
        }
        Kit.scatter(scene, mat, [Kit.broadleaf(r, { h: 0.3, crown: 0.12, leaves: 1200, leafLen: 0.26, clear: 0.25 }),
                                 Kit.broadleaf(r, { h: 0.25, crown: 0.12, leaves: 1100, leafLen: 0.26, clear: 0.2, cols: DEEP }),
                                 Kit.bush(r, { w: 0.2, h: 0.12, leaves: 500 })], trees, W, H, depthScale, true);

        const blades = [GREENS, LIME, GREENS, DEEP, LIME].map((cols) => Kit.grass(r, { h: 0.062, n: 13, spread: 0.055, wide: 0.06, cols }));
        Kit.scatter(scene, mat, blades, field(r, 9500, 0.462, 1.02, 0.84), W, H, depthScale, true);

        // každý druh má své záplaty, takže vznikne maková mez a kopretinový palouk
        const small = [['poppy', 0.017, 420], ['daisy', 0.016, 420], ['cornflower', 0.015, 260], ['dandelion', 0.014, 200], ['clover', 0.015, 240]];
        for (const [kind, size, n] of small) {
          const patch = waveFn(r, 3, 8, 0.6);
          const spots = field(r, n * 3, 0.468, 0.80, 1.05, 0.9).filter((s) => patch(s.x * 1.5 + s.row * 4) > 0.16).slice(0, n)
            .map((s) => ({ ...s, ry: (r() - 0.5) * 0.8, tone: [1, 1, 1], scale: 0.8 + 0.6 * r() }));
          Kit.scatter(scene, mat, [Kit.flower(r, kind, { h: 0.085, size, lean: 0.01 }), Kit.flower(r, kind, { h: 0.065, size: size * 0.9, lean: -0.012 })],
            spots, W, H, depthScale, true);
        }
        const ground = field(r, 420, 0.60, 1.0, 0.92, 0.8);
        Kit.scatter(scene, mat, [Kit.cloverLeaf(r, { size: 0.024 }), Kit.cloverLeaf(r, { size: 0.030 }), Kit.cloverLeaf(r, { size: 0.020 })], ground, W, H, depthScale, true);
        for (let i = 0; i < 26; i++) {
          const row = 0.62 + 0.38 * r(), w = 0.018 + 0.028 * r();
          place(Kit.rock(r, { w, h: w * 0.6, tone: ['#a79c8a', '#8f867a', '#bfae94'][i % 3], mossy: 0.15 }),
            { x: trailX(row) + (r() < 0.5 ? -1 : 1) * trailHalf(row) * (0.8 + 0.3 * r()), row, ry: r() * 6 });
        }
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    for (const s of SOLIDS) contact(g, W, H, s);
    return c;
  }

  // Místa k přistání: hlavy květů pro berušku a čmeláka, listy stébel pro kobylku
  function landings(aspect) {
    const out = [];
    for (const it of ITEMS) {
      if (it.row > 0.99) continue;
      if (it.kind === 'stalk') {
        for (const l of it.leaves) {
          const p = Kit.onScreen(placed(it), Kit.leafSeat(l, it.h, it.lean), aspect, depthScale);
          out.push({ kind: 'leaf', x: p.x, y: it.row, row: it.row, lift: it.row - p.y });
        }
      } else if (PLAIN.includes(it.kind) && it.kind !== 'bell') {
        const p = Kit.onScreen(placed(it), [it.lean, it.h + it.w * 0.25], aspect, depthScale);
        out.push({ kind: 'flower', x: p.x, y: p.y, row: it.row, lift: 0 });
      }
    }
    return out;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED);
    const far = clouds(W, H, rand, { count: 8, y0: 0.05, y1: 0.16, size: 0.12, alpha: 0.32, flat: true, band: [0, 0.24] });
    const near = clouds(W, H, rand, { count: 6, y0: 0.12, y1: 0.28, size: 0.18, alpha: 0.72, flat: false, band: [0.0, 0.38] });
    const seeds = [];
    for (let i = 0; i < 9; i++) seeds.push({ x: rand(), y: rand(), sp: 0.006 + rand() * 0.008, ph: rand() * 6.28, s: 0.7 + rand() * 0.6 });
    const motes = [];
    for (let i = 0; i < 40; i++) motes.push({ x: rand(), y: rand(), sp: 0.004 + rand() * 0.008, ph: rand() * 6.28, r: 0.6 + rand() * 1.4 });
    return { W, H, sky: sky(W, H, P.SKY, SUN), far, near, land: buildLand(W, H, rand), vig: vignette(W, H, 'rgba(18,34,10,0.22)'),
             spots: landings(H / W), claims: new Map(), seeds, motes };
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.sky.canvas, 0, 0);
    drawClouds(ctx, W, t, state.far, 0.0016);
    drawClouds(ctx, W, t, state.near, 0.0036);
    ctx.drawImage(state.land, 0, 0, W, H);
  }

  function drawFront(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.save();
    ctx.fillStyle = 'rgb(255,250,214)';
    for (const m of state.motes) {
      const y = 0.30 + (((m.y - t * m.sp) % 1) + 1) % 1 * 0.66;
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.2 + m.ph);
      ctx.beginPath(); ctx.arc((m.x + Math.sin(t * 0.2 + m.ph) * 0.02) * W, y * H, H * 0.0014 * m.r, 0, Math.PI * 2); ctx.fill();
    }
    // chmýří pampelišek pluje po větru
    ctx.strokeStyle = 'rgb(255,255,250)';
    ctx.lineCap = 'round';
    for (const s of state.seeds) {
      const x = ((s.x + t * s.sp) % 1.1 - 0.05) * W;
      const y = (0.22 + s.y * 0.5 + Math.sin(t * 0.35 + s.ph) * 0.03) * H, q = H * 0.013 * s.s;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 0.7 + s.ph) * 0.3);
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = Math.max(0.8, q * 0.06);
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, q * 1.2);
      for (let k = -4; k <= 4; k++) { ctx.moveTo(0, 0); ctx.lineTo(Math.sin(k * 0.33) * q, -Math.cos(k * 0.33) * q * 0.8); }
      ctx.stroke();
      ctx.fillStyle = 'rgb(120,92,58)';
      ctx.beginPath(); ctx.ellipse(0, q * 1.35, q * 0.08, q * 0.22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.drawImage(state.vig, 0, 0);
  }

  // 3D věci mezi brouky; geometrie patří scéně, ta ji po výměně krajiny uklidí
  function scenery() {
    const r = Kit.rng(SEED + 7);
    const items = ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), ...placed(it) }));
    const { GREENS, LIME } = Kit.PALETTE;
    for (const cols of [GREENS, LIME]) {
      items.push({ geometry: Kit.grass(r, { h: 0.075, n: 10, spread: 0.05, wide: 0.06, cols }), spots: field(r, 120, 0.58, 1.0, 1.05), cast: false });
    }
    return items;
  }

  function perches(t) {
    if (!state) return [];
    return state.spots.map((sp, i) => ({ ...sp, free: !((state.claims.get(i) || 0) > t) }));
  }

  function claim(i, until) {
    if (state) state.claims.set(i, until);
  }

  return { draw, drawFront, sun: SUN, depthScale, perches, claim, scenery, solids: SOLIDS };
}
