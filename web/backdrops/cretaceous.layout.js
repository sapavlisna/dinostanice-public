/* Co kde stojí v křídové laguně. Jen čísla, bez DOM a three.js (viz forest.layout.js).

   Dinosauři jsou dlouzí (velociraptor 0,36 šířky v nejbližším plánu, apatosaurus 0,47),
   takže vedle sebe se mezi dvě řady věcí nevejdou. Přední dráhy jsou 0,795 / 0,870 / 0,945
   a mezi nimi stojí věci vlevo jen na 0,8325 a vpravo jen na 0,9075; prostředek je volný.
   Zadní břeh (0,532 / 0,558) zakrývají jen stromy na poloostrově a ostrově. */

export const WATER_TOP = 0.572, WATER_BOT = 0.765;
export const ISLAND = { x: 0.655, row: 0.628, half: 0.045 };
export const VOLCANO = { x: 0.300, row: 0.462, w: 1.75, h: 0.86, tilt: 0.10 };

export const ITEMS = [
  // poloostrov vlevo a ostrov: zadní břeh je za nimi
  { kind: 'araucaria', x: 0.030, row: 0.598, w: 0.27, h: 0.56 },
  { kind: 'treefern', x: 0.092, row: 0.606, w: 0.26, h: 0.34, lean: 0.03 },
  { kind: 'cycad', x: 0.135, row: 0.614, w: 0.20, h: 0.14 },
  { kind: 'araucaria', x: 0.172, row: 0.600, w: 0.22, h: 0.42 },
  { kind: 'horsetail', x: 0.222, row: 0.616, w: 0.12, h: 0.17 },
  { kind: 'palm', x: 0.648, row: 0.626, w: 0.26, h: 0.38, lean: -0.05 },
  { kind: 'cycad', x: 0.672, row: 0.631, w: 0.15, h: 0.11 },
  // mělčina u břehu
  { kind: 'horsetail', x: 0.420, row: 0.737, w: 0.13, h: 0.20 },
  { kind: 'rock', x: 0.485, row: 0.735, w: 0.12, h: 0.06 },
  { kind: 'horsetail', x: 0.800, row: 0.736, w: 0.15, h: 0.23 },
  { kind: 'rock', x: 0.905, row: 0.734, w: 0.17, h: 0.09 },
  // vlevo mezi zadní a prostřední dráhou
  { kind: 'cycad', x: 0.045, row: 0.8325, w: 0.24, h: 0.17 },
  { kind: 'treefern', x: 0.135, row: 0.8325, w: 0.40, h: 0.66, lean: 0.04 },
  { kind: 'nest', x: 0.235, row: 0.8325, w: 0.17, h: 0.05 },
  // vpravo mezi prostřední a přední dráhou
  { kind: 'skeleton', x: 0.685, row: 0.9075, w: 0.33, h: 0.07 },
  { kind: 'palm', x: 0.865, row: 0.9075, w: 0.40, h: 0.78, lean: -0.07 },
  { kind: 'cycad', x: 0.955, row: 0.9075, w: 0.24, h: 0.17 },
  // popředí
  { kind: 'fern', x: 0.020, row: 1.010, w: 0.22, h: 0.17 },
  { kind: 'cycad', x: 0.130, row: 1.030, w: 0.30, h: 0.22 },
  { kind: 'fern', x: 0.330, row: 1.015, w: 0.16, h: 0.11 },
  { kind: 'fern', x: 0.605, row: 1.020, w: 0.18, h: 0.13 },
  { kind: 'horsetail', x: 0.800, row: 1.030, w: 0.14, h: 0.24 },
  { kind: 'fern', x: 0.975, row: 1.015, w: 0.24, h: 0.18 },
];

// podíl šířky, který opravdu stojí v cestě: listy a koruny visí nad zvířaty nebo se ohnou
const FOOT = {
  araucaria: [0.12, 0.12], treefern: [0.07, 0.07], palm: [0.07, 0.07], cycad: [0.26, 0.16], horsetail: [0.50, 0.25],
  rock: [0.60, 0.40], nest: [0.52, 0.40], skeleton: [0.50, 0.14], fern: [0.45, 0.25],
};
export const SOLIDS = ITEMS.map((it) => {
  const [half, deep] = FOOT[it.kind];
  return { x: it.x, row: it.row, half: it.w * half, deep: it.w * deep };
});
