/* Křídová laguna: pravěký břeh pod sopkou, mezi rostlinami chodí dinosauři.

   ES modul s továrnou `create(variant)`: 'day' slunečný den, 'night' táž krajina za
   soumraku (měsíc, hvězdy, žhnoucí sopka, světlušky). Vrací kreslič krajiny
   (ARCHITECTURE.md, „Pozadí"). Vrstvy odzadu:
     - obloha, mraky, hřebeny a kouř sopky jsou namalované,
     - sopka, prales na druhém břehu a porost pláže jsou z kit-dino.js, jednou
       vykreslené do obrázku (`bake`),
     - sopka jednou za pár minut vybuchne (eruption.js),
     - voda se kreslí každý snímek mezi vzdáleným a blízkým břehem,
     - stromy na poloostrově, přesličky, hnízdo a kostra z cretaceous.layout.js stojí
       živě ve 3D vrstvě mezi dinosaury (`scenery`). */

import * as Kit from './kit3d.js';
import * as Dino from './kit-dino.js';
import { drawAsh, drawGlow, drawLava, eruptionAt } from './eruption.js';
import { ISLAND, ITEMS, SOLIDS, VOLCANO, WATER_BOT, WATER_TOP } from './cretaceous.layout.js';
import { HORIZON, clamp, clouds, contact, depthScale, drawClouds, lerp, makeCanvas, mix, pixelRatio, rgba, ridge, sky, vignette, waveFn } from './landscape.js';

const SEED = 20260825;
const SUN = { x: 0.74, y: 0.155 };
const HEAD_TIP = 0.300;               // kam sahá poloostrov (podíl šířky)

const DAY = {
  // stejné světlo jako scenes/cretaceous/render.js: předkreslené a živé rostliny stojí vedle sebe
  LIGHT: {
    hemi: { sky: 0xcfe2ff, ground: 0x5c5b3a, intensity: 1.05 },
    sun: { color: 0xfff0d4, intensity: 2.1, position: [0.62, 1.35, 0.95] },
    fill: { color: 0x9fc4e8, intensity: 0.5, position: [-0.8, 0.3, 0.6] },
  },
  SKY: { top: [38, 108, 176], mid: [122, 190, 228], low: [200, 226, 234], haze: [255, 232, 192], ground: [214, 200, 160] },
  FOG: 0xe9dcc0, RIDGE_FAR: [142, 166, 192], RIDGE_NEAR: [104, 138, 142],
  JUNGLE: [70, 108, 66], SAND_FAR: [230, 210, 172], SAND_NEAR: [240, 218, 174], SAND_WET: [186, 158, 116], SOIL: [168, 150, 96], GRASS: [120, 152, 74],
  GRAIN: [140, 116, 82], GLINT: [255, 246, 224], PRINT: [140, 112, 74],
  water: [[118, 202, 202], [58, 160, 188], [26, 114, 170], [20, 98, 156], [48, 156, 184], [136, 218, 208]],
  ripple: 'rgb(226,248,252)', spark: 'rgb(255,252,235)', foam: 'rgb(248,255,255)', foamAlpha: 1,
  glitter: ['rgba(255,246,214,0.30)', 'rgba(255,240,200,0.11)', 'rgba(255,236,190,0)'],
  cloud: 1, smoke: [150, 144, 146], shadow: 0.34, vignette: 'rgba(10,20,35,0.28)',
};
const NIGHT = {
  LIGHT: {
    hemi: { sky: 0x33456e, ground: 0x1c2233, intensity: 0.85 },
    sun: { color: 0xc7d6ff, intensity: 1.05, position: [0.62, 1.35, 0.95] },
    fill: { color: 0x40557a, intensity: 0.35, position: [-0.8, 0.3, 0.6] },
  },
  SKY: { top: [6, 11, 32], mid: [16, 31, 68], low: [38, 56, 96], haze: [76, 84, 120], ground: [44, 54, 78] },
  FOG: 0x35456a, RIDGE_FAR: [50, 62, 94], RIDGE_NEAR: [34, 46, 72],
  JUNGLE: [20, 34, 42], SAND_FAR: [92, 98, 124], SAND_NEAR: [104, 108, 132], SAND_WET: [62, 70, 94], SOIL: [62, 70, 78], GRASS: [40, 58, 62],
  GRAIN: [46, 50, 72], GLINT: [150, 160, 194], PRINT: [52, 56, 80],
  water: [[48, 88, 110], [26, 62, 98], [14, 42, 78], [11, 34, 66], [22, 62, 92], [48, 90, 110]],
  ripple: 'rgb(178,200,235)', spark: 'rgb(228,238,255)', foam: 'rgb(198,215,240)', foamAlpha: 0.7,
  glitter: ['rgba(214,230,255,0.24)', 'rgba(200,220,255,0.09)', 'rgba(190,210,255,0)'],
  cloud: 0.30, smoke: [86, 84, 108], shadow: 0.42, vignette: 'rgba(2,6,14,0.46)',
};

const MAKE = {
  araucaria: Dino.araucaria, treefern: Dino.treeFern, palm: (r, it) => Dino.treeFern(r, { ...it, palm: true }), cycad: Dino.cycad,
  horsetail: Dino.horsetail, nest: Dino.nest, skeleton: Dino.skeleton,
  rock: (r, it) => Kit.rock(r, { ...it, tone: '#b8ab98', mossy: 0.6 }), fern: (r, it) => Kit.fern(r, { size: it.h, n: 12 }),
};
/* Chuchvalec popela: hustší a tmavší než kouř, co ze sopky jde pořád. */
function ashPuff(P) {
  const c = makeCanvas(160, 160), g = c.getContext('2d'), r = Kit.rng(7), dark = mix(P.smoke, [28, 22, 26], 0.55);
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4, q = 46 * Math.sqrt(i / 34), x = 80 + Math.cos(a) * q, y = 80 + Math.sin(a) * q, s = 18 + r() * 14;
    const f = g.createRadialGradient(x - s * 0.25, y - s * 0.3, 0, x, y, s), col = mix(dark, P.smoke, r() * 0.8);
    f.addColorStop(0, rgba(col, 0.75)); f.addColorStop(1, rgba(col, 0));
    g.fillStyle = f;
    g.fillRect(x - s, y - s, 2 * s, 2 * s);
  }
  return c;
}

const LEAN = { araucaria: 0.06, treefern: 0.05, palm: 0.05, horsetail: 0.10, cycad: 0.22, nest: 0.40, skeleton: 0.16 };
const placed = (it) => ({ x: it.x, row: it.row, tilt: LEAN[it.kind] });

export function create(variant = 'day') {
  const night = variant === 'night', P = night ? NIGHT : DAY;
  const rgb = (c) => rgba(c, 1);

  /* Noční obloha: hvězdy a měsíc na místě denního slunce. */
  function nightSky(W, H, rand) {
    const c = makeCanvas(W, H * 0.62), g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, H * HORIZON);
    for (const [k, col] of [[0, P.SKY.top], [0.42, P.SKY.mid], [0.8, P.SKY.low], [1, P.SKY.haze]]) grad.addColorStop(k, rgb(col));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H * 0.62);
    g.fillStyle = '#e8efff';
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = 0.25 + rand() * 0.65;
      g.beginPath(); g.arc(rand() * W, rand() * H * (HORIZON - 0.03) * Math.pow(rand(), 0.6), H * 0.0011 * (0.5 + rand()), 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    const sx = W * SUN.x, sy = H * SUN.y, glow = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.22);
    for (const [k, a] of [[0, 0.85], [0.14, 0.38], [0.5, 0.12], [1, 0]]) glow.addColorStop(k, `rgba(206,220,255,${a})`);
    g.fillStyle = glow;
    g.beginPath(); g.arc(sx, sy, H * 0.22, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgb(240,245,255)';
    g.beginPath(); g.arc(sx, sy, H * 0.034, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(196,208,236,0.55)';
    for (const [x, y, q] of [[-0.010, -0.008, 0.008], [0.012, 0.004, 0.006], [-0.002, 0.015, 0.005], [0.006, -0.016, 0.004]]) {
      g.beginPath(); g.arc(sx + x * H, sy + y * H, q * H, 0, Math.PI * 2); g.fill();
    }
    return { canvas: c, sunX: sx, sunY: sy };
  }

  /* Rostliny, které stojí na místě a nikdo za ně nechodí, a sopka. */
  function bakeGreen(W, H, dpr) {
    return Kit.bake({ W, H, dpr, depthScale, lighting: P.LIGHT, shadow: P.shadow, shade: 0x1a1608, fog: { color: P.FOG, near: 0.525, far: 0.385 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), { GREENS, DEEP, LIME } = Kit.PALETTE;
        place(Dino.volcano(r, VOLCANO), VOLCANO);
        const trees = [
          Dino.araucaria(r, { h: 0.52, w: 0.24, leaves: 1500, leafLen: 0.030 }), Dino.treeFern(r, { h: 0.34, w: 0.26, n: 14 }),
          Kit.spruce(r, { h: 0.50, w: 0.14, tiers: 12, per: 20 }), Dino.araucaria(r, { h: 0.42, w: 0.26, leaves: 1400, leafLen: 0.030, cols: GREENS }),
          Dino.treeFern(r, { h: 0.40, w: 0.28, n: 14, palm: true, lean: -0.04 }), Kit.broadleaf(r, { h: 0.34, crown: 0.13, leaves: 1500, leafLen: 0.24, clear: 0.25, cols: DEEP }),
        ];
        const wood = [];
        for (const [row, n, k] of [[0.450, 54, 0.75], [0.466, 54, 0.85], [0.482, 48, 0.95], [0.497, 42, 1.0], [0.509, 34, 1.05]]) {
          for (let i = 0; i < n; i++) {
            const t = 0.8 + 0.35 * r(), x = (i + r()) / n * 1.06 - 0.03, low = 1 - 0.42 * Math.exp(-Math.pow((x - VOLCANO.x) / 0.11, 2));   // průhled na sopku
            wood.push({ x, row: row + (r() - 0.5) * 0.010, scale: k * low * (0.7 + 0.5 * r()), ry: r() * 6.28, tilt: 0.06, tone: [t, t, t] });
          }
        }
        Kit.scatter(scene, mat, trees, wood.sort(() => r() - 0.5), W, H, depthScale, true);
        const under = Array.from({ length: 120 }, () => ({ x: r(), row: 0.509 + r() * 0.008, scale: 0.5 + r() * 0.6, ry: r() * 6.28 }));
        Kit.scatter(scene, mat, [Dino.cycad(r, { h: 0.10, w: 0.15 }), Kit.fern(r, { size: 0.09 }), Kit.bush(r, { w: 0.12, h: 0.07, leaves: 420, cols: DEEP })], under, W, H, depthScale, true);

        // pláž: trsy u vody a po stranách, uprostřed holý písek, kde je na dinosaury vidět
        const beach = (n, from, to, power) => {
          const out = [];
          while (out.length < n) {
            const row = lerp(from, to, Math.pow(r(), power)), x = -0.02 + 1.04 * r(), open = Math.exp(-Math.pow((x - 0.46) / 0.24, 2)) * (1.05 - (row - WATER_BOT) * 1.6);
            if (r() < open) continue;
            const t = 0.78 + 0.4 * r();
            out.push({ x, row, scale: 0.6 + 0.7 * r(), ry: r() * 6.28, tone: [t * 1.05, t, t * 0.85] });
          }
          return out;
        };
        Kit.scatter(scene, mat, [GREENS, LIME, DEEP, GREENS].map((cols) => Kit.grass(r, { h: 0.045, n: 12, spread: 0.05, cols })), beach(1500, WATER_BOT + 0.012, 1.02, 0.75), W, H, depthScale, true);
        Kit.scatter(scene, mat, [Kit.fern(r, { size: 0.05 }), Kit.cloverLeaf(r, { size: 0.022 }), Kit.fern(r, { size: 0.035 }), Kit.cloverLeaf(r, { size: 0.028 })], beach(150, 0.79, 1.0, 0.8), W, H, depthScale, true);
        const pebbles = Array.from({ length: 70 }, () => ({ x: r(), row: lerp(WATER_BOT + 0.004, 0.99, Math.pow(r(), 1.4)), scale: 0.5 + r(), ry: r() * 6.28 }));
        Kit.scatter(scene, mat, [Kit.rock(r, { w: 0.030, h: 0.014, tone: '#e2d6be', mossy: 0.2 }), Kit.rock(r, { w: 0.020, h: 0.009, tone: '#f0e4c8', mossy: 0 }), Kit.rock(r, { w: 0.045, h: 0.020, tone: '#c8bca6', mossy: 0.5 })], pebbles, W, H, depthScale, true);
        // tráva na poloostrově a ostrově
        const spit = Array.from({ length: 170 }, () => { const x = Math.pow(r(), 1.2) * HEAD_TIP * 0.9; return { x, row: headTop(x) + 0.008 + r() * 0.030 * (1 - x / HEAD_TIP), scale: 0.7 + 0.6 * r(), ry: r() * 6.28 }; });
        for (let i = 0; i < 26; i++) spit.push({ x: ISLAND.x + (r() - 0.5) * ISLAND.half * 1.3, row: ISLAND.row + (r() - 0.4) * 0.009, scale: 0.7 + 0.5 * r(), ry: r() * 6.28 });
        Kit.scatter(scene, mat, [Kit.grass(r, { h: 0.05, n: 12, spread: 0.07, cols: GREENS }), Kit.grass(r, { h: 0.045, n: 12, spread: 0.07, cols: DEEP })], spit, W, H, depthScale, true);
      } });
  }

  const headTop = (x) => lerp(0.570, 0.616, Math.pow(Math.min(1, x / HEAD_TIP), 1.9));

  function buildFar(W, H, dpr, rand, baked) {
    const c = makeCanvas(W * dpr, H * (WATER_TOP + 0.012) * dpr), g = c.getContext('2d'), haze = P.SKY.haze;
    g.scale(dpr, dpr);
    ridge(g, W, { w: waveFn(rand, 4, 3.1 / W, 0.55), h: H * 0.115, base: H * (HORIZON + 0.012), col: mix(P.RIDGE_FAR, haze, 0.40), haze });
    ridge(g, W, { w: waveFn(rand, 5, 5.3 / W, 0.52), h: H * 0.070, base: H * (HORIZON + 0.050), col: mix(P.RIDGE_NEAR, haze, 0.20), haze });
    const jg = g.createLinearGradient(0, H * 0.45, 0, H * 0.515);
    jg.addColorStop(0, rgba(P.JUNGLE, 0));
    jg.addColorStop(0.5, rgb(P.JUNGLE));
    g.fillStyle = jg;
    g.fillRect(0, H * 0.45, W, H * 0.075);
    const sg = g.createLinearGradient(0, H * 0.510, 0, H * WATER_TOP);
    sg.addColorStop(0, rgba(mix(P.SAND_FAR, P.JUNGLE, 0.5), 0));
    sg.addColorStop(0.22, rgb(mix(P.SAND_FAR, P.JUNGLE, 0.12)));
    sg.addColorStop(0.75, rgb(P.SAND_FAR));
    sg.addColorStop(1, rgb(P.SAND_WET));
    const w = waveFn(rand, 3, 4.7 / W, 0.5);
    g.fillStyle = sg;
    g.beginPath();
    g.moveTo(0, H * 0.505);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, H * (WATER_TOP + 0.004 * (1 + w(x))));
    g.lineTo(W, H * 0.505);
    g.closePath();
    g.fill();
    if (baked) g.drawImage(baked, 0, 0, W, H);
    return c;
  }

  function buildNear(W, H, dpr, rand, baked, edge) {
    const c = makeCanvas(W * dpr, H * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    // poloostrov
    const w1 = waveFn(rand, 3, 9 / W, 0.5), tip = W * HEAD_TIP;
    const spit = (top, bottom, drop) => {
      g.beginPath();
      g.moveTo(-4, H * (top + 0.01));
      for (let x = 0; x <= tip; x += 4) g.lineTo(x, H * (headTop(x / W) + top - 0.570 + 0.004 * w1(x)));
      for (let x = tip; x >= 0; x -= 4) g.lineTo(x, H * (lerp(bottom, 0.622, Math.pow(x / tip, drop)) + 0.003 * w1(x + 500)));
      g.lineTo(-4, H * bottom);
      g.closePath();
    };
    spit(0.570, 0.656, 0.6);
    const hg = g.createLinearGradient(0, H * 0.57, 0, H * 0.656);
    hg.addColorStop(0, rgb(P.SAND_FAR)); hg.addColorStop(0.75, rgb(P.SAND_FAR)); hg.addColorStop(1, rgb(P.SAND_WET));
    g.fillStyle = hg;
    g.fill();
    spit(0.571, 0.634, 0.45);
    g.fillStyle = rgb(P.GRASS);
    g.fill();
    // ostrov
    for (const [k, dy, col] of [[1.12, 0.004, P.SAND_WET], [1, 0.002, P.SAND_FAR], [0.78, -0.002, P.GRASS]]) {
      g.fillStyle = rgb(col);
      g.beginPath(); g.ellipse(ISLAND.x * W, (ISLAND.row + 0.004 + dy) * H, ISLAND.half * W * k, 0.013 * H * k, 0, 0, Math.PI * 2); g.fill();
    }
    // blízká pláž: mokrý písek, suchý písek, dole hlína s trávou
    const bg = g.createLinearGradient(0, H * WATER_BOT, 0, H);
    bg.addColorStop(0, rgb(P.SAND_WET));
    bg.addColorStop(0.10, rgb(mix(P.SAND_WET, P.SAND_NEAR, 0.45)));
    bg.addColorStop(0.24, rgb(P.SAND_NEAR));
    bg.addColorStop(0.62, rgb(mix(P.SAND_NEAR, P.SOIL, 0.25)));
    bg.addColorStop(1, rgb(P.SOIL));
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(0, H * 1.01);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, H * (WATER_BOT + edge(x)));
    g.lineTo(W, H * 1.01);
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    const patch = waveFn(rand, 4, 7 / W, 0.55);
    for (let i = 0; i < 260; i++) {
      const row = lerp(WATER_BOT + 0.03, 1.02, rand()), x = rand() * W, side = Math.abs(x / W - 0.46), rw = W * 0.09 * depthScale(row) * (0.4 + rand());
      const green = patch(x + row * H) + side * 1.6 + (row - 0.88) * 2.4 > 0.35;
      g.fillStyle = green ? rgba(P.GRASS, 0.16) : rgba(rand() < 0.5 ? P.GLINT : P.GRAIN, 0.09);
      g.beginPath(); g.ellipse(x, H * row, rw, rw * 0.15, 0, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 2600; i++) {
      const row = lerp(WATER_BOT + 0.01, 1.0, Math.pow(rand(), 0.75)), s = H * 0.0016 * depthScale(row) * (0.4 + rand());
      g.fillStyle = rand() < 0.5 ? rgba(P.GRAIN, 0.36) : rgba(P.GLINT, 0.46);
      g.beginPath(); g.ellipse(rand() * W, H * row, s * (1 + rand()), s * 0.7, 0, 0, Math.PI * 2); g.fill();
    }
    // tříprsté stopy po pláži
    const track = (x0, x1, y0, y1, n, size) => {
      const a = Math.atan2((y1 - y0) * H, (x1 - x0) * W);
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1), row = lerp(y0, y1, u) + (i % 2 ? 0.010 : -0.010) * depthScale(y0), s = H * size * depthScale(row);
        g.save();
        g.translate(W * lerp(x0, x1, u), H * row);
        g.transform(1, 0, 0, 0.42, 0, 0);
        g.rotate(a);
        for (const [dx, dy, col] of [[0.10, 0.18, P.GLINT], [0, 0, P.PRINT]]) {
          g.strokeStyle = g.fillStyle = rgba(col, 0.5);
          g.lineWidth = s * 0.30;
          g.lineCap = 'round';
          g.beginPath();
          for (const t of [-0.62, 0, 0.62]) { g.moveTo(dx * s, dy * s); g.lineTo(dx * s + Math.cos(t) * s * (t ? 0.95 : 1.2), dy * s + Math.sin(t) * s * 0.95); }
          g.stroke();
          g.beginPath(); g.ellipse(dx * s, dy * s, s * 0.36, s * 0.30, 0, 0, Math.PI * 2); g.fill();
        }
        g.restore();
      }
    };
    track(0.30, 0.66, 0.800, 0.850, 15, 0.020);
    track(0.62, 0.30, 0.905, 0.945, 9, 0.032);
    g.restore();
    if (baked) {
      g.save();
      g.beginPath(); g.rect(0, H * (WATER_TOP + 0.001), W, H); g.clip();
      g.drawImage(baked, 0, 0, W, H);
      g.restore();
    }
    for (const s of SOLIDS) contact(g, W, H, s);
    return c;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
    const dpr = pixelRatio();
    const baked = bakeGreen(W, H, dpr), wave = waveFn(rand, 3, 5.1 / W, 0.5), edge = (x) => 0.010 * wave(x);
    const puff = makeCanvas(128, 128), pg = puff.getContext('2d'), gr = pg.createRadialGradient(58, 52, 4, 64, 64, 62);
    gr.addColorStop(0, rgba(mix(P.smoke, [255, 255, 255], 0.35), 0.75));
    gr.addColorStop(0.5, rgba(P.smoke, 0.42));
    gr.addColorStop(1, rgba(P.smoke, 0));
    pg.fillStyle = gr;
    pg.fillRect(0, 0, 128, 128);
    return {
      W, H, dpr, edge, puff, crater: Kit.onScreen(VOLCANO, [0, VOLCANO.h * 0.99], H / W, depthScale),
      lava: Dino.lavaPaths(Kit.rng(SEED), VOLCANO).map((path) => path.map((p) => Kit.onScreen(VOLCANO, p, H / W, depthScale))),
      ash: ashPuff(P),
      sky: night ? nightSky(W, H, rand) : sky(W, H, P.SKY, SUN), vig: vignette(W, H, P.vignette),
      high: clouds(W, H, rand, { count: 8, y0: 0.05, y1: 0.15, size: 0.11, alpha: 0.30 * P.cloud, flat: true, band: [0, 0.23] }),
      low: clouds(W, H, rand, { count: 5, y0: 0.15, y1: 0.28, size: 0.15, alpha: 0.66 * P.cloud, flat: false, band: [0, 0.38] }),
      far: buildFar(W, H, dpr, rand, baked), near: buildNear(W, H, dpr, rand, baked, edge),
      ripples: many(150, () => ({ p: rand(), cx: rand(), w: 0.025 + rand() * 0.085, len: 0.02 + rand() * 0.05, ph: rand() * 6.283, sp: 0.6 + rand() * 0.8, a: 0.25 + rand() * 0.55 })),
      sparks: many(130, () => ({ u: rand() - 0.5, v: rand(), r: 0.4 + rand() * 1.6, ph: rand() * 6.283, sp: 0.7 + rand() * 2.2 })),
      smoke: many(18, (i) => ({ off: i / 18, dx: rand() - 0.5, s: 0.7 + rand() * 0.6 })),
      flock: many(7, () => ({ x: (rand() - 0.5) * 0.12, y: (rand() - 0.5) * 0.05, s: 0.7 + rand() * 0.6, ph: rand() * 6.283 })),
      glow: many(night ? 34 : 0, () => ({ x: rand(), y: 0.60 + rand() * 0.36, ax: 0.01 + rand() * 0.03, sp: 0.2 + rand() * 0.4, ph: rand() * 6.283 })),
    };
  }

  function drawSmoke(ctx, W, H, t, S) {
    ctx.save();
    if (night) {
      const g = ctx.createRadialGradient(S.crater.x * W, S.crater.y * H, 0, S.crater.x * W, S.crater.y * H, H * 0.13);
      const a = 0.55 + 0.12 * Math.sin(t * 1.3) + 0.06 * Math.sin(t * 3.7);
      g.addColorStop(0, `rgba(255,140,50,${a})`);
      g.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(S.crater.x * W, S.crater.y * H, H * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const q of S.smoke) {
      const u = (q.off + t * 0.022) % 1, s = H * (0.025 + 0.13 * Math.pow(u, 0.8)) * q.s;
      ctx.globalAlpha = Math.min(1, u * 9) * Math.pow(1 - u, 1.3) * 0.9;
      ctx.drawImage(S.puff, S.crater.x * W + (0.13 * u * u + q.dx * 0.05 * u) * W - s, (S.crater.y - 0.004 - 0.25 * Math.pow(u, 0.85)) * H - s, s * 2, s * 2);
    }
    ctx.restore();
  }

  function drawWater(ctx, W, H, t, S) {
    const top = H * WATER_TOP, bot = H * WATER_BOT, hh = bot - top;
    if (!S.waterGrad) {
      S.waterGrad = ctx.createLinearGradient(0, top, 0, bot);
      [0, 0.09, 0.30, 0.58, 0.82, 1].forEach((k, i) => S.waterGrad.addColorStop(k, rgb(P.water[i])));
    }
    ctx.fillStyle = S.waterGrad;
    ctx.fillRect(0, top + H * 0.002, W, hh + H * 0.025);

    // odraz druhého břehu, obrácený a rozvlněný po proužcích
    ctx.save();
    const refH = hh * 0.52, slices = 26, src = H * 0.17;
    for (let i = 0; i < slices; i++) {
      const f = i / slices, sh = refH / slices, from = (WATER_TOP - 0.004) * H - (f + 1 / slices) * src;
      ctx.globalAlpha = 0.42 * Math.pow(1 - f, 1.2);
      ctx.drawImage(S.far, 0, from * S.dpr, W * S.dpr, src / slices * S.dpr, Math.sin(t * 0.8 + f * 17) * W * 0.0022 * (0.3 + f * 2), top + H * 0.003 + f * refH, W, sh + 1);
    }
    ctx.restore();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.ripple;
    for (const R of S.ripples) {
      const p = (R.p + t * 0.010 * R.sp) % 1, yf = Math.pow(p, 1.6), y = top + yf * hh, persp = 0.14 + 0.86 * yf, half = W * R.w * persp;
      const cx = (R.cx + p * 0.03) % 1 * (W + 2 * half) - half, wl = W * R.len * persp + 1, amp = H * 0.0026 * persp;
      ctx.globalAlpha = R.a * Math.sqrt(Math.sin(Math.PI * p)) * 0.42;
      ctx.lineWidth = Math.max(0.7, H * 0.0022 * persp);
      ctx.beginPath();
      for (let k = 0; k <= 14; k++) {
        const x = cx - half + 2 * half * k / 14, yy = y + Math.sin(x / wl + R.ph + t * 0.55 * R.sp) * amp * Math.sin(Math.PI * k / 14);
        if (k === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    // třpyt pod sluncem (měsícem)
    ctx.globalAlpha = 1;
    const gx = S.sky.sunX, col = ctx.createRadialGradient(gx, top, 0, gx, top, hh * 1.5);
    col.addColorStop(0, P.glitter[0]); col.addColorStop(0.45, P.glitter[1]); col.addColorStop(1, P.glitter[2]);
    ctx.fillStyle = col;
    ctx.fillRect(0, top, W, hh);
    ctx.fillStyle = P.spark;
    for (const K of S.sparks) {
      const a = Math.sin(t * K.sp + K.ph), v = Math.pow(K.v, 1.3);
      if (a <= 0) continue;
      const rr = H * 0.0016 * K.r * (0.35 + K.v);
      ctx.globalAlpha = Math.pow(a, 4) * 0.8;
      ctx.beginPath(); ctx.ellipse(gx + K.u * 2 * W * (0.035 + 0.13 * v), top + v * hh, rr * 2.6, rr * 0.7, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawFoam(ctx, W, H, t, S) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.foam;
    for (const [off, amp, wl, a, sp, wide] of [[0, 0.0035, 0.13, 0.85, 0.32, 2.2], [-0.014, 0.003, 0.085, 0.30, 0.45, 1]]) {
      ctx.globalAlpha = a * P.foamAlpha * (0.75 + 0.25 * Math.sin(t * 0.4 + off * 90));
      ctx.lineWidth = Math.max(1, H * 0.0022 * wide);
      ctx.beginPath();
      for (let x = 0; x <= W; x += 6) {
        const y = H * (WATER_BOT + S.edge(x) + off + (Math.sin(x / (W * wl) + t * sp) + Math.sin(x / (W * wl * 0.37) - t * sp * 1.7) * 0.45) * amp);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // hejno ptakoještěrů daleko u sopky
  function drawFlock(ctx, W, H, t, S) {
    const u = (t * 0.007 + 0.35) % 1.4 - 0.2;
    ctx.save();
    ctx.strokeStyle = rgba(mix(P.RIDGE_NEAR, [20, 24, 34], 0.55), 0.75);
    ctx.lineJoin = 'round';
    for (const b of S.flock) {
      const x = (u + b.x) * W, y = (0.27 + b.y + Math.sin(t * 0.25 + b.ph) * 0.008) * H, s = H * 0.011 * b.s, f = Math.sin(t * 3.2 + b.ph) * 0.55 + 0.15;
      ctx.lineWidth = s * 0.24;
      ctx.beginPath();
      ctx.moveTo(x - s * 1.5, y - s * f * 0.7); ctx.lineTo(x - s * 0.7, y - s * f); ctx.lineTo(x, y); ctx.lineTo(x + s * 0.7, y - s * f); ctx.lineTo(x + s * 1.5, y - s * f * 0.7);
      ctx.moveTo(x - s * 0.3, y + s * 0.05); ctx.lineTo(x + s * 0.75, y - s * 0.15);
      ctx.stroke();
    }
    ctx.restore();
  }

  // o kolik výšek obrazovky je svah pod kráterem ve vodorovné vzdálenosti `dx` (taky ve výškách)
  const coneK = depthScale(VOLCANO.row);
  const slope = (dx) => VOLCANO.h * coneK * Math.pow(Math.pow(clamp((dx / (VOLCANO.w * coneK) - 0.075) / 0.425, 0, 1), 1 / 1.55), 0.82);

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    const S = state;
    ctx.drawImage(S.sky.canvas, 0, 0);
    drawClouds(ctx, W, t, S.high, 0.0016);
    drawSmoke(ctx, W, H, t, S);
    const boom = eruptionAt(t);
    if (boom) drawAsh(ctx, W, H, boom, S.crater, S.ash, night);
    drawClouds(ctx, W, t, S.low, 0.0034);
    drawFlock(ctx, W, H, t, S);
    ctx.drawImage(S.far, 0, 0, W, S.far.height / S.dpr);
    if (boom) drawLava(ctx, W, H, boom, S.crater, S.lava, slope);
    drawWater(ctx, W, H, t, S);
    if (boom) drawGlow(ctx, W, H, boom, S.crater, WATER_TOP, WATER_BOT, night);
    ctx.drawImage(S.near, 0, 0, W, H);
    drawFoam(ctx, W, H, t, S);
  }

  function drawFront(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of state.glow) {
      const a = Math.max(0, Math.sin(t * f.sp * 2.4 + f.ph * 3)), x = (f.x + Math.sin(t * f.sp + f.ph) * f.ax) * W, y = (f.y + Math.sin(t * f.sp * 1.6 + f.ph) * 0.014) * H, s = H * 0.011;
      if (a < 0.05) continue;
      const g = ctx.createRadialGradient(x, y, 0, x, y, s);
      g.addColorStop(0, `rgba(230,255,140,${a.toFixed(2)})`);
      g.addColorStop(0.25, `rgba(190,255,90,${(a * 0.45).toFixed(2)})`);
      g.addColorStop(1, 'rgba(150,230,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - s, y - s, s * 2, s * 2);
    }
    ctx.restore();
    ctx.drawImage(state.vig, 0, 0);
  }

  // 3D věci mezi dinosaury; geometrie patří scéně, ta ji po výměně krajiny uklidí
  function scenery() {
    const r = Kit.rng(SEED + 7);
    return ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), ...placed(it) }));
  }

  return { draw, drawFront, sun: SUN, depthScale, scenery, solids: SOLIDS, air: { shadow: P.shadow, shade: 0x1a1608 } };
}
