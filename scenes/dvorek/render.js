/* Definice scény „Dvorek" — scéna jako data. Pole vysvětluje hlavička
   scenes/cretaceous/render.js; zvířata chodí po udusané hlíně mezi chalupou a stodolou
   (`walk`), krajina je z web/backdrops/dvorek.js. */

export default {
  backdrop: async () => (await import('/web/backdrops/dvorek.js')).create(),
  lighting: {
    // stejné hodnoty má web/backdrops/dvorek.js pro předkreslená stavení
    hemi: { sky: 0xd6e6ff, ground: 0x7a6a42, intensity: 1.10 },
    sun: { color: 0xfff0d2, intensity: 2.3, position: [0.45, 1.35, 1.0] },
    fill: { color: 0xa6c8ea, intensity: 0.5, position: [-0.8, 0.3, 0.6] },
  },
  bands: [
    // zadní dráhy jdou před stavením a za plotem, na ~3/4 tempa (jsou dál);
    // slepice a králík by tam byli jako mravenci
    { name: 'shoreFar', y0: 0.525, y1: 0.565, motions: ['walk'], lane: 'far',
      lanes: [0.532, 0.558], rateScale: 0.75, except: ['hen', 'rabbit'] },
    // tři přední dráhy, mezi nimi stojí věci z dvorek.layout.js
    { name: 'shore', y0: 0.80, y1: 0.95, motions: ['walk'], lane: 'near',
      lanes: [0.815, 0.88, 0.945] },
  ],
  motions: {
    walk: {
      sizeFraction: 0.234, baseSpeed: 0.030,
      // 30° od čistého profilu, stejně jako v lese: z ploché kulisy je objem
      turn: 0.524,
      strideRate: [0.12, 0.22],
      farChance: 0.35,
      // Poměr velikostí druhů: `sizePx` je odmocnina z plochy siluety, takže bez mapy by
      // slepice vyšla stejně velká jako kráva. Malá zvířata jsou proti skutečnosti větší,
      // ať je dítě na televizi najde.
      scale: { cow: 0.74, donkey: 0.63, pig: 0.54, ovecka: 0.54, rabbit: 0.34, hen: 0.35 },
      scaleDefault: 0.6,
      rest: { stand: [3, 9], fade: 0.7, spin: 0.5 },
      // planovac cinnosti: vetsinu casu chuze, zastaveni ma duvod (podivat
      // se na deti, rozhlednout se, odpocinout si az po delsi chuzi);
      // pole popisuje hlavicka scenes/cretaceous/render.js
      activities: {
        walk: { weight: 8, dur: [14, 30] },
        stand: { weight: 1, dur: [2, 4] },
        look: { weight: 3, dur: [2, 3.5] },
        lookaround: { weight: 2 },
        sit: { weight: 1.2, dur: [5, 9], after: 40 },
        lie: { weight: 0.8, dur: [5, 9], after: 70 },
        sleep: { chance: 0.5, dur: [8, 15], fade: 0.8 },
        jump: { weight: 0.4 },
        play: { weight: 0.4 },
        run: { weight: 0.8, dur: [1.5, 3], speed: 1.8, waitWeight: 0 },
        eat: { weight: 2, dur: [4, 8] },
        greet: { dur: [2.5, 4] },
        wait: { every: [3, 7], bored: 10 },
      },
    },
    fly: { sizeFraction: 0.334, baseSpeed: 0.055, bob: true },
    swim: { baseSpeed: 0.030 },
    sail: { baseSpeed: 0.018 },
  },
  paths: [
    // Trasy vedou po udusané hlíně mezi věcmi z web/backdrops/dvorek.layout.js: řádek
    // překážky smí trasa protnout jen v mezeře (hlídá tests/js/obstacles.test.js).
    // Okraje za obrazovkou (x −0,2 / 1,2) dovolí zvířeti odejít z obrazu a vrátit se.
    {
      // od vrat mezi staveními doprostřed dvorka, tam postojí
      name: 'od vrat', loop: false, species: null,
      points: [
        { x: 0.545, y: 0.545, do: 'walk' },
        { x: 0.545, y: 0.64, do: 'walk' },
        { x: 0.52, y: 0.72, do: 'stop', dwell: [3, 8] },
        { x: 0.47, y: 0.80, do: 'walk' },
        { x: 0.44, y: 0.88, do: 'walk' },
      ],
    },
    {
      // zezadu kolem stodoly na dvorek a pryč doleva dole
      name: 'ze stodoly', loop: false, species: null, except: ['hen', 'rabbit'],
      points: [
        { x: 1.20, y: 0.548, do: 'walk' },
        { x: 0.66, y: 0.556, do: 'walk' },
        { x: 0.55, y: 0.66, do: 'walk' },
        { x: 0.49, y: 0.76, do: 'stop', dwell: [3, 6] },
        { x: 0.44, y: 0.82, do: 'walk' },
        { x: 0.41, y: 0.88, do: 'walk' },
        { x: -0.20, y: 0.88, do: 'walk' },
      ],
    },
    {
      // ke korytu se napít a zase zpátky
      name: 'ke korytu', loop: false, species: null,
      points: [
        { x: -0.20, y: 0.815, do: 'walk' },
        { x: 0.60, y: 0.805, do: 'stop', dwell: [5, 10] },
        { x: 1.20, y: 0.805, do: 'walk' },
      ],
    },
    {
      name: 'před chalupou', loop: false, species: null, except: ['hen', 'rabbit'],
      points: [
        { x: -0.20, y: 0.545, do: 'walk' },
        { x: 0.50, y: 0.545, do: 'stop', dwell: [4, 9] },
        { x: 1.20, y: 0.545, do: 'walk' },
      ],
    },
    {
      name: 'přes dvorek', loop: false, species: null,
      points: [
        { x: -0.20, y: 0.88, do: 'walk' },
        { x: 0.44, y: 0.88, do: 'stop', dwell: [3, 8] },
        { x: 1.20, y: 0.88, do: 'walk' },
      ],
    },
    {
      // slepice pobíhají prostředkem a pořád se zastavují
      name: 'slepičí kolečko', loop: true, species: 'hen',
      points: [
        { x: 0.48, y: 0.785, do: 'stop', dwell: [2, 5] },
        { x: 0.51, y: 0.77, do: 'walk' },
        { x: 0.58, y: 0.75, do: 'stop', dwell: [3, 6] },
        { x: 0.53, y: 0.68, do: 'walk' },
        { x: 0.45, y: 0.72, do: 'stop', dwell: [2, 5] },
      ],
    },
  ],
  // co spadne zvířatům z mobilu: seno; každé si vezme jedno sousto
  food: { look: 'hay' },
  ambientMin: 6,
};
