/* Výbuch sopky v křídové laguně. Všechno se počítá z času scény, nic se nepamatuje:
   jednou za CYCLE vteřin (pokaždé jindy) sopka zaduní, vychrlí lávu a popel a zase vychladne. */

import { LITE, clamp, lerp, mix, rgba } from './landscape.js';

const CYCLE = 170, RUMBLE = 6, SPOUT = 17, COOL = 16, LEN = RUMBLE + SPOUT + COOL;
const BOMBS = LITE ? 60 : 170, ASH = LITE ? 26 : 64;
const HOT = [255, 238, 150], WARM = [255, 140, 36], DULL = [168, 34, 14];

const hash = (n, k) => { const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const ease = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };

/* Co sopka v čase `t` dělá: `u` = vteřiny od prvního zadunění, `power` síla chrlení,
   `heat` jak moc svítí láva. Mimo výbuch null. */
export function eruptionAt(t) {
  const n = Math.floor(t / CYCLE), u = t - n * CYCLE - 40 - hash(n, 1) * (CYCLE - 40 - LEN);
  if (u < 0 || u > LEN) return null;
  const s = u - RUMBLE;
  const power = s < 0 ? 0 : ease(s / 0.4) * (1 - ease((s - SPOUT + 4) / 4)) * (0.72 + 0.28 * Math.sin(s * 1.9 + hash(n, 2) * 6));
  const heat = s < 0 ? 0.45 * ease(u / RUMBLE) * (0.8 + 0.2 * Math.sin(u * 9)) : lerp(0.45, 1, ease(s / 0.5)) * (1 - ease((s - SPOUT) / COOL));
  return { n, u, s, power, heat };
}

/* Popel stoupá za sopkou, volá se před ní. `at` = {x, y} kráteru v podílech obrazovky. */
export function drawAsh(ctx, W, H, E, at, puff, night) {
  const x0 = at.x * W, y0 = at.y * H;
  ctx.save();
  for (let i = 0; i < ASH; i++) {
    const born = i / ASH * (SPOUT - 1), age = E.s - born, life = 11 + 5 * hash(i, 3);
    if (age <= 0 || age > life) continue;
    const rise = 1 - Math.exp(-age / 2.2), side = hash(i, 4) - 0.5, r = H * (0.028 + 0.105 * rise) * (0.75 + 0.6 * hash(i, 5));
    const x = x0 + side * H * (0.05 + 0.34 * rise * rise) + W * 0.013 * age * rise, y = y0 - H * (0.02 + 0.135 * rise + 0.05 * hash(i, 6) * rise);
    ctx.globalAlpha = Math.min(1, age * 3) * Math.pow(1 - age / life, 0.8) * 0.85;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(hash(i, 7) * 6.28 + age * 0.12 * (side < 0 ? -1 : 1));
    ctx.drawImage(puff, -r, -r, 2 * r, 2 * r);
    ctx.restore();
  }
  // popel zespodu osvětluje láva
  ctx.globalCompositeOperation = 'lighter';
  const R = H * (0.12 + 0.12 * E.power) * (night ? 1 : 0.6), g = ctx.createRadialGradient(x0, y0, 0, x0, y0, R), a = E.heat * (night ? 0.85 : 0.6);
  ctx.globalAlpha = 1;
  g.addColorStop(0, rgba(WARM, a)); g.addColorStop(0.45, rgba([255, 90, 30], a * (night ? 0.32 : 0.12))); g.addColorStop(1, 'rgba(255,70,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x0, y0, R, 0, Math.PI * 2); ctx.fill();
  // blesk v popelu
  const beat = Math.floor(E.s / 1.7), f = E.s - beat * 1.7;
  if (E.power > 0.2 && beat > 0 && f < 0.22 && hash(beat + E.n * 31, 8) < 0.6) {
    ctx.strokeStyle = `rgba(225,232,255,${0.9 - f * 3.6})`;
    ctx.lineWidth = Math.max(1, H * 0.0022);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let x = x0 + (hash(beat, 9) - 0.35) * H * 0.22, y = y0 - H * 0.15;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (hash(beat * 7 + k, 10) - 0.5) * H * 0.045; y += H * 0.019; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
}

/* Láva na svazích a chrlené kusy, volá se po sopce. `streams` = body pramenů v podílech
   obrazovky, `slope(dx)` = o kolik výšek obrazovky je svah ve vodorovné vzdálenosti `dx` pod kráterem. */
export function drawLava(ctx, W, H, E, at, streams, slope) {
  ctx.save();
  ctx.lineCap = 'round';
  const run = ease((E.s + 1) / 7);
  for (const path of streams) {
    const last = Math.max(1, Math.round((path.length - 1) * run));
    for (const [wide, col, a] of [[0.030, [255, 80, 20], 0.16], [0.012, WARM, 0.75], [0.005, HOT, 0.9]]) {
      if (E.s < -1) break;
      ctx.strokeStyle = rgba(mix(DULL, col, E.heat), 1);
      for (let i = 1; i <= last; i++) {
        const v = i / path.length, wave = 0.72 + 0.28 * Math.sin(v * 26 - E.s * 5);
        ctx.globalAlpha = a * wave * E.heat * (1 - 0.35 * v);
        ctx.lineWidth = H * wide * (1 - 0.45 * v);
        ctx.beginPath(); ctx.moveTo(path[i - 1].x * W, path[i - 1].y * H); ctx.lineTo(path[i].x * W, path[i].y * H); ctx.stroke();
      }
    }
  }
  const x0 = at.x * W, y0 = at.y * H, G = 0.17;          // tíha ve výškách obrazovky za s²
  if (E.power > 0) {                                     // chuchvalec žhavé lávy v kráteru
    const R = H * 0.05 * (0.7 + 0.5 * E.power), g = ctx.createRadialGradient(x0, y0 - R * 0.3, 0, x0, y0 - R * 0.3, R);
    g.addColorStop(0, rgba(HOT, 0.95 * E.power)); g.addColorStop(0.4, rgba(WARM, 0.6 * E.power)); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x0, y0 - R * 0.3, R, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < BOMBS; i++) {
    // každý kus vyletí třikrát za výbuch, pokaždé jinam
    const gap = SPOUT / 3, first = hash(i, 11) * gap, lap = Math.floor((E.s - first) / gap);
    const age = E.s - first - lap * gap, k = i + 1000 * lap;
    if (E.s < first || lap > 2 || age > 3.4) continue;
    const up = 0.10 + 0.115 * hash(k, 12), side = (hash(k, 13) + hash(k, 14) - 1) * 0.125;
    const spot = (s) => [side * s, up * s - G * s * s / 2];
    const [dx, dy] = spot(age);
    // dopadne na svah, dál od něj zhasne dřív, než by spadl do pralesa
    if (dy < -Math.min(0.12, slope(Math.abs(dx))) * (0.35 + 0.6 * hash(k, 15))) continue;
    const [px, py] = spot(Math.max(0, age - 0.13)), cold = age / 3.4;
    ctx.globalAlpha = 1 - cold * cold * 0.5;
    ctx.strokeStyle = rgba(cold < 0.4 ? mix(HOT, WARM, cold / 0.4) : mix(WARM, DULL, (cold - 0.4) / 0.6), 1);
    ctx.lineWidth = H * (0.0022 + 0.0042 * hash(k, 16) * hash(k, 17));
    ctx.beginPath(); ctx.moveTo(x0 + px * H, y0 - py * H); ctx.lineTo(x0 + dx * H, y0 - dy * H); ctx.stroke();
  }
  ctx.restore();
}

/* Záře na vodě a na břehu; `y` = hladina pod sopkou. */
export function drawGlow(ctx, W, H, E, at, top, bottom, night) {
  const a = E.heat * (night ? 0.42 : 0.16) * (0.85 + 0.15 * Math.sin(E.u * 7));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const x = at.x * W, y = top * H, h = (bottom - top) * H;
  ctx.translate(x, y);
  ctx.scale(1, h / (W * 0.16));
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.16);
  g.addColorStop(0, rgba([255, 120, 40], a)); g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-W * 0.16, 0, W * 0.32, W * 0.16);
  ctx.restore();
}
