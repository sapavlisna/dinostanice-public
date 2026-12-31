/* Míjení zvířat: kdo projde vepředu a kdo vzadu. Čistý JS bez DOM i three.js, testuje se v Node.

   Každé zvíře má místo, kam ho vede jeho dráha nebo trasa. `settle` z nich spočítá místa,
   na kterých si těla nelezou do sebe ani do překážek; scéna k nim zvířata plynule dosune.

   Aby se zvířata netřásla, platí dvě věci:
   - počítá se z drah, ne z už posunutých poloh, takže odsun nemění vlastní zadání,
   - požadovaný odstup s blížením plynule roste od nuly (`ramp`) a strana se vybere jednou
     za setkání. Kdyby se odstup na hranici zapnul naráz, zvíře by přes ni kmitalo. */

import { BODY_DEEP, SLOPE } from './obstacles.js';

const LEAD = 0.10;          // jak daleko před dotykem (podíl šířky) se začne uhýbat
const TOUCH = 0.95;         // dotyk = tenhle násobek poloviny součtu délek těl
const ROUNDS = 12;          // kolikrát se projdou dvojice, než se odstupy usadí
const MAX_SIDE = 0.2;       // nejvíc o kolik jde uhnout do strany
const GIVE_UP = 1.2;        // dráhy se prohodily o víc než tolik odstupů: strana se vybere znovu

/* 1 do vzdálenosti `near`, 0 od `far`, mezi tím hladce. */
export function ramp(d, near, far) {
  const t = Math.max(0, Math.min(1, (far - d) / Math.max(1e-6, far - near)));
  return t * t * (3 - 2 * t);
}

/* O kolik řádků země od sebe musí dvě zvířata být, aby se těla neprolnula. */
export function rowGap(a, b, aspect) {
  return BODY_DEEP * (a.len + b.len) / aspect / SLOPE;
}

/* `bodies`: {id, x, y, len, lo, hi, free, up, z, tall, clear}
     x, y       poloha na dráze: podíl šířky a řádek země
     len        délka těla (podíl šířky)
     lo, hi     řádky, mezi kterými smí stát
     free       jak ochotně uhýbá (kdo leží nebo jí, uhýbá míň než ten, kdo jde)
     guest      má místo u jídla; hosté se mezi sebou už nerozestupují
     up         jde napříč řádky (cestička k divákovi), takže uhýbá do strany
     seen       1 v obraze, 0 za okrajem, kde zvíře přeskakuje na druhou stranu scény
     z, tall    výška ve vodě a výška těla; jen plavci a letci, kteří se minou i nad sebou
     clear(row) řádek opravený o překážky
   Doplní `row` (řádek, kde má stát) a `side` (odsun do strany). `met` je Map držená scénou.
   Vrátí dvojice, na které nezbylo dost místa: ty se vedle sebe nevejdou. */
export function settle(bodies, met, aspect) {
  const near = [], live = new Set();
  for (const b of bodies) {
    b.row = clamp(b.y, b.lo, b.hi);
    if (b.clear) {                     // kam až ho pustí překážka, kterou zrovna míjí
      b.row = b.clear(b.row);
      b.lo = Math.min(b.row, b.clear(b.lo));
      b.hi = Math.max(b.row, b.clear(b.hi));
    }
    b.side = 0;
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const flip = bodies[i].id > bodies[j].id;
      const a = bodies[flip ? j : i], b = bodies[flip ? i : j];
      if (a.guest && b.guest) continue;
      const half = (a.len + b.len) / 2 * TOUCH, dx = b.x - a.x, dy = b.row - a.row;
      if (Math.abs(dx) >= half + LEAD) continue;
      const gap = rowGap(a, b, aspect);
      const over = a.tall ? ramp(Math.abs(a.z - b.z), (a.tall + b.tall) * 0.45, (a.tall + b.tall) * 0.8) : 1;
      const seen = (a.seen === undefined ? 1 : a.seen) * (b.seen === undefined ? 1 : b.seen);
      if (over * seen <= 0) continue;
      const key = a.id + '|' + b.id;
      let m = met.get(key);
      if (!m) {
        const side = a.up && b.up;
        // když by stáli stejně daleko, jde dopředu menší, ať není za velkým schovaný
        const by = side ? dx : Math.abs(dy) > gap * 0.3 ? dy : a.len - b.len || 1;
        m = { side, sign: by < 0 ? -1 : 1 };
        met.set(key, m);
      }
      if (!m.side) {
        // `m.sign` 1 = b je blíž k divákovi; na stranu, kde není místo, se necpou
        const room = m.sign > 0 ? b.hi - a.lo : a.hi - b.lo, other = m.sign > 0 ? a.hi - b.lo : b.hi - a.lo;
        if (m.sign * dy < -gap * GIVE_UP || (room < gap * 0.7 && other >= gap)) m.sign = -m.sign;
      }
      live.add(key);
      near.push(m.side
        ? { a, b, sign: m.sign, side: true, need: seen * half * ramp(Math.abs(dy), gap, gap * 2.2), at: dx }
        : { a, b, sign: m.sign, side: false, need: gap * over * seen * ramp(Math.abs(dx), half, half + LEAD) });
    }
  }
  for (const key of [...met.keys()]) if (!live.has(key)) met.delete(key);
  for (let r = 0; r < ROUNDS; r++) {
    for (const n of near) {
      const { a, b, sign } = n;
      const miss = n.need - sign * (n.side ? n.at + b.side - a.side : b.row - a.row);
      if (miss <= 0) continue;
      const k = sign * miss / Math.max(1e-6, a.free + b.free);
      if (n.side) {
        a.side = clamp(a.side - k * a.free, -MAX_SIDE, MAX_SIDE);
        b.side = clamp(b.side + k * b.free, -MAX_SIDE, MAX_SIDE);
      } else {
        a.row = clamp(a.row - k * a.free, a.lo, a.hi);
        b.row = clamp(b.row + k * b.free, b.lo, b.hi);
      }
    }
    for (const b of bodies) if (b.clear) b.row = b.clear(b.row);
  }
  return near.filter((n) => !n.side && n.need > 0 && n.sign * (n.b.row - n.a.row) < n.need * 0.7);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
