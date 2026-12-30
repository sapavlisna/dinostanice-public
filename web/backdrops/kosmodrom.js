/* Kosmodrom u moře za soumraku: dole rampy, nahoře už jsou vidět hvězdy.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - obloha s hvězdami a měsícem, moře a zem jsou namalované,
     - stavby u moře, cesty a rampy jsou z kit-space.js, jednou vykreslené do obrázku (`bake`),
     - věže, stožáry a drobnosti z kosmodrom.layout.js stojí živě ve 3D vrstvě (`scenery`),
     - mihotání hvězd, padající hvězda a odlesky na vodě se kreslí v `draw`. */

import * as Kit from './kit3d.js';
import * as Space from './kit-space.js';
import { BUILDINGS, ITEMS, PADS, PAD_R } from './kosmodrom.layout.js';
import { HORIZON, depthScale, lerp, makeCanvas, mix, pixelRatio, rgba, vignette, waveFn } from './landscape.js';

const SEED = 19690716;
const SHORE = 0.482;
const SUN = { x: 0.51, y: 0.43 };
const MOON = { x: 0.735, y: 0.165, r: 0.070 };

// stejná světla jako scenes/kosmodrom/render.js: upečené stavby a živé věže stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xb9b4ff, ground: 0x6a5470, intensity: 1.45 },
  sun: { color: 0xffd9ae, intensity: 2.5, position: [-0.55, 0.85, 1.0] },
  fill: { color: 0x8fa2ff, intensity: 0.9, position: [0.9, 0.3, 0.5] },
};

const P = {
  SKY: [[0, [12, 14, 46]], [0.30, [30, 32, 92]], [0.56, [86, 62, 142]], [0.76, [196, 104, 142]], [0.90, [250, 160, 116]], [1, [255, 214, 148]]],
  SEA: { far: [246, 176, 140], near: [92, 84, 150] },
  LAND: { far: [150, 132, 128], mid: [92, 122, 116], near: [58, 90, 100], light: [156, 176, 140], dark: [40, 62, 84] },
  ROAD: [154, 148, 168],
};

const MAKE = {
  hangar: Space.hangar, tower: Space.tower, dish: Space.dish, tanks: Space.tanks,
  gantry: Space.gantry, mast: Space.mast, fueltank: Space.fueltank, crates: Space.crates, cones: Space.cones,
};

export function create() {
  function buildSky(W, H, rand) {
    const dpr = pixelRatio(), c = makeCanvas(W * dpr, H * (HORIZON + 0.06) * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    const top = H * HORIZON, grad = g.createLinearGradient(0, 0, 0, top);
    for (const [k, col] of P.SKY) grad.addColorStop(k, rgba(col, 1));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, top + H * 0.06);

    // mléčná dráha: pás měkkých skvrn a drobných hvězd
    const way = (u) => [W * (0.02 + 0.80 * u), H * (0.33 - 0.36 * u)];
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 90; i++) {
      const u = rand(), [x, y] = way(u), r = H * (0.025 + 0.06 * rand()), off = (rand() + rand() - 1) * H * 0.07;
      const q = g.createRadialGradient(x, y + off, 0, x, y + off, r);
      q.addColorStop(0, rgba(rand() < 0.5 ? [118, 110, 210] : [190, 120, 190], 0.075));
      q.addColorStop(1, 'rgba(120,110,210,0)');
      g.fillStyle = q;
      g.fillRect(x - r, y + off - r, 2 * r, 2 * r);
    }
    g.restore();
    const star = (x, y, r, a) => { g.fillStyle = `rgba(255,250,240,${a})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
    for (let i = 0; i < 520; i++) {
      const near = i < 220, [wx, wy] = way(rand());
      const x = near ? wx + (rand() - 0.5) * H * 0.1 : rand() * W, y = near ? wy + (rand() + rand() - 1) * H * 0.08 : rand() * top * 0.92;
      if (y < 0) continue;
      const fade = Math.max(0, 1 - Math.pow(y / (top * 0.86), 2.2));
      star(x, y, H * (0.0005 + 0.0011 * rand() * rand()), fade * (0.35 + 0.6 * rand()));
    }

    // měsíc
    const mx = MOON.x * W, my = MOON.y * H, mr = MOON.r * H;
    const halo = g.createRadialGradient(mx, my, mr * 0.9, mx, my, mr * 2.2);
    halo.addColorStop(0, 'rgba(255,240,214,0.30)');
    halo.addColorStop(1, 'rgba(255,240,214,0)');
    g.fillStyle = halo;
    g.fillRect(mx - mr * 2.2, my - mr * 2.2, mr * 4.4, mr * 4.4);
    const body = g.createRadialGradient(mx - mr * 0.35, my - mr * 0.35, mr * 0.1, mx, my, mr);
    body.addColorStop(0, '#fffaf0'); body.addColorStop(0.7, '#f6e6cc'); body.addColorStop(1, '#d9bfae');
    g.fillStyle = body;
    g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
    g.save();
    g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.clip();
    for (const [x, y, r] of [[-0.30, -0.25, 0.24], [0.28, 0.10, 0.30], [-0.15, 0.45, 0.18], [0.45, -0.45, 0.14], [-0.62, 0.18, 0.13], [0.05, -0.62, 0.12], [0.55, 0.58, 0.15]]) {
      g.fillStyle = 'rgba(196,166,150,0.42)';
      g.beginPath(); g.arc(mx + x * mr, my + y * mr, r * mr, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,250,238,0.55)'; g.lineWidth = mr * 0.035;
      g.beginPath(); g.arc(mx + x * mr, my + y * mr, r * mr, 0.4, 2.2); g.stroke();
    }
    g.restore();

    // planeta s prstencem
    const px = 0.105 * W, py = 0.115 * H, pr = 0.030 * H;
    const ring = (a0, a1) => { for (const [k, col] of [[2.05, 'rgba(255,214,150,0.75)'], [1.72, 'rgba(240,160,140,0.7)']]) { g.strokeStyle = col; g.lineWidth = pr * 0.17; g.beginPath(); g.ellipse(px, py, pr * k, pr * k * 0.30, -0.35, a0, a1); g.stroke(); } };
    ring(Math.PI, Math.PI * 2);
    const pb = g.createLinearGradient(px - pr, py - pr, px + pr, py + pr);
    pb.addColorStop(0, '#ffcf9a'); pb.addColorStop(0.5, '#ee8f7c'); pb.addColorStop(1, '#8d4d86');
    g.fillStyle = pb;
    g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
    ring(0, Math.PI);

    // záře po západu a tenké mraky v ní
    const sx = SUN.x * W, sy = SUN.y * H, sr = H * 0.42;
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, sr);
    glow.addColorStop(0, 'rgba(255,238,190,0.75)'); glow.addColorStop(0.35, 'rgba(255,190,130,0.28)'); glow.addColorStop(1, 'rgba(255,170,130,0)');
    g.fillStyle = glow;
    g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    for (let i = 0; i < 26; i++) {
      const y = top * (0.60 + 0.36 * rand()), w = W * (0.05 + 0.13 * rand()), h = H * (0.003 + 0.006 * rand()), x = rand() * W;
      const q = g.createLinearGradient(x - w, 0, x + w, 0), col = y > top * 0.8 ? [255, 226, 190] : [226, 140, 170];
      q.addColorStop(0, rgba(col, 0)); q.addColorStop(0.5, rgba(col, 0.38)); q.addColorStop(1, rgba(col, 0));
      g.fillStyle = q;
      g.beginPath(); g.ellipse(x, y, w, h, 0, 0, Math.PI * 2); g.fill();
    }
    return c;
  }

  function buildLand(W, H, rand) {
    const dpr = pixelRatio(), c = makeCanvas(W * dpr, H * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    const sea = g.createLinearGradient(0, H * HORIZON, 0, H * (SHORE + 0.01));
    sea.addColorStop(0, rgba(P.SEA.far, 1)); sea.addColorStop(1, rgba(P.SEA.near, 1));
    g.fillStyle = sea;
    g.fillRect(0, H * HORIZON, W, H * (SHORE - HORIZON + 0.02));
    // sluneční cestička na vodě
    for (let i = 0; i < 70; i++) {
      const u = rand(), y = H * lerp(HORIZON + 0.002, SHORE, u), w = W * (0.012 + 0.03 * u) * (0.4 + rand());
      g.fillStyle = `rgba(255,232,186,${0.5 * (1 - u * 0.5)})`;
      g.fillRect(W * SUN.x + (rand() + rand() - 1) * W * 0.06 - w / 2, y, w, H * 0.0013);
    }
    const shore = waveFn(rand, 3, 7 / W, 0.5), L = P.LAND;
    const land = g.createLinearGradient(0, H * SHORE, 0, H);
    land.addColorStop(0, rgba(L.far, 1)); land.addColorStop(0.45, rgba(L.mid, 1)); land.addColorStop(1, rgba(L.near, 1));
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += 4) g.lineTo(x, H * (SHORE + 0.006 * shore(x)));
    g.lineTo(W, H);
    g.closePath();
    g.fillStyle = land;
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < 260; i++) {
      const y = lerp(SHORE + 0.01, 1, Math.pow(rand(), 0.8)), d = depthScale(y), rw = W * (0.02 + 0.09 * d) * (0.4 + rand());
      g.fillStyle = rgba(rand() < 0.5 ? L.light : L.dark, 0.10);
      g.beginPath(); g.ellipse(rand() * W, y * H, rw, rw * 0.14, 0, 0, Math.PI * 2); g.fill();
    }

    // cesty: jedna před každou řadou ramp, sjezdy na rampy a silnice od hangáru
    const band = (row, half) => {
      const k = depthScale(row) * half, q = g.createLinearGradient(0, (row - k) * H, 0, (row + k) * H);
      q.addColorStop(0, rgba(mix(P.ROAD, L.dark, 0.16), 1)); q.addColorStop(1, rgba(P.ROAD, 1));
      g.fillStyle = q;
      g.fillRect(0, (row - k) * H, W, 2 * k * H);
      g.fillStyle = rgba([232, 226, 236], 0.5);
      for (const s of [-1, 1]) g.fillRect(0, (row + s * k * 0.88) * H, W, H * 0.0022 * depthScale(row) + 0.5);
      const step = W * 0.055 * depthScale(row);
      g.fillStyle = 'rgba(255,214,96,0.85)';
      for (let x = step * 0.3; x < W; x += step * 2) g.fillRect(x, (row - 0.0016) * H, step, H * 0.0045 * depthScale(row));
    };
    const link = (x0, r0, x1, r1, half) => {
      const k = H / W;
      g.fillStyle = rgba(mix(P.ROAD, L.dark, 0.10), 1);
      g.beginPath();
      g.moveTo((x0 - half * depthScale(r0) * k) * W, r0 * H); g.lineTo((x0 + half * depthScale(r0) * k) * W, r0 * H);
      g.lineTo((x1 + half * depthScale(r1) * k) * W, r1 * H); g.lineTo((x1 - half * depthScale(r1) * k) * W, r1 * H);
      g.closePath();
      g.fill();
    };
    link(0.235, 0.53, 0.325, 0.735, 0.15);
    link(0.325, 0.735, 0.500, 0.932, 0.15);
    for (const p of PADS) link(p.x - 0.075, p.road, p.x, p.row, 0.17);
    for (const row of [...new Set(PADS.map((p) => p.road))]) band(row, 0.046);
    g.restore();

    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, shade: 0x100c2a, fog: { color: 0xd79aa6, near: 0.50, far: 0.34 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), palms = [];
        for (let i = 0; i < 26; i++) palms.push({ x: -0.02 + 1.04 * (i + r()) / 26, row: 0.488 + r() * 0.012, scale: 0.55 + 0.4 * r(), ry: r() * 6 });
        Kit.scatter(scene, mat, [Space.palm(r), Space.palm(r), Space.palm(r, { h: 0.20 })], palms, W, H, depthScale, true);
        for (const it of BUILDINGS) place(MAKE[it.kind](r, it), { ...it, tilt: 0.12 });
        // plochá věc se sklání se zemí, jinak by rampa stála na hraně
        for (const p of PADS) place(Space.pad(r, { rad: PAD_R }), { x: p.x, row: p.row, tilt: 0.30 }, false);
        const stones = [];
        for (let i = 0; i < 90; i++) {
          const row = 0.52 + 0.46 * r();
          if (PADS.some((p) => Math.abs(row - p.road) < 0.05 || Math.abs(row - p.row) < 0.045)) continue;
          stones.push({ x: r() * 1.04 - 0.02, row, scale: 0.4 + 0.8 * r(), ry: r() * 6 });
        }
        const tone = { w: 0.035, h: 0.018, mossy: 0, tone: '#8b84a4' };
        Kit.scatter(scene, mat, [Kit.rock(r, tone), Kit.rock(r, tone)], stones, W, H, depthScale, true);
        const tufts = [];
        for (let i = 0; i < 2600; i++) {
          const row = 0.50 + 0.50 * r();
          if (PADS.some((p) => Math.abs(row - p.road) < 0.05 || (Math.abs(row - p.row) < 0.055 && Math.abs(p.x - 0.5) < 0.5))) continue;
          const t = 0.7 + 0.5 * r();
          tufts.push({ x: r() * 1.04 - 0.02, row, scale: 0.5 + 0.6 * r(), ry: r() * 6, tone: [t, t, t] });
        }
        Kit.scatter(scene, mat, [['#5b9a72', '#86b47a'], ['#4f8a80', '#79a88e']].map((cols) => Kit.grass(r, { h: 0.034, n: 9, spread: 0.035, cols: cols.map(Kit.col) })), tufts, W, H, depthScale, false);
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    return c;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED), twinkles = [];
    for (let i = 0; i < 34; i++) twinkles.push({ x: rand(), y: 0.02 + rand() * 0.24, r: 0.0011 + rand() * 0.0013, ph: rand() * 6.28, sp: 0.8 + rand() * 1.6 });
    const glints = [];
    for (let i = 0; i < 26; i++) glints.push({ x: SUN.x + (rand() + rand() - 1) * 0.09, y: lerp(HORIZON + 0.003, SHORE - 0.004, rand()), w: 0.006 + rand() * 0.014, ph: rand() * 6.28 });
    return { W, H, sky: buildSky(W, H, rand), land: buildLand(W, H, rand), vig: vignette(W, H, 'rgba(10,8,34,0.38)'), twinkles, glints };
  }

  /* Čtyřcípá hvězda */
  function spark(ctx, x, y, r, a) {
    ctx.fillStyle = `rgba(255,250,235,${a})`;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const q = i * Math.PI / 4, k = i % 2 ? r * 0.28 : r * 2.4;
      ctx.lineTo(x + Math.cos(q) * k, y + Math.sin(q) * k);
    }
    ctx.closePath();
    ctx.fill();
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.sky, 0, 0, W, H * (HORIZON + 0.06));
    for (const s of state.twinkles) spark(ctx, s.x * W, s.y * H, s.r * H, 0.35 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * s.sp + s.ph), 2));

    // padající hvězda jednou za čas, pokaždé jinudy
    const every = 11, n = Math.floor(t / every), u = (t - n * every) / 0.9;
    if (u < 1) {
      const h = (k) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); };
      const x = (0.15 + 0.7 * h(1)) * W, y = (0.03 + 0.12 * h(2)) * H, s = h(3) < 0.5 ? 1 : -1, len = H * 0.16;
      const hx = x + s * len * 1.8 * u, hy = y + len * 0.7 * u, a = Math.sin(Math.PI * u);
      const q = ctx.createLinearGradient(hx, hy, hx - s * len, hy - len * 0.39);
      q.addColorStop(0, `rgba(255,252,240,${a})`); q.addColorStop(1, 'rgba(180,190,255,0)');
      ctx.strokeStyle = q; ctx.lineWidth = H * 0.0032; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - s * len, hy - len * 0.39); ctx.stroke();
    }
    ctx.drawImage(state.land, 0, 0, W, H);
    for (const q of state.glints) {
      ctx.fillStyle = `rgba(255,240,204,${0.55 * Math.max(0, Math.sin(t * 1.3 + q.ph))})`;
      ctx.fillRect((q.x - q.w / 2) * W, q.y * H, q.w * W, H * 0.0016);
    }
  }

  function drawFront(ctx, W, H) {
    if (state) ctx.drawImage(state.vig, 0, 0);
  }

  function scenery() {
    const r = Kit.rng(SEED + 7);
    return ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), x: it.x, row: it.row, flip: it.flip, tilt: it.h ? 0.06 : 0.20 }));
  }

  return { draw, drawFront, sun: SUN, depthScale, scenery, air: { shade: 0x100c2a, shadow: 0.36 } };
}
