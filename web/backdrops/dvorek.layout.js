/* Co kde na dvorku stojí. Jen čísla, bez DOM a three.js: čte to kreslič (dvorek.js),
   scéna (překážky, kolem kterých zvířata chodí) i test, že do nich nevede žádná trasa.

   `x` = podíl šířky, `row` = řádek země, velikosti v násobcích výšky obrazovky v nejbližším
   plánu. Chalupa se stodolou stojí až za zadními drahami (0,532 / 0,558) a jsou namalované
   do pozadí. Přední dráhy jsou 0,815 / 0,88 / 0,945 (render.js), věci na 0,8475 a 0,9125
   stojí mezi nimi: jedno zvíře je mine zepředu a druhé zezadu. */

import { clamp } from './landscape.js';

// Udusaná hlína: od vrat mezi staveními se rozlévá přes celý dvorek.
export function yardX(row) {
  const u = clamp((row - 0.50) / 0.50, 0, 1.1);
  return 0.545 - 0.06 * u + 0.02 * Math.sin(u * 5);
}
export function yardHalf(row) {
  const u = clamp((row - 0.50) / 0.50, 0, 1.1);
  return 0.018 + 0.27 * Math.pow(u, 0.8);
}

// stavení v pozadí: `ry` natočení, aby byl vidět i bok
export const BUILDINGS = [
  { kind: 'cottage', x: 0.215, row: 0.522, ry: -0.30 },
  { kind: 'barn', x: 0.815, row: 0.520, ry: -0.42 },
];

export const ITEMS = [
  // plot za střední částí dvorka, zadní zvířata chodí za ním
  { kind: 'fence', x: 0.135, row: 0.610, w: 1.00, h: 0.17 },
  { kind: 'fence', x: 0.880, row: 0.610, w: 0.86, h: 0.17 },
  { kind: 'sunflowers', x: 0.300, row: 0.625, w: 0.15, h: 0.42 },
  { kind: 'appletree', x: 0.075, row: 0.680, w: 0.21, h: 0.78 },
  { kind: 'coop', x: 0.830, row: 0.720, w: 0.30, h: 0.31 },
  { kind: 'well', x: 0.300, row: 0.735, w: 0.105, h: 0.40 },
  { kind: 'woodpile', x: 0.135, row: 0.755, w: 0.30, h: 0.13 },
  { kind: 'bale', x: 0.955, row: 0.750, w: 0.25 },
  // mezi předními drahami
  { kind: 'pumpkins', x: 0.050, row: 0.8475, w: 0.17 },
  { kind: 'churns', x: 0.255, row: 0.8475, w: 0.13, h: 0.15 },
  { kind: 'trough', x: 0.640, row: 0.8475, w: 0.27, h: 0.080 },
  { kind: 'bucket', x: 0.560, row: 0.9125, w: 0.07, h: 0.070 },
  // popředí
  { kind: 'tub', x: 0.205, row: 1.005, w: 0.125, h: 0.070 },
  { kind: 'sunflowers', x: 0.022, row: 1.000, w: 0.13, h: 0.50 },
  { kind: 'straw', x: 0.935, row: 0.995, w: 0.21 },
  { kind: 'sunflowers', x: 0.978, row: 1.005, w: 0.08, h: 0.46 },
];

// podíl šířky, který opravdu stojí v cestě
const FOOT = {
  fence: [0.50, 0.02], sunflowers: [0.45, 0.12], appletree: [0.12, 0.12], coop: [0.52, 0.42], well: [1.30, 1.0], woodpile: [0.50, 0.24],
  bale: [0.50, 0.40], pumpkins: [0.50, 0.30], churns: [0.55, 0.30], trough: [0.52, 0.18], tub: [0.55, 0.45], bucket: [0.55, 0.45], straw: [0.50, 0.30],
};

export const SOLIDS = ITEMS.map((it) => {
  const [half, deep] = FOOT[it.kind];
  return { x: it.x, row: it.row, half: it.w * half, deep: it.w * deep };
});
