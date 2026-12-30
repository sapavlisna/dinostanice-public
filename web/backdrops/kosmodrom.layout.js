/* Co kde na kosmodromu stojí. Jen čísla, bez DOM a three.js: čte to kreslič (kosmodrom.js),
   definice scény (rampy a cesty raket) i test, že si rakety s věcmi nepřekážejí.

   `x` = podíl šířky, `row` = řádek země, velikosti v násobcích výšky obrazovky v nejbližším
   plánu. Rampa má řádek, kde raketa stojí, a `road` = řádek cesty, po které na ni přijede. */

export const PADS = [
  { x: 0.300, row: 0.855, road: 0.932 },
  { x: 0.700, row: 0.855, road: 0.932 },
  { x: 0.500, row: 0.665, road: 0.735 },
  { x: 0.088, row: 0.665, road: 0.735 },
  { x: 0.912, row: 0.665, road: 0.735 },
];
export const PAD_R = 0.20;        // poloměr rampy

// za poslední rampou, upečené do pozadí
export const BUILDINGS = [
  { kind: 'hangar', x: 0.215, row: 0.532, ry: 0.32 },
  { kind: 'tower', x: 0.405, row: 0.535 },
  { kind: 'dish', x: 0.610, row: 0.530, ry: -0.5 },
  { kind: 'dish', x: 0.690, row: 0.520, ry: -0.3, scale: 0.8 },
  { kind: 'tanks', x: 0.860, row: 0.535 },
];

export const ITEMS = [
  // věž s lávkou stojí vedle rampy, vždycky kousek za raketou
  { kind: 'gantry', x: 0.196, row: 0.825, h: 0.62 },
  { kind: 'gantry', x: 0.804, row: 0.825, h: 0.62, flip: true },
  { kind: 'gantry', x: 0.432, row: 0.650, h: 0.60 },
  { kind: 'mast', x: 0.020, row: 0.800, h: 0.62 },
  { kind: 'mast', x: 0.980, row: 0.800, h: 0.62, flip: true },
  { kind: 'mast', x: 0.325, row: 0.600, h: 0.62 },
  { kind: 'mast', x: 0.675, row: 0.600, h: 0.62, flip: true },
  { kind: 'fueltank', x: 0.500, row: 0.830, w: 0.26 },
  { kind: 'crates', x: 0.075, row: 0.880, w: 0.15 },
  { kind: 'crates', x: 0.930, row: 0.875, w: 0.15 },
  { kind: 'cones', x: 0.500, row: 0.885, w: 0.24 },
];
