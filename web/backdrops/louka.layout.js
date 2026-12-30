/* Co kde na louce stojí. Jen čísla, bez DOM a three.js: čte to kreslič (louka.js),
   scéna (překážky, kolem kterých brouci chodí) i test, že do nich nevede žádná trasa.

   Díváme se očima brouka: květiny jsou vysoké jako stromy a stébla jako rákos.
   `x` = podíl šířky, `row` = řádek země, velikosti v násobcích výšky obrazovky v nejbližším
   plánu. Přední dráhy brouků jsou 0,815 / 0,88 / 0,945, zadní 0,532 / 0,558 (render.js),
   takže věci na 0,8475 a 0,9125 stojí mezi nimi. Had je na ty mezery moc dlouhý, má
   volný pruh kolem 0,80. Vpravo dole (x > 0,75, y > 0,8) je
   panel s QR kódem, tam nemá cenu nic stavět. */

import { clamp } from './landscape.js';

// Hliněná pěšina: z dálky vpravo k divákovi, kde se rozlije do šířky pod předními drahami.
export function trailX(row) {
  const u = clamp((row - 0.52) / 0.48, 0, 1.1);
  return 0.63 - 0.12 * u + 0.05 * Math.sin(u * 6.0) * (1 - u * 0.5);
}
export function trailHalf(row) {
  const u = clamp((row - 0.52) / 0.48, 0, 1.1);
  return 0.007 + 0.09 * u * u + 0.10 * Math.pow(u, 7);
}

const STALK = { h: 0.46, lean: 0.03, leaves: [{ y: 0.13, dx: 1, len: 0.17 }, { y: 0.21, dx: -1, len: 0.16 }, { y: 0.30, dx: 1, len: 0.12 }] };
const LOW = { h: 0.36, lean: -0.02, leaves: [{ y: 0.09, dx: -1, len: 0.16 }, { y: 0.17, dx: 1, len: 0.15 }] };

export const ITEMS = [
  // střední louka
  { kind: 'poppy', x: 0.345, row: 0.605, h: 0.50, w: 0.085, lean: -0.03 },
  { kind: 'daisy', x: 0.800, row: 0.610, h: 0.56, w: 0.080, lean: 0.03 },
  { kind: 'poppy', x: 0.300, row: 0.630, h: 0.40, w: 0.075, lean: 0.03 },
  { kind: 'cornflower', x: 0.905, row: 0.640, h: 0.50, w: 0.075, lean: -0.02 },
  { kind: 'daisy', x: 0.180, row: 0.650, h: 0.58, w: 0.090, lean: 0.03 },
  { kind: 'stalk', x: 0.690, row: 0.655, ...LOW },
  { kind: 'puff', x: 0.055, row: 0.680, h: 0.52, w: 0.100, lean: 0.03 },
  { kind: 'poppy', x: 0.965, row: 0.690, h: 0.50, w: 0.090, lean: -0.03 },
  { kind: 'clover', x: 0.395, row: 0.700, h: 0.27, w: 0.055, lean: -0.02 },
  { kind: 'bell', x: 0.255, row: 0.715, h: 0.48, w: 0.080, lean: 0.03 },
  { kind: 'cornflower', x: 0.120, row: 0.745, h: 0.44, w: 0.080, lean: 0.03 },
  { kind: 'rock', x: 0.315, row: 0.745, w: 0.15, h: 0.085 },
  { kind: 'stalk', x: 0.425, row: 0.742, ...LOW },
  // mezi předními drahami
  { kind: 'mushrooms', x: 0.055, row: 0.8475, w: 0.13, h: 0.17 },
  { kind: 'stalk', x: 0.225, row: 0.8475, ...STALK },
  { kind: 'daisy', x: 0.555, row: 0.8475, h: 0.50, w: 0.095, lean: 0.035 },
  { kind: 'rock', x: 0.600, row: 0.8475, w: 0.11, h: 0.06 },
  { kind: 'dandelion', x: 0.735, row: 0.8475, h: 0.36, w: 0.085, lean: -0.03 },
  { kind: 'strawberry', x: 0.140, row: 0.9125, w: 0.19 },
  { kind: 'dandelion', x: 0.300, row: 0.9125, h: 0.25, w: 0.075, lean: 0.025 },
  { kind: 'clover', x: 0.655, row: 0.9125, h: 0.21, w: 0.055, lean: 0.02 },
  // popředí
  { kind: 'reeds', x: 0.000, row: 1.000, w: 0.13, h: 0.55 },
  { kind: 'reeds', x: 0.985, row: 1.000, w: 0.15, h: 0.70 },
  { kind: 'cornflower', x: 0.930, row: 1.005, h: 0.62, w: 0.080, lean: 0.03 },
  { kind: 'reeds', x: 0.225, row: 1.010, w: 0.08, h: 0.20 },
  { kind: 'reeds', x: 0.460, row: 1.015, w: 0.10, h: 0.13 },
  { kind: 'reeds', x: 0.700, row: 1.010, w: 0.10, h: 0.24 },
];

// podíl velikosti, který opravdu stojí v cestě: hlava květu je vysoko nad brouky
const FOOT = { rock: [0.60, 0.40], mushrooms: [0.75, 0.40], strawberry: [0.55, 0.40], reeds: [0.45, 0.25] };
const STEM = { half: 0.014, deep: 0.014 };

export const SOLIDS = ITEMS.map((it) => {
  const f = FOOT[it.kind];
  return { x: it.x, row: it.row, ...(f ? { half: it.w * f[0], deep: it.w * f[1] } : STEM) };
});
