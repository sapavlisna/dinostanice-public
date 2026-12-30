/* Plameny a kouř raket, jiskry komety a prach na Měsíci ve 3D vrstvě: čtverečky otočené k divákovi, všechny jedním tahem.

   Kouř se řídí hloubkou jako ostatní věci, takže se valí za raketou, která stojí blíž.
   Plamen světlo přičítá, kouř překrývá — obojí zvládne jedno míchání s předem
   vynásobenou průhledností (oheň má krytí skoro nula). */

import * as THREE from './vendor/three.module.min.js';
import { LITE, makeCanvas } from './backdrops/landscape.js';

const MAX = LITE ? 130 : 340;
const JETS = 90;                 // tryskající plamen se skládá každý snímek znovu
const puffs = [];
let mesh = null, jets = [], clock = 0;

function cloudMap() {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, q = 34 * Math.sqrt(i / 26), x = 64 + Math.cos(a) * q, y = 64 + Math.sin(a) * q, r = 14 + (i * 7) % 13;
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgba(255,255,255,0.62)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

function build() {
  const g = new THREE.InstancedBufferGeometry(), n = MAX + JETS;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, size] of [['at', 3], ['shape', 3], ['tint', 4], ['kind', 1]]) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
  }
  mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { map: { value: cloudMap() } }, transparent: true, depthWrite: false, premultipliedAlpha: true,
    vertexShader: `attribute vec3 at; attribute vec3 shape; attribute vec4 tint; attribute float kind;
      varying vec2 spot; varying vec4 paint; varying float type;
      void main() {
        spot = position.xy; paint = tint; type = kind;
        vec2 p = position.xy * shape.xy;
        float c = cos(shape.z), s = sin(shape.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(at + vec3(p.x * c - p.y * s, p.x * s + p.y * c, 0.0), 1.0);
      }`,
    // kouř: textura se světlejším vrškem; oheň: měkké jádro, které se jen přičítá
    fragmentShader: `uniform sampler2D map; varying vec2 spot; varying vec4 paint; varying float type;
      void main() {
        if (type > 0.5) {
          float d = max(0.0, 1.0 - length(spot)), k = d * d * (3.0 - 2.0 * d) * paint.a;
          gl_FragColor = vec4(paint.rgb * k, k * 0.12);
        } else {
          float a = texture2D(map, spot * 0.5 + 0.5).a * smoothstep(1.0, 0.75, length(spot)) * paint.a;
          gl_FragColor = vec4(paint.rgb * (0.80 + 0.34 * spot.y) * a, a);
        }
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
}

export function attach(scene) {
  if (!mesh) build();
  if (mesh.parent !== scene) scene.add(mesh);
}

/* Co z motoru jde tenhle snímek. `x`, `y`, `z` je pata rakety ve světě (pixely, +Y nahoru),
   `jets` ústí trysek, ze kterých šlehá plamen,
   `angle` směr letu od svislice, `size` výška rakety, `ground` výška země pod ní (null = není),
   `burn` síla plamene, `puff` pára před startem. */
export function exhaust({ x, y, z, jets: from, angle, size, ground, burn, puff }, dt) {
  const dx = Math.sin(angle), dy = -Math.cos(angle);        // kam plamen míří
  if (burn > 0) {
    const flick = 0.9 + 0.1 * Math.sin(clock * 47 + x) + 0.06 * Math.sin(clock * 83), room = ground == null ? 9 : Math.max(0.12, (y - ground) / size + 0.03);
    const thin = from.length > 1 ? 0.62 : 1, long = Math.min(room + 0.06, 0.62 * burn * flick * (0.4 + 0.6 * thin));
    for (const n of from) {
      const jet = (len, wide, rgb, a) => jets.push({ x: n.x + dx * size * len * 0.78, y: n.y + dy * size * len * 0.78, z: n.z + 2, w: size * wide * thin, h: size * len, rot: angle, rgb, a });
      jet(long, 0.150, [1.0, 0.36, 0.08], 0.95 * burn);
      jet(long * 0.74, 0.105, [1.0, 0.68, 0.20], 1.0);
      jet(long * 0.46, 0.066, [1.0, 0.95, 0.75], 1.0);
    }
    jets.push({ x: x + dx * size * 0.1, y: y + dy * size * 0.1, z: z + 3, w: size * 0.50 * flick, h: size * 0.50 * flick, rot: 0, rgb: [1.0, 0.55, 0.22], a: 0.34 * burn });
    if (room < 1.1) {
      const k = burn * (1 - room / 1.1);          // odlesk plamene na rampě
      jets.push({ x, y: ground, z: z + 1, w: size * 0.75, h: size * 0.15, rot: 0, rgb: [1.0, 0.58, 0.24], a: 0.75 * k });
    }
  }
  const rate = (LITE ? 0.5 : 1) * dt;
  const near = ground == null ? 0 : Math.max(0, 1 - (y - ground) / (size * 1.5));
  let n = burn > 0 ? (near > 0 ? 58 * near : 0) * burn * rate : 0;
  for (n += Math.random(); n >= 1; n--) {         // u země se kouř válí do stran
    const s = Math.random() < 0.5 ? -1 : 1, v = 0.35 + 0.65 * Math.random();
    smoke({ x: x + s * size * 0.10, y: ground + size * 0.05, z: z + (Math.random() * 0.7 - 0.28) * size, vx: s * size * 0.62 * v, vy: size * 0.10 * Math.random(),
            r: size * 0.075, grow: size * 0.12, life: 2.2 + 1.8 * Math.random(), hot: 0.8 });
  }
  n = burn > 0 ? 15 * burn * rate : 0;
  for (n += Math.random(); n >= 1; n--) {         // stopa za letící raketou
    smoke({ x: x + dx * size * 0.45, y: Math.max(ground == null ? -1e9 : ground, y + dy * size * 0.45), z: z - 4, vx: dx * size * 0.12 + (Math.random() - 0.5) * size * 0.06, vy: dy * size * 0.12,
            r: size * 0.055, grow: size * 0.055, life: 1.5 + Math.random(), hot: 0.55, a: 0.5 });
  }
  n = puff > 0 ? 16 * puff * rate : 0;
  for (n += Math.random(); n >= 1; n--) {
    const s = Math.random() < 0.5 ? -1 : 1;
    smoke({ x: x + s * size * 0.08, y: y - size * 0.02, z: z + size * 0.2, vx: s * size * (0.10 + 0.16 * Math.random()), vy: size * 0.02,
            r: size * 0.045, grow: size * 0.09, life: 1.1 + 0.7 * Math.random(), hot: 0, a: 0.55 });
  }
}

/* Měkký světelný kotouč na jeden snímek. */
export function glow({ x, y, z, r, rgb, a }) { jets.push({ x, y, z, w: r, h: r, rot: 0, rgb, a }); }

/* Jiskry trousící se z ohonu; `at(u, v)` dá místo v ohonu (u 0 hlava, 1 konec; v −1..1). */
export function sparks({ rate, long, high, at }, dt) {
  for (let n = rate * (LITE ? 0.4 : 1) * dt + Math.random(); n >= 1; n--) {
    const p = at(Math.random(), Math.random() * 2 - 1), k = Math.random();
    smoke({ x: p.x, y: p.y, z: p.z - 6 + 12 * Math.random(), vx: -long * 0.10 * k, vy: (Math.random() - 0.5) * high * 0.18,
            r: high * (0.018 + 0.030 * k * k), grow: 0, life: 1.0 + 1.5 * Math.random(), hot: 0, a: 1, star: k < 0.3 ? [0.75, 0.88, 1.0] : [1.0, 0.80, 0.42] });
  }
}

/* Obláček prachu při dopadu. */
export function thud({ x, y, z, size }) {
  for (let i = 0; i < (LITE ? 4 : 9); i++) {
    const s = i % 2 ? 1 : -1, v = 0.4 + 0.6 * Math.random();
    smoke({ x: x + s * size * 0.12, y: y + size * 0.02, z: z + size * (0.10 + 0.15 * Math.random()), vx: s * size * 0.42 * v, vy: size * 0.10 * Math.random(),
            r: size * 0.035, grow: size * 0.055, life: 0.9 + 0.7 * Math.random(), hot: 0, a: 0.42 });
  }
}

function smoke(p) {
  if (puffs.length >= MAX) puffs.shift();
  puffs.push({ a: 0.85, rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.7, age: 0, ...p });
}

export function clear() { puffs.length = 0; jets = []; }

export function update(dt) {
  if (!mesh) return;
  clock += dt;
  const { at, shape, tint, kind } = mesh.geometry.attributes;
  let i = 0;
  const put = (p, w, h, rot, rgb, a, type) => {
    at.setXYZ(i, p.x, p.y, p.z); shape.setXYZ(i, w, h, rot); tint.setXYZW(i, rgb[0], rgb[1], rgb[2], a); kind.setX(i, type);
    i++;
  };
  for (let k = puffs.length - 1; k >= 0; k--) {
    const p = puffs[k];
    p.age += dt;
    if (p.age >= p.life) { puffs.splice(k, 1); continue; }
    const drag = Math.exp(-1.5 * dt);
    p.vx *= drag; p.vy *= drag;
    p.x += p.vx * dt; p.y += (p.vy + p.grow * 0.22) * dt;
    p.rot += p.spin * dt;
  }
  puffs.sort((p, q) => p.z - q.z);
  for (const p of puffs) {
    const u = p.age / p.life, r = p.r + p.grow * Math.sqrt(p.age) * 1.3, heat = p.hot * Math.max(0, 1 - p.age * 1.7);
    if (p.star) { const b = Math.min(1, u * 8) * (1 - u) * (0.65 + 0.35 * Math.sin(p.age * 17 + p.rot * 5)); put(p, r * 2.4, r * 2.4, 0, p.star, b, 1); continue; }
    const rgb = [0.97 + 0.03 * heat, 0.90 - 0.16 * heat, 0.95 - 0.55 * heat];
    put(p, r, r, p.rot, rgb, p.a * Math.min(1, u * 9) * (1 - u) * (1 - u * 0.3), 0);
  }
  for (const j of jets.slice(0, JETS)) put(j, j.w, j.h, j.rot, j.rgb, j.a, 1);
  jets = [];
  mesh.geometry.instanceCount = i;
  mesh.visible = i > 0;
  for (const b of [at, shape, tint, kind]) b.needsUpdate = true;
}
