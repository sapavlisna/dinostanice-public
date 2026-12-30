/* Co kde stojí na dně akvária. Jen čísla, bez DOM a three.js (viz forest.layout.js).

   Ryby plavou nad řádky dna 0,735 / 0,83 / 0,925 (`rows` v scenes/aquarium/render.js) a věci
   na 0,7825 a 0,8775 stojí přesně mezi nimi: jedna ryba je mine zepředu a druhá zezadu. */

import { depthScale } from './landscape.js';

export const FLOOR = 0.60;          // zadní hrana písku

export const ITEMS = [
  // za všemi rybami
  { kind: 'kelp', x: 0.085, row: 0.685, w: 0.17, h: 0.98, n: 6 },
  { kind: 'reef', x: 0.255, row: 0.676, w: 0.40, h: 0.26 },
  { kind: 'fan', x: 0.215, row: 0.692, w: 0.24, h: 0.22, tone: '#b03cd0' },
  { kind: 'kelp', x: 0.605, row: 0.690, w: 0.15, h: 0.82, n: 5 },
  { kind: 'table', x: 0.475, row: 0.688, w: 0.26, h: 0.14, tone: '#58b8a4' },
  { kind: 'reef', x: 0.845, row: 0.676, w: 0.38, h: 0.24 },
  { kind: 'sponge', x: 0.755, row: 0.688, w: 0.16, h: 0.20, tone: '#ffa81c' },
  { kind: 'branch', x: 0.905, row: 0.692, w: 0.22, h: 0.18, tone: '#fb5a24' },
  // mezi zadní a prostřední řadou ryb
  { kind: 'arch', x: 0.350, row: 0.7825, w: 0.66, h: 0.52 },
  { kind: 'branch', x: 0.555, row: 0.7825, w: 0.17, h: 0.14, tone: '#f0386e' },
  { kind: 'chest', x: 0.680, row: 0.7825, w: 0.17, h: 0.13 },
  { kind: 'sponge', x: 0.055, row: 0.7825, w: 0.15, h: 0.17, tone: '#f0448c' },
  { kind: 'kelp', x: 0.915, row: 0.7825, w: 0.16, h: 0.80, n: 5 },
  { kind: 'anemone', x: 0.805, row: 0.786, w: 0.12, h: 0.09, tone: '#f07fae' },
  // mezi prostřední a přední řadou
  { kind: 'kelp', x: 0.150, row: 0.8775, w: 0.12, h: 0.70, n: 4 },
  { kind: 'brain', x: 0.262, row: 0.8775, w: 0.15, h: 0.095, tone: '#dba23a' },
  { kind: 'amphora', x: 0.415, row: 0.880, w: 0.17, h: 0.13 },
  { kind: 'anemone', x: 0.545, row: 0.8775, w: 0.12, h: 0.095, tone: '#a884ee' },
  { kind: 'table', x: 0.785, row: 0.8775, w: 0.27, h: 0.13, tone: '#5a9fe0' },
  { kind: 'brain', x: 0.640, row: 0.880, w: 0.10, h: 0.06, tone: '#e27f5a' },
  // popředí
  { kind: 'fan', x: 0.055, row: 1.005, w: 0.23, h: 0.20, tone: '#e8285c' },
  { kind: 'kelp', x: 0.005, row: 1.020, w: 0.12, h: 0.62, n: 4 },
  { kind: 'branch', x: 0.345, row: 1.015, w: 0.18, h: 0.12, tone: '#ff8a1c' },
  { kind: 'sponge', x: 0.905, row: 1.010, w: 0.17, h: 0.17, tone: '#8f7be8' },
  { kind: 'kelp', x: 0.990, row: 1.020, w: 0.13, h: 0.66, n: 4 },
];

const FOOT = {
  kelp: [0.50, 0.20], reef: [0.52, 0.36], arch: [0.50, 0.12], fan: [0.45, 0.06], table: [0.52, 0.36], sponge: [0.45, 0.34],
  branch: [0.50, 0.36], chest: [0.55, 0.36], anemone: [0.45, 0.36], brain: [0.50, 0.42], amphora: [0.42, 0.16],
};
const foot = (it) => ({ x: it.x, row: it.row, half: it.w * FOOT[it.kind][0], deep: it.w * FOOT[it.kind][1] });
export const FEET = ITEMS.map(foot);

// v cestě je jen to, co sahá do vody, kde se plave; nízké korály ryby přeplavou
const LOWEST_FISH = 0.73;
export const SOLIDS = ITEMS.filter((it) => it.row - it.h * depthScale(it.row) < LOWEST_FISH).map(foot);
