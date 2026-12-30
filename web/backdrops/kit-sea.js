/* Podmořské věci do stavebnice kit3d.js: chaluhy, korály, houby, skalní oblouk, truhla.
   Stejná pravidla: jednotka je výška obrazovky, počátek na dně, barvy ve vrcholech. */

import { Geo, PALETTE, TAU, add, blob, clamp, col, cross, dim, leaf, lerp, mix, pick, tube, unit, wobble } from './kit3d.js';

const KELP = ['#7a9a36', '#98b040', '#6a9248', '#b4b84a'].map(col);
const STONE = col('#8b93a0'), STONE_DARK = col('#4a5468'), CRUST = ['#b0567e', '#7d6fb0', '#c98a4a', '#6f9a86'].map(col);

/* Trs chaluh: vlnité stvoly s dlouhými zvlněnými listy a měchýřky. */
export function kelp(r, { h = 0.6, w = 0.12, n = 5 } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const hh = h * (k ? 0.55 + 0.42 * r() : 1), x0 = (n > 1 ? k / (n - 1) - 0.5 : 0) * w * 0.7, z0 = (r() - 0.5) * w * 0.5;
    const lean = (r() - 0.5) * 0.10 * hh, ph = r() * TAU, c = pick(KELP, r);
    const at = (u) => [x0 + lean * u + Math.sin(u * 5 + ph) * hh * 0.022 * u, hh * u, z0 + Math.cos(u * 4 + ph) * hh * 0.016 * u];
    const sway = (u) => hh * 0.055 * Math.pow(u, 1.5);
    const pts = [];
    for (let i = 0; i < 18; i++) pts.push(at(i / 17));
    tube(g, pts, (u) => 0.0042 * (1.15 - 0.7 * u), (u) => dim(c, 0.45 + 0.35 * u), { sides: 6, sway });
    const leaves = Math.round(hh * 36);
    for (let i = 0; i < leaves; i++) {
      const u = 0.10 + 0.88 * i / leaves, p = at(u), sd = i % 2 ? 1 : -1, a = (sd > 0 ? 0 : Math.PI) + (r() - 0.5) * 1.5;
      const len = 0.075 * (0.7 + 0.6 * r()) * (1 - 0.35 * u), wd = len * 0.135, d = [Math.cos(a), 0, Math.sin(a)], q = ph + i;
      const lit = lerp(0.62, 1.2, u) * (0.85 + 0.3 * r()), c0 = dim(c, lit * 0.6), c1 = dim(mix(c, col('#c9b24a'), 0.35), lit);
      blob(g, add(p, d, 0.006), [0.0048, 0.0062, 0.0048], c1, { rows: 5, cols: 7, sway: sway(u) });
      g.grid(8, 3, (v, t) => {
        const s = (t - 0.5) * 2, b = wd * Math.sin(Math.PI * (0.10 + 0.88 * Math.pow(v, 0.8)));
        const ruffle = Math.sin(v * 13 + q + s) * wd * 0.45 * Math.abs(s);
        return [[p[0] + d[0] * len * v - d[2] * s * b * 0.5, p[1] + len * (0.55 * v - 0.38 * v * v) + s * b * 0.8, p[2] + d[2] * len * v + ruffle + Math.abs(s) * b * 0.3],
                null, mix(c0, c1, clamp(v * 1.2, 0, 1)), sway(u) + len * 0.12 * v];
      });
    }
  }
  return g.build();
}

/* Větvený korál: větvičky se dělí a ke špičkám světlají. */
export function branchCoral(r, { h = 0.12, w = 0.14, tone = '#e0607a', levels = 4, n = 6 } = {}) {
  const g = new Geo(), c = col(tone), tip = mix(c, [1, 0.90, 0.72], 0.42);
  const grow = (p, d, len, rad, level) => {
    const bend = [(r() - 0.5) * 0.5, 0.25, (r() - 0.5) * 0.5], m = add(p, d, len * 0.5), e = add(m, unit(add(d, bend, 0.5)), len * 0.5);
    const f = 1 - level / levels, f1 = 1 - (level - 1) / levels;
    tube(g, [p, m, e], (u) => rad * (1 - 0.28 * u), (u) => dim(mix(c, tip, Math.pow(lerp(f, f1, u), 2.4)), 0.55 + 0.5 * lerp(f, f1, u)), { sides: 7, rough: 0.10 });
    if (level <= 1) { blob(g, e, [rad * 0.8, rad * 0.8, rad * 0.8], tip, { rows: 5, cols: 7 }); return; }
    const kids = level > 2 || r() < 0.6 ? 3 : 2, a0 = r() * TAU;
    for (let i = 0; i < kids; i++) {
      const a = a0 + i / kids * TAU, s = 0.62 + 0.25 * r();
      grow(e, unit([d[0] + Math.cos(a) * s, d[1] * 0.75 + 0.35, d[2] + Math.sin(a) * s]), len * (0.72 + 0.2 * r()), rad * 0.72, level - 1);
    }
  };
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + r() * 0.6, q = i ? 0.55 : 0;
    grow([Math.cos(a) * w * 0.06, -h * 0.03, Math.sin(a) * w * 0.05], unit([Math.cos(a) * q * w / h, 1, Math.sin(a) * q * 0.8]), h * 0.34, h * 0.05, levels);
  }
  return g.build();
}

/* Mozkový korál: polokoule s klikatými rýhami. */
export function brainCoral(r, { w = 0.10, h = 0.065, tone = '#d8a13c' } = {}) {
  const g = new Geo(), c = col(tone), seed = r() * 20;
  g.grid(60, 110, (u, a01) => {
    const t = u * Math.PI * 0.56, a = a01 * TAU, d = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
    const maze = Math.sin(20 * d[0] + 2.6 * Math.sin(9 * d[2] + seed) + 2.2 * Math.sin(11 * d[1] + 4 * d[0] + seed));
    const k = 1 + 0.035 * maze + 0.05 * wobble(d[0] * 2 + seed, d[1] * 2, d[2] * 2);
    return [[d[0] * w * 0.5 * k, d[1] * h * k, d[2] * w * 0.42 * k], null, dim(mix(dim(c, 0.42), mix(c, [1, 0.95, 0.7], 0.25), clamp(0.5 + maze * 0.75, 0, 1)), 0.65 + 0.42 * d[1]), 0];
  }, true);
  return g.build();
}

/* Vějíř: ploché síťoví větviček natočené k divákovi. */
export function fanCoral(r, { h = 0.16, w = 0.17, tone = '#9a5fc4' } = {}) {
  const g = new Geo(), c = col(tone), tip = mix(c, [1, 0.8, 0.95], 0.3);
  const grow = (x, y, a, len, rad, level) => {
    const z = (r() - 0.5) * h * 0.05, e = [x + Math.sin(a) * len, y + Math.cos(a) * len, z], u0 = clamp(y / h, 0, 1), u1 = clamp(e[1] / h, 0, 1);
    const s = (u) => h * 0.045 * lerp(u0, u1, u) ** 1.4;
    tube(g, [[x, y, 0], [(x + e[0]) / 2 + (r() - 0.5) * len * 0.15, (y + e[1]) / 2, z * 0.5], e], (u) => rad * (1 - 0.2 * u), (u) => mix(dim(c, 0.65), tip, lerp(u0, u1, u)), { sides: 5, sway: s });
    if (level <= 0) return;
    for (const q of [-1, 1]) {
      const b = clamp(a + q * (0.24 + 0.26 * r()), -1.35, 1.35);
      grow(e[0], e[1], b, len * (0.80 + 0.14 * r()), Math.max(rad * 0.74, h * 0.0052), level - 1);
    }
  };
  for (const a of [-0.55, 0, 0.55]) grow(0, -h * 0.02, a * w / h, h * 0.24, h * 0.024, 5);
  return g.build();
}

/* Stolový korál: patra plochých talířů na noze. */
export function tableCoral(r, { w = 0.2, h = 0.10, tone = '#4fb0a0' } = {}) {
  const g = new Geo(), c = col(tone), edge = mix(c, [0.95, 1, 0.85], 0.6);
  for (const [x, y, k] of [[0, 1, 1], [-0.24, 0.62, 0.62], [0.26, 0.42, 0.56]]) {
    const q = w * 0.5 * k, top = h * y, seed = r() * 9, prof = [[0.02, 0.0], [0.3, 0.02], [0.62, 0.05], [0.9, 0.10], [1, 0.13], [0.96, 0.05], [0.6, -0.05], [0.16, -0.22], [0.12, -1]];
    g.grid(prof.length, 54, (u, a01, i) => {
      const a = a01 * TAU, [pr, py] = prof[i], rim = 1 + (pr > 0.5 ? 0.07 * Math.sin(a * 9 + seed) + 0.05 * wobble(a * 2, seed, 0) : 0);
      const bump = i < 4 ? 0.022 * Math.sin(a * 23 + i * 2.1) : 0;
      return [[x * w + Math.cos(a) * pr * q * rim, py === -1 ? 0 : top + (py + bump) * q * 0.9, Math.sin(a) * pr * q * rim * 0.78], null,
              i > 4 ? dim(c, 0.42) : mix(dim(c, 0.72 + 0.25 * Math.sin(a * 23 + i * 2.1)), edge, Math.pow(pr, 5)), 0];
    }, true);
  }
  return g.build();
}

/* Trubkové houby: duté válce s tmavým ústím. */
export function tubeSponge(r, { h = 0.13, w = 0.11, tone = '#f0a838', n = 7 } = {}) {
  const g = new Geo(), c = col(tone);
  for (let k = 0; k < n; k++) {
    const a = k * 2.4, q = k ? w * 0.36 * Math.sqrt(k / n) : 0, hh = h * (k ? 0.45 + 0.45 * r() : 1), rad = w * 0.105 * (0.85 + 0.4 * r());
    const lx = Math.cos(a) * q * 0.9, x = Math.cos(a) * q, z = Math.sin(a) * q * 0.7, seed = r() * 9;
    const prof = [[0.8, 0], [0.92, 0.3], [1.05, 0.65], [1.12, 0.92], [1.08, 1], [0.84, 1], [0.74, 0.93], [0.66, 0.6]];
    g.grid(prof.length, 18, (u, a01, i) => {
      const b = a01 * TAU, [pr, py] = prof[i], k1 = pr * rad * (1 + 0.06 * wobble(b * 2, py * 6, seed));
      return [[x + lx * py * py * 0.6 + Math.cos(b) * k1, py * hh, z + Math.sin(b) * k1], null,
              i > 5 ? dim(c, i > 6 ? 0.10 : 0.3) : dim(mix(c, [1, 0.95, 0.75], py * 0.35), 0.5 + 0.55 * py + 0.1 * Math.sin(b * 9)), h * 0.006 * py];
    }, true);
  }
  return g.build();
}

/* Sasanka: noha a chapadla, která se vlní. */
export function anemone(r, { w = 0.08, h = 0.06, tone = '#f08ab0', tipTone = '#fff0c8' } = {}) {
  const g = new Geo(), c = col(tone), tip = col(tipTone);
  blob(g, [0, h * 0.22, 0], [w * 0.26, h * 0.32, w * 0.24], (d) => dim(mix(c, col('#7a4a80'), 0.5), 0.6 + 0.3 * d[1]), { rows: 8, cols: 14, rough: 0.05 });
  for (let k = 0; k < 74; k++) {
    const q = Math.sqrt((k + 0.5) / 74), a = k * 2.39996, d = [Math.cos(a) * q, Math.sin(a) * q], len = h * (0.55 + 0.3 * r()), s = h * 0.20;
    const p = [d[0] * w * 0.22, h * (0.5 - 0.14 * q), d[1] * w * 0.2];
    const pts = [0, 0.35, 0.7, 1].map((u) => [p[0] + d[0] * w * 0.38 * Math.pow(u, 1.2), p[1] + len * (u - 0.28 * q * u * u), p[2] + d[1] * w * 0.3 * u]);
    tube(g, pts, (u) => w * 0.021 * (1 - 0.35 * u), (u) => mix(dim(c, 0.62 + 0.4 * u), tip, Math.pow(u, 3)), { sides: 5, sway: (u) => s * u * u });
    blob(g, pts[3], [w * 0.021, w * 0.021, w * 0.021], tip, { rows: 4, cols: 6, sway: s });
  }
  return g.build();
}

export function starfish(r, { w = 0.05, tone = '#ee7a34' } = {}) {
  const g = new Geo(), c = col(tone), turn = r() * TAU;
  g.grid(9, 60, (u, a01) => {
    const a = a01 * TAU, arm = 0.40 + 0.60 * Math.pow(0.5 + 0.5 * Math.cos(a * 5), 1.7), q = u * w * 0.5 * arm;
    const dots = Math.sin(u * 26) * Math.cos(a * 5) > 0.72 ? 0.5 : 0;
    return [[Math.cos(a + turn) * q, w * 0.13 * Math.sqrt(Math.max(0, 1 - u * u)) * (0.6 + 0.4 * arm) + 0.001, Math.sin(a + turn) * q], null, mix(mix(c, dim(c, 0.6), u), [1, 0.9, 0.7], dots), 0];
  }, true);
  return g.build();
}

/* Hřebenatka zapíchnutá v písku. */
export function shell(r, { w = 0.04, tone = '#f3c9b4' } = {}) {
  const g = new Geo(), c = col(tone), lean = (r() - 0.5) * 0.5;
  g.grid(9, 41, (u, t) => {
    const a = (t - 0.5) * 2.5, rib = Math.cos((t - 0.5) * 2.5 * 14), q = w * u * (0.95 + 0.05 * rib);
    const x = Math.sin(a) * q * 0.62, y = Math.cos(a * 0.8) * q;
    return [[x + lean * y, y * 0.92 - w * 0.08, -y * 0.35 + w * 0.22 * Math.sin(Math.PI * u) * Math.cos(a) + rib * w * 0.012 * u], null,
            dim(mix(c, col('#c96f6a'), 0.5 + 0.5 * Math.sin(u * 17)), 0.74 + 0.26 * rib), 0];
  });
  return g.build();
}

const stone = (d, k, r01) => mix(mix(STONE_DARK, STONE, clamp(0.45 + 0.45 * d + (k - 1) * 2.4, 0, 1.15)), CRUST[Math.floor(r01 * 4) % 4], clamp((k - 1.05) * 3.2 + d * 0.25, 0, 0.55));

/* Skalní oblouk: dvě nohy a klenba, ryba je v průhledu vidět. Porostlý korály. */
export function arch(r, { w = 0.44, h = 0.36, thick = 0.052 } = {}) {
  const g = new Geo(), seed = r() * 9, pts = [], n = 34;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), a = Math.PI * (1 - u), sx = Math.cos(a), sy = Math.sin(a);
    pts.push([Math.sign(sx) * Math.pow(Math.abs(sx), 0.72) * w * 0.40, Math.sign(sy) * Math.pow(Math.abs(sy), 0.8) * h * 0.84, 0.012 * wobble(u * 7, seed, 0)]);
  }
  const rad = (u) => thick * (1.0 + 0.75 * Math.pow(Math.abs(u - 0.5) * 2, 3) + 0.30 * wobble(u * 9 + seed, seed, 1.3));
  let up = [0, 0, 1];
  g.grid(n * 2 - 1, 30, (u, a01) => {
    const f = u * (n - 1), i = Math.min(n - 2, Math.floor(f)), p = add(pts[i], add(pts[i + 1], pts[i], -1), f - i);
    const t = unit(add(pts[i + 1], pts[i], -1)), a = a01 * TAU, e = cross(t, up);
    const k = 1 + 0.16 * wobble(Math.cos(a) * 2.4 + p[0] * 30, Math.sin(a) * 2.4 + p[1] * 30, seed) + 0.07 * wobble(Math.cos(a) * 6, u * 60, Math.sin(a) * 6);
    const d = unit(add([e[0] * Math.cos(a), e[1] * Math.cos(a), e[2] * Math.cos(a)], up, Math.sin(a)));
    const q = add(p, d, rad(u) * k);
    return [[q[0], Math.max(-0.002, q[1]), q[2]], null, stone(d[1], k, Math.abs(wobble(u * 5, seed, 2)) * 1.7), 0];
  }, true);
  for (let k = 0; k < 20; k++) {
    const u = 0.14 + 0.72 * r(), p = pts[Math.round(u * (n - 1))], q = 0.010 + 0.012 * r(), c = pick(CRUST, r);
    blob(g, add(p, unit([(r() - 0.5) * 1.2, 0.75, 0.8 * r() + 0.2]), rad(u) * 0.95), [q, q * 0.75, q], (d, m) => dim(mix(c, [1, 0.9, 0.85], 0.25), 0.55 + 0.45 * d[1] + (m - 1)), { rows: 9, cols: 12, rough: 0.2, seed: k });
  }
  return g.build();
}

/* Rozeklaný útes s převisy; `h` určuje, jestli za ním ryba zmizí. */
export function reefRock(r, { w = 0.2, h = 0.14 } = {}) {
  const g = new Geo();
  const parts = [[0, 0.42, 0.50, 0.60], [-0.28, 0.26, 0.34, 0.42], [0.30, 0.22, 0.32, 0.36], [0.10, 0.70, 0.26, 0.32]];
  for (const [x, y, rx, ry] of parts) {
    const seed = r() * 20, hue = r();
    blob(g, [x * w, y * h, (r() - 0.5) * w * 0.1], [rx * w, ry * h, rx * w * 0.72], (d, k) => stone(d[1], k, hue + d[0] * 0.2 + 1), { rows: 20, cols: 28, rough: 0.24, seed });
  }
  for (let k = 0; k < 9; k++) {
    const a = (r() - 0.5) * 2.4, q = w * (0.03 + 0.03 * r()), c = pick(CRUST, r);
    blob(g, [Math.sin(a) * w * 0.42, h * (0.35 + 0.5 * Math.cos(a) * r()), w * 0.30 * Math.cos(a)], [q, q * 0.7, q], (d) => dim(mix(c, [1, 0.9, 0.8], 0.2), 0.6 + 0.4 * d[1]), { rows: 8, cols: 11, rough: 0.18, seed: k });
  }
  return g.build();
}

export function box(g, c, [sx, sy, sz], color, turn = 0) {
  const ca = Math.cos(turn), sa = Math.sin(turn), rot = ([x, y, z]) => [x, y * ca - z * sa, y * sa + z * ca];
  for (const [n, a, b] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
                           [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
    const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => {
      const e = add(add(n, a, p), b, q);
      return g.v(add(c, rot([e[0] * sx / 2, e[1] * sy / 2, e[2] * sz / 2])), rot(n), dim(color, 0.82 + 0.18 * (e[1] + 1) / 2));
    });
    g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]);
  }
}

/* Truhla s pokladem; víko je pootevřené a pouští bubliny (viz aquarium.js). */
export function chest(r, { w = 0.15 } = {}) {
  const g = new Geo(), wood = col('#8a5a30'), iron = col('#c9a040'), gold = col('#ffcf3a');
  const h = w * 0.42, d = w * 0.58;
  for (let i = 0; i < 4; i++) box(g, [0, h * (0.14 + 0.24 * i), 0], [w, h * 0.225, d], dim(wood, 0.85 + 0.12 * (i % 2) + 0.1 * r()));
  for (const x of [-0.44, 0, 0.44]) box(g, [x * w, h * 0.5, 0], [w * 0.07, h * 1.02, d * 1.04], iron);
  box(g, [0, h * 0.80, d * 0.53], [w * 0.13, h * 0.3, w * 0.03], dim(iron, 1.1));
  const hinge = [0, h, -d / 2], open = 0.95;       // víko: půlválec otočený kolem zadní hrany
  const lid = (x, a, q) => {
    const y = Math.sin(a) * q * 0.85, z = d / 2 - Math.cos(a) * q, ca = Math.cos(open), sa = Math.sin(open);
    return [x, hinge[1] + y * ca + z * sa, hinge[2] + z * ca - y * sa];
  };
  for (const [x0, x1, q, c] of [[-0.5, 0.5, 1, wood], [-0.475, -0.405, 1.05, iron], [-0.035, 0.035, 1.05, iron], [0.405, 0.475, 1.05, iron]]) {
    g.grid(14, 9, (u, t) => [lid(lerp(x0, x1, t) * w, u * Math.PI, d / 2 * q), null, dim(c, 0.7 + 0.3 * Math.sin(u * Math.PI) + (c === wood ? 0.09 * Math.sin(u * 30) : 0)), 0]);
  }
  for (let k = 0; k < 70; k++) {
    const x = (r() - 0.5) * 0.82, z = (r() - 0.5) * 0.8, q = w * 0.032;
    blob(g, [x * w, h * (1.0 + 0.22 * (1 - x * x * 3) * (1 - z * z * 3) * r()), z * d], [q, q * 0.4, q], dim(gold, 0.75 + 0.4 * r()), { rows: 5, cols: 9 });
  }
  for (const [x, c] of [[-0.24, '#e23a4a'], [0.2, '#3aa8e8'], [0.02, '#5ad07a']]) blob(g, [x * w, h * 1.24, d * 0.12], [w * 0.035, w * 0.04, w * 0.035], col(c), { rows: 5, cols: 6 });
  for (let k = 0; k < 9; k++) blob(g, [w * (0.2 + 0.6 * r()) * (k % 2 ? 1 : -1), w * 0.012, d * (0.62 + 0.35 * r())], [w * 0.032, w * 0.012, w * 0.032], gold, { rows: 5, cols: 9 });
  return g.build();
}

/* Pohozená amfora. */
export function amphora(r, { h = 0.12 } = {}) {
  const g = new Geo(), clay = col('#c8744a'), prof = [[0.05, 0], [0.16, 0.06], [0.27, 0.30], [0.28, 0.50], [0.18, 0.68], [0.10, 0.76], [0.10, 0.92], [0.15, 0.98], [0.15, 1], [0.08, 1], [0.06, 0.8]];
  const tip = 1.05, ca = Math.cos(tip), sa = Math.sin(tip), at = ([x, y, z]) => [x * ca + y * sa - h * 0.45, y * ca - x * sa + h * 0.22, z];
  g.grid(prof.length, 28, (u, a01, i) => {
    const a = a01 * TAU, [q, y] = prof[i];
    return [at([Math.cos(a) * q * h, y * h, Math.sin(a) * q * h]), null, i > 8 ? dim(clay, 0.2) : dim(i === 3 || i === 5 ? col('#5a3428') : clay, 0.85 + 0.12 * wobble(a, y * 9, 1)), 0];
  }, true);
  for (const s of [-1, 1]) tube(g, [[0.10, 0.88], [0.26, 0.86], [0.27, 0.70], [0.20, 0.62]].map(([x, y]) => at([0, y * h, s * x * h])), h * 0.022, clay, { sides: 7 });
  return g.build();
}

export function seagrass(r, { h = 0.10, w = 0.06, n = 16, cols = PALETTE.GREENS } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * w, z = (r() - 0.5) * w * 0.7, hh = h * (0.5 + 0.55 * r()), lean = (r() - 0.5) * 0.35 + x / w * 0.35, c = pick(cols, r), wd = h * 0.024;
    g.grid(8, 3, (u, t) => {
      const s = (t - 0.5) * 2;
      return [[x + lean * hh * u * u + s * wd * Math.pow(1.02 - u, 0.5), hh * u, z - Math.abs(s) * wd * 0.6], null, mix(dim(c, 0.35), mix(c, [0.7, 0.85, 0.4], 0.3), u), hh * 0.16 * u * u];
    });
  }
  return g.build();
}
