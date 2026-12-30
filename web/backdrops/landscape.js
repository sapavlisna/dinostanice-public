/* Společné malířské nástroje krajin: perspektiva, šum, obloha, mraky a země.
   Louka i les z nich skládají pozadí, před které kit3d.js staví 3D věci. */

export const HORIZON = 0.44;

export function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
export function lerp(a, b, k) { return a + (b - a) * k; }
export function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
export function mix(a, b, k) {
  return [Math.round(lerp(a[0], b[0], k)), Math.round(lerp(a[1], b[1], k)),
          Math.round(lerp(a[2], b[2], k))];
}

/* Násobek velikosti podle řádku země: 0,35 na obzoru, 1 u spodního okraje. */
export function depthScale(yFrac) {
  const y = clamp(yFrac, 0, 1);
  if (y <= HORIZON) {
    const k = 1 - y / HORIZON;
    return 0.35 - 0.05 * k * k;
  }
  return 0.35 + 0.65 * Math.pow((y - HORIZON) / (1 - HORIZON), 1.6);
}

export function waveFn(rand, octaves, baseFreq, persistence) {
  const parts = []; let f = baseFreq, a = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    parts.push([f, a, rand() * Math.PI * 2]);
    norm += a; f *= 2.13; a *= persistence;
  }
  return function (x) {
    let s = 0;
    for (let j = 0; j < parts.length; j++) s += parts[j][1] * Math.sin(x * parts[j][0] + parts[j][2]);
    return s / norm;
  };
}

/* Odlehčený režim pro prohlížeč v televizi: má málo paměti a slabou grafiku, plná scéna
   ho shodí. `?lite=1` ho zapne kdekoli, `?lite=0` vypne. */
const TV = /SmartTV|SMART-TV|NetCast|Web0S/i;
export const LITE = typeof location !== 'undefined' && (/[?&]lite=1/.test(location.search)
  || (TV.test(navigator.userAgent) && !/[?&]lite=0/.test(location.search)));

/* Bodů plátna na jeden bod stránky. */
export function pixelRatio() {
  const own = Math.min(window.devicePixelRatio || 1, 2);
  return LITE ? Math.min(own, 1280 / window.innerWidth) : own;
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* `C` = {top, mid, low, haze, ground}, `sun` = {x, y} v podílech plátna */
export function sky(W, H, C, sun) {
  const c = makeCanvas(W, H * 0.62), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H * HORIZON);
  grad.addColorStop(0.00, rgba(C.top, 1));
  grad.addColorStop(0.42, rgba(C.mid, 1));
  grad.addColorStop(0.80, rgba(C.low, 1));
  grad.addColorStop(1.00, rgba(C.haze, 1));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H * HORIZON + 2);
  const sx = W * sun.x, sy = H * sun.y, sr = H * 0.30;
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, sr);
  glow.addColorStop(0.00, 'rgba(255,250,226,0.95)');
  glow.addColorStop(0.10, 'rgba(255,244,206,0.55)');
  glow.addColorStop(0.45, 'rgba(255,236,196,0.16)');
  glow.addColorStop(1.00, 'rgba(255,236,196,0)');
  g.fillStyle = glow;
  g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,253,240,0.92)';
  g.beginPath(); g.arc(sx, sy, H * 0.028, 0, Math.PI * 2); g.fill();
  g.fillStyle = rgba(mix(C.haze, C.ground, 0.5), 1);
  g.fillRect(0, H * HORIZON, W, H * 0.2);
  return { canvas: c, sunX: sx, sunY: sy };
}

export function clouds(W, H, rand, o) {
  const y0 = Math.round(H * o.band[0]);
  const c = makeCanvas(W, H * (o.band[1] - o.band[0])), g = c.getContext('2d');
  g.translate(0, -y0);
  for (let i = 0; i < o.count; i++) {
    const cx = rand() * W;
    const cy = H * (o.y0 + rand() * (o.y1 - o.y0));
    const cw = H * o.size * (0.6 + rand() * 0.9);
    const ch = cw * (o.flat ? 0.14 : 0.30) * (0.7 + rand() * 0.6);
    const puffs = o.flat ? 7 : 9;
    const seeds = [];
    for (let j = 0; j < puffs; j++) {
      const u = j / (puffs - 1) - 0.5;
      const bulge = Math.cos(u * Math.PI) * 0.9 + 0.1;
      seeds.push([u * cw * (0.9 + rand() * 0.3), -ch * bulge * (0.4 + rand() * 0.5),
                  ch * (0.55 + bulge * 0.7) * (0.8 + rand() * 0.4)]);
    }
    const reps = [0];
    if (cx > W - cw) reps.push(-W);
    if (cx < cw) reps.push(W);
    for (const rp of reps) {
      for (let j = 0; j < puffs; j++) {
        const px = cx + rp + seeds[j][0], py = cy + seeds[j][1], pr = seeds[j][2];
        const gr = g.createRadialGradient(0, -pr * 0.2, pr * 0.1, 0, 0, pr);
        gr.addColorStop(0, 'rgba(255,255,255,' + o.alpha + ')');
        gr.addColorStop(0.55, 'rgba(250,252,255,' + o.alpha * 0.55 + ')');
        gr.addColorStop(1, 'rgba(250,252,255,0)');
        g.save();
        g.translate(px, py);
        if (o.flat) g.scale(2.6, 0.55);
        g.fillStyle = gr;
        g.beginPath(); g.arc(0, 0, pr, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      // šedomodré spodky, ať mráček má objem
      if (!o.flat) {
        for (let j = 1; j < puffs - 1; j += 2) {
          const px = cx + rp + seeds[j][0], py = cy + seeds[j][1] + seeds[j][2] * 0.5, pr = seeds[j][2] * 0.7;
          const gr = g.createRadialGradient(px, py, pr * 0.1, px, py, pr);
          gr.addColorStop(0, 'rgba(150,176,206,' + o.alpha * 0.22 + ')');
          gr.addColorStop(1, 'rgba(150,176,206,0)');
          g.fillStyle = gr;
          g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
        }
      }
    }
  }
  return { canvas: c, y0: y0 };
}

export function drawClouds(ctx, W, t, layer, speed) {
  // na celé body displeje, jinak je mezi oběma kopiemi vidět svislý šev
  const dpr = pixelRatio(), o = Math.round((t * W * speed) % W * dpr) / dpr;
  ctx.drawImage(layer.canvas, -o, layer.y0);
  ctx.drawImage(layer.canvas, W - o, layer.y0);
}

/* Hřeben kopců: `R` = {w: šum, h, base, col}; barvu určuje volající i s oparem. */
export function ridge(g, W, R) {
  g.beginPath();
  g.moveTo(0, R.base);
  for (let x = 0; x <= W; x += 3) {
    const n = 1 - Math.abs(R.w(x));
    g.lineTo(x, R.base - R.h * (0.25 + 0.75 * n * n));
  }
  g.lineTo(W, R.base);
  g.closePath();
  const gr = g.createLinearGradient(0, R.base - R.h, 0, R.base);
  gr.addColorStop(0, rgba(mix(R.col, [255, 255, 240], 0.16), 1));
  gr.addColorStop(1, rgba(mix(R.col, R.haze, 0.25), 1));
  g.fillStyle = gr;
  g.fill();
}

/* Tráva od obzoru k divákovi: přechod a světlé a tmavé skvrny. */
export function turf(g, W, H, top, C, rand) {
  const base = g.createLinearGradient(0, H * top, 0, H);
  base.addColorStop(0.00, rgba(C.far, 0));
  base.addColorStop(0.05, rgba(C.far, 1));
  base.addColorStop(0.50, rgba(C.mid, 1));
  base.addColorStop(1.00, rgba(C.near, 1));
  g.fillStyle = base;
  g.fillRect(0, H * top, W, H - H * top);
  const patch = waveFn(rand, 4, 7.0 / W, 0.55);
  for (let i = 0; i < 180; i++) {
    const yy = H * lerp(top + 0.03, 1.0, Math.pow(rand(), 0.85));
    const xx = rand() * W;
    const rw = W * (0.02 + 0.10 * depthScale(yy / H)) * (0.5 + rand());
    g.fillStyle = patch(xx + yy * 0.3) > 0 ? rgba(C.light, 0.15) : rgba(C.dark, 0.13);
    g.beginPath(); g.ellipse(xx, yy, rw, rw * 0.16, 0, 0, Math.PI * 2); g.fill();
  }
}

/* Hliněná cesta `cx(y)` ± `half(y)` (podíly šířky) s kolejemi a kamínky. */
export function path(g, W, H, { from, cx, half, far, near, dark, light, stones = 900 }, rand) {
  const wob = waveFn(rand, 3, 40, 0.6), L = [], R = [];
  for (let y = from; y <= 1.011; y += 0.006) {
    L.push([W * (cx(y) - half(y) * (1 + 0.10 * wob(y))), H * y]);
    R.push([W * (cx(y) + half(y) * (1 + 0.10 * wob(y + 3))), H * y]);
  }
  const outline = () => {
    g.beginPath();
    L.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    for (let i = R.length - 1; i >= 0; i--) g.lineTo(R[i][0], R[i][1]);
    g.closePath();
  };
  const pg = g.createLinearGradient(0, H * from, 0, H);
  pg.addColorStop(0, rgba(far, 1));
  pg.addColorStop(1, rgba(near, 1));
  outline();
  g.fillStyle = pg;
  g.fill();
  g.save();
  g.clip();
  for (let i = 0; i < 70; i++) {
    const y = from + Math.pow(rand(), 0.8) * (1 - from), d = depthScale(y);
    const x = W * (cx(y) + (rand() - 0.5) * 2 * half(y)), rw = W * 0.05 * d * (0.4 + rand());
    g.fillStyle = rgba(rand() < 0.5 ? dark : light, 0.13);
    g.beginPath(); g.ellipse(x, H * y, rw, rw * 0.15, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < stones; i++) {
    const y = from + Math.pow(rand(), 0.8) * (1 - from), d = depthScale(y);
    const x = W * (cx(y) + (rand() - 0.5) * 2 * half(y)), s = H * 0.0013 * (0.5 + d * 3) * (0.5 + rand());
    g.fillStyle = rgba(dark, 0.45);
    g.beginPath(); g.ellipse(x - s * 0.2, H * y + s * 0.45, s * 1.6, s, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = rgba(mix(light, dark, rand() * 0.6), 0.9);
    g.beginPath(); g.ellipse(x, H * y, s * 1.4, s * 0.9, 0, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/* Měkký stín těsně pod věcí; vržený stín dělá 3D vrstva, tenhle zbude i bez něj. */
export function contact(g, W, H, s) {
  const k = depthScale(s.row) * H, rx = s.half * k * 1.25, ry = Math.max(rx * 0.2, s.deep * k * 0.5);
  g.save();
  g.translate(s.x * W, s.row * H);
  g.scale(rx, ry);
  const r = g.createRadialGradient(0, 0, 0.2, 0, 0, 1);
  r.addColorStop(0, 'rgba(12,26,8,0.42)');
  r.addColorStop(1, 'rgba(12,26,8,0)');
  g.fillStyle = r;
  g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
  g.restore();
}

export function vignette(W, H, color) {
  const c = makeCanvas(W, H), g = c.getContext('2d');
  const v = g.createRadialGradient(W * 0.5, H * 0.52, H * 0.38, W * 0.5, H * 0.52, H * 0.95);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, color);
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  return c;
}
