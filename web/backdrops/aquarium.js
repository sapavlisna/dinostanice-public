/* Akvárium: korálový útes, mezi kterým ryby opravdu proplouvají.

   ES modul s továrnou `create()`; vrací kreslič krajiny (ARCHITECTURE.md, „Pozadí").
   Vrstvy odzadu:
     - voda, paprsky, hejno v dálce, hladina a písek jsou namalované,
     - vzdálený útes, tráva a mušle jsou z kit-sea.js, jednou vykreslené do obrázku (`bake`),
     - skály, oblouk, chaluhy, korály a truhla z aquarium.layout.js stojí živě ve 3D vrstvě
       mezi rybami (`scenery`); voda mezi věcmi a divákem je mlha (`air.fog`),
     - bubliny a přední paprsky se kreslí navrch (`drawFront`). */

import * as Kit from './kit3d.js';
import * as Sea from './kit-sea.js';
import { FEET, FLOOR, ITEMS, SOLIDS } from './aquarium.layout.js';
import { clamp, contact, depthScale, lerp, makeCanvas, mix, pixelRatio, rgba, vignette, waveFn } from './landscape.js';

const SEED = 20260827;
const SURFACE = 0.075;        // hladina zdola
const LIGHT_X = 0.42;         // odkud shora prosvítá světlo

// stejné světlo jako scenes/aquarium/render.js: předkreslený a živý útes stojí vedle sebe
const LIGHT = {
  hemi: { sky: 0xd2efff, ground: 0x5a7a80, intensity: 1.35 },
  sun: { color: 0xfff6e2, intensity: 2.0, position: [-0.2, 1.5, 0.8] },
  fill: { color: 0x2e86bd, intensity: 0.55, position: [0.7, -0.4, 0.5] },
};

const P = {
  WATER: [[0, [196, 242, 248]], [SURFACE, [124, 214, 228]], [0.24, [64, 172, 210]], [0.46, [36, 134, 190]], [0.62, [30, 116, 172]], [1, [16, 78, 130]]],
  FOG: 0x2a80b4,
  SAND_FAR: [116, 168, 184], SAND_MID: [206, 200, 166], SAND_NEAR: [236, 214, 168], RIDGE: [252, 240, 206], SHADE: [120, 100, 72],
  RAY: '226,250,255',
};

const MAKE = {
  kelp: Sea.kelp, reef: Sea.reefRock, arch: Sea.arch, fan: Sea.fanCoral, table: Sea.tableCoral, sponge: Sea.tubeSponge,
  branch: Sea.branchCoral, chest: Sea.chest, anemone: Sea.anemone, brain: Sea.brainCoral, amphora: Sea.amphora,
};
// vysoké věci se k divákovi skoro nenaklánějí, truhla a talíře naopak ukazují vršek
const LEAN = { kelp: 0.04, arch: 0.08, fan: 0.05, chest: 0.42, table: 0.34, brain: 0.36, anemone: 0.32 };
const placed = (it) => ({ x: it.x, row: it.row, tilt: LEAN[it.kind] });

function waterAt(y) {
  const st = P.WATER;
  for (let i = 1; i < st.length; i++) {
    if (y <= st[i][0]) return mix(st[i - 1][1], st[i][1], (y - st[i - 1][0]) / (st[i][0] - st[i - 1][0]));
  }
  return st[st.length - 1][1];
}

export function create() {
  function buildWater(W, H) {
    const c = makeCanvas(W, H), g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, H);
    for (const [pos, col] of P.WATER) grad.addColorStop(pos, rgba(col, 1));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    const lg = g.createRadialGradient(W * LIGHT_X, H * SURFACE, 0, W * LIGHT_X, H * SURFACE, H * 0.95);
    lg.addColorStop(0.00, `rgba(${P.RAY},0.42)`);
    lg.addColorStop(0.35, `rgba(${P.RAY},0.13)`);
    lg.addColorStop(1.00, `rgba(${P.RAY},0)`);
    g.fillStyle = lg;
    g.fillRect(0, H * SURFACE, W, H);
    return c;
  }

  function buildSand(g, W, H, rand) {
    const edge = waveFn(rand, 4, 5.4 / W, 0.55), top = FLOOR - 0.012;
    const sg = g.createLinearGradient(0, H * top, 0, H);
    sg.addColorStop(0.00, rgba(waterAt(FLOOR), 0));
    sg.addColorStop(0.09, rgba(mix(P.SAND_FAR, waterAt(FLOOR), 0.55), 1));
    sg.addColorStop(0.42, rgba(P.SAND_MID, 1));
    sg.addColorStop(1.00, rgba(P.SAND_NEAR, 1));
    g.fillStyle = sg;
    g.fillRect(0, H * top, W, H * (1.01 - top));
    // vlnky v písku: světlý hřeben a pod ním stín, k divákovi dál od sebe
    for (let i = 0; i < 34; i++) {
      const f = i / 33, row = lerp(FLOOR + 0.02, 1.02, Math.pow(f, 1.45)), k = depthScale(row), wl = W * 0.24 * k;
      const rw = waveFn(rand, 3, 9 / W, 0.6), amp = H * 0.013 * k;
      const line = (dy) => {
        g.beginPath();
        for (let x = -8; x <= W + 8; x += 8) {
          const y = H * row + dy + Math.sin(x / wl * 6.283 + i * 1.7) * amp * 0.5 + rw(x) * amp + edge(x) * amp * 0.4;
          if (x < 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      };
      g.lineWidth = H * 0.0075 * k;
      g.strokeStyle = rgba(P.SHADE, 0.05 + 0.12 * f);
      line(H * 0.0065 * k);
      g.strokeStyle = rgba(P.RIDGE, 0.08 + 0.30 * f);
      line(0);
    }
    for (let i = 0; i < 2600; i++) {
      const row = lerp(FLOOR + 0.03, 1.0, Math.pow(rand(), 0.75)), s = H * 0.0016 * depthScale(row) * (0.4 + rand());
      g.fillStyle = rand() < 0.5 ? rgba(P.SHADE, 0.30) : rgba(P.RIDGE, 0.5);
      g.beginPath(); g.ellipse(rand() * W, H * row, s * (1 + rand()), s * 0.7, 0, 0, Math.PI * 2); g.fill();
    }
  }

  function buildFloor(W, H, rand) {
    const dpr = pixelRatio();
    const c = makeCanvas(W * dpr, H * dpr), g = c.getContext('2d');
    g.scale(dpr, dpr);
    buildSand(g, W, H, rand);
    const baked = Kit.bake({ W, H, dpr, depthScale, lighting: LIGHT, shadow: 0.36, shade: 0x06283e, from: FLOOR + 0.03, fog: { color: P.FOG, near: 0.80, far: 0.575 },
      fill: (scene, place, mat) => {
        const r = Kit.rng(SEED), { GREENS, DEEP, LIME } = Kit.PALETTE;
        const spots = (n, from, to, k0, k1, tilt) => Array.from({ length: n }, () => {
          const t = 0.8 + 0.4 * r();
          return { x: -0.03 + 1.06 * r(), row: lerp(from, to, r()), scale: lerp(k0, k1, r()), ry: r() * 6.28, tilt, tone: [t, t, t] };
        });
        // útes a les chaluh na obzoru, skoro rozpuštěné v modré
        Kit.scatter(scene, mat, [Sea.reefRock(r, { w: 0.34, h: 0.24 }), Sea.reefRock(r, { w: 0.24, h: 0.30 }), Sea.arch(r, { w: 0.5, h: 0.4 })],
          spots(24, 0.592, 0.625, 0.8, 1.5, 0.1).map((s) => ({ ...s, ry: (r() - 0.5) * 0.8 })), W, H, depthScale, true);
        Kit.scatter(scene, mat, [Sea.kelp(r, { h: 0.62, w: 0.14, n: 4 }), Sea.kelp(r, { h: 0.8, w: 0.12, n: 3 }), Sea.kelp(r, { h: 0.5, w: 0.16, n: 5 })],
          spots(46, 0.594, 0.650, 0.6, 1.25, 0.04), W, H, depthScale, true);
        const tones = ['#ec5f86', '#f29a3e', '#9a6fe0', '#58b8a4', '#e8c04a'];
        const corals = tones.flatMap((tone, i) => [Sea.branchCoral(r, { h: 0.09, w: 0.11, tone, levels: 3 }),
          i % 2 ? Sea.brainCoral(r, { w: 0.08, h: 0.05, tone }) : Sea.tableCoral(r, { w: 0.13, h: 0.06, tone }), Sea.tubeSponge(r, { h: 0.08, w: 0.08, tone, n: 5 })]);
        Kit.scatter(scene, mat, corals, spots(70, 0.615, 0.690, 0.6, 1.2), W, H, depthScale, true);
        // drobnosti po celém dně; uprostřed řidší, ať je kde vidět stíny ryb
        const low = spots(260, 0.66, 1.0, 0.6, 1.25).filter((s) => Math.abs(s.x - 0.5) > 0.30 * r() || r() < 0.35);
        Kit.scatter(scene, mat, [Sea.seagrass(r, { cols: GREENS }), Sea.seagrass(r, { h: 0.07, cols: DEEP }), Sea.seagrass(r, { h: 0.055, cols: LIME, n: 11 })],
          low.slice(0, 150), W, H, depthScale, true);
        Kit.scatter(scene, mat, [Sea.starfish(r, {}), Sea.starfish(r, { tone: '#d8405a', w: 0.042 }), Sea.shell(r, {}), Sea.shell(r, { tone: '#f2e2c0', w: 0.032 }),
                                 Kit.rock(r, { w: 0.05, h: 0.028, tone: '#8b98a8', mossy: 0.2 }), Kit.rock(r, { w: 0.03, h: 0.018, tone: '#c8b898', mossy: 0 })],
          spots(90, 0.68, 0.99, 0.7, 1.2, 0.5).map((s) => ({ ...s, ry: (r() - 0.5) * 1.6 })), W, H, depthScale, true);
      } });
    if (baked) g.drawImage(baked, 0, 0, W, H);
    for (const s of FEET) contact(g, W, H, s);
    return c;
  }

  let state = null;

  function build(W, H) {
    const rand = Kit.rng(SEED), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
    const lid = ITEMS.find((it) => it.kind === 'chest');
    const vent = Kit.onScreen(placed(lid), [0, lid.w * 0.6], H / W, depthScale);
    return {
      W, H, water: buildWater(W, H), floor: buildFloor(W, H, rand), vig: vignette(W, H, 'rgba(2,24,48,0.34)'), vent,
      waves: many(5, (i) => ({ off: (i - 2) * 0.008, wl: 0.055 + rand() * 0.14, amp: 0.0016 + rand() * 0.003, sp: 0.25 + rand() * 0.45, a: 0.20 + rand() * 0.45, ph: rand() * 6.283 })),
      rays: many(11, () => ({ x: rand(), w: 0.012 + rand() * 0.030, lean: (rand() - 0.5) * 0.6, len: 0.55 + rand() * 0.45, a: 0.07 + rand() * 0.10, sp: 0.10 + rand() * 0.22, ph: rand() * 6.283 })),
      bubbles: many(40, (i) => ({ x: [0.17, 0.52, 0.86][i % 3], jitter: (rand() - 0.5) * 0.05, from: 0.68 + rand() * 0.24, r: 0.0016 + rand() * 0.005, sp: 0.045 + rand() * 0.075, wob: 0.004 + rand() * 0.012, ph: rand() })),
      burst: many(22, () => ({ jitter: (rand() - 0.5) * 0.045, r: 0.003 + rand() * 0.006, late: rand() * 2.4, wob: 0.003 + rand() * 0.007, ph: rand() })),
      dust: many(110, () => ({ x: rand(), y: SURFACE + rand() * (1 - SURFACE), r: 0.4 + rand() * 1.5, sp: 0.2 + rand() * 0.9, ph: rand() * 6.283, a: 0.08 + rand() * 0.18 })),
      shoals: many(3, (i) => ({ y: 0.26 + i * 0.12, dir: i % 2 ? -1 : 1, sp: 0.010 + rand() * 0.006, off: rand(), fish: many(15, () => ({ x: (rand() + rand() - 1) * 0.07, y: (rand() + rand() - 1) * 0.045, s: 0.7 + rand() * 0.6, ph: rand() * 6.283 })) })),
    };
  }

  function drawSurface(ctx, W, H, t, S) {
    const glow = ctx.createLinearGradient(0, 0, 0, H * (SURFACE + 0.14));
    glow.addColorStop(0.00, `rgba(${P.RAY},0.55)`);
    glow.addColorStop(0.42, `rgba(${P.RAY},0.20)`);
    glow.addColorStop(1.00, `rgba(${P.RAY},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H * (SURFACE + 0.14));
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1, H * 0.0022);
    for (const w of S.waves) {
      ctx.globalAlpha = w.a * (0.6 + 0.4 * Math.sin(t * 0.5 + w.ph));
      ctx.beginPath();
      for (let x = 0; x <= W; x += 6) {
        const y = H * (SURFACE + w.off + Math.sin(x / (W * w.wl) * 6.283 + t * w.sp * 2 + w.ph) * w.amp + Math.sin(x / (W * w.wl * 0.41) * 6.283 - t * w.sp * 3.1) * w.amp * 0.5);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // světelné kužely od hladiny dolů; část jde za ryby, část (slabší) před ně
  function drawRays(ctx, W, H, t, rays, k) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const R of rays) {
      const drift = Math.sin(t * R.sp + R.ph), top = H * (SURFACE - 0.005), bot = H * (SURFACE + R.len * (0.9 + 0.1 * drift));
      const x0 = W * lerp(LIGHT_X, R.x, 0.6), w0 = W * R.w * (0.6 + 0.4 * drift), w1 = w0 * (2.2 + 0.6 * drift);
      const lean = W * R.lean * 0.25 + (x0 - W * LIGHT_X) * 0.55, a = R.a * k;
      const g = ctx.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0.00, `rgba(${P.RAY},${(a * (0.7 + 0.3 * drift)).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(${P.RAY},${(a * 0.42).toFixed(3)})`);
      g.addColorStop(1.00, `rgba(${P.RAY},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x0 - w0, top); ctx.lineTo(x0 + w0, top); ctx.lineTo(x0 + lean + w1, bot); ctx.lineTo(x0 + lean - w1, bot);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // hejna rybiček daleko ve vodě: jen siluety, ať má hloubka měřítko
  function drawShoals(ctx, W, H, t, S) {
    ctx.save();
    for (const q of S.shoals) {
      const u = ((q.off + t * q.sp) % 1.3) - 0.15, cx = q.dir > 0 ? u : 1 - u;
      ctx.fillStyle = rgba(mix(waterAt(q.y), [10, 56, 104], 0.42), 0.8);
      for (const f of q.fish) {
        const x = (cx + f.x + Math.sin(t * 0.4 + f.ph) * 0.006) * W, y = (q.y + f.y + Math.sin(t * 0.3 + q.off * 9 + f.x * 20) * 0.012) * H;
        const s = H * 0.0068 * f.s, tail = Math.sin(t * 9 + f.ph) * s * 0.4, d = q.dir;
        ctx.beginPath();
        ctx.ellipse(x, y, s * 1.5, s * 0.55, 0, 0, Math.PI * 2);
        ctx.moveTo(x - d * s * 1.2, y); ctx.lineTo(x - d * s * 2.3, y - s * 0.6 + tail); ctx.lineTo(x - d * s * 2.3, y + s * 0.6 + tail);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function bubble(ctx, x, y, r) {
    ctx.strokeStyle = 'rgba(236,252,255,0.75)';
    ctx.lineWidth = Math.max(0.8, r * 0.24);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.34, Math.max(0.6, r * 0.26), 0, Math.PI * 2); ctx.fill();
  }

  function drawBubbles(ctx, W, H, t, S) {
    ctx.save();
    for (const b of S.bubbles) {
      const p = (b.ph + t * b.sp) % 1, y = lerp(b.from, SURFACE + 0.004, p);
      ctx.globalAlpha = Math.min(1, p * 8, (1 - p) * 6);
      bubble(ctx, W * (b.x + b.jitter + Math.sin(p * 14 + b.ph * 6.283) * b.wob), H * y, H * b.r * lerp(0.75, 1.3, p));
    }
    // truhla si jednou za čas odfoukne
    const u = t % 11;
    for (const b of S.burst) {
      const p = (u - b.late) / 5.5;
      if (p <= 0 || p >= 1) continue;
      ctx.globalAlpha = Math.min(1, p * 10, (1 - p) * 6);
      bubble(ctx, W * (S.vent.x + b.jitter * (0.4 + p) + Math.sin(p * 16 + b.ph * 6.283) * b.wob), H * lerp(S.vent.y, SURFACE + 0.004, Math.pow(p, 0.9)), H * b.r * (0.8 + 0.5 * p));
    }
    ctx.restore();
  }

  function drawDust(ctx, W, H, t, S) {
    ctx.save();
    ctx.fillStyle = 'rgb(236,252,255)';
    for (const d of S.dust) {
      ctx.globalAlpha = clamp(d.a * (0.6 + 0.4 * Math.sin(t * 0.7 + d.ph)), 0, 1);
      ctx.beginPath();
      ctx.arc((((d.x + t * 0.0025 * d.sp) % 1.06) - 0.03) * W, H * (d.y + Math.sin(t * 0.13 * d.sp + d.ph) * 0.012), d.r * (0.5 + depthScale(d.y)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    ctx.drawImage(state.water, 0, 0);
    drawShoals(ctx, W, H, t, state);
    drawRays(ctx, W, H, t, state.rays.slice(0, 7), 1);
    drawSurface(ctx, W, H, t, state);
    ctx.drawImage(state.floor, 0, 0, W, H);
  }

  function drawFront(ctx, W, H, t) {
    if (!state || state.W !== W || state.H !== H) state = build(W, H);
    drawRays(ctx, W, H, t, state.rays.slice(7), 0.7);
    drawDust(ctx, W, H, t, state);
    drawBubbles(ctx, W, H, t, state);
    ctx.drawImage(state.vig, 0, 0);
  }

  // 3D věci mezi rybami; geometrie patří scéně, ta ji po výměně krajiny uklidí
  function scenery() {
    const r = Kit.rng(SEED + 7), { GREENS, DEEP } = Kit.PALETTE;
    const items = ITEMS.map((it) => ({ geometry: MAKE[it.kind](r, it), ...placed(it) }));
    for (const cols of [GREENS, DEEP]) {
      const spots = Array.from({ length: 34 }, () => {
        const side = r() < 0.5 ? r() * 0.34 : 0.62 + r() * 0.4, t = 0.8 + 0.4 * r();
        return { x: side, row: 0.70 + 0.31 * r(), scale: 0.7 + 0.6 * r(), ry: r() * 6.28, tone: [t, t, t] };
      });
      items.push({ geometry: Sea.seagrass(r, { cols }), spots, cast: false });
    }
    return items;
  }

  return {
    draw, drawFront, sun: { x: LIGHT_X, y: 0 }, depthScale, scenery, solids: SOLIDS,
    air: { fog: { color: P.FOG, near: 0.86, far: 0.36 }, caustics: 1.1, floor: FLOOR + 0.03, shadow: 0.36, shade: 0x06283e },
  };
}
