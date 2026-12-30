/* Pravěké věci do stavebnice kit3d.js: cykasy, stromové kapradiny, blahočety, přesličky,
   hnízdo s vejci, kostra, sopka. Jednotka je výška obrazovky, počátek na zemi. */

import { Geo, PALETTE, TAU, add, blob, clamp, col, cross, dim, foliage, leaf, lerp, mix, pick, tube, unit, wobble } from './kit3d.js';

const FROND = ['#3f8a3a', '#57a046', '#6cb04e', '#2f7440'].map(col);
const BARK = col('#8c6b4a'), BARK_DARK = col('#4c3826'), BONE = col('#efe6cf'), BONE_DARK = col('#a8946c');

/* Zpeřený list z bodu `o` směrem `a`: `rise` ho zvedne, `drop` ohne špičku dolů. */
export function frond(g, r, o, { a, len, rise = 0.6, drop = 0.9, n = 20, wide = 0.22, thin = 0.13, c, sway = 0, dead = 0 }) {
  const at = (u) => [o[0] + Math.cos(a) * len * u * (1 - 0.15 * u), o[1] + len * (rise * u - drop * u * u), o[2] + Math.sin(a) * len * u * 0.85 * (1 - 0.15 * u)];
  const pts = [0, 0.2, 0.4, 0.6, 0.8, 1].map(at), base = dead ? mix(c, col('#a8803c'), dead) : c;
  tube(g, pts, (u) => len * 0.013 * (1 - 0.8 * u), dim(base, 0.6), { sides: 5, sway: (u) => sway * u * u });
  for (let i = 1; i < n; i++) {
    const u = 0.06 + 0.94 * i / n, p = at(u), t = unit(add(at(Math.min(1.02, u + 0.04)), at(u - 0.04), -1));
    const side = unit(cross(t, [0, 1, 0])), n0 = unit(cross(side, t)), up = n0[1] < 0 ? [-n0[0], -n0[1], -n0[2]] : n0;
    const l = len * wide * (0.25 + 0.75 * Math.sin(Math.PI * Math.pow(u, 0.7)));
    for (const s of [1, -1]) {
      const d = unit(add([side[0] * s, side[1] * s - 0.18, side[2] * s], t, 0.55));
      leaf(g, p, d, t, up, l, l * thin, dim(base, 0.62 + 0.5 * u), sway * u * u, dim(mix(base, [0.8, 0.88, 0.35], 0.2), 0.75 + 0.45 * u));
    }
  }
}

function crown(g, r, o, { n, len, rise, drop, wide, thin, sway, leaflets = 20 }) {
  for (let k = 0; k < n; k++) {
    const old = k / n;                       // spodní listy jsou starší: víc visí a žloutnou
    frond(g, r, o, { a: k * 2.39996 + r() * 0.3, len: len * (0.8 + 0.3 * r()), rise: lerp(rise * 1.5, rise * 0.55, old), drop: drop * (0.8 + 0.4 * r()),
                     n: leaflets, wide, thin, c: dim(pick(FROND, r), 1.12 - 0.35 * old), sway, dead: old > 0.86 ? 0.55 : 0 });
  }
}

/* Cykas: soudek s jizvami po listech a tuhá koruna. */
export function cycad(r, { h = 0.13, w = 0.16, trunk = 0.3 } = {}) {
  const g = new Geo(), th = h * trunk, q = h * 0.115;
  g.grid(22, 26, (u, a01) => {
    const a = a01 * TAU, scale = Math.sin(a * 6 + u * 22) * Math.sin(a * 6 - u * 22), rad = q * (0.82 + 0.4 * Math.sin(Math.PI * Math.pow(u, 0.8))) * (1 + 0.09 * scale);
    return [[Math.cos(a) * rad, th * u, Math.sin(a) * rad], null, mix(BARK_DARK, BARK, clamp(0.5 + scale * 0.7, 0, 1.1)), 0];
  }, true);
  crown(g, r, [0, th * 0.97, 0], { n: 24, len: w * 0.62, rise: 0.95, drop: 0.85, wide: 0.20, thin: 0.12, sway: h * 0.03, leaflets: 24 });
  blob(g, [0, th * 1.12, 0], [q * 0.55, q * 0.95, q * 0.55], (d) => mix(col('#b9762c'), col('#e8b452'), 0.5 + 0.5 * Math.sin(d[1] * 14 + d[0] * 9)), { rows: 12, cols: 14 });
  return g.build();
}

/* Stromová kapradina nebo palma: tenký prohnutý kmen a deštník listů. */
export function treeFern(r, { h = 0.45, w = 0.3, trunk = 0.013, lean = 0.05, n = 19, palm = false } = {}) {
  const g = new Geo(), pts = [];
  for (let i = 0; i < 16; i++) { const u = i / 15; pts.push([lean * u * u, h * 0.86 * u, 0]); }
  tube(g, pts, (u) => trunk * (1.5 - 0.75 * u) * (1 + 0.10 * Math.sin(u * 150)), (u, w01) => mix(BARK_DARK, BARK, clamp(0.55 + 0.4 * Math.sin(u * 150) + 0.2 * Math.sin(w01 * 40), 0, 1.1)), { sides: 12 });
  crown(g, r, pts[15], { n, len: w * 0.56, rise: palm ? 0.62 : 0.55, drop: palm ? 1.05 : 0.8, wide: palm ? 0.26 : 0.30, thin: palm ? 0.10 : 0.17, sway: h * 0.025, leaflets: 26 });
  if (palm) for (let k = 0; k < 5; k++) blob(g, add(pts[15], [Math.cos(k * 1.3) * trunk * 1.6, -trunk * 1.6, Math.sin(k * 1.3) * trunk * 1.6]), [trunk, trunk * 1.15, trunk], col('#9a6a34'), { rows: 7, cols: 9 });
  else for (let k = 0; k < 4; k++) {         // stočené mladé listy
    const a = k * 1.7, q = trunk * 1.5;
    tube(g, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [pts[15][0] + Math.cos(a) * (q * 0.4 + q * 0.9 * Math.sin(i * 0.8) * (1 - i / 9)), pts[15][1] + q * (i < 4 ? i * 1.1 : 3.6 + Math.cos(i * 0.8) * 0.8), Math.sin(a) * q * 0.6]),
         (u) => trunk * 0.22 * (1 - 0.6 * u), col('#a9c05a'), { sides: 6 });
  }
  return g.build();
}

/* Blahočet: rovný kmen a ploché patrové koruny jako deštníky. */
export function araucaria(r, { h = 0.6, w = 0.26, trunk = 0.018, leaves = 4200, leafLen = 0.016, cols = PALETTE.DEEP } = {}) {
  const g = new Geo(), pts = [0, 0.25, 0.5, 0.75, 1].map((u) => [Math.sin(u * 3) * h * 0.012, h * 0.95 * u, 0]);
  tube(g, pts, (u) => trunk * (1.25 - 0.8 * u), (u, w01) => mix(BARK_DARK, BARK, clamp(0.5 + 0.35 * Math.sin(u * 90) + 0.3 * Math.sin(w01 * 50), 0, 1.1)), { sides: 12, rough: 0.05 });
  const pads = [];
  for (const [y, n, q] of [[0.60, 5, 1], [0.74, 5, 0.85], [0.87, 4, 0.58]]) {
    for (let k = 0; k < n; k++) { const a = k / n * TAU + y * 9 + r() * 0.4; pads.push([Math.cos(a) * w * 0.36 * q, h * (y + 0.03 * r()), Math.sin(a) * w * 0.30 * q, w * 0.21 * (0.85 + 0.3 * r())]); }
  }
  pads.push([0, h * 0.97, 0, w * 0.22]);
  for (const [x, y, z, q] of pads) {
    if (x || z) tube(g, [[0, y - h * 0.10, 0], [x * 0.55, y - h * 0.035, z * 0.55], [x, y, z]], (u) => trunk * 0.38 * (1 - 0.6 * u), BARK, { sides: 6 });
    foliage(g, r, { c: [x, y, z], rad: [q, q * 0.34, q * 0.9], n: leaves / pads.length, leafLen, cols, sway: h * 0.004 });
  }
  return g.build();
}

/* Přeslička: článkované stonky s přesleny. */
export function horsetail(r, { h = 0.2, w = 0.08, n = 6 } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const x = (k / Math.max(1, n - 1) - 0.5) * w, z = (r() - 0.5) * w * 0.6, hh = h * (0.6 + 0.4 * r()), lean = (r() - 0.5) * 0.16 * hh, c = pick(FROND, r), sw = hh * 0.04;
    const at = (u) => [x + lean * u * u, hh * u, z];
    tube(g, Array.from({ length: 12 }, (_, i) => at(i / 11)), (u) => h * 0.016 * (1.05 - 0.75 * u), (u) => dim(c, 0.65 + 0.35 * Math.abs(Math.sin(u * 31))), { sides: 7, sway: (u) => sw * u * u });
    for (let j = 1; j < 10; j++) {
      const u = j / 10.5, p = at(u), len = h * 0.15 * (1.1 - u) + h * 0.015;
      for (let i = 0; i < 13; i++) {
        const a = i / 13 * TAU + j, d = unit([Math.cos(a), 0.62, Math.sin(a)]);
        leaf(g, p, d, [-Math.sin(a), 0, Math.cos(a)], unit([Math.cos(a), 0.7, Math.sin(a)]), len, h * 0.0055, dim(c, 0.72 + 0.4 * u), sw * u * u, dim(mix(c, [0.8, 0.9, 0.4], 0.3), 1));
      }
    }
    blob(g, at(1), [h * 0.014, h * 0.034, h * 0.014], (d) => mix(col('#a8823e'), col('#e0c070'), 0.5 + 0.5 * Math.sin(d[1] * 16)), { rows: 8, cols: 9, sway: sw });
  }
  return g.build();
}

/* Hnízdo: val z větví a trávy, v něm kropenatá vejce, jedno se líhne. */
export function nest(r, { w = 0.17 } = {}) {
  const g = new Geo(), q = w * 0.40;
  g.grid(12, 40, (u, a01) => {
    const a = a01 * TAU, t = u * Math.PI, k = 1 + 0.12 * wobble(a * 3, u * 6, 2);
    return [[Math.cos(a) * (q + Math.cos(t) * w * 0.12 * k), Math.sin(t) * w * 0.115 * k, Math.sin(a) * (q + Math.cos(t) * w * 0.12 * k) * 0.8], null, mix(col('#6a5030'), col('#a58450'), clamp(0.5 + (k - 1) * 4, 0, 1)), 0];
  }, true);
  for (let k = 0; k < 150; k++) {
    const a = r() * TAU, b = a + (r() - 0.5) * 0.9, y = w * (0.02 + 0.10 * r()), q0 = q * (0.82 + 0.45 * r()), q1 = q * (0.82 + 0.45 * r()), c = dim(pick(['#b8935a', '#8a6a3c', '#d2b272', '#7f8a44'].map(col), r), 0.8 + 0.4 * r());
    tube(g, [[Math.cos(a) * q0, y, Math.sin(a) * q0 * 0.8], [Math.cos((a + b) / 2) * (q0 + q1) * 0.53, y + w * 0.022, Math.sin((a + b) / 2) * (q0 + q1) * 0.43], [Math.cos(b) * q1, y + (r() - 0.4) * w * 0.05, Math.sin(b) * q1 * 0.8]], w * 0.009, c, { sides: 4 });
  }
  for (const [x, z, k, tone] of [[-0.17, -0.08, 1, '#f2e6c8'], [0.13, -0.12, 1.05, '#cfe3dc'], [-0.02, 0.10, 1, '#f4d9bd'], [0.22, 0.08, 0.9, '#e6e4b8']]) {
    const e = w * 0.105 * k, c = col(tone), seed = r() * 9;
    blob(g, [x * w, e * 1.15, z * w], [e * 0.82, e * 1.25, e * 0.82], (d) => (wobble(d[0] * 9 + seed, d[1] * 9, d[2] * 9) > 0.42 ? dim(col('#8a6a48'), 0.95) : dim(c, 0.78 + 0.24 * d[1])), { rows: 26, cols: 30 });
  }
  return g.build();
}

/* Napůl zasypaná kostra: páteř, žebra a lebka. `w` je celá délka. */
export function skeleton(r, { w = 0.34 } = {}) {
  const g = new Geo(), shade = (u) => mix(BONE_DARK, BONE, clamp(0.35 + u, 0, 1));
  const spine = (u) => [w * (0.34 - 0.80 * u), w * (0.155 * Math.sin(Math.PI * Math.min(1, 0.22 + u * 0.80)) + 0.004), 0];
  for (let i = 0; i < 24; i++) {
    const u = i / 23, p = spine(u), q = w * 0.017 * (1.1 - 0.75 * Math.abs(u - 0.35) * 1.4);
    blob(g, p, [q * 0.8, q, q], (d) => shade(0.45 + 0.4 * d[1]), { rows: 7, cols: 9, rough: 0.08, seed: i });
    leaf(g, add(p, [0, q * 0.6, 0]), unit([-0.35, 1, 0]), [1, 0, 0], [0.1, 0.4, 0.9], q * 1.9, q * 0.38, shade(0.6), 0, BONE);
  }
  for (let i = 0; i < 9; i++) {
    const u = 0.17 + 0.052 * i, p = spine(u), q = w * 0.12 * Math.sin(Math.PI * (0.22 + 0.07 * i));
    for (const s of [1, -1]) tube(g, [0, 1, 2, 3, 4, 5].map((k) => { const t = k / 5 * 2.3; return [p[0] - q * 0.25 * k / 5, Math.max(-0.004, p[1] - q * 1.15 * (1 - Math.cos(t)) * 0.62), s * q * Math.sin(t) * 0.95]; }),
      (t) => w * 0.0072 * (1.1 - 0.5 * t), (t) => shade(0.75 - 0.4 * t), { sides: 6 });
  }
  const hx = w * 0.42, hy = w * 0.075;
  blob(g, [hx, hy, 0], [w * 0.062, w * 0.050, w * 0.042], (d) => shade(0.5 + 0.35 * d[1]), { rows: 14, cols: 18, rough: 0.07 });
  blob(g, [hx + w * 0.075, hy - w * 0.012, 0], [w * 0.070, w * 0.027, w * 0.030], (d) => shade(0.45 + 0.35 * d[1]), { rows: 12, cols: 16, rough: 0.05 });
  tube(g, [[hx - w * 0.01, hy - w * 0.045, w * 0.022], [hx + w * 0.06, hy - w * 0.056, w * 0.022], [hx + w * 0.13, hy - w * 0.046, w * 0.012]], w * 0.0115, shade(0.4), { sides: 8 });
  for (const z of [1, -1]) {
    blob(g, [hx + w * 0.014, hy + w * 0.014, z * w * 0.034], [w * 0.016, w * 0.016, w * 0.012], col('#2a2018'), { rows: 7, cols: 9 });
    blob(g, [hx + w * 0.118, hy + w * 0.002, z * w * 0.018], [w * 0.007, w * 0.006, w * 0.007], col('#2a2018'), { rows: 5, cols: 7 });
    for (let k = 0; k < 7; k++) leaf(g, [hx + w * (0.05 + 0.013 * k), hy - w * 0.026, z * w * 0.022], [0, -1, 0], [1, 0, 0], [0, 0.1, z], w * 0.017, w * 0.0042, BONE, 0);
  }
  return g.build();
}

/* Svah sopky: `v` od kráteru (0) k patě (1), `a` úhel dokola. */
const LAVA = [[1.25, 0.62], [1.95, 0.40], [0.75, 0.30]];       // prameny: úhel a kam až stečou
const ribs = (a, v, seed) => 1 + (0.10 * Math.sin(a * 9 + seed + 2 * wobble(a, v * 3, seed)) + 0.05 * Math.sin(a * 21 + v * 5)) * clamp(v * 2.4, 0, 1);
const coneRad = (v, w) => w * (0.075 + 0.425 * Math.pow(v, 1.55));
const coneY = (a, v, h, seed) => h * (1 - Math.pow(v, 0.82)) + h * 0.018 * Math.sin(a * 5 + seed) * (1 - v);
const lavaAngle = (a0, v) => a0 + 0.13 * Math.sin(v * 11 + a0 * 4);

/* Body lávových pramenů [x, y, z] ve stejném měřítku jako sopka; `r` musí být ve stejném stavu.
   Při výbuchu tečou dál, než kam jsou namalované (`further`). */
export function lavaPaths(r, { h = 0.6, w = 1.1 } = {}, further = 1.15) {
  const seed = r() * 9;
  return LAVA.map(([a0, reach]) => Array.from({ length: 26 }, (_, i) => {
    const v = i / 25 * reach * further, a = lavaAngle(a0, v), rad = coneRad(v, w) * ribs(a, v, seed);
    return [Math.cos(a) * rad, coneY(a, v, h, seed), Math.sin(a) * rad * 0.7];
  }));
}

/* Sopka s kráterem a lávovými prameny. */
export function volcano(r, { h = 0.6, w = 1.1 } = {}) {
  const g = new Geo(), seed = r() * 9, low = col('#5f6a58'), mid = col('#7a6a62'), high = col('#594c4a'), hot = col('#ff7a1e'), hotter = col('#ffd23c');
  g.grid(44, 96, (u, a01) => {
    const a = a01 * TAU, v = u < 0.10 ? -(0.10 - u) / 0.10 : (u - 0.10) / 0.90;
    const ridgeK = ribs(a, v, seed);
    const rad = v < 0 ? w * 0.075 * (1 + v * 0.75) : coneRad(v, w) * ridgeK;
    const y = v < 0 ? h * (0.985 + v * 0.10) : coneY(a, v, h, seed);
    let c = v < 0 ? mix(hot, hotter, -v) : mix(mix(high, mid, clamp(v * 2.2, 0, 1)), low, clamp(v * 1.7 - 0.7, 0, 1));
    if (v >= 0) {
      c = dim(c, 0.84 + 2.0 * (ridgeK - 1) + 0.12 * wobble(a * 6, v * 20, seed));
      for (const [a0, reach] of LAVA) {
        const off = Math.abs(a - lavaAngle(a0, v)), wide = 0.10 * (1 - v / reach) + 0.02;
        if (v < reach && off < wide) c = mix(hot, hotter, clamp(1 - off / wide - v * 0.6, 0, 1));
      }
    }
    return [[Math.cos(a) * rad, y, Math.sin(a) * rad * 0.7], null, c, 0];
  }, true);
  return g.build();
}
