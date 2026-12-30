/* Co kde v lese stojí. Jen čísla, bez DOM a three.js: čte to kreslič (forest.js),
   scéna (překážky, kolem kterých zvířata chodí) i test, že do nich nevede žádná trasa.

   `x` = podíl šířky, `row` = řádek země, kde věc stojí. Velikosti jsou v násobcích výšky
   obrazovky v nejbližším plánu. Přední dráhy zvířat jsou 0,815 / 0,88 / 0,945 a zadní
   0,532 / 0,558 (render.js), takže věci na 0,8475 a 0,9125 stojí přesně mezi nimi:
   jedno zvíře je mine zepředu a druhé zezadu. */

import { clamp } from './landscape.js';

// Cestička jde z dálky vpravo ke spodnímu okraji vlevo; trasy chodců ji sledují.
export function trailX(row) {
  const u = clamp((row - 0.53) / 0.47, 0, 1.2);
  return 0.60 - 0.22 * Math.pow(u, 0.9) + 0.035 * Math.sin(u * 5.2) * u;
}
export function trailHalf(row) {
  return 0.010 + 0.150 * Math.pow(clamp((row - 0.53) / 0.47, 0, 1.2), 1.5);
}

export const ITEMS = [
  // za střední loukou: přední zvířata je zakryjí, zadní projdou za nimi
  { kind: 'spruce', x: 0.235, row: 0.605, h: 0.62, w: 0.17 },
  { kind: 'bush', x: 0.715, row: 0.668, w: 0.24, h: 0.15, look: 'lime' },
  { kind: 'oak', x: 0.80, row: 0.645, h: 0.74, w: 0.25 },
  { kind: 'birch', x: 0.075, row: 0.665, h: 0.74, w: 0.19 },
  { kind: 'bush', x: 0.325, row: 0.695, w: 0.28, h: 0.19, look: 'berries' },
  { kind: 'spruce', x: 0.93, row: 0.705, h: 0.66, w: 0.19 },
  { kind: 'stump', x: 0.685, row: 0.735, w: 0.075, h: 0.10 },
  { kind: 'rock', x: 0.145, row: 0.755, w: 0.17, h: 0.11 },
  { kind: 'log', x: 0.300, row: 0.765, w: 0.27, h: 0.034 },
  { kind: 'bush', x: 0.86, row: 0.765, w: 0.26, h: 0.15, look: 'green' },
  // mezi předními drahami
  { kind: 'mushrooms', x: 0.055, row: 0.8475, w: 0.12, h: 0.10 },
  { kind: 'stump', x: 0.262, row: 0.8475, w: 0.062, h: 0.095 },
  { kind: 'bush', x: 0.655, row: 0.8475, w: 0.27, h: 0.17, look: 'berries' },
  { kind: 'giant', x: 0.170, row: 0.9125, w: 0.040, h: 1.10, lean: 0.012, branches: [
    { h: 0.52, dx: 1, len: 0.25, rise: 0.024 },
    { h: 0.71, dx: -1, len: 0.17, rise: 0.036 },
    { h: 0.85, dx: 1, len: 0.17, rise: 0.045 }] },
  { kind: 'bush', x: 0.580, row: 0.9125, w: 0.17, h: 0.095, look: 'lime' },
  // popředí
  { kind: 'giant', x: 0.930, row: 0.990, w: 0.038, h: 1.00, lean: -0.012, branches: [
    { h: 0.50, dx: -1, len: 0.205, rise: 0.020 },
    { h: 0.65, dx: -1, len: 0.145, rise: 0.040 },
    { h: 0.785, dx: -1, len: 0.105, rise: 0.030 }] },
  { kind: 'fern', x: 0.045, row: 0.995, w: 0.17, h: 0.12 },
  { kind: 'fern', x: 0.265, row: 1.000, w: 0.13, h: 0.09 },
  { kind: 'fern', x: 0.640, row: 1.000, w: 0.15, h: 0.10 },
];

// podíl velikosti, který opravdu stojí v cestě: koruna stromu visí nad zvířaty
const FOOT = {
  bush: [0.50, 0.20], stump: [1.35, 0.8], rock: [0.60, 0.40], log: [0.50, 0.12], mushrooms: [0.62, 0.25],
  spruce: [0.75, 0.70], oak: [0.10, 0.10], birch: [0.10, 0.10], giant: [1.4, 1.0], fern: [0.45, 0.30],
};

export const SOLIDS = ITEMS.map((it) => {
  const [half, deep] = FOOT[it.kind];
  return { x: it.x, row: it.row, half: it.w * half, deep: it.w * deep };
});

/* Bod na větvi velkého stromu v podílu `f` její délky (v jednotkách stromu). */
export function branchPoint(tree, b, f) {
  return [tree.lean * (b.h / tree.h) + b.dx * b.len * f, b.h + b.rise * f + Math.sin(f * 3) * 0.006, 0];
}
