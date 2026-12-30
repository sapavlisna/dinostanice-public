/* Definice scény „Vesmír" — scéna jako data. Pole vysvětluje hlavička
   scenes/cretaceous/render.js. Kdo kudy létá, řídí web/cosmos.js podle `motions.space`. */

import { EARTH, HOPS } from '/web/backdrops/vesmir.layout.js';
import { depthScale } from '/web/backdrops/landscape.js';

export default {
  backdrop: async () => (await import('/web/backdrops/vesmir.js')).create(),
  lighting: {
    // stejné hodnoty má web/backdrops/vesmir.js pro předkreslenou základnu
    hemi: { sky: 0xc4c8ff, ground: 0x5a5478, intensity: 1.25 },
    sun: { color: 0xfff3e0, intensity: 2.7, position: [-0.75, 0.80, 0.85] },
    fill: { color: 0x7f9cff, intensity: 0.85, position: [0.9, 0.35, 0.4] },
  },
  bands: [{ name: 'vesmir', y0: 0.10, y1: 0.60, motions: ['space'] }],
  motions: {
    space: {
      sizeFraction: 0.165,
      scale: { planeta: 1.0, satelit: 0.92, kometa: 0.95, ufo: 0.98, mimozemstan: 0.92, kosmonaut: 0.96, hvezda: 0.74 },
      ways: { planeta: 'drift', hvezda: 'drift', ufo: 'zip', satelit: 'orbit', kometa: 'flyby', kosmonaut: 'hop', mimozemstan: 'hop' },
      sky: [0.15, 0.52],           // kde se toulají (střed těla)
      depth: [0.74, 0.90],         // jak daleko od diváka
      room: 0.19,                  // rozestup letců v šířkách obrazovky
      drift: { speed: 0.022, stay: [9, 18], bob: 0.012, sway: 0.13 },
      zip: { speed: 0.42, stay: [5, 11], bob: 0.010, sway: 0.16 },
      orbit: { x: EARTH.x, y: EARTH.row - EARTH.up * depthScale(EARTH.row), radius: 0.185, flat: 0.060, tilt: 0.075, row: 0.62, deep: 0.13, period: 34 },
      flyby: { speed: 0.150, y: [0.10, 0.40], row: [0.78, 0.94], away: [4, 11] },
      hop: { rows: HOPS, length: 0.105, height: 0.105, time: 1.7, rest: [2.5, 7], gap: 0.13 },
      wave: { every: [9, 20], time: [2.4, 3.6] },
    },
  },
  paths: [],
  // co pošle mobil: hrst hvězdného prachu, ke které se všichni slétnou
  food: { motion: 'space', look: 'stardust', y: 0.36, life: 15 },
  ambientMin: 6,
};
