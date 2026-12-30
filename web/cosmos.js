/* Život ve scéně Vesmír: kdo kudy létá a kdy zamává. Čistý JS bez DOM i three.js, testuje
   se v Node.

   Tvor si drží stav v `a.sp`, sdílený je `space`: kdo je ve scéně a kde svítí hvězdný
   prach. Povahu druhu (`ways` v motions.space) má každý svou:

     drift   planeta, hvězdička   pomalu se toulá oblohou
     zip     létající talíř       visí na místě, pak bleskem přeskočí jinam
     orbit   družice              obíhá velkou planetu, zadní půlkou za ní
     flyby   kometa               prolétá zleva doprava, chvíli není a vrátí se
     hop     kosmonaut, ufon      skáče pomalými skoky po Měsíci

   `x`, `y` je střed tvora v podílech obrazovky, `row` řádek země: jak je daleko od diváka.
   Všichni pořád koukají na diváka, jinak by byl nápis od dítěte zrcadlově. */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (v) => { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); };
const span = ([lo, hi], rnd) => lo + rnd() * (hi - lo);
const TAU = Math.PI * 2;
const BEAM = 3.4;                 // jak dlouho talíř svítí dolů
const OUT = 1.42;                 // za tímhle x už scéna odcházejícího uklidí

export function createSpace(cfg, aspect = 9 / 16) {
  return { cfg, aspect, cast: new Set(), treats: [], seq: 0 };
}

export function leave(space, a) { space.cast.delete(a); }

export function wayOf(cfg, key) { return cfg.ways[key] || 'drift'; }

const enter = (s, phase, now) => { s.phase = phase; s.at = now; };

/* Usazení při příchodu. Nový (`fresh`) přiletí zleva, ať dítě ví, kam koukat, a zamává;
   ostatní už tu někde byli. `half` = půlka výšky tvora na daném řádku (podíl výšky). */
export function arrive(space, a, now, rnd, fresh, half = () => 0.1) {
  const { cfg } = space, way = wayOf(cfg, a.key), n = space.seq++;
  const s = a.sp = { space, way, half, phase: '', at: now, x: 0, y: 0, row: 0.8, vx: 0, vy: 0, tx: 0.5, ty: 0.3, until: 0,
                     bank: 0, turn: 0, wave: 0, waveAt: now + (fresh ? 5 : 4 + rnd() * 12), waveOff: 0, ph: rnd() * TAU, hidden: false, burst: 0, beam: 0, fresh };
  const spread = (n * 0.618034 + 0.17) % 1;           // zlatý řez: ať se na začátku nesesypou
  if (way === 'orbit') {
    s.ang = fresh ? Math.PI * 0.86 : spread * TAU;
    s.join = fresh ? 0 : 1;
    s.spread = 1 + 0.10 * ((n % 3) - 1);
    enter(s, 'orbit', now);
  } else if (way === 'flyby') {
    aim(s, cfg, rnd);
    if (fresh) enter(s, 'fly', now);
    else { enter(s, 'away', now); s.until = now + 1 + rnd() * 9; s.hidden = true; }
  } else if (way === 'hop') {
    const mates = [...space.cast].filter((b) => b.sp.way === 'hop');
    const free = cfg.hop.rows.filter((r) => !mates.some((b) => b.sp.row === r));
    s.row = free.length ? free[Math.floor(rnd() * free.length)] : cfg.hop.rows[n % cfg.hop.rows.length];
    s.x = fresh ? -0.12 : 0.12 + 0.76 * spread;
    s.tx = fresh ? 0.30 + 0.25 * rnd() : s.x;
    s.until = now + (fresh ? 0 : span(cfg.hop.rest, rnd) * rnd());
    enter(s, 'stand', now);
  } else {
    s.row = span(cfg.depth, rnd);
    pick(space, a, now, rnd);
    if (fresh) { s.x = -0.18; s.y = 0.34; s.tx = 0.40; s.ty = 0.34; s.row = cfg.depth[1]; s.until = now + 9; }
    else { s.x = s.tx = 0.10 + 0.80 * spread; s.y = s.ty = span(cfg.sky, rnd); }
    enter(s, 'float', now);
  }
  space.cast.add(a);
  place(s, cfg, now);
  return s;
}

/* Dráha komety: mírný oblouk přes celou obrazovku, pokaždé v jiné výšce. */
function aim(s, cfg, rnd) {
  s.row = span(cfg.flyby.row, rnd);
  s.from = span(cfg.flyby.y, rnd);
  s.to = clamp(s.from + (rnd() - 0.35) * 0.22, cfg.flyby.y[0], cfg.flyby.y[1] + 0.12);
  s.arch = 0.03 + 0.07 * rnd();
  s.x = -0.32; s.y = s.from;
}

/* Další cíl toulání: z několika nabídek ta, kde je nejvíc místa. */
function pick(space, a, now, rnd) {
  const { cfg } = space, s = a.sp;
  let best = null, room = -1;
  for (let i = 0; i < 6; i++) {
    const x = 0.09 + 0.82 * rnd(), y = span(cfg.sky, rnd);
    let near = 9;
    for (const b of space.cast) if (b !== a && !b.sp.hidden && b.sp.way !== 'hop') near = Math.min(near, Math.hypot(b.sp.x - x, (b.sp.y - y) * space.aspect));
    if (near > room) { room = near; best = [x, y]; }
  }
  [s.tx, s.ty] = best;
  s.until = now + span(cfg[s.way].stay, rnd);
}

/* Hvězdný prach z mobilu: volní letci se k němu slétnou a zamávají. */
export function treat(space, f) {
  space.treats = space.treats.filter((t) => !t.gone);
  space.treats.push(f);
}

function lure(space, a) {
  const s = a.sp;
  if (a.exiting || s.way === 'flyby' || s.way === 'orbit') return null;
  let best = null;
  for (const f of space.treats) if (!f.gone && f.ready && (!best || Math.abs(f.x - s.x) < Math.abs(best.x - s.x))) best = f;
  return best;
}

/* Místo v hloučku kolem prachu, každému jiné. */
function seatAt(space, a, f) {
  const crowd = [...space.cast].filter((b) => b.sp.way !== 'hop' && b.sp.way !== 'flyby' && b.sp.way !== 'orbit' && !b.exiting);
  const i = crowd.indexOf(a), ang = (i / Math.max(1, crowd.length)) * TAU + 0.4;
  return [clamp(f.x + Math.cos(ang) * 0.15, 0.08, 0.92), clamp(f.y + Math.sin(ang) * 0.20, 0.14, 0.60)];
}

function steer(s, dt, speed, grip, aspect) {
  const dx = s.tx - s.x, dy = (s.ty - s.y) * aspect, d = Math.hypot(dx, dy);
  const v = Math.min(speed, d * 1.1), ux = d > 1e-6 ? dx / d : 0, uy = d > 1e-6 ? dy / d : 0, k = Math.min(1, dt * grip);
  s.vx += (ux * v - s.vx) * k;
  s.vy += (uy * v - s.vy) * k;
  s.x += s.vx * dt;
  s.y += s.vy / aspect * dt;
}

/* Letci si lezou do cesty jen málo: kdo je moc blízko, je jemně odtlačen. */
function shove(space, a, dt) {
  const s = a.sp;
  for (const b of space.cast) {
    const q = b.sp;
    if (b === a || q.hidden || q.way === 'hop' || q.way === 'flyby' || q.way === 'orbit') continue;
    const dx = s.x - q.x, dy = (s.y - q.y) * space.aspect, d = Math.hypot(dx, dy), room = space.cfg.room;
    if (d >= room || d < 1e-5) continue;
    const push = (room - d) * 0.8 * dt;
    s.x += dx / d * push;
    s.y = clamp(s.y + dy / d * push / space.aspect, space.cfg.sky[0], space.cfg.sky[1] + 0.05);
  }
}

/* Jeden krok jednoho tvora. */
export function step(space, a, now, dt, rnd = Math.random) {
  const { cfg } = space, s = a.sp, f = lure(space, a);
  s.beam = Math.max(0, s.beam - dt);
  if (s.way === 'orbit') orbit(space, a, s, cfg, dt);
  else if (s.way === 'flyby') flyby(a, s, cfg, now, dt, rnd);
  else if (s.way === 'hop') hop(space, a, s, cfg, now, dt, rnd, f);
  else drift(space, a, s, cfg, now, dt, rnd, f);
  // zamávání: občas samo, u prachu hned
  if (now >= s.waveAt) { s.waveOff = now + span(cfg.wave.time, rnd); s.waveAt = s.waveOff + span(cfg.wave.every, rnd); }
  const want = now < s.waveOff ? 1 : 0;
  s.wave += clamp(want - s.wave, -dt / 0.35, dt / 0.35);
  place(s, cfg, now);
}

function drift(space, a, s, cfg, now, dt, rnd, f) {
  const c = cfg[s.way], zip = s.way === 'zip';
  if (a.exiting) {
    s.tx = a.dir > 0 ? OUT + 0.3 : -OUT + 0.7;
    steer(s, dt, 0.16, 1.5, space.aspect);
    return;
  }
  if (f) {
    [s.tx, s.ty] = seatAt(space, a, f);
    if (Math.hypot(s.tx - s.x, s.ty - s.y) < 0.06 && now > s.waveOff + 1.2) s.waveAt = Math.min(s.waveAt, now);
    s.until = now + 1 + rnd() * 2;
  } else if (now >= s.until) {
    pick(space, a, now, rnd);
    s.fresh = false;
    if (zip) s.burst = 1;
  }
  s.burst = Math.max(0, s.burst - dt * 0.55);
  steer(s, dt, f ? 0.17 : c.speed * (s.fresh ? 2.2 : 1), zip ? 5 : 1.1, space.aspect);
  shove(space, a, dt);
  // talíř občas posvítí dolů, když visí nad Měsícem
  if (zip && !f && Math.hypot(s.vx, s.vy) < 0.01 && now > (s.nextBeam || 0)) {
    s.nextBeam = now + 9 + rnd() * 9;
    s.beam = BEAM;
  }
}

function orbit(space, a, s, cfg, dt) {
  const o = cfg.orbit;
  s.ang += TAU / o.period * dt;
  s.join = Math.min(1, s.join + dt / 5);
  if (a.exiting) { s.gone = (s.gone || 0) + dt; }
  const k = o.radius * s.spread, c = Math.cos(s.ang), q = Math.sin(s.ang);
  // kladný sinus = před planetou; dráha je nakloněná, proto kus nahoru a dolů
  s.x = o.x + k * c;
  s.y = o.y + (o.flat * q - o.tilt * c) * s.spread;
  s.row = o.row + o.deep * q;
  if (s.join < 1) { const u = smooth(s.join); s.x = -0.2 + (s.x + 0.2) * u; }
  if (s.gone) s.x += a.dir * 0.05 * s.gone * s.gone * 1.4;
}

function flyby(a, s, cfg, now, dt, rnd) {
  const c = cfg.flyby;
  if (s.phase === 'away') {
    s.hidden = true;
    if (a.exiting) { s.x = OUT; return; }
    if (now < s.until) return;
    aim(s, cfg, rnd);
    s.hidden = false;
    enter(s, 'fly', now);
  }
  s.x += c.speed * dt * (s.fresh ? 0.75 : 1);
  const u = (s.x + 0.32) / 1.64;
  s.y = s.from + (s.to - s.from) * u - s.arch * Math.sin(Math.PI * clamp(u, 0, 1));
  s.slope = ((s.to - s.from) - s.arch * Math.PI * Math.cos(Math.PI * clamp(u, 0, 1))) / 1.64;
  if (s.x > 1.32) {
    if (a.exiting) { s.x = OUT; s.hidden = true; return; }
    s.fresh = false;
    s.until = now + span(c.away, rnd);
    enter(s, 'away', now);
  }
}

function hop(space, a, s, cfg, now, dt, rnd, f) {
  const c = cfg.hop;
  if (s.phase === 'stand') {
    s.lift = 0;
    // u prachu si nestoupnou za sebe: každá řada má svou stranu
    const far = a.exiting ? (a.dir > 0 ? 9 : -9) : (f ? f.x + (c.rows.indexOf(s.row) % 2 ? 0.08 : -0.08) : s.tx) - s.x;
    if (now < s.until && !f && !a.exiting) return;
    if (Math.abs(far) < 0.05) {
      if (f) { if (now > s.waveOff + 1.2) s.waveAt = Math.min(s.waveAt, now); return; }
      s.fresh = false;
      s.tx = clamp(s.x + (rnd() < 0.5 ? -1 : 1) * (0.12 + 0.35 * rnd()), 0.10, 0.90);
      s.until = now + span(c.rest, rnd);
      return;
    }
    // na stejné dráze neskočí na kamaráda
    let len = Math.sign(far) * Math.min(Math.abs(far), c.length);
    for (const b of space.cast) {
      const q = b.sp;
      if (b === a || q.way !== 'hop' || q.row !== s.row || a.exiting) continue;
      const gap = (q.x - s.x) * Math.sign(len);
      if (gap > 0 && gap - Math.abs(len) < c.gap) len = Math.sign(len) * Math.max(0, gap - c.gap);
    }
    if (Math.abs(len) < 0.02) { s.tx = clamp(s.x - Math.sign(far) * 0.25, 0.10, 0.90); s.until = now + 1.5 + rnd(); return; }
    s.x0 = s.x; s.len = len;
    s.time = c.time * (0.72 + 0.28 * Math.abs(len) / c.length);
    enter(s, 'hop', now);
    return;
  }
  const u = Math.min(1, (now - s.at) / s.time);
  s.x = s.x0 + s.len * u;
  s.lift = 4 * u * (1 - u) * c.height * Math.pow(s.time / c.time, 2);
  if (u >= 1) {
    s.until = now + 0.35 + 0.25 * rnd();        // mezi skoky si jen oddychne
    s.dust = true;                              // scéna zvíří prach
    enter(s, 'stand', now);
  }
}

/* Náklon a natočení; chodec po Měsíci stojí nohama na řádku. */
function place(s, cfg, now) {
  const t = now + s.ph;
  if (s.way === 'flyby') { s.bank = -Math.atan2((s.slope || 0) * 9, 16); s.turn = 0.10 * Math.sin(t * 0.9); return; }
  if (s.way === 'hop') {
    const u = s.phase === 'hop' ? (now - s.at) / s.time : 0;
    s.y = s.row - s.half(s.row) - (s.lift || 0);
    s.bank = s.phase === 'hop' ? -Math.sign(s.len) * 0.16 * Math.sin(Math.PI * clamp(u, 0, 1)) : 0;
    s.turn = 0.16 * Math.sin(t * 0.5) + (s.phase === 'hop' ? 0.28 * Math.sign(s.len) * Math.sin(Math.PI * clamp(u, 0, 1)) : 0);
    s.bob = 0;
    return;
  }
  const c = cfg[s.way];
  s.bob = Math.sin(t * 0.9) * (c.bob || 0);
  s.bank = (s.way === 'zip' ? clamp(-s.vx * 1.5, -0.42, 0.42) : clamp(-s.vx * 1.2, -0.12, 0.12)) + 0.05 * Math.sin(t * 0.6);
  s.turn = (c.sway || 0.2) * Math.sin(t * 0.45);
}

/* Síla kužele světla pod talířem, 0..1. */
export const beamOf = (s) => smooth(Math.min(s.beam / 0.6, (BEAM - s.beam) / 0.4));

/* Kde prach je a kolik z něj zbývá, řídí scéna; tady jen: kdo už u něj je. */
export function guests(space, f) {
  let n = 0;
  for (const a of space.cast) if (lure(space, a) === f && Math.hypot(a.sp.x - f.x, (a.sp.y - f.y) * 0.6) < 0.24) n++;
  return n;
}
