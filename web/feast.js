/* Hostina: kdo si k překvapení z mobilu kam stoupne a jak si pro něj slétne letec.
   Čistý JS bez DOM i three.js, testuje se v Node. */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const SEATS = 6;
const ROWS = [0, -0.050, 0.045];     // vedle jídla, kousek za ním, kousek před ním (podíl výšky)

/* Rozesadí hosty kolem jídla `f` {x, y}: čelem k němu, zleva i zprava, nejbližší první.
   `list` = [{a, x, half, row}]; `half` je půlka délky těla, `row` řádek, který druh nesmí
   opustit (had, apatosaurus), jinak null. `lo`/`hi` jsou meze, kam se dá stoupnout,
   `scale` zmenšení rozestupů v dálce.
   Na koho místo nezbude, jde si dál po svém. */
export function seatGuests(f, list, lo = 0, hi = 1, scale = 1) {
  const free = { '1': ROWS.slice(), '-1': ROWS.slice() }, out = [];
  for (const g of list.slice().sort((p, q) => Math.abs(p.x - f.x) - Math.abs(q.x - f.x))) {
    let dir = g.x <= f.x ? 1 : -1;
    if (free[dir].length < free[-dir].length - 1 || !free[dir].length) dir = -dir;
    if (!free[dir].length) break;
    const row = free[dir].shift();
    out.push({ a: g.a, dir, x: f.x - dir * (g.half * 0.92 + 0.010), y: g.row != null ? g.row : clamp(f.y + row * scale, lo, hi) });
  }
  return out;
}

/* Dráha letce: z výšky k jídlu, dole ho v letu popadne a stoupá zpátky do své výšky.
   Nahoře i dole letí vodorovně, takže se oblouky potkají bez cuknutí. */
export function swoop(from, grab, dir) {
  const d = grab.x - from.x, way = Math.abs(d) > 0.06 ? Math.sign(d) : dir;
  const h1 = Math.max(0.10, Math.abs(d) * 0.36) * way, t1 = 1.5 + Math.abs(d) * 2.6;
  const away = 0.46, h2 = away * 0.36 * way, t2 = 2.9;
  const legs = [
    [from.x, from.x + h1, grab.x - h1, grab.x, from.y, grab.y, t1],
    [grab.x, grab.x + h2, grab.x + (away - 0.36 * away) * way, grab.x + away * way, grab.y, from.y, t2],
  ];
  return {
    way, grabAt: t1, time: t1 + t2,
    at(t) {
      const k = t < t1 ? 0 : 1, [x0, x1, x2, x3, y0, y1, T] = legs[k], u = clamp((t - k * t1) / T, 0, 1), v = 1 - u;
      const x = v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3;
      const vx = (3 * v * v * (x1 - x0) + 6 * v * u * (x2 - x1) + 3 * u * u * (x3 - x2)) / T;
      const s = u * u * (3 - 2 * u);
      return { x, y: y0 + (y1 - y0) * s, vx, vy: (y1 - y0) * 6 * u * v / T, low: k ? 1 - s : s };
    },
  };
}
