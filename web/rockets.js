/* Život raket na kosmodromu: příjezd na tahači, stání, odpočet, start a průlet hvězdami.
   Raketa nepřistává, po letu ji zase přiveze tahač. Čistý JS bez DOM i three.js, testuje
   se v Node.

   Raketa si drží stav v `a.rk`, sdílený je `port`: kdo stojí na které rampě, co jede po
   cestách a kdy smí začít další odpočet. Rampa patří raketě od chvíle, kdy k ní vyrazí,
   do chvíle, kdy z ní po startu odjede prázdný tahač. Kdo rampu nemá, létá mezi hvězdami.

   Fáze: truck -> stand -> count -> lift -> away -> orbit -> truck … */

export const DECK = 0.050;          // výška plošiny tahače (násobek výšky obrazovky)
const HOLD = 0.9;                   // zážeh: motor už hoří, raketa ještě stojí
const TOP = 0.62;                   // o kolik nad horní okraj musí raketa vyletět
const WAIT_GAP = 0.22;              // kde tahač čeká, když je rampa ještě obsazená
const CAR_GAP = 0.26;               // odstup tahačů na téže cestě
const TURN_IN = 0.13;               // na jaké dráze tahač sjíždí z cesty na rampu
const GARAGE = -0.16;               // odkud tahač vyjíždí

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { const k = clamp01(v); return k * k * (3 - 2 * k); };
const span = ([lo, hi], rnd) => lo + rnd() * (hi - lo);

export function createPort(cfg, depthScale = () => 1) {
  return { cfg, deck: (row) => DECK * depthScale(row), pads: cfg.pads.map((p) => ({ ...p, owner: null, next: null })), counting: null, nextCount: 0, cast: new Set() };
}

/* Volná rampa; `front` = nejdřív ty nejblíž k divákovi (nová raketa od dítěte). */
function freePad(port, rnd, front) {
  const free = port.pads.filter((p) => !p.owner && !p.next);
  if (!free.length) return null;
  if (front) return free.reduce((m, p) => (p.row > m.row ? p : m));
  return free[Math.floor(rnd() * free.length)];
}

function release(port, a) {
  for (const p of port.pads) {
    if (p.owner === a) p.owner = null;
    if (p.next === a) p.next = null;
  }
  if (port.counting === a) port.counting = null;
}

export function leave(port, a) {
  release(port, a);
  port.cast.delete(a);
}

/* Tahače na cestě `road`: s raketou i prázdné. Kdo už sjíždí na rampu, nepřekáží. */
function traffic(port, road, skip) {
  const out = [];
  for (const b of port.cast) {
    const r = b.rk, e = r.empty;
    if (e && e !== skip && e.pad.road === road && Math.abs(e.row - road) < 0.03) out.push(e);
    if (r.phase === 'truck' && r !== skip && r.pad.road === road && Math.abs(r.row - road) < 0.03) out.push(r);
  }
  return out;
}

/* Kam nejdál smí tahač na `x` dojet, aby nenarazil do toho před sebou. */
function roadLimit(port, road, x, skip) {
  let limit = Infinity;
  for (const c of traffic(port, road, skip)) if (c.x > x) limit = Math.min(limit, c.x - CAR_GAP);
  return limit;
}

/* Raketa vyjede na tahači z garáže; když je u ní plno, zařadí se za poslední tahač. */
function rollOut(port, r, pad, now) {
  r.pad = pad;
  r.row = pad.road;
  r.x = Math.min(GARAGE, roadLimit(port, pad.road, -9, r));
  r.v = port.cfg.truck;
  enter(r, 'truck', now);
}

/* Kdo má odpočítávat: nejdřív kdo dostal palivo nebo odchází, pak ten, kdo čeká nejdéle.
   Bez pořadí by poslední rakety na startu nikdy nepřišly na řadu. */
function nextUp(port, now) {
  let best = null, score = Infinity;
  for (const { owner: a } of port.pads) {
    const r = a && a.rk;
    if (!r || r.phase !== 'stand' || now - r.at < 1.2) continue;
    const rush = r.go || a.exiting;
    if (!rush && (now < r.until || now < port.nextCount)) continue;
    const s = r.until - (rush ? 1e6 : 0);
    if (s < score) { best = a; score = s; }
  }
  return best;
}

function enter(r, phase, now) { r.phase = phase; r.at = now; }

/* Usazení rakety při příchodu. Nová (`fresh`) přijede zleva na tahači a když je plno,
   někomu se zkrátí stání; ostatní už tu byly — stojí na rampě, nebo letí. */
export function arrive(port, a, now, rnd, fresh) {
  const cfg = port.cfg;
  const r = a.rk = { port, phase: '', at: now, until: 0, pad: null, x: 0, row: 0.6, y: 0.6, roll: rnd() * 6.28,
                     go: false, side: 1, empty: null, gone: false };
  port.cast.add(a);
  let pad = freePad(port, rnd, fresh);
  if (fresh && !pad) {
    const busy = port.pads.filter((p) => !p.next && p.owner && p.owner.rk.phase === 'stand')
      .sort((p, q) => (q.owner.ambient ? 1 : 0) - (p.owner.ambient ? 1 : 0) || q.row - p.row || p.owner.rk.at - q.owner.rk.at);
    pad = busy[0] || null;
    if (pad) pad.owner.rk.go = true;
  }
  if (fresh && pad) {
    if (pad.owner) pad.next = a; else pad.owner = a;
    rollOut(port, r, pad, now);
    r.wait = [3.5, 3.5];             // dítě kouká: raketa nestojí dlouho a letí
  } else if (pad) {
    pad.owner = a;
    r.pad = pad;
    r.x = pad.x; r.row = pad.row;
    r.until = now + span(cfg.stand, rnd) * (0.3 + 0.7 * rnd());
    enter(r, 'stand', now);
  } else {
    startOrbit(r, cfg, now, rnd, fresh ? 0 : rnd());
  }
  return r;
}

function startOrbit(r, cfg, now, rnd, done = 0) {
  r.side = rnd() < 0.5 ? 1 : -1;
  r.lane = span(cfg.orbit.y, rnd);
  r.x = r.side > 0 ? -0.12 + 1.24 * done : 1.12 - 1.24 * done;
  enter(r, 'orbit', now);
}

/* Palivo z mobilu: odstartuje nejbližší stojící raketa. Když žádná nestojí, počká na
   první, která přijede. Vrací cílovou raketu, nebo null. */
export function fuel(port, x) {
  const ready = port.pads.map((p) => p.owner).filter((a) => a && a.rk.phase === 'stand' && !a.rk.go && !a.exiting);
  if (!ready.length) return null;
  return ready.reduce((m, a) => (Math.abs(a.rk.x - x) < Math.abs(m.rk.x - x) ? a : m));
}

export function ignite(a) { if (a.rk) a.rk.go = true; }

/* Jeden krok jedné rakety. Do `r` zapíše, kde je (`x`, `y` patou, `row` řádek země),
   jak se kreslí (`bank`, `turn`, `hidden`, váhy póz) a jak jí hoří motor (`burn`). */
export function step(port, a, now, dt, rnd = Math.random) {
  const cfg = port.cfg, r = a.rk, t = now - r.at, base = cfg.turn;
  Object.assign(r, { hidden: false, bank: 0, burn: 0, lift: 0, shake: 0, puff: 0, digit: null });
  r.roll += dt * 0.55;
  r.turn = base;

  if (r.phase === 'truck') {
    const pad = r.pad;
    if (pad.next === a && !pad.owner) { pad.owner = a; pad.next = null; }
    const mine = pad.owner === a;
    let stop = mine ? pad.x : pad.x - WAIT_GAP;
    if (r.row > pad.road - 0.03) stop = Math.min(stop, roadLimit(port, pad.road, r.x, r));
    const want = Math.min(cfg.truck, Math.max(0, (stop - r.x) * 0.9 + 0.004));
    r.v += (want - r.v) * Math.min(1, dt * 3);
    r.x = Math.max(r.x, Math.min(stop, r.x + r.v * dt));
    // z cesty na rampu: poslední kus jede i dozadu
    r.row = pad.road + (pad.row - pad.road) * smooth((r.x - (pad.x - TURN_IN)) / TURN_IN);
    r.lift = port.deck(r.row);
    r.bank = Math.sin(now * 9) * 0.006;
    if (a.exiting && r.x < -0.08) r.gone = true;      // ještě není vidět; jinak dojede a odletí
    if (mine && pad.x - r.x < 0.0015) {
      r.x = pad.x; r.row = pad.row;
      r.until = now + span(r.wait || cfg.stand, rnd);
      r.wait = null;
      enter(r, 'stand', now);
    }
  } else if (r.phase === 'stand') {
    r.lift = port.deck(r.row);
    if (!port.counting && nextUp(port, now) === a) {
      port.counting = a;
      enter(r, 'count', now);
    }
  } else if (r.phase === 'count') {
    r.lift = port.deck(r.row);
    r.digit = Math.max(1, cfg.count - Math.floor(t));
    r.shake = smooth(t / cfg.count) * 0.85;
    r.puff = 0.25 + 0.5 * clamp01(t / cfg.count);
    if (t >= cfg.count) { r.go = false; enter(r, 'lift', now); }
  } else if (r.phase === 'lift') {
    const u = Math.max(0, t - HOLD);
    r.digit = t < 1.6 ? 0 : null;
    r.burn = Math.min(1, t / 0.35);
    r.shake = Math.max(0, 0.9 * (1 - u * 1.6));
    r.lift = port.deck(r.row) + cfg.climb * u * u;
    r.bank = -0.05 * smooth(u / 5) * r.side;
    r.turn = base + 0.30 * Math.sin(u * 0.9);
    if (u > 1.4 && r.pad) {
      port.counting = null;
      port.nextCount = now + span(cfg.gap, rnd);
      r.empty = { x: r.pad.x, row: r.pad.row, pad: r.pad, v: 0, wait: 0 };
      r.pad = null;
    }
    if (r.lift > r.row + TOP) {
      r.until = now + span(cfg.away, rnd);
      enter(r, 'away', now);
    }
  } else if (r.phase === 'away') {
    r.hidden = true;
    if (a.exiting) r.gone = !r.empty;
    else if (now >= r.until) startOrbit(r, cfg, now, rnd);
  } else if (r.phase === 'orbit') {
    r.row = cfg.orbit.row;
    r.x += r.side * cfg.orbit.speed * dt * (a.exiting ? 2 : 1);
    r.bank = -r.side * (Math.PI / 2 - 0.10 + 0.07 * Math.sin(now * 0.5 + r.roll));
    r.turn = base + 0.35 * Math.sin(r.roll);
    r.burn = 0.45;
    if (r.side > 0 ? r.x > 1.14 : r.x < -0.14) {
      if (a.exiting) r.gone = true;
      // zpátky na zem ho přiveze tahač, jakmile je volná rampa; do té doby létá dál
      const pad = a.exiting || r.empty ? null : freePad(port, rnd);
      if (pad) {
        pad.owner = a;
        rollOut(port, r, pad, now);
      } else startOrbit(r, cfg, now, rnd);
    }
  }
  r.y = r.phase === 'orbit' ? r.lane + 0.008 * Math.sin(now * 0.7 + r.roll) : r.row - r.lift;
  driveEmpty(port, a, r, cfg, dt);
}

/* Prázdný tahač po startu odjede doprava; rampa je volná, až z ní sjede. Na cestu vyjede,
   až tam nikdo nejede (kdo čeká zrovna na tuhle rampu, stojí dost daleko). */
function driveEmpty(port, a, r, cfg, dt) {
  const e = r.empty;
  if (!e) return;
  const road = e.pad.road;
  if ((e.wait += dt) < 2) return;
  if (e.x <= e.pad.x && traffic(port, road, e).some((c) => c.pad !== e.pad && c.x > e.x - CAR_GAP && c.x < e.x + CAR_GAP)) return;
  const want = Math.min(cfg.truck * 1.5, Math.max(0, roadLimit(port, road, e.x, e) - e.x));
  e.v = Math.min(want, e.v + cfg.truck * dt);
  e.x += e.v * dt;
  e.row = e.pad.row + (road - e.pad.row) * smooth((e.x - e.pad.x) / TURN_IN);
  if (e.x > e.pad.x + TURN_IN && e.pad.owner === a) e.pad.owner = null;
  if (e.x > 1.2) r.empty = null;
}

/* Kde stojí tahač: pod raketou, nebo sám odjíždí. */
export function truckAt(r) {
  if (r.empty) return { x: r.empty.x, row: r.empty.row, v: r.empty.v };
  if (r.phase === 'truck' || r.phase === 'stand' || r.phase === 'count' || (r.phase === 'lift' && r.pad)) return { x: r.x, row: r.row, v: r.phase === 'truck' ? r.v || 0 : 0 };
  return null;
}
