/* Venkovský dvorek ze stavebnice kit3d.js: chalupa, stodola, plot, studna, kurník a drobnosti.
   Jednotky i osy jsou stejné: výška obrazovky, počátek na zemi, +Y nahoru, +Z k divákovi. */

import { Geo, PALETTE, TAU, add, blob, clamp, col, cross, dim, foliage, leaf, mix, petal, pick, tube, unit, wobble } from './kit3d.js';

const WHITE = col('#f4efe2'), PLINTH = col('#5b8fc4'), TILE = col('#b8492e'), TILE_OLD = col('#8f3a28');
const BARN = col('#9c3f2c'), BARN_ROOF = col('#6d5a4c'), OAK = col('#a87b4c'), OAK_OLD = col('#7d5a38'), PALE = col('#d9b27c');
const STONE = col('#a39c8f'), GLASS = col('#6f97ad'), CREAM = col('#f3e6c8'), DARK = col('#2b211b');
const STRAW = ['#e0bd5c', '#cfa644', '#edd07c', '#b98f38'].map(col), RED = col('#d6332a');

/* Rovná plocha a-b-c-d (proti směru hodin při pohledu zvenku); `c(u, w)` barví podle výšky a šířky. */
function face(g, a, b, c, d, color, rows = 2, cols = 2) {
  const n = unit(cross(add(b, a, -1), add(d, a, -1)));
  g.grid(rows, cols, (u, w) => {
    const low = add(a, add(b, a, -1), w), top = add(d, add(c, d, -1), w);
    return [add(low, add(top, low, -1), u), n, typeof color === 'function' ? color(u, w) : color, 0];
  });
}

/* Hranol se středem dna `o`; `ax` jsou osy šířky, výšky a hloubky, takže jde i naklonit. */
function box(g, o, [w, h, d], color, ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const p = (x, y, z) => add(add(add(o, ax[0], x * w / 2), ax[1], y * h), ax[2], z * d / 2);
  const c = typeof color === 'function' ? color : (u) => dim(color, 0.78 + 0.22 * u);
  face(g, p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), c);
  face(g, p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), c);
  face(g, p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), c);
  face(g, p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), c);
  face(g, p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), (u) => c(1 + u * 0));
}

const beam = (g, a, b, r, color, sides = 6) => tube(g, [a, add(a, add(b, a, -1), 0.5), b], r, color, { sides });

/* Rotační tvar: `prof` = [[poloměr, výška], …]. */
function lathe(g, [x, y, z], prof, color, n = 22, rib = null) {
  g.grid(prof.length, n, (u, w, i) => {
    const a = w * TAU, k = rib ? rib(a, u) : 1;
    return [[x + Math.cos(a) * prof[i][0] * k, y + prof[i][1], z + Math.sin(a) * prof[i][0] * k], null, typeof color === 'function' ? color(u, a, i) : color, 0];
  }, true);
}

/* Tmavá plocha těsně za prkny a taškami, ať spárami neprosvítá obloha. */
function backing(g, a, b, c, d, color) {
  const n = unit(cross(add(b, a, -1), add(d, a, -1)));
  face(g, ...[a, b, c, d].map((p) => add(p, n, -0.003)), color);
}

/* Prkenná stěna: každé prkno má svůj odstín a mezi nimi je tmavá spára. */
function planks(g, r, a, b, c, d, n, color, across = false) {
  backing(g, a, b, c, d, dim(color, 0.32));
  for (let i = 0; i < n; i++) {
    const s = i / n + 0.004, e = (i + 1) / n - 0.004, k = dim(color, 0.8 + 0.34 * r());
    const at = (p, q, t) => add(p, add(q, p, -1), t);
    const v = across ? [at(a, d, s), at(b, c, s), at(b, c, e), at(a, d, e)] : [at(a, b, s), at(a, b, e), at(d, c, e), at(d, c, s)];
    face(g, ...v, (u) => dim(k, across ? 0.9 + 0.1 * u : 0.72 + 0.28 * Math.min(1, u * 3)));
  }
}

/* Taška po tašce: `a`-`b` je okap, `d`-`c` hřeben. */
function tiles(g, r, a, b, c, d, rows, cols, tone, old) {
  const n = unit(cross(add(b, a, -1), add(d, a, -1)));
  const at = (u, w) => { const low = add(a, add(b, a, -1), w), top = add(d, add(c, d, -1), w); return add(low, add(top, low, -1), u); };
  backing(g, a, b, c, d, dim(old, 0.55));
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < cols; k++) {
      const shift = i % 2 ? 0.5 : 0, w0 = clamp((k + shift) / cols, 0, 1), w1 = clamp((k + 1 + shift) / cols, 0, 1);
      if (w1 - w0 < 1e-6) continue;
      const c0 = dim(mix(tone, old, r() * 0.7), 0.86 + 0.3 * r()), lift = 0.012;
      face(g, add(at(i / rows, w0), n, lift), add(at(i / rows, w1 - 0.06 / cols), n, lift), at((i + 1.05) / rows, w1 - 0.06 / cols), at((i + 1.05) / rows, w0),
           (u) => dim(c0, 1.08 - 0.5 * u * u));
    }
    if (i % 2) face(g, add(at(i / rows, 0), n, lift0), add(at(i / rows, 0.5 / cols), n, lift0), at((i + 1.05) / rows, 0.5 / cols), at((i + 1.05) / rows, 0), dim(tone, 0.9));
  }
}
const lift0 = 0.012;

function windowPane(g, r, x, y, z, w, h, shutters, box0 = true) {
  const f = 0.014;
  box(g, [x, y - f, z], [w + 2 * f, h + 2 * f, 0.02], CREAM);
  for (const sx of [-1, 1]) {
    for (const sy of [0, 1]) {
      face(g, [x + (sx - 1) * w / 4 + (sx > 0 ? 0.004 : 0), y + sy * h / 2 + 0.004, z + 0.012], [x + (sx + 1) * w / 4 - (sx < 0 ? 0.004 : 0), y + sy * h / 2 + 0.004, z + 0.012],
           [x + (sx + 1) * w / 4 - (sx < 0 ? 0.004 : 0), y + (sy + 1) * h / 2 - 0.004, z + 0.012], [x + (sx - 1) * w / 4 + (sx > 0 ? 0.004 : 0), y + (sy + 1) * h / 2 - 0.004, z + 0.012],
           (u, q) => mix(dim(GLASS, 0.55), mix(GLASS, WHITE, 0.4), clamp(u * 0.7 + q * 0.4, 0, 1)));
    }
  }
  if (shutters) {
    for (const s of [-1, 1]) {
      const sx = x + s * (w / 2 + f + w * 0.24);
      box(g, [sx, y - f, z], [w * 0.44, h + 2 * f, 0.016], shutters);
      for (let i = 1; i < 6; i++) box(g, [sx, y + h * (i / 6) - 0.004, z + 0.01], [w * 0.34, 0.007, 0.012], dim(shutters, 0.62));
    }
  }
  if (box0) {
    box(g, [x, y - f - 0.045, z + 0.03], [w * 1.15, 0.036, 0.05], OAK);
    foliage(g, r, { c: [x, y - 0.012, z + 0.035], rad: [w * 0.58, 0.028, 0.034], n: 130, leafLen: 0.022, cols: PALETTE.GREENS, core: false });
    for (let i = 0; i < 16; i++) blob(g, [x + (r() - 0.5) * w * 1.12, y + r() * 0.026, z + 0.045 + r() * 0.022], [0.011, 0.010, 0.009], dim(i % 4 ? RED : col('#f08bb0'), 0.85 + 0.3 * r()), { rows: 5, cols: 7 });
  }
}

/* Moravská chalupa: bílé zdi, modrá obrovnávka, taškový krov. Štít kouká na stranu +X. */
export function cottage(r, { w = 1.5, d = 0.85, wall = 0.46, roof = 0.44 } = {}) {
  const g = new Geo(), X = w / 2, Z = d / 2, B = 0.085;
  const plaster = (u, q) => dim(WHITE, 0.86 + 0.12 * u + 0.05 * wobble(q * 9, u * 7, 0));
  face(g, [-X, B, Z], [X, B, Z], [X, wall, Z], [-X, wall, Z], plaster, 8, 24);
  face(g, [X, B, Z], [X, B, -Z], [X, wall, -Z], [X, wall, Z], plaster, 8, 14);
  face(g, [-X, B, -Z], [-X, B, Z], [-X, wall, Z], [-X, wall, -Z], plaster, 8, 14);
  for (const s of [1, -1]) {
    const q = [[s * X, wall, s * Z], [s * X, wall, -s * Z], [s * X, wall + roof, 0]], n = [s, 0, 0];
    const v = q.map((p, i) => g.v(p, n, dim(WHITE, i < 2 ? 0.95 : 0.8)));
    g.tri(...v);
  }
  box(g, [0, 0, 0], [w + 0.03, B, d + 0.03], (u) => dim(PLINTH, 0.7 + 0.35 * u));
  const over = 0.075, side = 0.07, drop = over * roof / Z;
  const eave = wall - drop;
  tiles(g, r, [-X - side, eave, Z + over], [X + side, eave, Z + over], [X + side, wall + roof, 0], [-X - side, wall + roof, 0], 15, 40, TILE, TILE_OLD);
  tiles(g, r, [X + side, eave, -Z - over], [-X - side, eave, -Z - over], [-X - side, wall + roof, 0], [X + side, wall + roof, 0], 6, 12, TILE, TILE_OLD);
  for (const s of [1, -1]) {
    beam(g, [s * (X + side), eave, Z + over], [s * (X + side), wall + roof + 0.01, 0], 0.012, OAK_OLD);
    beam(g, [s * (X + side), eave, -Z - over], [s * (X + side), wall + roof + 0.01, 0], 0.012, OAK_OLD);
  }
  tube(g, [[-X - side, wall + roof + 0.008, 0], [0, wall + roof + 0.008, 0], [X + side, wall + roof + 0.008, 0]], 0.020, dim(TILE, 1.05), { sides: 8 });
  // komín
  const cx = -w * 0.20;
  box(g, [cx, wall + roof * 0.55, 0.10], [0.10, roof * 0.62, 0.10], (u) => dim(mix(TILE, WHITE, 0.25), 0.75 + 0.3 * u));
  box(g, [cx, wall + roof * 1.17, 0.10], [0.13, 0.022, 0.13], dim(WHITE, 0.9));
  // dveře se žudrem
  const dx = w * 0.06, dw = 0.17, dh = 0.31;
  box(g, [dx, 0, Z], [dw + 0.07, dh + 0.04, 0.06], (u) => dim(WHITE, 0.9 + 0.08 * u));
  box(g, [dx, 0, Z + 0.006], [dw + 0.025, dh + 0.012, 0.062], PLINTH);
  const zd = Z + 0.039;
  planks(g, r, [dx - dw / 2, 0.02, zd], [dx + dw / 2, 0.02, zd], [dx + dw / 2, dh, zd], [dx - dw / 2, dh, zd], 6, OAK);
  blob(g, [dx + dw * 0.36, dh * 0.5, zd + 0.008], [0.009, 0.009, 0.009], col('#e8c14a'));
  box(g, [dx, 0, Z + 0.10], [dw * 1.5, 0.025, 0.12], STONE);
  const green = col('#3f7f5a');
  for (const x of [-0.375, -0.16, 0.29]) windowPane(g, r, w * x, 0.19, Z + 0.006, 0.135, 0.155, green);
  // okýnko ve štítu
  const zg = 0.05;
  face(g, [X + 0.004, wall + 0.05, zg + 0.05], [X + 0.004, wall + 0.05, -zg], [X + 0.004, wall + 0.16, -zg], [X + 0.004, wall + 0.16, zg + 0.05], dim(GLASS, 0.6));
  // růže u zdi
  tube(g, [[X * 0.93, 0, Z + 0.02], [X * 0.90, 0.2, Z + 0.015], [X * 0.84, 0.38, Z + 0.02]], 0.007, OAK_OLD);
  foliage(g, r, { c: [X * 0.89, 0.24, Z + 0.03], rad: [0.075, 0.20, 0.03], n: 420, leafLen: 0.03, cols: PALETTE.DEEP, core: false });
  for (let i = 0; i < 22; i++) blob(g, [X * 0.89 + (r() - 0.5) * 0.14, 0.07 + r() * 0.35, Z + 0.055 + r() * 0.012], [0.013, 0.012, 0.010], dim(col('#e8577e'), 0.85 + 0.35 * r()), { rows: 5, cols: 8 });
  return g.build();
}
export const CHIMNEY = [-0.30, 1.0];        // vršek komína chalupy v jednotkách modelu

export function barn(r, { w = 1.25, d = 0.95, wall = 0.50, roof = 0.50 } = {}) {
  const g = new Geo(), X = w / 2, Z = d / 2;
  // štít s vraty je čelem k divákovi, hřeben jde dozadu
  planks(g, r, [-X, 0, Z], [X, 0, Z], [X, wall, Z], [-X, wall, Z], 26, BARN);
  const n = 26, back = [[-X, wall], [X, wall], [0, wall + roof]].map(([x, y]) => g.v([x, y, Z - 0.003], [0, 0, 1], dim(BARN, 0.32)));
  g.tri(...back);
  for (let i = 0; i < n; i++) {
    const a = -X + w * i / n + 0.003, b = -X + w * (i + 1) / n - 0.003, up = (x) => wall + roof * (1 - Math.abs(x) / X);
    const c = dim(BARN, 0.8 + 0.34 * r()), v = [[a, wall, Z], [b, wall, Z], [b, up(b), Z], [a, up(a), Z]].map((p) => g.v(p, [0, 0, 1], c));
    g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]);
  }
  planks(g, r, [X, 0, Z], [X, 0, -Z], [X, wall, -Z], [X, wall, Z], 18, BARN);
  planks(g, r, [-X, 0, -Z], [-X, 0, Z], [-X, wall, Z], [-X, wall, -Z], 18, BARN);
  const o = 0.07, dy = o * roof / X;
  tiles(g, r, [X + o, wall - dy, Z + o], [X + o, wall - dy, -Z - o], [0, wall + roof, -Z - o], [0, wall + roof, Z + o], 13, 24, BARN_ROOF, dim(BARN_ROOF, 0.7));
  tiles(g, r, [-X - o, wall - dy, -Z - o], [-X - o, wall - dy, Z + o], [0, wall + roof, Z + o], [0, wall + roof, -Z - o], 13, 24, BARN_ROOF, dim(BARN_ROOF, 0.7));
  for (const s of [1, -1]) {
    const a = [s * (X + o), wall - dy, Z + o], b = [0, wall + roof + 0.012, Z + o];
    tube(g, [a, add(a, add(b, a, -1), 0.5), b], 0.020, CREAM, { sides: 6 });
  }
  const z = Z + 0.012, gw = 0.52, gh = 0.42;
  box(g, [0, 0, Z], [gw + 0.05, gh + 0.03, 0.02], CREAM);
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -gw / 2 : 0.004, x1 = s < 0 ? -0.004 : gw / 2;
    planks(g, r, [x0, 0.01, z], [x1, 0.01, z], [x1, gh, z], [x0, gh, z], 7, dim(BARN, 0.86));
    for (const [p, q] of [[[x0, 0.03], [x1, gh - 0.02]], [[x1, 0.03], [x0, gh - 0.02]], [[x0, 0.03], [x1, 0.03]], [[x0, gh - 0.02], [x1, gh - 0.02]]]) {
      beam(g, [p[0], p[1], z + 0.006], [q[0], q[1], z + 0.006], 0.010, CREAM, 4);
    }
  }
  // vikýř se senem
  box(g, [0, wall + 0.05, Z], [0.24, 0.20, 0.022], CREAM);
  face(g, [-0.1, wall + 0.07, z + 0.002], [0.1, wall + 0.07, z + 0.002], [0.1, wall + 0.23, z + 0.002], [-0.1, wall + 0.23, z + 0.002], DARK);
  for (let i = 0; i < 260; i++) {
    const x = (r() - 0.5) * 0.19, y = wall + 0.07 + r() * 0.075 * (1 - Math.abs(x) * 5), a = r() * TAU;
    leaf(g, [x, y, z + 0.006 + r() * 0.02], unit([Math.cos(a), Math.sin(a) * 0.6 - 0.3, 0.5]), [0.4, 0.8, 0], [0, 0.4, 1], 0.05, 0.003, dim(pick(STRAW, r), 0.7 + 0.5 * r()), 0);
  }
  return g.build();
}

/* Plaňkový plot délky `len`, uprostřed země. */
export function fence(r, { len = 1, h = 0.17 } = {}) {
  const g = new Geo(), step = 0.052, n = Math.round(len / step);
  for (const y of [0.32, 0.74]) box(g, [0, h * y, -0.012], [len, 0.018, 0.012], OAK_OLD);
  for (let i = 0; i <= n; i++) {
    const x = (i / n - 0.5) * len, hh = h * (0.95 + 0.09 * r()), c = dim(PALE, 0.78 + 0.34 * r()), t = (r() - 0.5) * 0.05, w = 0.017;
    const p = (dx, y) => [x + dx + t * y, y, 0.004], q = (y) => dim(c, 0.6 + 0.45 * Math.min(1, y / h * 1.6));
    const pts = [p(-w, 0), p(w, 0), p(w, hh * 0.88), p(0, hh), p(-w, hh * 0.88)];
    for (const dz of [0, -0.008]) {
      const v = pts.map((a) => g.v([a[0], a[1], a[2] + dz], [0, 0.15, 0.99], q(a[1])));
      g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[4]); g.tri(v[4], v[2], v[3]);
    }
    if (i % 7 === 0) box(g, [x, 0, -0.026], [0.028, h * 0.95, 0.024], OAK_OLD);
  }
  return g.build();
}

export function well(r, { w = 0.10, h = 0.34 } = {}) {
  const g = new Geo(), wall = h * 0.36;
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 11; k++) {
      const a = (k + (i % 2) * 0.5) / 11 * TAU, c = dim(mix(STONE, col('#8a7a66'), r() * 0.6), 0.75 + 0.4 * r());
      blob(g, [Math.cos(a) * w, wall * (i + 0.5) / 4, Math.sin(a) * w], [w * 0.29, wall * 0.145, w * 0.29], (d) => dim(c, 0.72 + 0.35 * d[1]), { rows: 7, cols: 10, rough: 0.10, seed: i * 7 + k });
    }
  }
  lathe(g, [0, 0, 0], [[w * 1.22, wall], [w * 1.24, wall * 1.10], [w * 0.80, wall * 1.10], [w * 0.80, wall * 0.5], [0, wall * 0.5]], (u, a, i) => (i > 2 ? DARK : dim(OAK, 0.85 + 0.2 * Math.sin(a * 6))), 26);
  for (const s of [-1, 1]) box(g, [s * w * 1.02, 0, 0], [0.02, h * 0.80, 0.022], OAK_OLD);
  tube(g, [[-w * 1.3, h * 0.60, 0], [0, h * 0.60, 0], [w * 1.42, h * 0.60, 0]], (u) => (u > 0.2 && u < 0.8 ? 0.016 : 0.010), OAK, { sides: 9 });
  tube(g, [[w * 1.42, h * 0.60, 0], [w * 1.44, h * 0.52, 0.01], [w * 1.66, h * 0.52, 0.01]], 0.006, col('#55504c'));
  tube(g, [[0.01, h * 0.60, 0.014], [0.01, h * 0.50, 0.016], [0.01, h * 0.455, 0.016]], 0.004, PALE);
  lathe(g, [0.01, h * 0.355, 0.016], [[0.018, 0], [0.026, h * 0.09], [0.020, h * 0.09], [0.015, h * 0.02], [0, h * 0.02]], (u, a, i) => (i > 1 ? DARK : dim(OAK, 0.8 + 0.25 * Math.sin(a * 5))), 14);
  const X = w * 1.55, Z = w * 1.0, y0 = h * 0.76;
  tiles(g, r, [-X, y0, Z], [X, y0, Z], [X, h, 0], [-X, h, 0], 5, 12, TILE, TILE_OLD);
  tiles(g, r, [X, y0, -Z], [-X, y0, -Z], [-X, h, 0], [X, h, 0], 5, 12, TILE, TILE_OLD);
  for (const s of [-1, 1]) { const v = [[s * X * 0.96, y0, Z], [s * X * 0.96, y0, -Z], [s * X * 0.96, h, 0]].map((p) => g.v(p, [s, 0, 0], OAK)); g.tri(...v); }
  return g.build();
}

/* Kurník na nožičkách se šikmým můstkem. */
export function coop(r, { w = 0.30, h = 0.34 } = {}) {
  const g = new Geo(), X = w / 2, Z = w * 0.36, y0 = h * 0.24, y1 = h * 0.66, yellow = col('#e6b450');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, [sx * X * 0.86, 0, sz * Z * 0.8], [0.018, y0, 0.018], OAK_OLD);
  planks(g, r, [-X, y0, Z], [X, y0, Z], [X, y1, Z], [-X, y1, Z], 6, yellow, true);
  planks(g, r, [X, y0, Z], [X, y0, -Z], [X, y1, -Z], [X, y1, Z], 6, yellow, true);
  planks(g, r, [-X, y0, -Z], [-X, y0, Z], [-X, y1, Z], [-X, y1, -Z], 6, yellow, true);
  for (const s of [1, -1]) { const v = [[s * X, y1, Z], [s * X, y1, -Z], [s * X, h, 0]].map((p) => g.v(p, [s, 0, 0], dim(yellow, 0.95))); g.tri(...v); }
  const o = 0.03, dy = o * (h - y1) / Z;
  tiles(g, r, [-X - o, y1 - dy, Z + o], [X + o, y1 - dy, Z + o], [X + o, h, 0], [-X - o, h, 0], 6, 14, TILE, TILE_OLD);
  tiles(g, r, [X + o, y1 - dy, -Z - o], [-X - o, y1 - dy, -Z - o], [-X - o, h, 0], [X + o, h, 0], 5, 8, TILE, TILE_OLD);
  // dvířka s obloučkem
  const dx = -X * 0.42, dw = w * 0.13, dh = (y1 - y0) * 0.62, z = Z + 0.004;
  for (const [k, c, dz] of [[1.25, CREAM, 0], [1, DARK, 0.002]]) {
    const at = g.v([dx, y0 + dh * 0.6, z + dz], [0, 0, 1], c), rim = [];
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * i / 16;
      rim.push(g.v([dx + Math.cos(a) * dw * k, y0 + dh * 0.62 + Math.sin(a) * dw * k, z + dz], [0, 0, 1], c));
    }
    rim.push(g.v([dx - dw * k, y0 + 0.004, z + dz], [0, 0, 1], c), g.v([dx + dw * k, y0 + 0.004, z + dz], [0, 0, 1], c));
    for (let i = 0; i < rim.length; i++) g.tri(at, rim[i], rim[(i + 1) % rim.length]);
  }
  windowPane(g, r, X * 0.42, y0 + (y1 - y0) * 0.34, Z + 0.004, w * 0.20, (y1 - y0) * 0.38, null, false);
  // můstek
  const a = [dx, y0, Z + 0.005], b = [dx - 0.01, 0.004, Z + h * 0.62], dir = unit(add(b, a, -1)), n = unit(cross(dir, [1, 0, 0]));
  const L = Math.hypot(...add(b, a, -1));
  box(g, a, [dw * 1.7, L, 0.010], OAK, [[1, 0, 0], dir, n]);
  for (let i = 1; i < 7; i++) box(g, add(add(a, dir, L * i / 7), n, -0.008), [dw * 1.7, 0.008, 0.010], PALE, [[1, 0, 0], dir, n]);
  return g.build();
}

/* Dřevěné koryto s vodou. */
export function trough(r, { len = 0.26, h = 0.075 } = {}) {
  const g = new Geo(), d = h * 1.15, X = len / 2;
  for (const s of [-1, 1]) for (const z of [-1, 1]) box(g, [s * X * 0.72, 0, z * d * 0.32], [0.022, h * 0.45, 0.020], OAK_OLD);
  const y0 = h * 0.30;
  for (const z of [1, -1]) {
    const lean = unit([0, 1, z * 0.35]);
    for (let i = 0; i < 3; i++) box(g, [0, y0 + (h - y0) * i / 3 * lean[1], z * (d * 0.36 + (h - y0) * i / 3 * lean[2] * z * z)], [len, (h - y0) / 3 - 0.002, 0.012], dim(OAK, 0.85 + 0.3 * r()), [[1, 0, 0], lean, [0, 0, 1]]);
  }
  for (const s of [-1, 1]) box(g, [s * X, y0 * 0.9, 0], [0.014, h * 0.80, d * 1.12], dim(OAK_OLD, 1.1));
  const yw = h * 0.88;
  face(g, [-X, yw, d * 0.5], [X, yw, d * 0.5], [X, yw, -d * 0.5], [-X, yw, -d * 0.5], (u, w) => mix(col('#4f93b8'), col('#cfe8f2'), clamp(0.5 + 0.5 * Math.sin(w * 16 + u * 5), 0, 1) * 0.5), 4, 24);
  return g.build();
}

/* Kulatý balík slámy čelem k divákovi, `square` je hranatý převázaný provázkem. */
export function bale(r, { w = 0.17, square = false } = {}) {
  const g = new Geo(), tone = (k) => dim(pick(STRAW, r), k);
  const bristle = (p, n, len) => {
    const a = r() * TAU, t = unit(cross(n, [0.3, 1, 0.2])), b = cross(n, t);
    leaf(g, p, unit(add(add(n, t, Math.cos(a) * 2.2), b, Math.sin(a) * 2.2)), t, n, len, len * 0.05, tone(0.75 + 0.5 * r()), 0);
  };
  if (square) {
    const h = w * 0.52, d = w * 0.55;
    box(g, [0, 0, 0], [w, h, d], (u, q = 0.5) => dim(mix(STRAW[1], STRAW[0], 0.5 + 0.5 * Math.sin(q * 60 + u * 21)), 0.65 + 0.3 * u));
    for (let i = 0; i < 520; i++) {
      const top = r() < 0.35;
      bristle([(r() - 0.5) * w, top ? h : r() * h, top ? (r() - 0.5) * d : d / 2], top ? [0, 1, 0] : [0, 0, 1], w * 0.16);
    }
    for (const x of [-0.24, 0.24]) {
      box(g, [w * x, 0, 0], [0.005, h + 0.004, d + 0.008], col('#a8452f'));
    }
    return g.build();
  }
  const R = w / 2, D = w * 0.40, y = R * 0.97;
  g.grid(8, 36, (u, q) => {
    const a = q * TAU, k = R * (1 + 0.02 * wobble(a * 5, u * 6, 1));
    return [[Math.cos(a) * k, y + Math.sin(a) * k, D * (1 - 2 * u)], null, dim(mix(STRAW[1], STRAW[0], 0.5 + 0.5 * Math.sin(u * 42)), 0.62 + 0.36 * (Math.sin(a) * 0.5 + 0.5)), 0];
  }, true);
  g.grid(26, 48, (u, q) => {
    const a = q * TAU, s = u * 7 + q;
    return [[Math.cos(a) * R * u, y + Math.sin(a) * R * u, D + 0.004 + 0.004 * Math.sin(s * TAU)], [0, 0, 1], dim(mix(STRAW[3], STRAW[2], 0.5 + 0.5 * Math.sin(s * TAU)), 0.9 + 0.1 * Math.sin(a * 23)), 0];
  }, true);
  for (let i = 0; i < 420; i++) {
    const a = r() * TAU, q = Math.sqrt(r());
    if (i % 2) bristle([Math.cos(a) * R * q, y + Math.sin(a) * R * q, D + 0.006], [0, 0, 1], w * 0.12);
    else bristle([Math.cos(a) * R, y + Math.sin(a) * R, (r() - 0.5) * 2 * D], [Math.cos(a), Math.sin(a), 0], w * 0.10);
  }
  return g.build();
}

export function churns(r, { h = 0.13 } = {}) {          // konve na mléko
  const g = new Geo(), tin = col('#b9c2c8');
  for (const [x, z, k] of [[-h * 0.32, 0, 1], [h * 0.36, h * 0.16, 0.82]]) {
    const H = h * k, R = H * 0.27;
    lathe(g, [x, 0, z], [[R * 0.94, 0], [R, H * 0.05], [R, H * 0.56], [R * 0.62, H * 0.74], [R * 0.58, H * 0.84], [R * 0.80, H * 0.87], [R * 0.78, H * 0.95], [R * 0.2, H], [0, H]],
          (u, a) => dim(tin, 0.72 + 0.30 * Math.pow(0.5 + 0.5 * Math.cos(a - 1.1), 3) + 0.18 * Math.pow(0.5 + 0.5 * Math.cos(a - 2.6), 8)), 26);
    for (const y of [0.16, 0.52]) lathe(g, [x, H * y, z], [[R * 1.0, 0], [R * 1.05, H * 0.012], [R * 1.0, H * 0.024]], dim(tin, 0.72), 26);
    for (const s of [-1, 1]) tube(g, [[x + s * R * 0.62, H * 0.82, z], [x + s * R * 1.15, H * 0.76, z], [x + s * R * 0.98, H * 0.60, z]], H * 0.022, dim(tin, 0.7));
  }
  return g.build();
}

export function tub(r, { w = 0.13, h = 0.075 } = {}) {   // sud s muškáty
  const g = new Geo(), R = w / 2;
  lathe(g, [0, 0, 0], [[R * 0.86, 0], [R * 0.95, h * 0.4], [R, h], [R * 0.90, h], [R * 0.88, h * 0.86], [0, h * 0.86]],
        (u, a, i) => (i > 3 ? DARK : dim(OAK, 0.72 + 0.22 * Math.abs(Math.sin(a * 7)))), 42);
  for (const y of [0.18, 0.72]) lathe(g, [0, h * y, 0], [[R * (0.89 + 0.10 * y), 0], [R * (0.93 + 0.10 * y), h * 0.03], [R * (0.92 + 0.10 * y), h * 0.10], [R * (0.88 + 0.10 * y), h * 0.12]], col('#5d5650'), 32);
  foliage(g, r, { c: [0, h * 1.25, 0], rad: [R * 1.15, h * 0.62, R * 0.95], n: 620, leafLen: w * 0.17, cols: PALETTE.GREENS, sway: 0.002 });
  for (let i = 0; i < 46; i++) {
    const a = r() * TAU, y = r() * 0.95, q = Math.sqrt(1 - y * y), c = pick([RED, RED, col('#f28bb1'), col('#fff3f0')], r);
    blob(g, [Math.cos(a) * q * R * 1.16, h * 1.25 + y * h * 0.66, Math.sin(a) * q * R * 0.98], [w * 0.062, w * 0.055, w * 0.055], (d) => dim(c, 0.82 + 0.22 * d[1]), { rows: 6, cols: 9, rough: 0.12, seed: i, sway: 0.002 });
  }
  return g.build();
}

export function pumpkins(r, { w = 0.15 } = {}) {
  const g = new Geo();
  for (const [x, z, k, hue] of [[-w * 0.24, 0, 1, '#e07a1f'], [w * 0.25, w * 0.10, 0.72, '#e9952f'], [w * 0.02, w * 0.28, 0.46, '#d9661a']]) {
    const R = w * 0.27 * k, c = col(hue), prof = [];
    for (let i = 0; i <= 12; i++) { const t = Math.PI * i / 12; prof.push([Math.sin(t) * R * (1 - 0.18 * Math.max(0, -Math.cos(t))), R * 0.76 * (1 - Math.cos(t)) - (i === 12 ? R * 0.16 : 0)]); }
    lathe(g, [x, 0, z], prof, (u, a) => dim(c, 0.55 + 0.45 * u + 0.16 * Math.abs(Math.sin(a * 5))), 50, (a) => 0.88 + 0.12 * Math.abs(Math.sin(a * 5)));
    tube(g, [[x, R * 1.34, z], [x + R * 0.06, R * 1.58, z], [x + R * 0.24, R * 1.72, z]], (u) => R * (0.13 - 0.05 * u), col('#6f8a3a'));
  }
  return g.build();
}

export function sunflowers(r, { h = 0.34, n = 3, spread = 0.12 } = {}) {
  const g = new Geo(), stem = col('#5f8f36'), p0 = col('#f0a81c'), p1 = col('#ffd23c'), seed0 = col('#3a2415'), seed1 = col('#7a4d22');
  for (let k = 0; k < n; k++) {
    const x = n > 1 ? (k / (n - 1) - 0.5) * spread : 0, z = (r() - 0.5) * 0.03, H = h * (0.74 + 0.28 * r()), lean = (r() - 0.5) * 0.05, sway = H * 0.02, size = h * 0.135 * (0.9 + 0.25 * r());
    tube(g, [[x, 0, z], [x + lean * 0.3, H * 0.5, z], [x + lean, H, z]], (u) => h * 0.016 * (1.2 - 0.5 * u), (u) => dim(stem, 0.6 + 0.45 * u), { sway: (u) => sway * u * u });
    for (let i = 0; i < 6; i++) {
      const u = 0.18 + 0.115 * i, s = i % 2 ? 1 : -1, dir = unit([s, 0.28, 0.35 * (r() - 0.3)]);
      petal(g, [x + lean * u * u, H * u, z], dir, [0, 1, 0], h * (0.19 - 0.012 * i), h * 0.075, -0.35, dim(stem, 0.6), dim(pick(PALETTE.GREENS, r), 0.95), sway * u, 6);
    }
    const f = unit([lean * 2 + (r() - 0.5) * 0.4, 0.22, 1]), ex = unit(cross([0, 1, 0], f)), ey = cross(f, ex), top = [x + lean, H, z + 0.01];
    for (const [m, q, dz] of [[19, 1, 0], [17, 0.86, 0.006]]) {
      for (let i = 0; i < m; i++) {
        const a = (i + dz * 80) / m * TAU, d = add([ex[0] * Math.cos(a), ex[1] * Math.cos(a), ex[2] * Math.cos(a)], ey, Math.sin(a));
        petal(g, add(add(top, d, size * 0.38), f, dz), d, f, size * 0.68 * q, size * 0.13, 0.10, p0, p1, sway);
      }
    }
    blob(g, add(top, f, size * 0.02), [size * 0.48, size * 0.48, size * 0.16], (d) => mix(seed0, seed1, clamp(Math.hypot(d[0], d[1]) * 1.1 - 0.2 + 0.3 * Math.sin(d[0] * 40) * Math.sin(d[1] * 40), 0, 1)), { rows: 14, cols: 24, sway });
  }
  return g.build();
}

export function woodpile(r, { w = 0.26, h = 0.12 } = {}) {   // narovnané dříví, čela k divákovi
  const g = new Geo(), R = h / 7.4, d = 0.07;
  for (let i = 0; i < 4; i++) {
    const m = Math.floor(w / (R * 2)) - i;
    for (let k = 0; k < m; k++) {
      const x = (k - (m - 1) / 2) * R * 2.02, y = R + i * R * 1.76, q = R * (0.86 + 0.16 * r()), t = dim(mix(PALE, OAK, r() * 0.5), 0.85 + 0.25 * r());
      tube(g, [[x, y, -d], [x, y, 0], [x, y, d]], q, dim(col('#6b4c34'), 0.8 + 0.4 * r()), { sides: 9 });
      g.grid(5, 12, (u, a01) => [[x + Math.cos(a01 * TAU) * q * u, y + Math.sin(a01 * TAU) * q * u, d + 0.001], [0, 0.1, 1], u > 0.95 ? dim(OAK_OLD, 0.7) : dim(t, 0.86 + 0.14 * Math.sin(u * 22)), 0], true);
    }
  }
  return g.build();
}

export function bucket(r, { h = 0.06 } = {}) {
  const g = new Geo(), tin = col('#5f93b8');
  lathe(g, [0, 0, 0], [[h * 0.34, 0], [h * 0.47, h * 0.92], [h * 0.50, h * 0.96], [h * 0.44, h * 0.96], [h * 0.40, h * 0.74], [0, h * 0.74]], (u, a, i) => (i > 3 ? col('#a8d4e6') : dim(tin, 0.72 + 0.4 * Math.pow(0.5 + 0.5 * Math.cos(a - 1.2), 3))), 24);
  tube(g, Array.from({ length: 9 }, (_, i) => { const a = Math.PI * i / 8; return [Math.cos(a) * h * 0.49, h * 0.93 + Math.sin(a) * h * 0.30, h * 0.10 * Math.sin(a)]; }), h * 0.018, col('#4c4a48'));
  return g.build();
}

/* Jablka do koruny stromu z kit3d.broadleaf stejných rozměrů. */
export function apples(r, { h, crown, n = 32 }) {
  const g = new Geo();
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI, y = r() * 2 - 1, q = Math.sqrt(1 - y * y), s = 0.013 + 0.004 * r();
    blob(g, [Math.cos(a) * q * crown * 0.93, h * 0.70 + y * h * 0.20, Math.sin(a) * q * crown * 0.92], [s, s * 0.95, s], (d) => dim(mix(RED, col('#f0b23a'), clamp(d[0] * 0.5, 0, 0.5)), 0.7 + 0.4 * d[1]), { rows: 7, cols: 10, sway: h * 0.006 });
  }
  return g.build();
}
