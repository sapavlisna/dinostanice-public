/* Venkovský dvorek: vzadu chalupa a stodola, vpředu plot, studna, kurník a koryto.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - obloha, mraky, kopce s poli a země s udusanou hlínou jsou namalované (landscape.js),
     - stavení, sad na obzoru a tráva jsou z kit3d.js a kit-farm.js, jednou vykreslené
       do obrázku (`bake`), protože stojí až za posledními zvířaty,
     - věci z dvorek.layout.js stojí živě ve 3D vrstvě mezi zvířaty (`scenery`),
     - kouř z komína jde za zvířaty (`draw`), motýli a pyl navrch (`drawFront`). */

import * as Kit from './kit3d.js';
import * as Farm from './kit-farm.js';
import { BUILDINGS, ITEMS, SOLIDS, yardHalf, yardX } from './dvorek.layout.js';
import { HORIZON, clouds, contact, depthScale, drawClouds, lerp, makeCanvas, mix, path, pixelRatio, rgba, ridge, sky, turf,
         vignette, waveFn } from './landscape.js';

const SEED = 20261224;
const GROUND_TOP = 0.465;
const SUN = { x: 0.53, y: 0.12 };

// stejné slunce jako scenes/dvorek/render.js: upečená stavení a živý plot stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xd6e6ff, ground: 0x7a6a42, intensity: 1.10 },
  sun: { color: 0xfff0d2, intensity: 2.3, position: [0.45, 1.35, 1.0] },
  fill: { color: 0xa6c8ea, intensity: 0.5, position: [-0.8, 0.3, 0.6] },
};

const P = {
  SKY: { top: [58, 138, 214], mid: [132, 198, 240], low: [208, 234, 244], haze: [252, 244, 218], ground: [170, 200, 108] },
  RIDGE: [[142, 178, 192], [132, 180, 126], [142, 188, 88]],
  CROP: [[240, 212, 70], [226, 200, 120], [116, 164, 70]],
  TURF: { far: [140, 180, 84], mid: [116, 162, 66], near: [88, 136, 52], light: [184, 214, 102], dark: [54, 98, 38] },
  YARD: { far: [214, 188, 142], near: [186, 150, 106], dark: [128, 98, 66], light: [228, 204, 160] },
  FOG: 0xdfeacb,
  WINGS: [[250, 214, 64], [250, 250, 250], [120, 164, 246], [244, 140, 70]],
};

const MAKE = {
  cottage: (r) => Farm.cottage(r), barn: (r) => Farm.barn(r),
  fence: (r, it) => Farm.fence(r, { len: it.w, h: it.h }),
  sunflowers: (r, it) => Farm.sunflowers(r, { h: it.h, n: 3, spread: it.w }),
  appletree: (r, it) => Kit.broadleaf(r, { h: it.h, crown: it.w, trunk: 0.024, leaves: 6000, clear: 0.42 }),
  coop: (r, it) => Farm.coop(r, it), well: (r, it) => Farm.well(r, it), woodpile: (r, it) => Farm.woodpile(r, it),
  bale: (r, it) => Farm.bale(r, it), straw: (r, it) => Farm.bale(r, { w: it.w, square: true }),
  pumpkins: (r, it) => Farm.pumpkins(r, it), churns: (r, it) => Farm.churns(r, it), tub: (r, it) => Farm.tub(r, it),
  trough: (r, it) => Farm.trough(r, { len: it.w, h: it.h }), bucket: (r, it) => Farm.bucket(r, it),
};
const TILT = { appletree: 0.08, fence: 0.10, sunflowers: 0.08, coop: 0.16, well: 0.16 };
const TURN = { coop: -0.28, trough: 0.10, bale: -0.35, straw: 0.30, woodpile: 0.08 };
const placed = (it) => ({ x: it.x, row: it.row, tilt: TILT[it.kind], ry: it.ry || TURN[it.kind] || 0 });
const HOUSE_TILT = 0.10;

/* Tráva mimo udusanou hlínu; na okraji řídne. */
function green(r, n, from, to, k = 0.94) {
  const out = [];
  while (out.length < n) {
    const row = lerp(from, to, Math.pow(r(), 1.1)), x = -0.02 + r() * 1.04;
    if (Math.abs(x - yardX(row)) < yardHalf(row) * (k + r() * 0.2)) continue;
    const t = 0.74 + 0.4 * r(), warm = 0.92 + 0.24 * r();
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
      { w: waveFn(rand, 3, 2.4 / W, 0.5), h: H * 0.120, base: H * (HORIZON + 0.012), col: mix(P.RIDGE[0], haze, 0.42), haze },
      { w: waveFn(rand, 4, 3.6 / W, 0.5), h: H * 0.086, base: H * (HORIZON + 0.026), col: mix(P.RIDGE[1], haze, 0.24), haze },
      { w: waveFn(rand, 4, 5.2 / W, 0.5), h: H * 0.055, base: H * (HORIZON + 0.044), col: mix(P.RIDGE[2], haze, 0.10), haze },
    ];
    hills.forEach((R, i) => {
      g.save();
      ridge(g, W, R);
      if (i) {                     // políčka na kopcích
        g.clip();
        for (let k = 0; k < 11; k++) {
          const px = rand() * W, pw = W * (0.04 + rand() * 0.07), py = R.base - R.h * (0.15 + rand() * 0.55), ph = R.h * 0.17;
          g.fillStyle = rgba(mix(P.CROP[Math.floor(rand() * 3)], haze, i === 1 ? 0.35 : 0.14), 0.75);
          g.beginPath();
          g.moveTo(px, py); g.lineTo(px + pw, py - ph * 0.3); g.lineTo(px + pw * 1.15, py + ph * 0.7); g.lineTo(px - pw * 0.1, py + ph);
          g.closePath();
          g.fill();
        }
      }
      g.restore();
    });
    turf(g, W, H, GROUND_TOP, P.TURF, rand);
    path(g, W, H, { from: 0.505, cx: yardX, half: yardHalf, ...P.YARD, stones: 420 }, rand);
    for (const [x, row, w] of [[0.44, 0.665, 0.050], [0.70, 0.775, 0.060]]) {      // kaluže
      const k = depthScale(row);
      for (const [q, col] of [[1.12, 'rgba(110,80,52,0.45)'], [1, 'rgba(150,196,222,0.92)'], [0.62, 'rgba(214,236,246,0.75)']]) {
        g.fillStyle = col;
        g.beginPath(); g.ellipse(x * W - (1 - q) * w * k * W * 0.5, row * H, w * k * W * q, w * k * W * q * 0.20, 0, 0, Math.PI * 2); g.fill();
      }
    }

    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, fog: { color: P.FOG, near: 0.50, far: 0.40 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), { GREENS, LIME, DEEP } = Kit.PALETTE;
        const trees = [];
        for (let i = 0; i < 74; i++) trees.push({ x: -0.03 + 1.06 * (i + r()) / 74, row: 0.462 + r() * 0.020, scale: 0.55 + r() * 0.5, ry: r() * 6, tilt: 0.08 });
        Kit.scatter(scene, mat, [Kit.broadleaf(r, { h: 0.34, crown: 0.13, leaves: 1500, leafLen: 0.24, clear: 0.28 }), Kit.broadleaf(r, { h: 0.30, crown: 0.13, leaves: 1400, leafLen: 0.24, clear: 0.24, cols: DEEP }),
                                 Kit.bush(r, { w: 0.22, h: 0.13, leaves: 600 }), Kit.broadleaf(r, { h: 0.38, crown: 0.11, leaves: 1400, leafLen: 0.24, birch: true, cols: LIME })],
                    trees.sort(() => r() - 0.5), W, H, depthScale, true);
        for (const it of BUILDINGS) place(MAKE[it.kind](r, it), { ...it, tilt: HOUSE_TILT });
        // keříky a kytky u zdí
        const beds = [];
        for (let i = 0; i < 26; i++) beds.push({ x: 0.03 + 0.34 * r(), row: 0.5255 + r() * 0.002, scale: 0.6 + 0.5 * r(), ry: r() * 6 });
        Kit.scatter(scene, mat, [Kit.bush(r, { w: 0.09, h: 0.06, leaves: 420, berries: '#e8577e' }), Kit.bush(r, { w: 0.08, h: 0.05, leaves: 380, cols: LIME, berries: '#f6c63a' })],
                    beds.filter((s) => Math.abs(s.x - 0.235) > 0.03), W, H, depthScale, true);
        const blades = [GREENS, LIME, GREENS, DEEP].map((cols) => Kit.grass(r, { h: 0.045, n: 13, spread: 0.05, cols }));
        Kit.scatter(scene, mat, blades, green(r, 7800, 0.527, 1.02), W, H, depthScale, true);
        const small = [['daisy', 0.013], ['dandelion', 0.013], ['daisy', 0.011], ['clover', 0.013], ['poppy', 0.013]].map(([kind, size]) => Kit.flower(r, kind, { h: 0.045 + r() * 0.02, size, lean: 0.004 }));
        const bloom = waveFn(r, 3, 9, 0.6);
        Kit.scatter(scene, mat, small, green(r, 1300, 0.54, 1.0, 1.02).filter((s) => bloom(s.x * 1.6 + s.row * 3) > 0.05).map((s) => ({ ...s, ry: 0, tone: [1, 1, 1] })), W, H, depthScale, true);
        const straws = [];                       // roztroušená sláma na hlíně
        for (let i = 0; i < 260; i++) { const row = 0.54 + 0.46 * r(); straws.push({ x: yardX(row) + (r() * 2 - 1) * yardHalf(row) * 0.95, row, scale: 0.6 + r() * 0.7, ry: r() * 6.28 }); }
        Kit.scatter(scene, mat, [Kit.grass(r, { h: 0.012, n: 4, spread: 0.05, wide: 0.35, cols: ['#e2c26a', '#cfa94c'].map(Kit.col) })], straws, W, H, depthScale, false);
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    for (const s of SOLIDS) if (s.deep > 0.03) contact(g, W, H, s);
    return c;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED);
    const far = clouds(W, H, rand, { count: 8, y0: 0.05, y1: 0.15, size: 0.12, alpha: 0.32, flat: true, band: [0, 0.24] });
    const near = clouds(W, H, rand, { count: 6, y0: 0.10, y1: 0.27, size: 0.18, alpha: 0.72, flat: false, band: [0.0, 0.38] });
    const house = BUILDINGS[0];
    const top = Kit.onScreen({ ...house, tilt: HOUSE_TILT }, [Farm.CHIMNEY[0] * Math.cos(house.ry), Farm.CHIMNEY[1]], H / W, depthScale);
    const flies = [];
    for (let i = 0; i < 6; i++) flies.push({ cx: 0.1 + rand() * 0.8, cy: 0.60 + rand() * 0.24, ax: 0.05 + rand() * 0.09, ay: 0.02 + rand() * 0.04, sp: 0.12 + rand() * 0.10, ph: rand() * 6.28, col: P.WINGS[i % 4] });
    const motes = [];
    for (let i = 0; i < 40; i++) motes.push({ x: rand(), y: rand(), sp: 0.004 + rand() * 0.008, ph: rand() * 6.28, r: 0.6 + rand() * 1.4 });
    return { W, H, sky: sky(W, H, P.SKY, SUN), far, near, land: buildLand(W, H, rand), vig: vignette(W, H, 'rgba(26,32,10,0.24)'), smoke: top, flies, motes };
  }

  function drawSmoke(ctx, W, H, t, at) {
    ctx.save();
    for (let i = 0; i < 12; i++) {
      const u = ((t * 0.085 + i / 12) % 1 + 1) % 1, s = H * (0.006 + 0.030 * u);
      const x = at.x * W + W * (0.050 * u * u + 0.006 * Math.sin(u * 9 + i * 1.7)), y = at.y * H - H * 0.15 * u;
      const c = ctx.createRadialGradient(x, y, 0, x, y, s);
      c.addColorStop(0, `rgba(252,250,246,${0.55 * (1 - u) * Math.min(1, u * 8)})`);
      c.addColorStop(1, 'rgba(252,250,246,0)');
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.sky.canvas, 0, 0);
    drawClouds(ctx, W, t, state.far, 0.0016);
    drawClouds(ctx, W, t, state.near, 0.0036);
    drawSmoke(ctx, W, H, t, state.smoke);
    ctx.drawImage(state.land, 0, 0, W, H);
  }

  function drawFront(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.save();
    ctx.fillStyle = 'rgb(255,248,212)';
    for (const m of state.motes) {
      const y = 0.36 + (((m.y - t * m.sp) % 1) + 1) % 1 * 0.60;
      ctx.globalAlpha = 0.30 + 0.30 * Math.sin(t * 1.2 + m.ph);
      ctx.beginPath(); ctx.arc((m.x + Math.sin(t * 0.2 + m.ph) * 0.02) * W, y * H, H * 0.0014 * m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const f of state.flies) {
      const u = t * f.sp + f.ph, s = H * 0.012, flap = Math.abs(Math.sin(t * 9 + f.ph));
      const x = (f.cx + Math.sin(u) * f.ax + Math.sin(u * 2.3) * f.ax * 0.3) * W, y = (f.cy + Math.sin(u * 1.4) * f.ay) * H;
      ctx.fillStyle = rgba(f.col, 0.95);
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + sg * s * 0.45 * flap, y, s * 0.55 * (0.25 + flap * 0.75), s * 0.8, sg * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(40,30,24,0.9)';
      ctx.fillRect(x - s * 0.06, y - s * 0.45, s * 0.12, s * 0.9);
    }
    ctx.restore();
    ctx.drawImage(state.vig, 0, 0);
  }

  // 3D věci mezi zvířaty; geometrie patří scéně, ta ji po výměně krajiny uklidí
  function scenery() {
    const r = Kit.rng(SEED + 7), items = [];
    for (const it of ITEMS) {
      items.push({ geometry: MAKE[it.kind](r, it), ...placed(it) });
      if (it.kind === 'appletree') items.push({ geometry: Farm.apples(r, { h: it.h, crown: it.w }), ...placed(it), cast: false });
    }
    const { GREENS, LIME } = Kit.PALETTE;
    for (const cols of [GREENS, LIME]) items.push({ geometry: Kit.grass(r, { h: 0.058, n: 11, spread: 0.05, cols }), spots: green(r, 110, 0.60, 1.0, 1.05), cast: false });
    return items;
  }

  return { draw, drawFront, sun: SUN, depthScale, scenery, solids: SOLIDS };
}
