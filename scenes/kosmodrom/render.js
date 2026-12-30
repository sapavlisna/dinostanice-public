/* Definice scény „Kosmodrom" — scéna jako data. Pole vysvětluje hlavička
   scenes/cretaceous/render.js. Rakety nechodí po pásech: řídí je web/rockets.js podle
   `motions.rocket` a ramp z web/backdrops/kosmodrom.layout.js. */

import { PADS } from '/web/backdrops/kosmodrom.layout.js';

export default {
  backdrop: async () => (await import('/web/backdrops/kosmodrom.js')).create(),
  lighting: {
    // stejné hodnoty má web/backdrops/kosmodrom.js pro předkreslené stavby
    hemi: { sky: 0xb9b4ff, ground: 0x6a5470, intensity: 1.45 },
    sun: { color: 0xffd9ae, intensity: 2.5, position: [-0.55, 0.85, 1.0] },
    fill: { color: 0x8fa2ff, intensity: 0.9, position: [0.9, 0.3, 0.5] },
  },
  bands: [{ name: 'rampy', y0: 0.86, y1: 0.95, motions: ['rocket'] }],
  motions: {
    rocket: {
      sizeFraction: 0.215,
      turn: 0.42,                  // okno i přední ploutev jsou z tohohle úhlu vidět nejlíp
      // velikost se bere z plochy siluety, štíhlá raketa by bez toho přerostla věž
      scale: { mesicni: 0.96, sojuz: 0.95, hvezdna_lod: 0.93, trojita: 1.0, raketoplan: 1.02 },
      pads: PADS,
      stand: [10, 24],             // jak dlouho raketa stojí, než jí začne odpočet
      gap: [3, 8],                 // pauza mezi dvěma odpočty na celém kosmodromu
      count: 5,
      truck: 0.062,                // rychlost tahače v šířkách obrazovky za sekundu
      climb: 0.115,                // zrychlení při startu ve výškách obrazovky za s²
      away: [1.5, 4],               // jak dlouho není po startu vidět
      orbit: { y: [0.09, 0.27], row: 0.50, speed: 0.075 },
    },
  },
  paths: [],
  // co pošle mobil: kanystr s palivem, nejbližší raketa po něm hned startuje
  food: { motion: 'rocket', look: 'fuel', life: 15 },
  ambientMin: 5,
};
