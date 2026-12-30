/* Co kde stojí na Měsíci. Jen čísla, bez DOM a three.js (viz forest.layout.js).

   Kosmonauti a mimozemšťani skáčou po řádcích `HOPS`; velké věci stojí mezi nimi nebo za
   nimi, takže je skokan mine celý. EARTH je střed Země, kolem které obíhají družice. */

export const GROUND = 0.660;                 // obzor Měsíce
export const HOPS = [0.800, 0.925];
export const EARTH = { x: 0.700, row: 0.560, rad: 0.320, up: 0.716 };

// za všemi, upečené do pozadí
export const BUILDINGS = [
  { kind: 'base', x: 0.235, row: 0.722, scale: 1.0 },
  { kind: 'dish', x: 0.415, row: 0.706, ry: 0.35, scale: 0.85 },
];

export const ITEMS = [
  { kind: 'lander', x: 0.815, row: 0.752, h: 0.40, w: 0.46 },
  { kind: 'flag', x: 0.690, row: 0.752, h: 0.24, w: 0.10 },
  { kind: 'crater', x: 0.505, row: 0.862, w: 0.34 },
  { kind: 'rover', x: 0.150, row: 0.862, w: 0.30 },
  { kind: 'rock', x: 0.300, row: 0.862, w: 0.10, h: 0.055 },
  { kind: 'rock', x: 0.880, row: 0.862, w: 0.15, h: 0.085 },
  { kind: 'rock', x: 0.945, row: 0.862, w: 0.09, h: 0.050 },
  { kind: 'rock', x: 0.045, row: 1.000, w: 0.24, h: 0.120 },
  { kind: 'crater', x: 0.700, row: 0.995, w: 0.30 },
  { kind: 'rock', x: 0.965, row: 1.010, w: 0.20, h: 0.100 },
];

export const SOLIDS = ITEMS.map((it) => ({ x: it.x, row: it.row, half: it.w * 0.45, deep: it.w * 0.18 }));
