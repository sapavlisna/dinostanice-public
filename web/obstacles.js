/* Překážky v krajině: keř, pařez, kmen. Čistý JS bez DOM i three.js, testuje se v Node.

   Překážka = {x, row, half, deep}: `x` podíl šířky, `row` řádek země (podíl výšky, kde
   stojí patou), `half` polovina šířky a `deep` polovina hloubky v násobcích výšky
   obrazovky, jak by vypadala v nejbližším plánu (do dálky ji zmenší `depthScale`).

   Zvíře má svou dráhu nebo trasu a k ní odsuny. Tady se výsledný řádek jen opraví tak,
   aby kolem překážky prošlo celé před ní, nebo celé za ní, nikdy skrz. */

/* Sklon země ve 3D vrstvě: o kolik výšek obrazovky blíž k divákovi je řádek 1 než řádek 0. */
export const SLOPE = 4.4;
export const depthOf = (row, H) => (row - 0.5) * SLOPE * H;

export const BODY_DEEP = 0.3;      // polovina hloubky zvířete natočeného k divákovi, v délkách těla
const RAMP = 0.10;          // jak daleko před překážkou (podíl šířky) začne uhýbat
const SLACK = 0.09;         // o kolik je hranice volnější na začátku náběhu

/* Dosah překážky v podílech šířky a potřebný odstup v řádcích pro zvíře délky `body`
   (podíl šířky); `aspect` = výška / šířka obrazovky. */
export function reach(s, body, aspect, depthScale) {
  const k = depthScale(s.row);
  return { x: s.half * k * aspect + body / 2, row: (BODY_DEEP * body / aspect + s.deep * k) / SLOPE };
}

/* Řádek, po kterém má zvíře projít. `home` = řádek jeho dráhy nebo trasy, `want` = totéž
   i s odsuny od jiných zvířat. `sides` je Map držená zvířetem: strana se vybere podle `home`, jakmile je překážka tak blízko, že už by ji zvíře
   muselo respektovat, a drží, dokud ji nemine. */
export function clearRow(solids, x, home, want, body, aspect, depthScale, sides) {
  let row = want;
  for (const s of solids) {
    const r = reach(s, body, aspect, depthScale);
    const t = 1 - (Math.abs(x - s.x) - r.x) / RAMP;
    const k = t >= 1 ? 1 : t <= 0 ? 0 : t * t * (3 - 2 * t);
    const keep = r.row - (1 - k) * SLACK;
    if (keep <= 0) { sides.delete(s); continue; }
    if (!sides.has(s)) sides.set(s, home <= s.row ? -1 : 1);
    const side = sides.get(s), limit = s.row + side * keep;
    row = side < 0 ? Math.min(row, limit) : Math.max(row, limit);
  }
  return row;
}

/* Nejbližší volné místo pro věc položenou na zem (jídlo): posune `x` stranou od překážek. */
export function freeX(solids, x, row, room, aspect, depthScale) {
  const hit = (v) => solids.some((s) => {
    const r = reach(s, room, aspect, depthScale);
    return Math.abs(row - s.row) < r.row && Math.abs(v - s.x) < r.x;
  });
  for (let d = 0; d < 0.5; d += 0.01) {
    for (const v of [x + d, x - d]) if (v > 0.04 && v < 0.96 && !hit(v)) return v;
  }
  return x;
}
