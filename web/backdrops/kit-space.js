/* Vesmírné věci ze stavebnice kit3d.js: na kosmodromu rampy, věže, hangár, antény, nádrže a tahač,
   na Měsíci základna, přistávací modul, vozítko a vlajka, nad ním Země.
   Jednotky i osy jsou stejné: výška obrazovky, počátek na zemi, +Y nahoru, +Z k divákovi. */

import { Geo, TAU, add, blob, clamp, col, cross, dim, mix, tube, unit, wobble } from './kit3d.js';

const STEEL = col('#c9cedd'), STEEL_DARK = col('#7d84a0'), WHITE = col('#f2f0f4'), ORANGE = col('#f2762e'), RED = col('#dc3b35');
const YELLOW = col('#ffc93c'), BLACK = col('#2a2a38'), CONCRETE = col('#a9a3b4'), CONCRETE_DARK = col('#77718a');
const BLUE = col('#4c74d9'), LAMP = [2.6, 2.1, 1.2], WINDOW = [2.0, 1.45, 0.62], BEACON = [2.8, 0.35, 0.3];

function face(g, a, b, c, d, color, rows = 2, cols = 2) {
  const n = unit(cross(add(b, a, -1), add(d, a, -1)));
  g.grid(rows, cols, (u, w) => {
    const low = add(a, add(b, a, -1), w), top = add(d, add(c, d, -1), w);
    return [add(low, add(top, low, -1), u), n, typeof color === 'function' ? color(u, w) : color, 0];
  });
}

function box(g, [x, y, z], [w, h, d], color) {
  const p = (i, j, k) => [x + i * w / 2, y + j * h, z + k * d / 2];
  const c = typeof color === 'function' ? color : (u) => dim(color, 0.84 + 0.16 * u);
  face(g, p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), c);
  face(g, p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), c);
  face(g, p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), c);
  face(g, p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), () => c(1, 0.5));
}

function lathe(g, [x, y, z], prof, color, n = 28) {
  g.grid(prof.length, n, (u, w, i) => {
    const a = w * TAU;
    return [[x + Math.cos(a) * prof[i][0], y + prof[i][1], z + Math.sin(a) * prof[i][0]], null,
            typeof color === 'function' ? color(u, a, i) : color, 0];
  }, true);
}

/* Kotouč na zemi; `up` normála, ať rovná plocha chytá světlo stejně jako zem. */
function disc(g, y, r0, r1, color, n = 48) {
  g.grid(2, n, (u, w) => {
    const a = w * TAU, r = r0 + (r1 - r0) * u;
    return [[Math.cos(a) * r, y, Math.sin(a) * r], [0, 1, 0], typeof color === 'function' ? color(a) : color, 0];
  }, true);
}

const beam = (g, a, b, r, color, sides = 6) => tube(g, [a, add(a, add(b, a, -1), 0.5), b], r, color, { sides });
const lamp = (g, p, r, c = LAMP) => blob(g, p, [r, r, r], c, { rows: 7, cols: 10 });

/* Rampa: nízký betonový kruh, žlutočerný okraj, terč a světýlka po obvodu. */
export function pad(r, { rad = 0.2 } = {}) {
  const g = new Geo(), h = 0.008;
  lathe(g, [0, 0, 0], [[rad * 1.04, 0], [rad, h], [rad * 0.99, h]], CONCRETE_DARK, 48);
  disc(g, h, 0, rad, mix(CONCRETE, WHITE, 0.2));
  disc(g, h + 0.0012, rad * 0.86, rad * 0.98, (a) => (Math.floor(a / TAU * 24) % 2 ? YELLOW : BLACK), 96);
  disc(g, h + 0.0012, rad * 0.50, rad * 0.57, WHITE);
  disc(g, h + 0.0012, 0, rad * 0.30, dim(CONCRETE_DARK, 0.55));
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) / 12 * TAU;
    lamp(g, [Math.cos(a) * rad * 1.09, h, Math.sin(a) * rad * 1.09], rad * 0.028, i % 2 ? LAMP : BEACON);
  }
  return g.build();
}

/* Obslužná věž: příhradový sloup, plošiny a lávka k raketě (+X). */
export function gantry(r, { h = 0.6 } = {}) {
  const g = new Geo(), w = 0.050, n = 8;
  box(g, [0, 0, 0], [w * 3.4, 0.02, w * 3], CONCRETE_DARK);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(g, [sx * w, 0, sz * w], [sx * w, h, sz * w], 0.0062, RED);
  for (let i = 0; i < n; i++) {
    const y0 = h * i / n, y1 = h * (i + 1) / n, s = i % 2 ? 1 : -1;
    for (const z of [w, -w]) {
      beam(g, [-w, y1, z], [w, y1, z], 0.0045, WHITE, 5);
      beam(g, [-w * s, y0, z], [w * s, y1, z], 0.0036, STEEL, 5);
    }
    for (const x of [w, -w]) beam(g, [x, y0, -w * s], [x, y1, w * s], 0.0036, STEEL, 5);
    if (i % 2) box(g, [0, y1 - 0.004, 0], [w * 2.5, 0.007, w * 2.5], STEEL_DARK);
  }
  for (const y of [h * 0.40, h * 0.76]) {
    box(g, [w * 1.9, y, 0], [w * 2.1, 0.011, w * 0.75], ORANGE);
    for (const z of [-w * 0.34, w * 0.34]) beam(g, [w, y + 0.032, z], [w * 2.9, y + 0.032, z], 0.0026, WHITE, 4);
    box(g, [w * 3.0, y - 0.004, 0], [w * 0.36, 0.042, w * 0.95], WHITE);
  }
  box(g, [0, h, 0], [w * 2.7, 0.012, w * 2.7], RED);
  beam(g, [0, h, 0], [0, h + 0.075, 0], 0.0036, STEEL, 5);
  lamp(g, [0, h + 0.080, 0], 0.0085, BEACON);
  return g.build();
}

/* Stožár s reflektory; svítí doprava dolů. */
export function mast(r, { h = 0.6 } = {}) {
  const g = new Geo();
  box(g, [0, 0, 0], [0.05, 0.018, 0.05], CONCRETE_DARK);
  tube(g, [[0, 0, 0], [0, h * 0.5, 0], [0, h, 0]], (u) => 0.0085 * (1 - 0.45 * u), STEEL_DARK, { sides: 8 });
  box(g, [0.006, h - 0.012, 0], [0.105, 0.052, 0.014], dim(STEEL_DARK, 0.8));
  for (let i = 0; i < 3; i++) for (const y of [0.002, 0.026]) blob(g, [0.006 + (i - 1) * 0.033, h + y - 0.002, 0.012], [0.0125, 0.0095, 0.006], LAMP, { rows: 6, cols: 10 });
  return g.build();
}

/* Montážní hala s vysokými vraty a hvězdou na čele. */
export function hangar() {
  const g = new Geo(), w = 0.92, h = 0.60, d = 0.62;
  const ribs = (c) => (u, q) => dim(c, (0.80 + 0.20 * u) * (Math.sin(q * 90) > 0 ? 1 : 0.93));
  box(g, [0, 0, 0], [w, h, d], ribs(WHITE));
  box(g, [0, h, 0], [w * 1.02, 0.022, d * 1.02], BLUE);
  box(g, [0, 0, 0], [w * 1.004, 0.07, d * 1.004], BLUE);
  const z = d / 2 + 0.003;
  for (const [x, dw, dh] of [[-0.20, 0.27, 0.46], [0.20, 0.27, 0.46]]) {
    box(g, [x, 0, z], [dw + 0.03, dh + 0.018, 0.006], STEEL_DARK);
    for (let i = 0; i < 9; i++) box(g, [x, dh * i / 9 + 0.002, z + 0.003], [dw, dh / 9 - 0.005, 0.006], i < 2 ? dim(WINDOW, 0.85) : dim(STEEL, 0.9));
  }
  for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) {
    const x = w / 2 + 0.003, y = 0.16 + i * 0.085, zz = -0.18 + k * 0.17;
    face(g, [x, y, zz + 0.045], [x, y, zz - 0.045], [x, y + 0.034, zz - 0.045], [x, y + 0.034, zz + 0.045], (i + k * 2) % 4 ? WINDOW : dim(BLUE, 0.5));
  }
  for (const x of [-0.42, 0.42]) { beam(g, [x, h, 0], [x, h + 0.08, 0], 0.004, STEEL, 5); lamp(g, [x, h + 0.085, 0], 0.010, BEACON); }
  return g.build();
}

/* Řídicí věž: štíhlý sloup a prosklená kabina, která svítí. */
export function tower() {
  const g = new Geo(), h = 0.42;
  lathe(g, [0, 0, 0], [[0.075, 0], [0.050, 0.05], [0.040, 0.20], [0.044, h - 0.05], [0.082, h]], (u) => dim(WHITE, 0.82 + 0.18 * u), 24);
  for (const y of [0.12, 0.24]) lathe(g, [0, y, 0], [[0.0475, 0], [0.0475, 0.018]], ORANGE, 24);
  lathe(g, [0, h, 0], [[0.088, 0], [0.104, 0.062]], (u, a) => (Math.floor(a / TAU * 16) !== Math.floor((a + 0.05) / TAU * 16) ? BLACK : WINDOW), 64);
  lathe(g, [0, h + 0.062, 0], [[0.116, 0], [0.112, 0.014], [0.060, 0.030], [0.0, 0.034]], BLUE, 24);
  beam(g, [0, h + 0.09, 0], [0, h + 0.20, 0], 0.004, STEEL, 5);
  lamp(g, [0, h + 0.205, 0], 0.010, BEACON);
  box(g, [0.15, 0, 0.02], [0.22, 0.085, 0.14], WHITE);
  box(g, [0.15, 0.085, 0.02], [0.23, 0.010, 0.15], BLUE);
  for (let i = 0; i < 4; i++) box(g, [0.075 + i * 0.05, 0.034, 0.091], [0.032, 0.028, 0.002], WINDOW);
  return g.build();
}

/* Parabola na podstavci, kouká nahoru doleva k divákovi. */
export function dish() {
  const g = new Geo(), R = 0.155, c = [0, 0.25, 0], ax = unit([-0.35, 0.72, 0.60]);
  const e = unit(cross([0, 1, 0], ax)), f = cross(ax, e);
  lathe(g, [0, 0, 0], [[0.085, 0], [0.070, 0.045], [0.026, 0.055], [0.022, 0.21]], (u) => dim(WHITE, 0.75 + 0.25 * u), 20);
  blob(g, [0, 0.215, 0], [0.036, 0.036, 0.036], STEEL_DARK);
  const at = (q, a, k = 0) => add(add(add(c, ax, R * (0.42 * q * q - 0.10) + k), e, Math.cos(a) * R * q), f, Math.sin(a) * R * q);
  const ribs = (u, a) => dim(WHITE, (0.72 + 0.28 * u) * (Math.abs(Math.sin(a * 6)) < 0.10 ? 0.75 : 1));
  g.grid(10, 40, (u, w) => {
    const n = unit(add(add(ax, e, -Math.cos(w * TAU) * 0.8 * u), f, -Math.sin(w * TAU) * 0.8 * u));
    return [at(u, w * TAU), n, ribs(u, w * TAU), 0];
  }, true);
  tube(g, Array.from({ length: 33 }, (_, i) => at(1, i / 32 * TAU)), 0.0045, ORANGE, { sides: 6 });
  const tip = add(c, ax, R * 0.72);
  for (let i = 0; i < 3; i++) beam(g, at(0.82, i / 3 * TAU + 0.4), tip, 0.0024, STEEL, 4);
  lamp(g, tip, 0.011, BEACON);
  return g.build();
}

/* Kulové zásobníky paliva na nožičkách. */
export function tanks() {
  const g = new Geo();
  for (const [x, z, R, c] of [[-0.15, 0, 0.085, WHITE], [0.05, -0.05, 0.10, WHITE], [0.24, 0.02, 0.075, ORANGE]]) {
    const y = R * 1.35;
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; beam(g, [x + Math.cos(a) * R * 0.95, 0, z + Math.sin(a) * R * 0.95], [x + Math.cos(a) * R * 0.86, y, z + Math.sin(a) * R * 0.86], 0.0042, STEEL_DARK, 5); }
    blob(g, [x, y, z], [R, R, R], (d) => (Math.abs(d[1]) < 0.09 ? BLUE : dim(c, 0.88 + 0.12 * d[1])), { rows: 24, cols: 28 });
    beam(g, [x, y + R, z], [x, y + R * 1.25, z], 0.005, STEEL, 5);
  }
  beam(g, [-0.15, 0.03, 0.09], [0.24, 0.03, 0.09], 0.007, YELLOW, 8);
  return g.build();
}

/* Cisterna s palivem ležící na podstavci. */
export function fueltank(r, { w = 0.24 } = {}) {
  const g = new Geo(), R = w * 0.17, y = R * 1.55, L = w * 0.36;
  const c = (x) => (Math.abs(x) < L * 0.14 ? RED : WHITE);
  g.grid(26, 28, (u, q) => {
    const s = u * 2 - 1, k = Math.min(1, Math.abs(s) * 1.0), end = k > 0.8 ? Math.sqrt(Math.max(0, 1 - ((k - 0.8) / 0.2) ** 2)) : 1;
    const x = Math.sign(s) * Math.min(k, 1) * (L + R * 0.45), a = q * TAU;
    return [[x, y + Math.cos(a) * R * end, Math.sin(a) * R * end], null, c(x), 0];
  }, true);
  for (const x of [-L * 0.6, L * 0.6]) box(g, [x, 0, 0], [w * 0.05, y - R * 0.6, R * 1.7], STEEL_DARK);
  lathe(g, [0, y + R * 0.9, 0], [[R * 0.32, 0], [R * 0.32, R * 0.3], [0, R * 0.34]], STEEL_DARK, 16);
  tube(g, [[L * 0.8, y * 0.5, R * 0.8], [L * 1.35, R * 0.16, R * 1.1], [L * 1.75, R * 0.12, R * 0.6]], R * 0.10, YELLOW, { sides: 8 });
  return g.build();
}

export function crates(r, { w = 0.15 } = {}) {
  const g = new Geo(), s = w * 0.40;
  const crate = (x, y, z, k, c) => {
    box(g, [x, y, z], [k, k * 0.82, k], c);
    for (const h of [0.02, 0.66]) box(g, [x, y + k * h, z], [k * 1.03, k * 0.12, k * 1.03], dim(c, 0.72));
  };
  crate(-s * 0.55, 0, 0, s, ORANGE);
  crate(s * 0.60, 0, s * 0.15, s * 0.92, BLUE);
  crate(-s * 0.02, s * 0.82, 0, s * 0.78, YELLOW);
  return g.build();
}

export function cones(r, { w = 0.24, n = 4 } = {}) {
  const g = new Geo(), h = 0.040;
  for (let i = 0; i < n; i++) {
    const x = w * (i / (n - 1) - 0.5), z = (r() - 0.5) * 0.03;
    box(g, [x, 0, z], [h * 0.75, h * 0.08, h * 0.75], dim(ORANGE, 0.8));
    lathe(g, [x, h * 0.08, z], [[h * 0.27, 0], [h * 0.20, h * 0.32], [h * 0.20, h * 0.32], [h * 0.14, h * 0.58], [h * 0.14, h * 0.58], [h * 0.05, h]], (u, a, k) => (k === 2 || k === 3 ? WHITE : ORANGE), 16);
  }
  return g.build();
}

/* Tahač, na kterém raketa přijede: plošina, pásy a kabina s majákem. Vršek plošiny je DECK. */
export function crawler({ deck = 0.05 } = {}) {
  const g = new Geo(), w = 0.40, d = 0.30;
  box(g, [0, deck * 0.52, 0], [w, deck * 0.48, d], (u, q) => (u > 0.45 && Math.floor(q * 18) % 2 ? BLACK : dim(YELLOW, 0.8 + 0.2 * u)));
  box(g, [0, deck - 0.0006, 0], [w * 0.97, 0.0012, d * 0.96], STEEL_DARK);
  for (const x of [-w * 0.30, w * 0.30]) for (const z of [-d * 0.36, d * 0.42]) {
    const L = w * 0.17, R = deck * 0.33;
    g.grid(2, 24, (u, q) => {
      const a = q * TAU, sx = Math.cos(a) > 0 ? 1 : -1;
      return [[x + sx * L * 0.62 + Math.cos(a) * R, R + Math.sin(a) * R, z + (u - 0.5) * d * 0.17], null, dim(BLACK, Math.floor(q * 24) % 2 ? 1.0 : 1.7), 0];
    }, true);
    for (const k of [-0.62, 0, 0.62]) blob(g, [x + k * L, R, z + d * 0.087], [R * 0.62, R * 0.62, R * 0.14], STEEL, { rows: 7, cols: 12 });
  }
  box(g, [w * 0.56, deck * 0.42, d * 0.20], [w * 0.15, deck * 1.05, d * 0.36], ORANGE);
  box(g, [w * 0.572, deck * 0.90, d * 0.20], [w * 0.135, deck * 0.38, d * 0.365], WINDOW);
  lamp(g, [w * 0.56, deck * 1.52, d * 0.20], deck * 0.11, BEACON);
  return g.build();
}

/* Palma pro obzor u moře. */
export function palm(r, { h = 0.26 } = {}) {
  const g = new Geo(), lean = (r() - 0.5) * h * 0.5, bark = col('#7a5a50'), leafC = col('#3f7d58');
  tube(g, [0, 0.35, 0.7, 1].map((u) => [lean * u * u, h * u, 0]), (u) => h * 0.028 * (1.1 - 0.45 * u), (u) => dim(bark, 0.75 + 0.25 * Math.sin(u * 60)), { sides: 7 });
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU + r(), len = h * (0.40 + 0.12 * r()), dx = Math.cos(a), dz = Math.sin(a);
    g.grid(7, 3, (u, q) => {
      const s = (q - 0.5) * 2, wd = len * 0.13 * Math.sin(Math.PI * (0.08 + 0.9 * u));
      return [[lean + dx * len * u - dz * s * wd, h + len * (0.42 * u - 0.95 * u * u) - Math.abs(s) * wd * 0.5, dz * len * u + dx * s * wd], [dx * 0.3, 0.8, 0.5],
              dim(leafC, clamp(0.7 + 0.5 * u + 0.1 * wobble(a, u * 9, s), 0.5, 1.3)), 0];
    });
  }
  return g.build();
}

// ---------------------------------------------------------------- Měsíc

const GOLD = col('#e8b23c'), GOLD_DARK = col('#a8741e'), GLASS = col('#4d7fc4');

/* Země: moře, pevniny s pouštěmi, polární čepičky a pásy mraků. `up` = výška středu nad patou. */
export function earth(r, { rad = 0.3, up = 0.5 } = {}) {
  const g = new Geo(), seed = 2.3, sea = col('#1f63c8'), shore = col('#2f8fe0'), land = col('#4fa851'), dry = col('#d0b266'), ice = col('#f4f8ff');
  const lean = 0.41, ca = Math.cos(lean), sa = Math.sin(lean);
  const noise = (d, k, s) => wobble(d[0] * k + s, d[1] * k + s * 1.7, d[2] * k - s) + 0.5 * wobble(d[0] * k * 2.3 - s, d[1] * k * 2.3, d[2] * k * 2.3 + s);
  blob(g, [0, up, 0], [rad, rad, rad], (p) => {
    const d = [p[0] * ca + p[1] * sa, p[1] * ca - p[0] * sa, p[2]], h = noise(d, 2.1, seed), wet = clamp((h - 0.02) * 9, 0, 1);
    let c = mix(mix(sea, shore, clamp((h + 0.25) * 2.5, 0, 1)), mix(land, dry, clamp(noise(d, 3.3, 5.1) * 1.4 - 0.1, 0, 1) * (1 - Math.abs(d[1]))), wet);
    c = mix(c, ice, clamp((Math.abs(d[1]) - 0.84 + 0.05 * noise(d, 5, 1)) * 14, 0, 1));
    const swirl = [d[0] + 0.12 * wobble(d[1] * 5, d[2] * 3, 2), d[1] * 2.1, d[2]];
    const cloud = clamp((wobble(swirl[0] * 3.1 + 9, swirl[1] * 3.1, swirl[2] * 3.1) + 0.35 * wobble(swirl[0] * 6, swirl[1] * 6 + 4, swirl[2] * 6) - 0.34) * 2.6, 0, 0.9);
    return mix(c, [1.05, 1.06, 1.1], cloud);
  }, { rows: 120, cols: 190 });
  return g.build();
}

/* Základna: dvě kopule s okny, spojovací tunel, přechodová komora a solární panely. */
export function moonbase() {
  const g = new Geo();
  const dome = (x, z, R) => {
    lathe(g, [x, 0, z], [[R * 1.06, 0], [R * 1.06, R * 0.10], [R, R * 0.12]], ORANGE, 40);
    g.grid(16, 48, (u, w) => {
      const a = u * Math.PI / 2, b = w * TAU, y = Math.sin(a), win = u > 0.24 && u < 0.46 && Math.sin(b * 8) > 0.1;
      const seam = Math.abs(Math.sin(b * 4)) < 0.07 || Math.abs(u - 0.55) < 0.025;
      return [[x + Math.cos(b) * Math.cos(a) * R, R * 0.12 + y * R * 0.86, z + Math.sin(b) * Math.cos(a) * R], null, win ? WINDOW : dim(WHITE, seam ? 0.62 : 0.94), 0];
    }, true);
    lamp(g, [x, R * 1.02, z], R * 0.05, BEACON);
  };
  dome(0, 0, 0.23);
  dome(0.40, -0.03, 0.15);
  beam(g, [0.18, 0.055, 0], [0.30, 0.055, -0.02], 0.052, WHITE, 16);
  beam(g, [-0.20, 0.060, 0.06], [-0.33, 0.060, 0.11], 0.060, STEEL, 18);
  blob(g, [-0.335, 0.060, 0.112], [0.016, 0.048, 0.048], ORANGE, { rows: 10, cols: 16 });
  for (const x of [-0.52, -0.70]) {
    beam(g, [x, 0, -0.05], [x, 0.11, -0.05], 0.006, STEEL_DARK, 6);
    face(g, [x - 0.075, 0.065, 0.01], [x + 0.075, 0.065, 0.01], [x + 0.075, 0.185, -0.08], [x - 0.075, 0.185, -0.08], (u, w) => ((u * 4) % 1 < 0.10 || (w * 5) % 1 < 0.10 ? STEEL : BLUE), 17, 21);
  }
  return g.build();
}

/* Přistávací modul: zlatý podvozek na čtyřech nohách, nahoře stříbrná kabina s okny. */
export function lander(r, { h = 0.36 } = {}) {
  const g = new Geo(), k = h / 0.36;
  const oct = (y0, y1, r0, r1, c) => g.grid(2, 9, (u, w) => {
    const a = (Math.round(w * 8) / 8 + 1 / 16) * TAU, q = (r0 + (r1 - r0) * u) * k;
    return [[Math.cos(a) * q, (y0 + (y1 - y0) * u) * k, Math.sin(a) * q], null, typeof c === 'function' ? c(u, w) : dim(c, 0.78 + 0.22 * u), 0];
  });
  const foil = (u, w) => mix(GOLD, GOLD_DARK, 0.5 + 0.5 * Math.sin(w * 60 + u * 9));
  oct(0.10, 0.20, 0.125, 0.125, foil); oct(0.20, 0.205, 0.125, 0.0, dim(GOLD, 0.9)); oct(0.10, 0.099, 0.125, 0.0, GOLD_DARK);
  lathe(g, [0, 0, 0], [[0.030 * k, 0.10 * k], [0.055 * k, 0.045 * k]], STEEL_DARK, 20);
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * TAU, c = Math.cos(a) * k, s = Math.sin(a) * k;
    beam(g, [c * 0.11, 0.19 * k, s * 0.11], [c * 0.215, 0.018 * k, s * 0.215], 0.0065 * k, GOLD, 7);
    beam(g, [c * 0.10, 0.11 * k, s * 0.10], [c * 0.185, 0.066 * k, s * 0.185], 0.0045 * k, STEEL, 6);
    lathe(g, [c * 0.22, 0, s * 0.22], [[0.036 * k, 0], [0.034 * k, 0.010 * k], [0.008 * k, 0.018 * k]], GOLD, 16);
  }
  blob(g, [0, 0.275 * k, 0], [0.105 * k, 0.082 * k, 0.095 * k], dim(STEEL, 1.02), { rows: 16, cols: 24 });
  for (const s of [-1, 1]) blob(g, [s * 0.036 * k, 0.268 * k, 0.088 * k], [0.017 * k, 0.012 * k, 0.012 * k], BLACK, { rows: 8, cols: 12 });
  box(g, [0, 0.205 * k, 0.088 * k], [0.052 * k, 0.050 * k, 0.012 * k], dim(STEEL_DARK, 0.7));
  for (let i = 0; i < 6; i++) beam(g, [-0.018 * k, (0.03 + i * 0.028) * k, (0.150 - i * 0.006) * k], [0.018 * k, (0.03 + i * 0.028) * k, (0.150 - i * 0.006) * k], 0.0028 * k, STEEL, 4);
  beam(g, [0.06 * k, 0.34 * k, 0], [0.085 * k, 0.40 * k, 0], 0.003 * k, STEEL, 5);
  lathe(g, [0.086 * k, 0.40 * k, 0], [[0.002, 0], [0.026 * k, 0.010 * k], [0.034 * k, 0.022 * k]], WHITE, 18);
  lamp(g, [-0.05 * k, 0.356 * k, 0], 0.008 * k, BEACON);
  return g.build();
}

/* Vozítko se čtyřmi koly, sedačkami a anténou. */
export function rover(r, { w = 0.30 } = {}) {
  const g = new Geo(), k = w / 0.30, R = 0.036 * k;
  for (const x of [-0.10, 0.10]) for (const z of [-0.055, 0.055]) {
    g.grid(3, 22, (u, q) => { const a = q * TAU, rr = R * (u === 0.5 ? 1 : 0.9); return [[x * k + Math.cos(a) * rr, R + Math.sin(a) * rr, (z + (u - 0.5) * 0.030) * k], null, dim(STEEL_DARK, Math.floor(q * 22) % 2 ? 0.55 : 1), 0]; }, true);
    blob(g, [x * k, R, (z + Math.sign(z) * 0.014) * k], [R * 0.72, R * 0.72, R * 0.16], ORANGE, { rows: 8, cols: 16 });
  }
  box(g, [0, 0.044 * k, 0], [0.27 * k, 0.014 * k, 0.085 * k], WHITE);
  for (const x of [-0.045, 0.030]) { box(g, [x * k, 0.058 * k, 0], [0.040 * k, 0.012 * k, 0.070 * k], BLUE); box(g, [(x - 0.022) * k, 0.058 * k, 0], [0.008 * k, 0.060 * k, 0.070 * k], BLUE); }
  box(g, [-0.112 * k, 0.058 * k, 0], [0.045 * k, 0.040 * k, 0.075 * k], GOLD);
  beam(g, [0.105 * k, 0.055 * k, 0], [0.085 * k, 0.105 * k, 0], 0.004 * k, STEEL, 6);
  beam(g, [0.125 * k, 0.055 * k, -0.02 * k], [0.125 * k, 0.165 * k, -0.02 * k], 0.003 * k, STEEL, 5);
  const c = [0.130 * k, 0.172 * k, -0.015 * k];
  lathe(g, c, [[0.002, 0], [0.028 * k, 0.010 * k], [0.040 * k, 0.026 * k]], GOLD, 20);
  for (const z of [-0.026, 0.026]) lamp(g, [0.137 * k, 0.056 * k, z * k], 0.008 * k);
  return g.build();
}

/* Vlajka s hvězdou na žerdi; na Měsíci nevlaje, drží ji výztuha. */
export function flag(r, { h = 0.22 } = {}) {
  const g = new Geo(), w = h * 0.52, d = h * 0.32;
  beam(g, [0, 0, 0], [0, h, 0], h * 0.014, STEEL, 7);
  lamp(g, [0, h * 1.01, 0], h * 0.024, GOLD);
  const star = (x, y) => { const t = Math.abs(((Math.atan2(x, y) / TAU + 1) * 5) % 1 - 0.5) * 2; return Math.hypot(x, y) < 0.36 / (1 + 1.6 * (1 - t)); };
  for (const side of [1, -1]) g.grid(44, 70, (u, v) => {
    const x = v * w, y = h * 0.98 - d * (1 - u), z = Math.sin(v * 9 + u * 1.5) * h * 0.016 + side * h * 0.002;
    return [[x, y, z], [0, 0.15, side], star((v - 0.42) * w / d, u - 0.5) ? WHITE : dim(u < 0.16 || u > 0.84 ? ORANGE : BLUE, 0.92 + 0.16 * Math.cos(v * 9 + u * 1.5)), 0];
  });
  return g.build();
}

/* Kráter jako nízký val; ve 3D vrstvě ho obchází stín a zakrývá nohy, kdo stojí za ním. */
export function crater(r, { w = 0.3, h = 0.03, tone = '#a7a3b8' } = {}) {
  const g = new Geo(), c = col(tone), seed = r() * 9;
  g.grid(9, 64, (u, q) => {
    const a = q * TAU, bump = Math.sin(Math.PI * u), k = 1 + 0.06 * wobble(Math.cos(a) * 2 + seed, Math.sin(a) * 2, seed);
    return [[Math.cos(a) * w * (0.36 + 0.14 * u) * k, h * bump * (0.8 + 0.3 * wobble(a, seed, 1)), Math.sin(a) * w * (0.36 + 0.14 * u) * 0.62 * k], null, dim(c, (u < 0.45 ? 0.72 : 1) + 0.10 * wobble(a * 3, u * 4, seed)), 0];
  }, true);
  return g.build();
}
