/* Vesmír nad Měsícem: hvězdná obloha s mlhovinou, Země a měsíční základna.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - obloha, mlhovina, galaxie a měsíční krajina s krátery jsou namalované,
     - základna, balvany a kamínky jsou z kit-space.js, jednou vykreslené do obrázku (`bake`),
     - Země, přistávací modul, vozítko a krátery z vesmir.layout.js stojí živě ve 3D vrstvě
       (`scenery`), takže družice za Zemí opravdu zmizí,
     - mihotání hvězd, padající hvězdy a proplouvající kameny se kreslí v `draw`. */

import * as Kit from './kit3d.js';
import * as Space from './kit-space.js';
import { BUILDINGS, EARTH, GROUND, HOPS, ITEMS, SOLIDS } from './vesmir.layout.js';
import { contact, depthScale, lerp, makeCanvas, mix, pixelRatio, rgba, vignette, waveFn } from './landscape.js';

const SEED = 19690720;

// stejná světla jako scenes/vesmir/render.js: upečená základna a živý modul stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xc4c8ff, ground: 0x5a5478, intensity: 1.25 },
  sun: { color: 0xfff3e0, intensity: 2.7, position: [-0.75, 0.80, 0.85] },
  fill: { color: 0x7f9cff, intensity: 0.85, position: [0.9, 0.35, 0.4] },
};

const P = {
  SKY: [[0, [8, 8, 34]], [0.35, [18, 16, 64]], [0.70, [40, 28, 96]], [1, [74, 46, 128]]],
  MOON: { far: [118, 112, 150], mid: [146, 141, 172], near: [170, 165, 190], light: [222, 218, 232], dark: [74, 68, 108] },
  HILLS: [[66, 58, 112], [92, 84, 134]],
};
const FOG = 0x5a4c94;

const MAKE = {
  base: Space.moonbase, dish: Space.dish, lander: Space.lander, rover: Space.rover, flag: Space.flag, crater: Space.crater,
  rock: (r, it) => Kit.rock(r, { ...it, mossy: 0, tone: '#a7a2ba' }),
};
const LEAN = { base: 0.10, dish: 0.06, lander: 0.10, rover: 0.22, flag: 0.04, crater: 0.34, rock: 0.26 };

export function create() {
  function buildSky(W, H, rand) {
    const dpr = pixelRatio(), h = H * (GROUND + 0.05), c = makeCanvas(W * dpr, h * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    const grad = g.createLinearGradient(0, 0, 0, H * GROUND);
    for (const [k, col] of P.SKY) grad.addColorStop(k, rgba(col, 1));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, h);

    const puff = (x, y, r, col, a) => {
      const q = g.createRadialGradient(x, y, 0, x, y, r);
      q.addColorStop(0, rgba(col, a)); q.addColorStop(0.5, rgba(col, a * 0.4)); q.addColorStop(1, rgba(col, 0));
      g.fillStyle = q;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    };
    const star = (x, y, r, a, col = '255,250,240') => { g.fillStyle = `rgba(${col},${a})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
    // mlhovina: pás barevných oblaků zprava nahoře doleva dolů, přes něj tmavé prachové pruhy
    const w1 = waveFn(rand, 4, 5 / W, 0.6), way = (u) => [W * u, H * (0.50 - 0.40 * u) + w1(W * u) * H * 0.05];
    g.save();
    g.globalCompositeOperation = 'lighter';
    const cols = [[214, 74, 170], [120, 80, 230], [40, 130, 220], [240, 120, 110]];
    for (let i = 0; i < 230; i++) {
      const u = rand() * 1.1 - 0.05, [x, y] = way(u), off = (rand() + rand() - 1) * H * 0.13, near = 1 - Math.abs(off) / (H * 0.13);
      const k = Math.floor(Math.max(0, Math.min(3.99, 4 * (0.5 + 0.5 * Math.sin(u * 7 + off / H * 9)))));
      puff(x, y + off, H * (0.035 + 0.10 * rand()), cols[k], 0.035 + 0.055 * near);
    }
    g.restore();
    for (let i = 0; i < 46; i++) {
      const u = rand(), [x, y] = way(u);
      puff(x, y + (rand() - 0.5) * H * 0.05, H * (0.02 + 0.045 * rand()), [16, 12, 48], 0.16);
    }
    for (let i = 0; i < 1500; i++) {
      const inside = i < 800, [wx, wy] = way(rand());
      const x = inside ? wx : rand() * W, y = inside ? wy + (rand() + rand() - 1) * H * 0.13 : rand() * H * GROUND;
      if (y < 0) continue;
      const tint = rand();
      star(x, y, H * (0.0004 + 0.0011 * Math.pow(rand(), 3)), 0.25 + 0.7 * rand(), tint < 0.12 ? '255,206,160' : tint < 0.26 ? '176,206,255' : '255,250,244');
    }
    // spirální galaxie
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.translate(W * 0.125, H * 0.135);
    g.rotate(-0.45);
    g.scale(1, 0.42);
    for (let i = 0; i < 620; i++) {
      const q = Math.pow(rand(), 0.7), a = q * 7.4 + (i % 2) * Math.PI + (rand() - 0.5) * (0.5 + 2.6 * (1 - q)), r = q * H * 0.085;
      star(Math.cos(a) * r, Math.sin(a) * r, H * 0.0011 * (0.5 + rand()), 0.55 * (1 - q * 0.7), q < 0.35 ? '255,226,190' : '186,176,255');
    }
    puff(0, 0, H * 0.055, [255, 226, 190], 0.95);
    puff(0, 0, H * 0.10, [176, 150, 255], 0.35);
    g.restore();
    // záře Země a modrý opar u obzoru
    const ek = depthScale(EARTH.row), ex = EARTH.x * W, ey = (EARTH.row - EARTH.up * ek) * H, er = EARTH.rad * ek * H;
    const halo = g.createRadialGradient(ex, ey, er * 0.92, ex, ey, er * 1.42);
    halo.addColorStop(0, 'rgba(120,190,255,0.62)'); halo.addColorStop(0.25, 'rgba(90,160,255,0.24)'); halo.addColorStop(1, 'rgba(80,140,255,0)');
    g.fillStyle = halo;
    g.beginPath(); g.arc(ex, ey, er * 1.42, 0, Math.PI * 2); g.fill();
    return c;
  }

  function buildMoon(W, H, rand) {
    const dpr = pixelRatio(), c = makeCanvas(W * dpr, H * dpr), g = c.getContext('2d'), M = P.MOON;
    g.scale(dpr, dpr);
    // hory na obzoru: zleva osvícené, zprava ve stínu
    P.HILLS.forEach((col, k) => {
      const w = waveFn(rand, 5, (3.2 + 2 * k) / W, 0.55), base = GROUND + 0.012, tall = 0.060 - 0.022 * k;
      const top = (x) => H * (base - tall * Math.pow(Math.max(0, 0.35 + 0.65 * w(x)), 1.2));
      g.fillStyle = rgba(col, 1);
      g.beginPath(); g.moveTo(0, H * (base + 0.03));
      for (let x = 0; x <= W + 4; x += 4) g.lineTo(x, top(x));
      g.lineTo(W, H * (base + 0.03)); g.closePath(); g.fill();
      for (let x = 0; x < W; x += 3) {
        const up = (top(x + 6) - top(x - 6)) / 12;
        if (up < -0.02) { g.strokeStyle = rgba(mix(col, M.light, 0.55), Math.min(0.5, -up * 1.2)); g.lineWidth = 3.4; g.beginPath(); g.moveTo(x, top(x) + 1); g.lineTo(x + 5, top(x) + H * 0.02); g.stroke(); }
      }
    });
    const edge = waveFn(rand, 3, 6 / W, 0.5), land = g.createLinearGradient(0, H * GROUND, 0, H);
    land.addColorStop(0, rgba(M.far, 1)); land.addColorStop(0.35, rgba(M.mid, 1)); land.addColorStop(1, rgba(M.near, 1));
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += 4) g.lineTo(x, H * (GROUND + 0.012 + 0.005 * edge(x)));
    g.lineTo(W, H); g.closePath();
    g.fillStyle = land;
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < 300; i++) {
      const row = lerp(GROUND + 0.01, 1.02, Math.pow(rand(), 0.85)), rw = W * 0.085 * depthScale(row) * (0.4 + rand());
      g.fillStyle = rgba(rand() < 0.5 ? M.light : M.dark, 0.075);
      g.beginPath(); g.ellipse(rand() * W, H * row, rw, rw * 0.16, 0, 0, Math.PI * 2); g.fill();
    }
    // namalované krátery: tmavá mísa, vlevo stín, vpravo osvícená stěna a světlý lem
    const pits = [];
    for (let t = 0; t < 900 && pits.length < 46; t++) {
      const row = lerp(GROUND + 0.020, 1.02, Math.pow(rand(), 0.8)), k = depthScale(row), r = H * (0.012 + 0.075 * Math.pow(rand(), 2.4)) * k, x = rand() * W;
      if (pits.some((q) => Math.hypot(q.x - x, (q.y - row * H) * 3) < q.r + r * 1.15)) continue;
      pits.push({ x, y: row * H, r });
    }
    for (const q of pits.sort((a, b) => a.y - b.y)) {
      const ry = q.r * 0.30;
      g.fillStyle = rgba(M.light, 0.34);
      g.beginPath(); g.ellipse(q.x, q.y - ry * 0.06, q.r * 1.13, ry * 1.20, 0, 0, Math.PI * 2); g.fill();
      const bowl = g.createLinearGradient(q.x - q.r, 0, q.x + q.r, 0);
      bowl.addColorStop(0, rgba(M.dark, 0.85)); bowl.addColorStop(0.55, rgba(mix(M.dark, M.mid, 0.55), 0.85)); bowl.addColorStop(1, rgba(M.light, 0.75));
      g.fillStyle = bowl;
      g.beginPath(); g.ellipse(q.x, q.y, q.r, ry, 0, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 3200; i++) {
      const row = lerp(GROUND + 0.015, 1.0, Math.pow(rand(), 0.75)), s = H * 0.0016 * depthScale(row) * (0.4 + rand());
      g.fillStyle = rand() < 0.5 ? rgba(M.dark, 0.30) : rgba(M.light, 0.42);
      g.beginPath(); g.ellipse(rand() * W, H * row, s * (1 + rand()), s * 0.7, 0, 0, Math.PI * 2); g.fill();
    }
    // stopy bot přes popředí a koleje za vozítkem
    for (const row of HOPS) {
      const k = depthScale(row), s = H * 0.010 * k;
      for (let x = rand() * 0.1; x < 1; x += 0.05 + 0.05 * rand()) {
        for (const d of [-1, 1]) {
          g.fillStyle = rgba(M.dark, 0.34);
          g.beginPath(); g.ellipse(x * W + d * s * 1.1, (row + 0.004 * d) * H, s * 0.62, s * 0.42, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }
    const rover = ITEMS.find((it) => it.kind === 'rover');
    for (const d of [-1, 1]) {
      g.strokeStyle = rgba(M.dark, 0.30); g.lineWidth = H * 0.007; g.setLineDash([H * 0.005, H * 0.004]);
      g.beginPath(); g.moveTo(-5, H * (rover.row + 0.012 + d * 0.010)); g.lineTo(rover.x * W - H * 0.05, H * (rover.row + d * 0.010)); g.stroke();
    }
    g.setLineDash([]);
    g.restore();

    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, shadow: 0.5, shade: 0x0c0824, from: GROUND + 0.02, fog: { color: FOG, near: 0.66, far: 0.40 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED);
        for (const it of BUILDINGS) place(MAKE[it.kind](r, it), { ...it, tilt: LEAN[it.kind] });
        const stones = [], tone = { w: 0.050, h: 0.026, mossy: 0, tone: '#a7a2ba' };
        for (let i = 0; i < 170; i++) {
          const row = lerp(GROUND + 0.025, 1.0, Math.pow(r(), 0.9)), t = 0.8 + 0.35 * r();
          if (HOPS.some((h) => Math.abs(h - row) < 0.014)) continue;
          stones.push({ x: r() * 1.04 - 0.02, row, scale: 0.25 + 0.75 * r() * r(), ry: r() * 6.28, tone: [t, t, t] });
        }
        Kit.scatter(scene, mat, [Kit.rock(r, tone), Kit.rock(r, { ...tone, w: 0.036 }), Kit.rock(r, { ...tone, h: 0.036 })], stones, W, H, depthScale, true);
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    for (const s of SOLIDS) contact(g, W, H, s);
    return c;
  }

  /* Kámen, který pomalu proplouvá v dálce. */
  function boulder(rand, size) {
    const c = makeCanvas(size, size), g = c.getContext('2d'), n = 13, R = size * 0.40, pts = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, q = R * (0.78 + 0.28 * rand()); pts.push([size / 2 + Math.cos(a) * q, size / 2 + Math.sin(a) * q * 0.82]); }
    g.beginPath();
    pts.forEach((p, i) => { const q = pts[(i + 1) % n]; g[i ? 'quadraticCurveTo' : 'moveTo'](p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); });
    g.closePath();
    const f = g.createLinearGradient(size * 0.2, size * 0.2, size * 0.8, size * 0.8);
    f.addColorStop(0, '#b9a7c4'); f.addColorStop(0.5, '#7a6a96'); f.addColorStop(1, '#2c2450');
    g.fillStyle = f;
    g.fill();
    g.clip();
    for (let i = 0; i < 6; i++) {
      const x = size * (0.25 + 0.5 * rand()), y = size * (0.25 + 0.5 * rand()), q = size * (0.03 + 0.06 * rand());
      g.fillStyle = 'rgba(36,28,70,0.45)'; g.beginPath(); g.arc(x, y, q, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(224,210,236,0.25)'; g.beginPath(); g.arc(x + q * 0.35, y + q * 0.35, q * 0.75, 0, Math.PI * 2); g.fill();
    }
    return c;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED), twinkles = [], stones = [];
    for (let i = 0; i < 46; i++) twinkles.push({ x: rand(), y: 0.02 + rand() * 0.56, r: 0.0010 + rand() * 0.0015, ph: rand() * 6.28, sp: 0.7 + rand() * 1.6 });
    for (let i = 0; i < 5; i++) stones.push({ img: boulder(rand, 90), x: rand(), y: 0.07 + 0.46 * rand(), s: 0.014 + 0.020 * rand(), v: (0.004 + 0.005 * rand()) * (i % 2 ? 1 : -1), spin: (rand() - 0.5) * 0.3 });
    return { W, H, sky: buildSky(W, H, rand), moon: buildMoon(W, H, rand), vig: vignette(W, H, 'rgba(6,4,26,0.42)'), twinkles, stones };
  }

  function spark(ctx, x, y, r, a) {
    ctx.fillStyle = `rgba(255,250,238,${a})`;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const q = i * Math.PI / 4, k = i % 2 ? r * 0.28 : r * 2.6; ctx.lineTo(x + Math.cos(q) * k, y + Math.sin(q) * k); }
    ctx.closePath();
    ctx.fill();
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.sky, 0, 0, W, H * (GROUND + 0.05));
    for (const s of state.twinkles) spark(ctx, s.x * W, s.y * H, s.r * H, 0.25 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * s.sp + s.ph), 2));
    for (const q of state.stones) {
      const x = (((q.x + q.v * t) % 1.2) + 1.2) % 1.2 - 0.1, s = q.s * H;
      ctx.save();
      ctx.translate(x * W, (q.y + 0.01 * Math.sin(t * 0.2 + q.x * 9)) * H);
      ctx.rotate(q.spin * t);
      ctx.drawImage(q.img, -s, -s, 2 * s, 2 * s);
      ctx.restore();
    }
    // padající hvězda, pokaždé jinudy
    const every = 7, n = Math.floor(t / every), u = (t - n * every) / 0.9;
    if (u < 1) {
      const h = (k) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); };
      const s = h(3) < 0.5 ? 1 : -1, len = H * 0.15, hx = (0.1 + 0.8 * h(1)) * W + s * len * 1.8 * u, hy = (0.04 + 0.30 * h(2)) * H + len * 0.7 * u, a = Math.sin(Math.PI * u);
      const q = ctx.createLinearGradient(hx, hy, hx - s * len, hy - len * 0.39);
      q.addColorStop(0, `rgba(255,252,240,${a})`); q.addColorStop(1, 'rgba(180,190,255,0)');
      ctx.strokeStyle = q; ctx.lineWidth = H * 0.003; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - s * len, hy - len * 0.39); ctx.stroke();
    }
    ctx.drawImage(state.moon, 0, 0, W, H);
  }

  function drawFront(ctx) {
    if (state) ctx.drawImage(state.vig, 0, 0);
  }

  function scenery() {
    const r = Kit.rng(SEED + 7);
    const list = ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), x: it.x, row: it.row, flip: it.flip, tilt: LEAN[it.kind] }));
    list.push({ geometry: Space.earth(r, EARTH), x: EARTH.x, row: EARTH.row, tilt: 0, cast: false });
    return list;
  }

  return { draw, drawFront, sun: { x: 0.1, y: 0.1 }, depthScale, scenery, solids: SOLIDS, air: { shadow: 0.5, shade: 0x0c0824, floor: GROUND + 0.02 } };
}
