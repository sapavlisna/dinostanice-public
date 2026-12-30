/* Stavebnice 3D krajiny: keře, stromy, pařezy, květiny… spočítané z čísel, bez modelů.

   Jednotka je výška obrazovky: `bush({size: 0.12})` je v nejbližším plánu vysoký
   12 % plátna, do dálky ho zmenší `depthScale`. Počátek je na zemi, +Y nahoru, +Z
   k divákovi. Barvy jsou ve vrcholech, `sway` říká, kolik se vrchol hýbe ve větru.

   Používá se dvakrát: živě (Scene3D.setScenery — věci, za které se zvíře schová)
   a jednorázově v `bake`, který z dálky, trávy a stínů udělá obrázek pozadí. */

import * as THREE from '../vendor/three.module.min.js';
import { depthOf } from '../obstacles.js';
import { LITE } from './landscape.js';

export const TILT = 0.26;       // náklon věcí k divákovi: je vidět vršek pařezu i keře

export function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, k) => a + (b - a) * k;
const _c = new THREE.Color();
export function col(hex) { _c.set(hex); return [_c.r, _c.g, _c.b]; }
export const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const pick = (list, r) => list[Math.floor(r() * list.length)];
export const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// levný hladký šum pro kůru, kameny a skvrny
export function wobble(x, y, z) {
  return (Math.sin(x * 1.7 + y * 2.3 + z * 1.1) + Math.sin(x * 3.1 - y * 1.3 + z * 2.9 + 1.7)
        + Math.sin(-x * 2.2 + y * 4.1 + z * 3.7 + 4.2)) / 3;
}

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.s = []; this.i = []; }

  v(p, n, c, s = 0) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.c.push(c[0], c[1], c[2]);
    this.s.push(s);
    return this.s.length - 1;
  }

  tri(a, b, c) { this.i.push(a, b, c); }

  /* Síť rows x cols; `f(u, w)` vrací [bod, normála|null, barva, sway]. Chybějící normály se dopočtou. */
  grid(rows, cols, f, wrap = false) {
    const at = this.s.length, need = [];
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const [p, n, c, s] = f(r / (rows - 1), k / (wrap ? cols : cols - 1), r, k);
        need.push(!n);
        this.v(p, n || [0, 0, 0], c, s || 0);
      }
    }
    const from = this.i.length;
    for (let r = 0; r < rows - 1; r++) {
      for (let k = 0; k < (wrap ? cols : cols - 1); k++) {
        const a = at + r * cols + k, b = at + r * cols + (k + 1) % cols;
        this.i.push(a, b, a + cols, b, b + cols, a + cols);
      }
    }
    if (need.some(Boolean)) {
      this.normals(at, from);
      this.outward(at, rows, cols, wrap);
    }
    return at;
  }

  /* Dopočtené normály míří podle pořadí vrcholů, což si autor tvaru nemá hlídat:
     uzavřený tvar je obrátí ven, otevřená plocha k divákovi. */
  outward(at, rows, cols, wrap) {
    const { p, n } = this;
    let sum = 0;
    for (let r = 0; r < rows; r++) {
      let mx = 0, my = 0, mz = 0;
      const from = (at + r * cols) * 3, to = from + cols * 3;
      if (wrap) {
        for (let k = from; k < to; k += 3) { mx += p[k] / cols; my += p[k + 1] / cols; mz += p[k + 2] / cols; }
        for (let k = from; k < to; k += 3) sum += n[k] * (p[k] - mx) + n[k + 1] * (p[k + 1] - my) + n[k + 2] * (p[k + 2] - mz);
      } else {
        for (let k = from; k < to; k += 3) sum += n[k + 1] * 0.62 + n[k + 2] * 0.78;
      }
    }
    if (sum < 0) for (let k = at * 3; k < n.length; k++) n[k] = -n[k];
  }

  normals(at, from) {
    const { p, n, i } = this;
    for (let t = from; t < i.length; t += 3) {
      const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3;
      const m = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]],
                      [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
      for (const k of [a, b, c]) { n[k] += m[0]; n[k + 1] += m[1]; n[k + 2] += m[2]; }
    }
    for (let k = at * 3; k < n.length; k += 3) {
      const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1;
      n[k] /= l; n[k + 1] /= l; n[k + 2] /= l;
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i);
    return g;
  }
}

/* Světlo zlomené vlnkami hladiny: přelévající se síťka 0..1 (známý trik s iterovanými siny). */
const CAUSTIC = `
  float caustic(vec2 uv, float time) {
    vec2 p = mod(uv * 6.2832, 6.2832) - 250.0, i = p;
    float c = 1.0, t = time * 0.45 + 23.0;
    for (int n = 0; n < 4; n++) {
      float a = t * (1.0 - 3.5 / float(n + 1));
      i = p + vec2(cos(a - i.x) + sin(a + i.y), sin(a - i.y) + cos(a + i.x));
      c += 1.0 / length(vec2(p.x * 0.005 / sin(i.x + a), p.y * 0.005 / cos(i.y + a)));
    }
    return clamp(pow(abs(1.17 - pow(c / 4.0, 1.4)), 8.0), 0.0, 1.0);
  }
`;

/* Materiál všech věcí. Lístek svítí stejně z obou stran (normála je „načechraná"
   podle koruny, ne podle plošky), jinak by koruna z dálky zrnila. */
export const wind = { value: 0 };
export function material(opts = {}, caustics = 0) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, ...opts,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.wind = wind;
    sh.vertexShader = 'uniform float wind;\nattribute float sway;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         vec3 at = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
       #else
         vec3 at = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
       #endif
       float gust = sin(wind * 1.1 + at.x * 0.006) * 0.7 + sin(wind * 2.7 + at.x * 0.013 + position.y * 9.0) * 0.3;
       transformed.x += sway * gust;
       transformed.y -= sway * gust * gust * 0.12;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    if (!caustics) return;
    // světlo zlomené hladinou: tenká síťka, která se přelévá po všem, co kouká nahoru
    sh.vertexShader = 'varying vec3 vSpot;\n' + sh.vertexShader.replace('#include <project_vertex>',
      `#include <project_vertex>
       vSpot = -mvPosition.xyz;`);
    sh.fragmentShader = 'uniform float wind;\nvarying vec3 vSpot;\n' + CAUSTIC + sh.fragmentShader.replace('#include <opaque_fragment>',
      `float net = caustic(vec2(vSpot.x, vSpot.y * 1.5 + vSpot.z * 0.3) * 0.0042, wind);
       outgoingLight += outgoingLight * net * clamp(normal.y * 0.9 + 0.25, 0.0, 1.0) * ${caustics.toFixed(2)};
       #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kit' + caustics;
  return m;
}

// ---------------------------------------------------------------- základní tvary

export function tube(g, pts, radius, color, { sides = 8, sway = () => 0, rough = 0 } = {}) {
  let up = Math.abs(pts[1][1] - pts[0][1]) > Math.abs(pts[1][0] - pts[0][0]) ? [0, 0, 1] : [0, 1, 0];
  const frames = pts.map((p, i) => {
    const t = unit(add(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)], -1));
    const d = up[0] * t[0] + up[1] * t[1] + up[2] * t[2];
    up = unit(add(up, t, -d));
    return [up, cross(t, up)];
  });
  g.grid(pts.length, sides, (u, w, r) => {
    const a = w * TAU, [e, f] = frames[r];
    const n = unit(add([e[0] * Math.cos(a), e[1] * Math.cos(a), e[2] * Math.cos(a)], f, Math.sin(a)));
    const k = 1 + (rough ? rough * wobble(a * 3, u * 26, 0) : 0);
    const rad = (typeof radius === 'function' ? radius(u) : radius) * k;
    return [add(pts[r], n, rad), n, typeof color === 'function' ? color(u, w, k) : color, sway(u)];
  }, true);
}

export function blob(g, c, r, color, { rows = 10, cols = 14, rough = 0, seed = 0, sway = 0 } = {}) {
  g.grid(rows, cols, (u, w) => {
    const t = u * Math.PI, a = w * TAU;
    const d = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
    const k = 1 + rough * wobble(d[0] * 2.2 + seed, d[1] * 2.2 + seed * 2, d[2] * 2.2);
    return [[c[0] + d[0] * r[0] * k, c[1] + d[1] * r[1] * k, c[2] + d[2] * r[2] * k], rough ? null : unit([d[0] / r[0], d[1] / r[1], d[2] / r[2]]),
            typeof color === 'function' ? color(d, k) : color, sway];
  }, true);
}

/* List: přeložený kosočtverec ze čtyř vrcholů. */
export function leaf(g, p, dir, side, n, len, wid, c, sway, tipC = c) {
  const m = add(p, dir, len * 0.42);
  const a = g.v(p, n, dim(c, 0.82), sway), t = g.v(add(p, dir, len), n, tipC, sway);
  const l = g.v(add(add(m, side, wid), n, wid * 0.35), unit(add(n, side, 0.35)), c, sway);
  const r = g.v(add(add(m, side, -wid), n, wid * 0.35), unit(add(n, side, -0.35)), c, sway);
  g.tri(a, l, t); g.tri(a, t, r);
}

/* Načechraný chumáč listí na elipsoidu. Dole a uvnitř je tma, nahoře světlo. */
export function foliage(g, r, { c, rad, n, leafLen, cols, sway = 0, dark = 0.34, core = true, floor = -9 }) {
  if (core) {
    blob(g, c, [rad[0] * 0.8, rad[1] * 0.8, rad[2] * 0.8], (d) => dim(cols[0], 0.22 + 0.2 * (d[1] + 1) / 2),
         { rows: 7, cols: 10, rough: 0.12, seed: c[0] * 40, sway });
  }
  for (let k = 0; k < n; k++) {
    const y = 1 - 2 * r(), a = r() * TAU, h = Math.sqrt(1 - y * y);
    const d = [h * Math.cos(a), y, h * Math.sin(a)];
    const deep = 0.74 + 0.3 * Math.sqrt(r());
    const p = [c[0] + d[0] * rad[0] * deep, c[1] + d[1] * rad[1] * deep, c[2] + d[2] * rad[2] * deep];
    if (p[1] < floor) continue;
    const n0 = unit([d[0], d[1] + 0.25, d[2]]);
    const fall = unit([d[0] + (r() - 0.5) * 1.6, d[1] * 0.5 - 0.25 + (r() - 0.5) * 1.5, d[2] + (r() - 0.5) * 1.6]);
    const side = unit(cross(fall, unit([d[0] + (r() - 0.5), d[1] + (r() - 0.5), d[2] + (r() - 0.5)])));
    const lit = lerp(dark, 1.08, clamp(0.5 + 0.55 * d[1] + (deep - 0.9) * 1.6, 0, 1)) * (0.82 + 0.36 * r());
    const base = pick(cols, r);
    leaf(g, p, fall, side, n0, leafLen * (0.7 + 0.6 * r()), leafLen * 0.3, dim(base, lit), sway,
         dim(mix(base, [0.8, 0.85, 0.3], 0.16), lit));
  }
}

const GREENS = ['#4c9433', '#66b03f', '#82c552', '#55963b'].map(col);
const DEEP = ['#357a3a', '#469141', '#5aa346'].map(col);
const LIME = ['#7fae3c', '#97c04b', '#6a9c38', '#a9c455'].map(col);
const GOLD = ['#d49a2c', '#e0b341', '#c67f28', '#b9a23a'].map(col);
const BARK = col('#8a6a4c'), BARK_DARK = col('#54402e'), WOOD = col('#d8b27c'), WOOD_DARK = col('#a97f4e');
const MOSS = col('#6b9440');
export const PALETTE = { GREENS, DEEP, LIME, GOLD };

const bark = (u, w, k) => mix(BARK_DARK, BARK, clamp(0.55 + (k - 1) * 5 + 0.25 * Math.sin(w * 60 + u * 9), 0, 1.25));

// ---------------------------------------------------------------- les

export function bush(r, { w = 0.15, h = 0.11, cols = GREENS, berries = null, leaves = 1500 } = {}) {
  const g = new Geo(), lobes = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) - 0.5, arch = 1 - 1.5 * f * f;
    lobes.push({ c: [f * w * 0.86, h * (0.36 + 0.2 * arch * r()), (i % 2 ? 1 : -1) * w * 0.13 * r()],
                 rad: [w * (0.17 + 0.05 * r()), h * (0.36 + 0.14 * arch), w * (0.18 + 0.05 * r())] });
  }
  for (const l of lobes) {
    foliage(g, r, { ...l, n: leaves / n, leafLen: h * 0.17, cols, sway: h * 0.012, floor: -h * 0.02 });
  }
  if (berries) {
    const c = col(berries);
    for (let k = 0; k < 34; k++) {
      const l = pick(lobes, r), a = r() * Math.PI, y = r() * 1.3 - 0.3, q = Math.sqrt(Math.max(0, 1 - y * y));
      const p = [l.c[0] + Math.cos(a) * q * l.rad[0] * 1.04, l.c[1] + y * l.rad[1] * 1.04, l.c[2] + Math.sin(a) * q * l.rad[2] * 1.06];
      blob(g, p, [h * 0.045, h * 0.045, h * 0.045], (d) => mix(dim(c, 0.55), c, clamp(d[1] + 0.7, 0, 1)), { rows: 6, cols: 8, sway: h * 0.012 });
    }
  }
  return g.build();
}

function rings(g, c, r, { up = [0, 1, 0], right = [1, 0, 0], wob = 0, seed = 0, n = 26 } = {}) {
  const f = cross(right, up);
  g.grid(10, n, (u, w) => {
    const a = w * TAU, k = r * u * (1 + wob * wobble(Math.cos(a) * 2 + seed, Math.sin(a) * 2, 0));
    const dark = u > 0.93 ? 1 : 0.5 + 0.5 * Math.sin(u * 40 + wobble(a, u, seed) * 1.5);
    return [add(add(c, right, Math.cos(a) * k), f, Math.sin(a) * k), up, u > 0.96 ? BARK : mix(WOOD, WOOD_DARK, dark * 0.55), 0];
  }, true);
}

export function stump(r, { w = 0.05, h = 0.075, shrooms = true } = {}) {
  const g = new Geo(), seed = r() * 9;
  g.grid(12, 30, (u, a01) => {
    const a = a01 * TAU, flare = Math.pow(1 - u, 3) * (0.35 + 0.35 * Math.max(0, Math.sin(a * 5 + seed)));
    const k = 1 + 0.07 * wobble(a * 3, u * 5, seed);
    const rad = w * (1 + flare) * k;
    const c = mix(bark(u, a01, k), MOSS, clamp(0.9 * Math.sin(a * 2 + seed) - u * 1.2, 0, 0.8));
    return [[Math.cos(a) * rad, u * h, Math.sin(a) * rad], null, c, 0];
  }, true);
  rings(g, [0, h, 0], w * 1.0, { wob: 0.07, seed });
  if (shrooms) for (let i = 0; i < 4; i++) toadstool(g, r, [(i < 2 ? -1 : 1) * w * (1.5 + r() * 0.8), 0, w * (0.4 + r() * 0.6)], h * (0.28 + 0.2 * r()), i % 3 === 0 ? '#c99a62' : '#cf2f23');
  return g.build();
}

export function log(r, { len = 0.24, rad = 0.03 } = {}) {
  const g = new Geo(), n = 14, pts = [];
  for (let i = 0; i < n; i++) pts.push([len * (i / (n - 1) - 0.5), rad * 0.94, Math.sin(i * 0.5) * rad * 0.08]);
  const seed = r() * 9;
  g.grid(n, 24, (u, w) => {
    const a = w * TAU, k = 1 + 0.06 * wobble(u * 14, a * 3, seed);
    const c = mix(bark(w, u, k), MOSS, clamp(Math.cos(a) * 1.5 - 0.35 + wobble(u * 9, a, seed) * 0.9, 0, 0.85));
    return [[len * (u - 0.5), rad * (0.94 + Math.cos(a) * k), Math.sin(a) * rad * k], null, c, 0];
  }, true);
  for (const s of [1, -1]) rings(g, [s * len / 2, rad * 0.94, 0], rad, { up: [s, 0, 0], right: [0, 1, 0], seed });
  tube(g, [[len * 0.2, rad * 1.7, 0], [len * 0.24, rad * 2.5, rad * 0.2], [len * 0.25, rad * 3.1, rad * 0.3]], (u) => rad * 0.26 * (1 - u * 0.3), BARK);
  for (let i = 0; i < 5; i++) toadstool(g, r, [len * (-0.35 + 0.1 * i), rad * 1.7, rad * 0.5], rad * (0.7 + r() * 0.6), '#d9b98c');
  return g.build();
}

export function rock(r, { w = 0.09, h = 0.05, mossy = 0.8, tone = '#8d8a82' } = {}) {
  const g = new Geo(), seed = r() * 20, c = col(tone);
  blob(g, [0, h * 0.36, 0], [w / 2, h * 0.66, w * 0.38], (d, k) => mix(dim(c, clamp(0.55 + 0.4 * d[1] + (k - 1) * 2, 0.35, 1.15)),
    MOSS, clamp((d[1] - 0.35) * 1.8 + wobble(d[0] * 4, seed, d[2] * 4) * 0.8, 0, 1) * mossy), { rows: 16, cols: 24, rough: 0.16, seed });
  blob(g, [w * 0.46, h * 0.16, w * 0.16], [w * 0.17, h * 0.27, w * 0.14], (d) => dim(c, 0.6 + 0.35 * d[1]), { rows: 9, cols: 12, rough: 0.16, seed: seed + 3 });
  return g.build();
}

export function toadstool(g, r, at, h, cap = '#cf2f23') {
  const c = col(cap), white = col('#f3ead6'), w = h * 0.62, lean = (r() - 0.5) * h * 0.25;
  const [x, y, z] = at;
  tube(g, [[x, y - h * 0.05, z], [x + lean * 0.4, y + h * 0.4, z], [x + lean, y + h * 0.8, z]], (u) => h * (0.13 - 0.05 * u),
       (u) => dim(white, 0.72 + 0.28 * u), { sides: 10 });
  const prof = [[0, 1.02], [0.3, 0.99], [0.6, 0.9], [0.85, 0.74], [1, 0.6], [0.93, 0.56], [0.5, 0.62], [0.1, 0.66]];
  const spots = cap === '#cf2f23';
  g.grid(prof.length, 22, (u, a01, i) => {
    const a = a01 * TAU, [pr, py] = prof[i];
    return [[x + lean + Math.cos(a) * pr * w, y + py * h, z + Math.sin(a) * pr * w], null, i > 4 ? dim(white, 0.7) : mix(c, dim(c, 0.6), pr * 0.6), 0];
  }, true);
  if (spots) {
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4, q = 0.12 + 0.72 * Math.sqrt((k + 0.4) / 9), py = 1.02 - 0.34 * q * q;
      blob(g, [x + lean + Math.cos(a) * q * w, y + py * h, z + Math.sin(a) * q * w], [h * 0.055, h * 0.028, h * 0.055], white, { rows: 5, cols: 8 });
    }
  }
}

export function mushrooms(r, { h = 0.09, n = 3, cap } = {}) {
  const g = new Geo();
  for (let i = 0; i < n; i++) {
    const k = i ? 0.45 + r() * 0.3 : 1;
    toadstool(g, r, [i ? (i % 2 ? 1 : -1) * h * (0.75 + r() * 0.35) : 0, 0, i ? h * (0.35 + r() * 0.3) : 0], h * k, cap);
  }
  return g.build();
}

export function fern(r, { size = 0.1, n = 9 } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const a = (k + r() * 0.5) / n * TAU, len = size * (0.85 + 0.3 * r()), rise = 0.85 + 0.35 * r();
    const c = dim(pick(DEEP, r), 0.85 + r() * 0.5);
    const at = (u) => [Math.cos(a) * len * u * 0.85, len * rise * (u * 1.15 - u * u * 0.85), Math.sin(a) * len * u * 0.6];
    const pts = [0, 0.25, 0.5, 0.75, 1].map(at);
    tube(g, pts, (u) => size * 0.012 * (1 - u * 0.8), dim(c, 0.6), { sides: 4, sway: (u) => size * 0.05 * u });
    for (let i = 2; i < 20; i++) {
      const u = i / 20, p = at(u), t = unit(add(at(Math.min(1, u + 0.05)), p, -1));
      const side = unit(cross(t, [0, 1, 0])), n0 = unit(cross(side, t));
      const l = len * 0.27 * Math.sin(Math.PI * Math.pow(u, 0.65)) + len * 0.015;
      for (const s of [1, -1]) {
        const d = unit(add([side[0] * s, side[1] * s - 0.2, side[2] * s], t, 0.55));
        leaf(g, p, d, t, n0[1] < 0 ? [-n0[0], -n0[1], -n0[2]] : n0, l, l * 0.16, dim(c, 0.75 + 0.45 * u), size * 0.05 * u);
      }
    }
  }
  return g.build();
}

function blade(g, x, z, h, w, lean, a, c0, c1, sway) {
  const ca = Math.cos(a), sa = Math.sin(a), n = [sa * 0.35, 0.8, 0.5];
  let l, r0;
  for (let i = 0; i < 4; i++) {
    const u = i / 3, off = lean * h * u * u, wd = w * (1 - u * u) * 0.5;
    const p = [x + ca * off, h * u * (1 - 0.12 * Math.abs(lean) * u), z + sa * off];
    const c = mix(c0, c1, u);
    const a1 = g.v([p[0] - wd, p[1], p[2]], n, c, sway * u * u), b1 = g.v([p[0] + wd, p[1], p[2]], n, c, sway * u * u);
    if (i) { g.tri(l, r0, a1); g.tri(r0, b1, a1); }
    l = a1; r0 = b1;
  }
}

export function grass(r, { h = 0.05, n = 9, spread = 0.03, wide = 0.05, cols = GREENS } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const c = pick(cols, r);
    blade(g, (r() - 0.5) * spread, (r() - 0.5) * spread, h * (0.55 + 0.6 * r()), h * wide * (0.8 + r()), (r() - 0.5) * 1.3, r() * TAU,
          dim(c, 0.5), mix(c, [0.62, 0.72, 0.2], 0.25), h * 0.07);
  }
  return g.build();
}

/* Strom s volitelnými větvemi: [{y, dx, len, rise}] v jednotkách výšky obrazovky. */
export function broadleaf(r, { h = 0.4, trunk = 0.014, crown = 0.15, cols = GREENS, leaves = 5000, birch = false, leafLen = birch ? 0.085 : 0.1, clear = 0.45 } = {}) {
  const g = new Geo(), pts = [];
  const lean = (r() - 0.5) * h * 0.08;
  for (let i = 0; i < 9; i++) pts.push([lean * (i / 8) ** 2, h * 0.82 * i / 8, 0]);
  const white = col('#e8e4d8');
  tube(g, pts, (u) => trunk * (1.15 - 0.75 * u) * (1 + 0.6 * Math.pow(1 - u, 9)),
       birch ? (u, w) => (Math.sin(u * 70 + Math.floor(w * 5) * 2.1) > 0.72 && Math.sin(w * 12 + u * 31) > -0.2 ? dim(white, 0.12) : dim(white, 0.72 + 0.28 * Math.sin(w * TAU))) : bark,
       { sides: 14, rough: birch ? 0.02 : 0.07 });
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4, q = i ? Math.sqrt(i / n) : 0, y = h * (clear + (1 - clear) * (0.32 + 0.52 * r() * (1 - q * 0.5)));
    const rr = crown * (0.42 + 0.18 * r());
    const c = [lean + Math.cos(a) * crown * 0.62 * q, i ? y : h * 0.84, Math.sin(a) * crown * 0.5 * q];
    if (i % 2) tube(g, [[lean * 0.3, h * clear * 0.95, 0], [c[0] * 0.5, lerp(h * clear, c[1], 0.55), c[2] * 0.5], c], (u) => trunk * 0.34 * (1 - u * 0.7), birch ? dim(white, 0.7) : BARK, { sides: 6 });
    foliage(g, r, { c, rad: [rr, rr * 0.82, rr], n: leaves / n, leafLen: crown * leafLen, cols, sway: h * 0.006 });
  }
  return g.build();
}

export function spruce(r, { h = 0.4, w = 0.1, cols = DEEP, tiers = 13, per = 34 } = {}) {
  const g = new Geo();
  tube(g, [[0, 0, 0], [0, h * 0.5, 0], [0, h * 0.97, 0]], (u) => h * 0.022 * (1 - u * 0.9), BARK_DARK, { sides: 8 });
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers, y = h * (0.1 + 0.84 * Math.pow(f, 0.86)), rad = w * (0.10 + 0.95 * Math.pow(1 - f, 0.8)) * (0.9 + 0.2 * r());
    const m = Math.max(9, Math.round(per * (1 - f * 0.6)));
    for (let k = 0; k < m; k++) {
      const a = (k + r() * 0.8) / m * TAU, d = [Math.cos(a), -0.32 - 0.25 * r(), Math.sin(a)];
      const side = [-Math.sin(a), 0, Math.cos(a)], len = rad * (0.85 + 0.35 * r());
      const base = pick(cols, r), lit = 0.62 + 0.5 * r();
      const n0 = unit([Math.cos(a), 0.75, Math.sin(a)]);
      // větev = tři překryté laloky, ke špičce světlejší
      for (let j = 0; j < 3; j++) {
        const u = j * 0.3, p = [d[0] * len * u, y + d[1] * len * u + len * 0.05 * j, d[2] * len * u];
        leaf(g, p, unit(d), side, n0, len * (0.55 - 0.07 * j), len * (0.2 - 0.03 * j), dim(base, lit * (0.42 + 0.3 * j)), h * 0.004, dim(mix(base, col('#8fb05a'), 0.25 * j / 2), lit * (0.6 + 0.3 * j)));
      }
    }
  }
  for (let k = 0; k < 6; k++) leaf(g, [0, h * 0.9, 0], unit([Math.cos(k) * 0.12, 1, Math.sin(k) * 0.12]), [Math.cos(k + 1.5), 0, Math.sin(k + 1.5)], [0, 0.6, 0.8], h * 0.10, h * 0.010, cols[1], h * 0.004);
  return g.build();
}

/* Velký strom v popředí: kmen vyjíždí nahoru z obrazu, na větvích sedí ptáci. */
export function giant(r, { top = 1, trunk = 0.03, lean = 0, branches = [], cols = GREENS } = {}) {
  const g = new Geo(), pts = [];
  for (let i = 0; i < 26; i++) { const u = i / 25; pts.push([lean * u, top * u, 0]); }
  const seed = r() * 9;
  g.grid(46, 34, (u, w) => {
    const a = w * TAU, flare = Math.pow(1 - u, 22) * (0.9 + 0.7 * Math.sin(a * 4 + seed));
    const groove = Math.sin(a * 11 + wobble(u * 26, a, seed) * 2.2) * 0.045;
    const rad = trunk * (1.12 - 0.34 * u) * (1 + flare + groove);
    const c = mix(mix(BARK_DARK, BARK, clamp(0.55 + groove * 11, 0, 1.2)), MOSS, clamp(1.1 - u * 7 + wobble(a, u * 12, seed) * 0.7, 0, 0.75));
    return [[lean * u + Math.cos(a) * rad, top * u, Math.sin(a) * rad], null, c, 0];
  }, true);
  for (const b of branches) {
    const p = [];
    for (let i = 0; i <= 10; i++) p.push(b.at(i / 10));
    tube(g, p, (u) => trunk * 0.3 * (1.15 - 0.95 * u), bark, { sides: 9, rough: 0.05 });
    const e = p[10], s = b.leaf || 0.07;
    foliage(g, r, { c: [e[0] + b.dx * s * 0.5, e[1] + s * 0.1, -s * 0.9], rad: [s * 1.15, s * 0.78, s * 0.8], n: 800, leafLen: s * 0.22, cols, sway: 0.003 });
    foliage(g, r, { c: [e[0] - b.dx * s * 0.9, e[1] + s * 0.72, -s * 1.2], rad: [s * 0.95, s * 0.6, s * 0.7], n: 550, leafLen: s * 0.22, cols, sway: 0.003 });
  }
  const crown = [[-0.17, 0.02, 0.15], [0.02, 0.05, 0.17], [0.2, 0.0, 0.15], [-0.32, 0.07, 0.13], [0.34, 0.07, 0.13], [0.1, -0.05, 0.09], [-0.09, -0.06, 0.09]];
  for (const [x, y, s] of crown) {
    foliage(g, r, { c: [lean + x, top + y, -0.1], rad: [s, s * 0.62, s * 0.7], n: 1300, leafLen: 0.021, cols, sway: 0.004 });
  }
  return g.build();
}

// ---------------------------------------------------------------- louka

export function petal(g, c, dir, up, len, wid, curl, cIn, cOut, sway, rows = 4) {
  const side = unit(cross(up, dir));
  g.grid(rows, 3, (u, w) => {
    const s = (w - 0.5) * 2, wd = wid * Math.sin(Math.PI * (0.12 + 0.76 * Math.pow(u, 0.8)));
    let p = add(c, dir, len * u);
    p = add(p, up, len * curl * u * u + wd * 0.28 * s * s);
    p = add(p, side, wd * s);
    return [p, null, mix(cIn, cOut, u), sway];
  });
}

function stemTo(g, h, lean, rad, sway, c = '#5c8f34') {
  const k = col(c), pts = [];
  for (let i = 0; i < 10; i++) { const u = i / 9; pts.push([lean * u * u, h * u, 0]); }
  tube(g, pts, (u) => rad * (1.15 - 0.4 * u), (u) => dim(k, 0.55 + 0.5 * u), { sides: 7, sway: (u) => sway * u * u });
}

function bladeLeaf(g, r, y, dx, len, lean, h, sway) {
  const c = dim(pick(GREENS, r), 0.95), x0 = lean * (y / h) ** 2, s = sway * (y / h) ** 2;
  g.grid(8, 3, (u, w) => {
    const q = (w - 0.5) * 2, wd = len * 0.15 * Math.sin(Math.PI * (0.06 + 0.93 * Math.pow(u, 0.7)));
    return [[x0 + dx * len * u, y + len * (0.62 * u - 0.72 * u * u) + Math.abs(q) * wd * 0.3 - q * wd * 0.55, q * wd * 0.85], null, dim(c, 0.62 + 0.5 * u), s];
  });
}

/* Květina: `head` = [x, y] hlavy vůči patě (na ni sedají brouci). Hlava je natočená k divákovi. */
export function flower(r, kind, { h = 0.3, size = 0.06, lean = 0 } = {}) {
  const g = new Geo(), sway = h * 0.03, top = [lean, h, 0];
  stemTo(g, h, lean, size * (kind === 'dandelion' ? 0.09 : 0.075), sway);
  for (const [f, d] of [[0.2, 1], [0.34, -1], [0.52, 1]]) {
    if (kind !== 'dandelion') bladeLeaf(g, r, h * f, d, h * (0.24 - f * 0.15), lean, h, sway);
  }
  const face = unit([lean * 0.6 / h, 0.62, 0.78]);
  const ex = unit(cross([0, 1, 0], face)), ey = cross(face, ex);
  const ring = (a) => [ex[0] * Math.cos(a) + ey[0] * Math.sin(a), ex[1] * Math.cos(a) + ey[1] * Math.sin(a), ex[2] * Math.cos(a) + ey[2] * Math.sin(a)];
  if (kind === 'daisy') {
    const w0 = col('#e9e6d6'), w1 = col('#ffffff'), y0 = col('#f5b91f'), y1 = col('#c97d12');
    for (const [n, k, z] of [[17, 1, 0], [15, 0.92, 0.05]]) {
      for (let i = 0; i < n; i++) petal(g, add(top, face, size * z), ring((i + z * 9 + (r() - 0.5) * 0.3) / n * TAU), face, size * k * (0.93 + 0.12 * r()), size * 0.17, -0.12 + 0.16 * r(), w0, w1, sway);
    }
    blob(g, add(top, face, size * 0.05), [size * 0.29, size * 0.24, size * 0.2], (d) => mix(y1, y0, clamp(0.6 + d[1] * 0.6 + wobble(d[0] * 22, d[1] * 22, d[2] * 22) * 0.4, 0, 1)), { rows: 14, cols: 20, sway });
  } else if (kind === 'poppy') {
    const a0 = col('#1f0708'), a1 = col('#e22a18'), a2 = col('#f4502e');
    for (let i = 0; i < 6; i++) {
      const d = ring((i % 3 + (i > 2 ? 0.5 : 0)) / 3 * TAU + 0.4), up = face, side = unit(cross(up, d)), k = i > 2 ? 0.92 : 1.05;
      g.grid(7, 9, (u, w) => {
        const s = (w - 0.5) * 2, wd = size * 0.92 * k * Math.sin(Math.PI * 0.5 * Math.pow(u, 0.62));
        let p = add(top, d, size * k * (u * (1 - 0.16 * s * s)));
        p = add(p, side, wd * s * 0.82);
        p = add(p, up, size * (0.5 * u * u + 0.06 * Math.sin(s * 7 + i * 2) * u + (i > 2 ? 0.05 : 0)));
        return [p, null, u < 0.2 ? mix(a0, a1, u * 4) : mix(a1, a2, (u - 0.2) * 1.2), sway];
      });
    }
    blob(g, add(top, face, size * 0.16), [size * 0.17, size * 0.17, size * 0.17], col('#3b4a22'), { rows: 8, cols: 12, sway });
    for (let i = 0; i < 26; i++) {
      const d = ring(i * 2.4), p = add(add(top, d, size * (0.2 + 0.12 * r())), face, size * (0.2 + 0.1 * r()));
      blob(g, p, [size * 0.03, size * 0.03, size * 0.03], col('#160d12'), { rows: 4, cols: 5, sway });
    }
  } else if (kind === 'cornflower') {
    const b0 = col('#3a3fb4'), b1 = col('#5f7df0'), v = col('#7a3fae');
    blob(g, add(top, face, -size * 0.2), [size * 0.24, size * 0.3, size * 0.24], (d) => mix(col('#3f5d2b'), col('#7f9a52'), d[1] * 0.5 + 0.5), { rows: 9, cols: 12, sway });
    for (let i = 0; i < 11; i++) {
      const d = unit(add(ring(i / 11 * TAU + r() * 0.2), face, 0.35));
      for (const s of [-0.34, 0, 0.34]) petal(g, add(top, d, size * 0.12), unit(add(d, unit(cross(face, d)), s)), face, size * 0.9, size * 0.12, 0.1, b0, b1, sway, 3);
    }
    for (let i = 0; i < 20; i++) petal(g, top, unit(add(ring(i * 2.4), face, 1.1 + r())), face, size * 0.42, size * 0.035, 0, v, col('#b06ad6'), sway, 3);
  } else if (kind === 'puff') {
    const w = col('#f4f3ea'), n = 190;
    blob(g, top, [size * 0.13, size * 0.13, size * 0.13], col('#8a7c55'), { rows: 7, cols: 9, sway });
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, d = [Math.cos(a) * q, y, Math.sin(a) * q];
      const e = add(top, d, size * 0.8), s = unit(cross(d, [0.3, 1, 0.2])), t = cross(d, s);
      leaf(g, top, d, s, d, size * 0.8, size * 0.006, dim(w, 0.75), sway);
      for (let k = 0; k < 5; k++) {
        const b = k / 5 * TAU, o = unit(add(add([s[0] * Math.cos(b), s[1] * Math.cos(b), s[2] * Math.cos(b)], t, Math.sin(b)), d, 0.7));
        leaf(g, e, o, unit(cross(o, d)), d, size * 0.2, size * 0.011, w, sway);
      }
    }
  } else if (kind === 'dandelion') {
    const y0 = col('#e39a0c'), y1 = col('#ffd52e');
    for (let i = 0; i < 95; i++) {
      const k = Math.sqrt(i / 95), d = unit(add(ring(i * 2.39996), face, 1.7 * (1 - k)));
      petal(g, add(top, d, size * 0.06), d, face, size * (0.62 + 0.38 * k), size * 0.065, 0.05, y0, y1, sway, 3);
    }
  } else if (kind === 'clover') {
    const p0 = col('#a8407e'), p1 = col('#f0a6d2');
    for (let i = 0; i < 120; i++) {
      const y = 1 - 1.6 * (i + 0.5) / 120, q = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996, d = [Math.cos(a) * q, y, Math.sin(a) * q];
      leaf(g, add(top, d, size * 0.3), unit([d[0], d[1] + 0.5, d[2]]), unit(cross(d, [0.2, 1, 0.1])), d, size * 0.48, size * 0.075, mix(p0, p1, clamp(0.5 + y * 0.6, 0, 1)), sway, p1);
    }
  } else if (kind === 'bell') {
    const b0 = col('#4a3bb0'), b1 = col('#8f86ee');
    for (let i = 0; i < 5; i++) {
      const u = 0.5 + 0.11 * i, sd = i % 2 ? 1 : -1, c = [lean * u * u + sd * size * 0.75, h * u, size * 0.2], q = size * (0.62 - 0.05 * i);
      tube(g, [[lean * u * u, h * u, 0], [lean * u * u + sd * size * 0.45, h * u + size * 0.25, size * 0.1], [c[0], c[1] + size * 0.08, c[2]]], size * 0.028, col('#5c8f34'), { sides: 5, sway: () => sway * u * u });
      g.grid(8, 20, (t, w) => {
        const a = w * TAU, rad = q * (0.2 + 0.36 * Math.pow(t, 0.5) + 0.32 * Math.pow(t, 5) * (1 + 0.4 * Math.cos(a * 5)));
        return [[c[0] + Math.cos(a) * rad + sd * q * 0.25 * t, c[1] - q * 1.25 * t, c[2] + Math.sin(a) * rad], null, mix(b0, b1, t), sway * u * u];
      }, true);
    }
  }
  return g.build();
}

/* Stéblo s listy; `leaves` = [{y, dx, len}], na špičky skáče kobylka (viz leafSeat). */
export function stalk(r, { h = 0.34, lean = 0.02, leaves = [] } = {}) {
  const g = new Geo();
  stemTo(g, h, lean, 0.0052, h * 0.012, '#6d9a3a');
  for (const l of leaves) bladeLeaf(g, r, l.y, l.dx, l.len, lean, h, h * 0.012);
  for (let i = 0; i < 26; i++) {
    const u = 0.8 + 0.2 * i / 25, a = i * 2.4;
    leaf(g, [lean * u * u, h * u, 0], unit([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]), [Math.sin(a), 0, -Math.cos(a)], unit([Math.cos(a), 0.4, Math.sin(a)]), h * 0.055, h * 0.009, col('#c2b46a'), h * 0.012);
  }
  return g.build();
}
export function leafSeat(l, h, lean) {       // hřbet listu, kde se dá sedět
  const u = 0.42;
  return [lean * (l.y / h) ** 2 + l.dx * l.len * u, l.y + l.len * (0.62 * u - 0.72 * u * u)];
}

export function strawberry(r, { size = 0.13 } = {}) {
  const g = new Geo(), red = col('#d8231c'), seedC = col('#f2c75a');
  for (let k = 0; k < 9; k++) {
    const a = (k + r() * 0.4) / 9 * TAU, len = size * (0.65 + 0.35 * r()), c = dim(pick(GREENS, r), 0.9 + 0.3 * r());
    const e = [Math.cos(a) * len * 0.72, len * (0.62 + 0.3 * r()), Math.sin(a) * len * 0.5];
    tube(g, [[0, 0, 0], [e[0] * 0.4, e[1] * 0.75, e[2] * 0.4], e], size * 0.011, dim(c, 0.7), { sides: 5, sway: (u) => size * 0.02 * u });
    for (const s of [-1, 0, 1]) {
      const b = a + s * 1.05, d = unit([Math.cos(b), -0.1 + 0.1 * r(), Math.sin(b) * 0.8]);
      petal(g, e, d, [0, 1, 0], size * 0.36, size * 0.16, -0.25, dim(c, 0.75), c, size * 0.02, 5);
    }
  }
  for (const [x, z, k] of [[-0.42, 0.42, 1], [0.38, 0.5, 0.9], [0.08, 0.62, 1.1]]) {
    const q = size * 0.15 * k, c = [x * size, q * 1.15, z * size];
    tube(g, [[x * size * 0.3, size * 0.55, z * size * 0.5], [c[0] * 0.8, size * 0.5, c[2] * 0.9], [c[0], q * 2.1, c[2]]], size * 0.01, GREENS[1], { sides: 5 });
    g.grid(12, 18, (u, w) => {
      const a = w * TAU, rad = q * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.75);
      const dot = Math.sin(a * 7 + Math.floor(u * 9) * 1.6) > 0.93 && u > 0.12;
      return [[c[0] + Math.cos(a) * rad, c[1] + q * (1 - 2.1 * u), c[2] + Math.sin(a) * rad], null, dot ? seedC : mix(red, dim(red, 0.55), u * 0.5), 0];
    }, true);
    for (let i = 0; i < 6; i++) leaf(g, [c[0], c[1] + q, c[2]], unit([Math.cos(i * 1.05), -0.15, Math.sin(i * 1.05)]), [Math.sin(i * 1.05), 0, -Math.cos(i * 1.05)], [0, 1, 0.3], q * 0.85, q * 0.2, GREENS[2], 0);
  }
  return g.build();
}

/* Trs širokých stébel — v broučím světě vysoký jako strom. */
export function reeds(r, { h = 0.3, n = 12, spread = 0.09, cols = GREENS } = {}) {
  const g = new Geo();
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * spread, z = (r() - 0.5) * spread * 0.5, hh = h * (0.55 + 0.5 * r()), lean = (r() - 0.5) * 0.9 + x / spread * 0.8;
    const c = dim(pick(cols, r), 0.8 + 0.4 * r()), a = lean > 0 ? 0 : Math.PI, wd = hh * 0.034;
    g.grid(10, 3, (u, w) => {
      const s = (w - 0.5) * 2, b = Math.abs(lean) * hh * u * u * 0.6;
      return [[x + Math.cos(a) * b + s * wd * Math.pow(1 - u, 0.6), hh * u * (1 - 0.22 * Math.abs(lean) * u), z + Math.abs(s) * -wd * 0.7], null,
              mix(dim(c, 0.4), mix(c, [0.6, 0.75, 0.22], 0.3), u), hh * 0.035 * u * u];
    });
  }
  return g.build();
}

export function cloverLeaf(r, { size = 0.03 } = {}) {
  const g = new Geo();
  for (let k = 0; k < 3; k++) {
    const x = (r() - 0.5) * size * 2.6, z = (r() - 0.5) * size * 2, y = size * (0.7 + r() * 0.9), c = dim(pick(DEEP, r), 1 + r() * 0.5);
    tube(g, [[x * 0.6, 0, z], [x, y, z]], size * 0.035, c, { sides: 4 });
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * TAU + k;
      petal(g, [x, y, z], unit([Math.cos(a), 0.12, Math.sin(a)]), [0, 1, 0], size * 0.62, size * 0.32, 0, mix(c, [0.6, 0.75, 0.5], 0.25), c, 0, 4);
    }
  }
  return g.build();
}

// ---------------------------------------------------------------- umístění a pečení

/* Posadí geometrii na řádek země. `at` = {x, row, ry, flip, tilt, grow} */
export function seat(mesh, at, W, H, depthScale) {
  const s = H * depthScale(at.row) * (at.scale || 1);
  mesh.position.set(at.x * W, -at.row * H, depthOf(at.row, H));
  mesh.rotation.set(at.tilt == null ? TILT : at.tilt, at.ry || 0, 0);
  mesh.scale.set(s * (at.flip ? -1 : 1), s, s);
  return mesh;
}

/* Kde na obrazovce je bod [x, y] nebo [x, y, z] věci posazené na `at` (podíly plátna) — hlava květu, list, větev. */
export function onScreen(at, p, aspect, depthScale) {
  const s = depthScale(at.row) * (at.scale || 1), tilt = at.tilt == null ? TILT : at.tilt;
  return { x: at.x + p[0] * s * (at.flip ? -1 : 1) * aspect, y: at.row - (p[1] * Math.cos(tilt) - (p[2] || 0) * Math.sin(tilt)) * s };
}

/* Slunce se stínem přes celou zem; `dir` je směr z definice scény (lighting.sun.position). */
export function shadowSun(light, dir, W, H, size) {
  const d = unit(dir);
  const far = 4.4 * H, mid = depthOf(0.75, H);
  light.target.position.set(W / 2, -H * 0.75, mid);
  light.position.set(W / 2 + d[0] * far, -H * 0.75 + d[1] * far, mid + d[2] * far);
  light.castShadow = true;
  const c = light.shadow.camera;
  c.left = -W * 0.68; c.right = W * 0.68; c.top = 1.7 * H; c.bottom = -1.7 * H; c.near = 0.2 * H; c.far = 10 * H;
  c.updateProjectionMatrix();
  light.shadow.mapSize.set(size, size);
  light.shadow.bias = -0.0008;
  light.shadow.normalBias = 2;
  light.shadow.radius = 3;
}

/* Zem jako nakloněná rovina, která jen ukazuje stíny. */
export function ground(W, H, opacity = 0.34, shade = 0x0b1a08, y0 = 0.46) {
  const g = new THREE.BufferGeometry();
  const y1 = 1.12, x0 = -0.1 * W, x1 = 1.1 * W;
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    x0, -y0 * H, depthOf(y0, H), x1, -y0 * H, depthOf(y0, H), x0, -y1 * H, depthOf(y1, H), x1, -y1 * H, depthOf(y1, H)], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  const m = new THREE.Mesh(g, new THREE.ShadowMaterial({ color: shade, opacity, fog: false, depthWrite: false, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}

/* Světelná síťka na dně: rovina země od řádku `from`, vzor se do dálky zmenšuje jako věci na ní. */
export function causticFloor(W, H, from, strength) {
  const g = new THREE.BufferGeometry(), y1 = 1.05;
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, -from * H, depthOf(from, H), W, -from * H, depthOf(from, H), 0, -y1 * H, depthOf(y1, H), W, -y1 * H, depthOf(y1, H)], 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { wind, size: { value: new THREE.Vector2(W, H) }, from: { value: from } },
    vertexShader: 'varying vec2 spot; void main() { spot = vec2(position.x, -position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float wind; uniform vec2 size; uniform float from; varying vec2 spot; ${CAUSTIC}
      void main() {
        float row = spot.y / size.y, s = 0.35 + 0.65 * pow(clamp((row - 0.44) / 0.56, 0.0, 1.0), 1.6);
        float net = caustic(vec2((spot.x - size.x * 0.5) / (size.y * s) * 2.1, 3.4 / s), wind);
        gl_FragColor = vec4(0.86, 1.0, 0.98, net * ${strength.toFixed(2)} * smoothstep(from, from + 0.16, row));
      }`,
  }));
  m.renderOrder = -1;
  return m;
}

/* Jednorázové vykreslení nehybné části krajiny do plátna s průhledným pozadím.
   `fill(scene, place, material)` přidá věci. Bez WebGL vrátí null a zůstane malovaný podklad. */
export function bake({ W, H, dpr, lighting, fog, fill, shadow = 0.34, shade, from, depthScale }) {
  const canvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch (e) { return null; }
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  renderer.setClearAlpha(0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, W, 0, -H, -20000, 20000);
  if (fog) scene.fog = new THREE.Fog(fog.color, -depthOf(fog.near, H), -depthOf(fog.far, H));
  const { hemi, sun, fill: side } = lighting;
  scene.add(new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity));
  const key = new THREE.DirectionalLight(sun.color, sun.intensity);
  shadowSun(key, sun.position, W, H, Math.min(LITE ? 2048 : 4096, renderer.capabilities.maxTextureSize));
  scene.add(key, key.target);
  const f = new THREE.DirectionalLight(side.color, side.intensity);
  f.position.set(...side.position);
  scene.add(f);
  scene.add(ground(W, H, shadow, shade, from));
  const mat = material();
  const place = (geometry, at, cast = true) => {
    const m = seat(new THREE.Mesh(geometry, mat), at, W, H, depthScale);
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  fill(scene, place, mat);
  renderer.render(scene, camera);
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  out.getContext('2d').drawImage(canvas, 0, 0);
  scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

/* Hustý porost: jedna geometrie na mnoha místech [{x, row, scale, tone, ry}] jedním tahem. */
export function herd(geometry, mat, n) {
  const m = new THREE.InstancedMesh(geometry, mat, n);
  m.frustumCulled = false;
  return m;
}
const _o = new THREE.Object3D(), _t = new THREE.Color();
export function plant(mesh, spots, W, H, depthScale, grow = 1) {
  spots.forEach((s, i) => {
    seat(_o, s, W, H, depthScale);
    _o.scale.multiplyScalar(Math.max(1e-3, grow));
    _o.updateMatrix();
    mesh.setMatrixAt(i, _o.matrix);
    const t = s.tone || [1, 1, 1];
    mesh.setColorAt(i, _t.setRGB(t[0], t[1], t[2]));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
}
export function scatter(scene, mat, variants, spots, W, H, depthScale, cast = false) {
  variants.forEach((geometry, v) => {
    const lot = spots.filter((_, i) => i % variants.length === v);
    if (!lot.length) return;
    const m = herd(geometry, mat, lot.length);
    plant(m, lot, W, H, depthScale);
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
  });
}
