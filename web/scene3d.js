/* Vrstva s 3D tvory nad malovanou krajinou.

   Krajina zustava kreslena do 2D platna — je ruzne a hezci, nez co by dalo
   postavit v three.js. Tvory z hotovych modelu se kresli do pruhledneho
   WebGL platna nad ni. Aby obe vrstvy sedely, kamera je ortografická a
   nastavena v pixelech obrazovky: svetove X je X na obrazovce, svetove Y je
   -Y. Scena tak muze rikat "tenhle tvor stoji na x=430, y=780 a ma byt 260 px
   dlouhy" a nemusi vedet nic o perspektive.
*/

import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { clone as cloneSkinned } from './vendor/SkeletonUtils.js';
import { depthOf } from './obstacles.js';
import * as Kit from './backdrops/kit3d.js';
import * as Space from './backdrops/kit-space.js';
import * as Plume from './plume.js';
import { DECK } from './rockets.js';
import { LITE, makeCanvas, pixelRatio } from './backdrops/landscape.js';

const FORWARD_YAW = Math.PI / 2;   // modely koukaji na +Z, obrazovka doprava je +X
// Natoceni a kotva per typ pohybu. `turn` je naklon k divakovi (cisty profil
// je jen cara), `bank` naklon kolem osy pohledu — letec z profilu je car a
// naklon ukaze kridla, kam padla kresba. `anchor` rika, za co tvor visi:
// chodec za nohy na y=0 (modely maji pocatek na zemi), letec/plavec/lod za
// stred tela — nestoji na zemi, vznasi se.
// `turn`/`bank` jsou jen default: uhel je vec vzhledu krajiny, tak ho smi
// preladit definice sceny (motions.<typ>.turn/bank) a spawn ho posle sem.
const MOTION = {
  walk: { turn: 0.34, bank: 0, anchor: 'ground' },
  fly: { turn: 0.95, bank: -0.42, anchor: 'centre' },
  swim: { turn: 0.34, bank: 0, anchor: 'centre' },
  sail: { turn: 0.20, bank: 0, anchor: 'centre' },
  bird: { turn: 0.34, bank: 0, anchor: 'ground' },
  // motyl se kresli zepredu (kridla v rovine x-y), turn pi/2 = vzdy celem k divakovi
  butterfly: { turn: Math.PI / 2, bank: 0, anchor: 'centre' },
  // vznasejici se doplnky: postava (lehce otocena) a hvezda (zepredu)
  hover: { turn: 0.45, bank: 0, anchor: 'centre' },
  // postava kreslená zepředu (papírová), stojí na zemi a dívá se na diváka
  glide: { turn: Math.PI / 2, bank: 0, anchor: 'ground' },
  twinkle: { turn: Math.PI / 2, bank: 0, anchor: 'centre' },
  rocket: { turn: 0.42, bank: 0, anchor: 'ground' },
  // obyvatelé vesmíru se kreslí zepředu a pořád koukají na diváka (web/cosmos.js)
  space: { turn: 0, bank: 0, anchor: 'centre' },
};

// nula je platne natoceni (cisty profil), takze `||` by ji snedlo
function angle(given, dflt) {
  return typeof given === 'number' && isFinite(given) ? given : dflt;
}

// Chodidla se poznaji podle jmena kostry; podle nich se meri delka kroku.
// Koncove kosti (_end) se vynechavaji, jsou to jen spicky bez vlastniho pohybu.
// Kostra bez chodidel (zvirata od Quaternia konci nohu kosti LowerLeg) dostane
// misto nich spicku nohy — koncovou kost retezu nohy, ta lezi na kopytu.
const FOOT = /foot|toe|paw|hoof/i;
const LEG_TIP = /leg[^/]*_end$/i;

function feetOf(model) {
  const feet = [], tips = [];
  model.traverse((o) => {
    if (FOOT.test(o.name) && !/_end$/.test(o.name)) feet.push(o);
    else if (LEG_TIP.test(o.name)) tips.push(o);
  });
  return feet.length ? feet : tips;
}

const STRIDE_SAMPLES = 32;

// Pohled k divakovi: toci se jen krk a hlava, ne telo. Textura je bokorys,
// takze celo a hrudnik se od ~30-45 stupnu k divakovi rozmazou — proto strop.
// Koncove kosti (_end) jsou jen spicky. Ryby nemaji krk, hlava je Main1.
const NECK = /neck/i;
const HEAD = /head/i;
// materialy s barvou z modelu, ne z kresby: oci (dinostanice/refine.py), blanita kridla
// a telo pod krovkami (tools/make_ladybug.py), jazyk (tools/make_snake.py), odlesk na skle (tools/make_rocket.py)
export const OWN_COLOUR = /^(Oko|Blana|Vnitrek|Jazyk|Odlesk)$/;
const LOOK = { max: 0.61, pitch: 0.12, fade: 0.6, split: 0.4 };   // split = podil krku

const loader = new GLTFLoader();
const textureLoader = new THREE.TextureLoader();
const glbCache = new Map();
const texCache = new Map();
const strideCache = new Map();

let renderer = null;
let scene = null;
let camera = null;
const actors = new Set();

let notify = () => {};
export function onNote(fn) { notify = fn; }

function initRenderer(canvas) {
  // Reset GPU driveru u kiosku je realny scenar; bez preventDefault() se
  // kontext uz nikdy neobnovi, tak se scena radsi cela nacte znovu.
  canvas.addEventListener('webglcontextlost', (e) => {
    if (!renderer) return;
    e.preventDefault();
    notify('Grafika se restartovala, scéna se za chvíli načte znovu…');
    setTimeout(() => location.reload(), 3000);
  });
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !LITE });
  renderer.setPixelRatio(pixelRatio());
  renderer.setClearAlpha(0);
  renderer.sortObjects = true;

  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(0, 1, 0, -1, -20000, 20000);

  // neutralni svetla, dokud scena nedoda vlastni (setLighting z definice sceny)
  setLighting(null);
}

let lights = [];
let size = { W: 1, H: 1 };

/* Svetla 3D vrstvy z dat sceny: {hemi: {sky, ground, intensity},
   sun: {color, intensity, position}, fill: {...}}. Bez argumentu neutralni
   default (dnesni kridove hodnoty), at tvor neni cerny ani bez definice. */
export function setLighting(cfg) {
  if (!scene) return;
  for (const l of lights) {
    scene.remove(l);
    if (l.target) scene.remove(l.target);
    l.dispose();                 // stinova mapa
  }
  lights = [];
  const c = cfg || {
    hemi: { sky: 0xcfe2ff, ground: 0x5c5b3a, intensity: 1.05 },
    sun: { color: 0xfff0d4, intensity: 2.1, position: [0.62, 1.35, 0.95] },
    fill: { color: 0x9fc4e8, intensity: 0.5, position: [-0.8, 0.3, 0.6] },
  };
  if (c.hemi) {
    lights.push(new THREE.HemisphereLight(c.hemi.sky, c.hemi.ground,
                                          c.hemi.intensity));
  }
  for (const key of ['sun', 'fill']) {
    const d = c[key];
    if (!d) continue;
    const l = new THREE.DirectionalLight(d.color, d.intensity);
    l.position.set(...d.position);
    if (key === 'sun') l.userData.dir = d.position;
    lights.push(l);
  }
  for (const l of lights) scene.add(l);
  fitSun();
}

/* 3D rekvizity krajiny (`backdrop.scenery()`): keře, kmeny, květiny. Stojí v téže vrstvě
   jako tvorové, takže kdo je blíž k divákovi, zakryje toho druhého — o to se stará depth
   buffer, ne pořadí kreslení. Krajina bez rekvizit jede po staru, bez stínů. */
const GROW_S = 1.4;                  // jak dlouho rekvizity při změně krajiny rostou / mizí
const stages = [];                   // [{root, items, scale, k, on}], poslední je platná
let ground = null;
let shadows = !LITE;                 // na slabé grafice je vypne hlídač v render()

/* `air` = čím je mezi věcmi a divákem prostor: {fog: {color, near, far}} v řádcích země,
   `shadow` a `shade` síla a barva stínu na zemi, `caustics` síla světelné síťky pod hladinou
   a `floor` řádek, kde začíná dno. */
let air = {};
export function setScenery(items, depthScale, around) {
  if (!renderer) return;
  air = around || {};
  // rozjezd nove krajiny se skube vzdycky, stiny kvuli nemu vypnout nechceme
  Object.assign(slow, { t: 0, n: 0, wait: 6 });
  for (const s of stages) s.on = false;
  if (items && items.length) {
    const mat = Kit.material({}, air.caustics), root = new THREE.Group();
    const list = items.map((at) => {
      if (LITE && !at.spots) return { at, mesh: null, flat: true };
      const mesh = at.spots ? Kit.herd(at.geometry, mat, at.spots.length) : new THREE.Mesh(at.geometry, mat);
      mesh.castShadow = at.cast !== false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      root.add(mesh);
      return { at, mesh };
    });
    scene.add(root);
    stages.push({ root, list, mat, depthScale, k: stages.length ? 0 : 1, on: true });
  }
  fitScenery();
}

function fitScenery() {
  const { W, H } = size;
  for (const s of stages) {
    const e = s.k * s.k * (3 - 2 * s.k);
    for (const it of s.list) {
      const { at, mesh } = it;
      if (it.flat) {
        if (mesh && it.made !== W + 'x' + H) dropFlat(it);
        if (it.mesh) it.mesh.scale.setScalar(Math.max(1e-3, e));
      } else if (at.spots) Kit.plant(mesh, at.spots, W, H, s.depthScale, e);
      else Kit.seat(mesh, { ...at, scale: Math.max(1e-3, (at.scale || 1) * e) }, W, H, s.depthScale);
    }
  }
  scene.fog = air.fog ? new THREE.Fog(air.fog.color, -depthOf(air.fog.near, H), -depthOf(air.fog.far, H)) : null;
  if (ground) {
    scene.remove(ground);
    ground.traverse((o) => { o.geometry.dispose(); o.material.dispose(); });
    ground = null;
  }
  if (stages.some((s) => s.on) && shadows) {
    scene.add(ground = Kit.ground(W, H, air.shadow, air.shade, air.floor));
    if (air.caustics) ground.add(Kit.causticFloor(W, H, air.floor, air.caustics * 0.7));
  }
  fitSun();
}

function fitSun() {
  const on = !!ground, sun = lights.find((l) => l.userData.dir);
  if (!renderer) return;
  if (renderer.shadowMap.enabled !== on) {
    renderer.shadowMap.enabled = on;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  if (!sun) return;
  if (on) { Kit.shadowSun(sun, sun.userData.dir, size.W, size.H, 2048); scene.add(sun.target); }
  else { sun.castShadow = false; }
}

/* Odlehčený režim: strom má tisíce trojúhelníků, ale kamera se nehýbe. Každá věc se proto
   jednou vyfotí a do scény jde jen jako obrázek ve své hloubce — zvířata ji míjejí celou
   zepředu, nebo celou zezadu (obstacles.js), takže se to nepozná. */
function flatten(s, it) {
  const { W, H } = size, k = renderer.domElement.width / W;
  const real = Kit.seat(new THREE.Mesh(it.at.geometry, s.mat), it.at, W, H, s.depthScale);
  const others = scene.children.filter((o) => !o.isLight && o.visible);
  for (const o of others) o.visible = false;
  scene.add(real);
  renderer.render(scene, camera);
  const box = new THREE.Box3().setFromObject(real);
  scene.remove(real);
  for (const o of others) o.visible = true;
  it.at.geometry.dispose();
  it.made = W + 'x' + H;
  const x0 = Math.max(0, Math.floor(box.min.x * k)), x1 = Math.min(W * k, Math.ceil(box.max.x * k));
  const y0 = Math.max(0, Math.floor(-box.max.y * k)), y1 = Math.min(H * k, Math.ceil(-box.min.y * k));
  if (x1 - x0 < 1 || y1 - y0 < 1) return;
  const c = makeCanvas(x1 - x0, y1 - y0), w = c.width / k, h = c.height / k;
  c.getContext('2d').drawImage(renderer.domElement, -x0, -y0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  map.onUpdate = () => { c.width = c.height = 1; };      // kopie na grafice stačí
  const at = real.position;
  const plane = new THREE.PlaneGeometry(w, h).translate(x0 / k + w / 2 - at.x, -y0 / k - h / 2 - at.y, 0);
  it.mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.02, fog: false }));
  it.mesh.position.copy(at);
  it.mesh.scale.setScalar(Math.max(1e-3, s.k * s.k * (3 - 2 * s.k)));
  s.root.add(it.mesh);
}

function dropFlat(it) {
  if (it.mesh) {
    it.mesh.removeFromParent();
    it.mesh.geometry.dispose();
    it.mesh.material.map.dispose();
    it.mesh.material.dispose();
  }
  it.mesh = it.made = null;
}

/* Jedna věc na snímek, ať se televize při startu nezasekne. */
function flattenNext() {
  const s = stages[stages.length - 1], it = s && s.on && s.list.find((i) => i.flat && !i.made);
  if (it) flatten(s, it);
}

/* Místo počítaných stínů měkká skvrna pod nohama. */
let blobMap = null;
function blob() {
  if (!blobMap) {
    const c = makeCanvas(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    r.addColorStop(0, 'rgba(10,20,8,0.5)');
    r.addColorStop(1, 'rgba(10,20,8,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    blobMap = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
                           new THREE.MeshBasicMaterial({ map: blobMap, transparent: true, depthWrite: false, fog: false }));
  m.renderOrder = -1;
  return m;
}

function growScenery(dt) {
  if (stages.length === 0 || (stages.length === 1 && stages[0].on && stages[0].k >= 1)) return;
  for (let i = stages.length - 1; i >= 0; i--) {
    const s = stages[i];
    s.k = Math.max(0, Math.min(1, s.k + (s.on ? dt : -dt) / GROW_S));
    if (s.on || s.k > 0) continue;
    scene.remove(s.root);
    for (const it of s.list) {
      if (it.flat) { dropFlat(it); continue; }
      it.mesh.geometry.dispose();
      if (it.mesh.dispose) it.mesh.dispose();
    }
    s.mat.dispose();
    stages.splice(i, 1);
  }
  fitScenery();
}

/* Když snímky ani po rozjezdu nestíhají, jde se po krocích: nejdřív bez stínů,
   pak (slabé televize) nižší rozlišení vrstvy se zvířaty. */
const slow = { t: 0, n: 0, wait: 6, sharp: 1 };
const COARSE = [0.75, 0.55];
const TOO_SLOW = LITE ? 0.05 : 0.034;      // televize jede na 30 snímků
function relieve() {
  if (shadows) { shadows = false; fitScenery(); return; }
  const next = COARSE.find((k) => k < slow.sharp);
  if (!next) return;
  slow.sharp = next;
  renderer.setPixelRatio(pixelRatio() * next);
}
function watchSpeed(dt) {
  if (!(dt > 0)) return;
  if (slow.wait > 0) { slow.wait -= dt; return; }
  slow.t += dt; slow.n++;
  if (slow.t < 4) return;
  if (slow.t / slow.n > TOO_SLOW) relieve();
  slow.t = slow.n = 0;
}

export function init(canvas) {
  if (renderer) return '';
  try {
    initRenderer(canvas);
    return '';
  } catch (e) {
    renderer = null;
    return e.message || String(e);       // scena to musi umet rict nahlas
  }
}

export function resize(W, H) {
  if (!renderer) return;
  renderer.setSize(W, H, false);
  camera.left = 0;
  camera.right = W;
  camera.top = 0;
  camera.bottom = -H;
  camera.updateProjectionMatrix();
  size = { W, H };
  fitScenery();
}

/* Kresba 1782×1260 zabere na grafice 12 MB; na televizi stačí čtvrtina. */
function halve(tex) {
  const img = tex.image, c = makeCanvas(img.width / 2, img.height / 2);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  tex.image = c;
  tex.onUpdate = () => { c.width = c.height = 1; };
}

function texture(url, data = false) {
  let e = texCache.get(url);
  if (!e) {
    const tex = textureLoader.load(url, LITE ? halve : undefined, undefined, () => {
      // nahradni jednobarevna textura: tvor je videt a chyba je nahlasena,
      // misto tichoucke bile siluety
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const g = c.getContext('2d');
      g.fillStyle = '#c9c9c9';
      g.fillRect(0, 0, 1, 1);
      tex.image = c;
      tex.needsUpdate = true;
      notify('textura se nenačetla: ' + url);
    });
    tex.flipY = false;                       // glTF ma pocatek UV vlevo nahore
    tex.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.anisotropy = LITE ? 2 : 8;
    // katalogove textury sdili vsichni ambientni tvori a drzi se trvale;
    // textura ulovku zije jen dokud je jeji tvor ve scene (refcount)
    e = { tex, refs: 0, keep: !LITE && url.startsWith('/models3d/') };
    texCache.set(url, e);
  }
  e.refs++;
  return e.tex;
}

function dropTexture(url) {
  const e = texCache.get(url);
  if (!e) return;
  e.refs--;
  if (e.refs <= 0 && !e.keep) {
    e.tex.dispose();
    texCache.delete(url);
  }
}

function source(url) {
  let p = glbCache.get(url);
  if (!p) {
    p = new Promise((ok, bad) => loader.load(url, ok, undefined, bad));
    p.catch(() => glbCache.delete(url));     // at jeden sitovy zadrhel druh nezabije
    glbCache.set(url, p);
  }
  return p;
}

function measure(object) {
  /* Rozmer modelu v bind poze.

     Box3.setFromObject() se u skinovanych meshu pta na SkinnedMesh.boundingBox,
     ktery pocita z aktualni pozy — a protoze kosti uz nesou transformaci
     skeletu, jeste jednou se na nej vrstvi matrixWorld meshe. Vyjde z toho
     obalka o dva rady vetsi a s prohozenymi osami. Meritko tvora navic nema na
     poze zaviset, jinak by se pri kazdem kroku nafukoval. */
  const box = new THREE.Box3().makeEmpty();
  const one = new THREE.Box3();
  object.updateWorldMatrix(true, true);
  object.traverse((o) => {
    if (!o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(one.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  });
  return box;
}


function screenBox(box, quat) {
  /* Obalka modelu po natoceni — z ni se pocita meritko, aby zadany rozmer
     platil na obrazovce a ne v modelu. Letec natoceny k divakovi zabira po
     sirce min nez jeho rozpeti. */
  const out = new THREE.Box3().makeEmpty();
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z).applyQuaternion(quat);
    out.expandByPoint(v);
  }
  return out;
}

function trimTail(clip) {
  /* Odřízne mrtvý konec klipu.

     Velociraptorova chůze má za odkráčeným cyklem ještě půl cyklu nehybné
     pózy. Ve smyčce z toho je tvor, který se uprostřed chůze zastaví — a scéna
     ho přesto posouvá dál. Hledá se, odkud už se žádná kost nehýbe: mezi
     klíčovými snímky nehybného konce zbývají jen setiny promile, kdežto živá
     animace jde po promilích rozsahu i víc. */
  let quiet = 0;
  for (const track of clip.tracks) {
    const v = track.values, t = track.times, n = t.length;
    if (n < 3) continue;
    const width = v.length / n;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < v.length; i++) {
      if (v[i] < lo) lo = v[i];
      if (v[i] > hi) hi = v[i];
    }
    const eps = (hi - lo) * 1e-3;
    let f = n - 1;
    while (f > 0) {
      let step = 0;
      for (let c = 0; c < width; c++) {
        step = Math.max(step, Math.abs(v[f * width + c] - v[(f - 1) * width + c]));
      }
      if (step > eps) break;
      f--;
    }
    quiet = Math.max(quiet, t[f]);      // stopa, ktera se hybe nejdele, rozhoduje
  }
  // Zdrzeni kratsi nez ctvrtina klipu je soucast pohybu, ne mrtvy konec.
  if (quiet < clip.duration && quiet >= clip.duration * 0.25) clip.duration = quiet;
}

/* Posun těla po úsecích cyklu z nohou, které opravdu stojí: průměr rychlosti
   všech, co jsou u země. Nejrychlejší noha by brala i zadní nohu při odrazu —
   zvířata mají zadní krok delší než přední, a tvor by se pak posouval o polovinu
   rychleji, než mu nohy šlapou. Když nestojí žádná (cval), letí tělo setrvačností
   průměrnou rychlostí. */
const CONTACT = 0.1;       // noha stoji do desetiny sveho zdvihu

function contactTravel(z, y) {
  const N = z[0].length;
  const low = y.map((v) => {
    const lo = Math.min(...v);
    return lo + (Math.max(...v) - lo) * CONTACT;
  });
  const steps = Array.from({ length: N }, (_, k) => {
    const n = (k + 1) % N;
    const on = z.filter((_v, i) => y[i][k] <= low[i] && y[i][n] <= low[i])
      .map((v) => v[k] - v[n]);
    return on.length ? Math.max(0, on.reduce((s, v) => s + v, 0) / on.length) : null;
  });
  const known = steps.filter((v) => v !== null);
  const mean = known.reduce((s, v) => s + v, 0) / (known.length || 1);
  return steps.map((v) => (v === null ? mean : v));
}

function strideOf(key, model, handle, clip, action = handle.action) {
  /* Dráha, kterou tvor ujde za jeden cyklus animace, odečtená z chodidel.

     Klipy šlapou na místě — kostra se nikam neposouvá, takže scéna nemá odkud
     vzít, jak rychle tvorem posunout. Hádat se to nedá: každý model má jinak
     dlouhý krok i jinak dlouhý cyklus, a jak moc se odhad mine, tak moc tvor
     po zemi klouže, nebo naopak přešlapuje, aniž by se posouval.

     Noha, která se v modelu sune dozadu nejrychleji, je ta, co právě stojí na
     zemi; ostatní se zvedají nebo dosedají. Kolik za cyklus ujede, tolik se
     musí posunout tvor. Sčítá se přes celý cyklus, ne jen rozkyv jedné nohy —
     na jeden cyklus přijdou dva kroky, každý za jednu nohu.

     Vedle celkové dráhy se ukládá i kumulativní křivka posunu po fázi klipu
     (`cum`, normalizovaná 0..1) — stojná noha se nesune konstantně, takže
     `walked()` z ní čte, kolik tvor ujde za konkrétní úsek cyklu.

     Kostra bez kostí chodidel (zvířata, hmyz) se měří podle kontaktu se zemí
     (`contactTravel`). Dinosauři zůstávají u nejrychlejší nohy: jejich tempa
     ve scene.json jsou naladěná okem proti téhle míře. */
  if (strideCache.has(key)) return strideCache.get(key);

  const feet = feetOf(model);
  const byContact = feet.length > 0 && feet.every((f) => LEG_TIP.test(f.name));
  const N = STRIDE_SAMPLES;
  let travel = 0;
  const cum = new Float64Array(N + 1);
  if (feet.length && clip.duration > 0) {
    const z = feet.map(() => new Float64Array(N)), y = feet.map(() => new Float64Array(N));
    const keep = action.time;
    // meri se jen tenhle klip: zastavky (vaha 0) a pripadne chuze se odstavi
    const main = handle.action, solo = action !== main;
    if (solo) { main.setEffectiveWeight(0); action.setEffectiveWeight(1); }
    for (let k = 0; k < N; k++) {
      action.time = k * clip.duration / N;
      handle.mixer.update(0);                  // pozice kostí pro tenhle okamžik
      model.updateWorldMatrix(true, true);
      for (let i = 0; i < feet.length; i++) {
        z[i][k] = feet[i].matrixWorld.elements[14];
        y[i][k] = feet[i].matrixWorld.elements[13];
      }
    }
    action.time = keep;
    if (solo) { action.setEffectiveWeight(0); main.setEffectiveWeight(1); }

    const contact = byContact ? contactTravel(z, y) : null;
    for (let k = 0; k < N; k++) {
      let back = contact ? contact[k] : 0;
      for (let i = 0; !contact && i < feet.length; i++) {
        back = Math.max(back, z[i][k] - z[i][(k + 1) % N]);
      }
      travel += back;
      cum[k + 1] = travel;
    }
  }
  if (travel > 0) for (let k = 0; k <= N; k++) cum[k] /= travel;
  const stride = { travel, cum: travel > 0 ? cum : null };
  strideCache.set(key, stride);
  return stride;
}

function find(clips, name) {
  return clips.find((c) => c.name === name)
      || (name ? clips.find((c) => c.name.endsWith(name)) : undefined);
}

export async function spawn(entry) {
  if (!renderer) throw new Error('WebGL není k dispozici');
  const gltf = await source(entry.glb);
  const model = cloneSkinned(gltf.scene);

  const tex = texture(entry.texture);
  // povrch druhu (katalog): lesk a vyska, ktera sedi na kazde zvire druhu, i vybarvene ditetem
  const surface = entry.material || {};
  const bump = entry.bump && !LITE ? texture(entry.bump, true) : null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;                 // skinning vytahuje vrcholy z bind bboxu
    if (OWN_COLOUR.test(o.material.name)) return;
    o.material = LITE ? new THREE.MeshLambertMaterial({ map: tex }) : new THREE.MeshStandardMaterial({
      map: tex, roughness: angle(surface.roughness, 0.88), metalness: 0,
      ...(bump ? { bumpMap: bump, bumpScale: angle(surface.bump, 1) } : {}),
    });
  });

  const mo = MOTION[entry.motion] || MOTION.walk;
  const grounded = mo.anchor === 'ground';
  const yaw = FORWARD_YAW - angle(entry.turn, mo.turn);
  const bank = angle(entry.bank, mo.bank);
  // pohled shora: nakloni tvora hrbetem k divakovi, at je videt, co z ciste strany mizi
  // (vlny leziciho hada, krovky berusky); kamera sama kouka vodorovne
  const pitch = angle(entry.pitch, 0);

  const box = measure(model);
  const centre = box.getCenter(new THREE.Vector3());
  // Chodec visi za nohy, ostatni za stred tela. Nohy jsou na y = 0: modely maji
  // pocatek na zemi. Spodek obalky by nesedel — triceratops ma bind pozu, ktera
  // sahá pet jednotek pod nej, a ve sceně by se pak vznasel nad piskem.
  const anchor = new THREE.Vector3(centre.x, grounded ? 0 : centre.y, centre.z);
  model.position.sub(anchor);

  // Letec z listu je kresleny shora (hlava +Y, hrbet +Z, rozpeti X). `side` ho
  // prehodi do konvence chodce — hlava +Z, hrbet +Y — takze letí bokem, ne hlavou nahoru.
  const orient = new THREE.Group();
  if (entry.side) orient.quaternion.set(0, Math.SQRT1_2, Math.SQRT1_2, 0);
  orient.add(model);
  const spin = new THREE.Group();
  spin.add(orient);
  const root = new THREE.Group();
  root.rotation.x = pitch;
  root.add(spin);

  // stejne poradi jako v hierarchii nize: root naklani, spin otaci, orient prehazuje osy
  const q = new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 0, 1), bank)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))
    .multiply(orient.quaternion);
  const shifted = box.clone().translate(anchor.clone().negate());
  const onScreen = screenBox(shifted, q);

  const length = onScreen.max.x - onScreen.min.x;
  // chodec se meri od zeme nahoru, ne pres celou obalku: triceratopsu sahá bind
  // poza pod nulu a vyska by z toho vysla o polovinu vetsi
  const height = grounded ? onScreen.max.y : onScreen.max.y - onScreen.min.y;

  const handle = {
    id: entry.id, glb: entry.glb, motion: entry.motion, root, spin, yaw, bank,
    length, height, texUrl: entry.texture,
    // Meritko se vaze na plochu siluety, ne na delku. Kdyby vsichni meli stejnou
    // delku, apatosaurus — samy krk a ocas — by vedle tyranosaura vypadal jako
    // jesterka.
    sizePx: Math.sqrt(length * height),
    mixer: new THREE.AnimationMixer(model),
    jets: [],                        // ústí trysek raket (kosti Jet…), viz exhaust
    feet: feetOf(model),             // pro mereni prokluzu (tools/gait_report.py)
    action: null,
    breaks: {},                      // pozy, do kterych se da prolnout
    breakDur: {},
    breakStride: {},                 // krok klipu, ktery se taky chodi (run)
    look: null,
  };

  let neck = null, head = null;
  model.traverse((o) => {
    if (!o.isBone || /_end$/.test(o.name)) return;
    if (!neck && NECK.test(o.name)) neck = o;
    if (!head && HEAD.test(o.name)) head = o;
  });
  if (!head) model.traverse((o) => { if (!head && o.isBone && o.name === 'Main1') head = o; });
  model.traverse((o) => { if (o.isBone && /^Jet/.test(o.name)) handle.jets.push(o); });
  // bez kosti hlavy se pohled tise vypne (look() nic nedela)
  if (head) {
    handle.look = { neck, head, w: 0, want: 0, bow: 0, ...LOOK,
                    keepNeck: new THREE.Quaternion(), keepHead: new THREE.Quaternion() };
  }

  const clip = find(gltf.animations, entry.clip) || gltf.animations[0];
  if (clip) {
    trimTail(clip);
    handle.action = handle.mixer.clipAction(clip).play();
    handle.duration = clip.duration;
    // Krok v delkach tela, promitnuty do osy obrazovky stejne jako `length`,
    // aby scena mohla rychlost spocitat rovnou v podilech sirky obrazovky.
    const stride = strideOf(entry.glb + '|' + clip.name, model, handle, clip);
    // Kdo nohy nemá (ryba, šnek, housenka), dostane posun na cyklus z katalogu.
    handle.strideBodies = stride.cum ? stride.travel * Math.abs(Math.sin(yaw)) / length
                                     : entry.stride || 0;
    handle.phaseCum = stride.cum;
    handle.action.time = Math.random() * clip.duration;   // at neslapou v zakrytu
  }

  /* Zastavky: stani, skok, cokoli dalsiho z katalogu. Bezi porad, jen s nulovou
     vahou — scena je prolina pres chuzi, misto aby prehazovala klipy. Prechod je
     tak plynuly a nemusi se resit, ve ktere fazi kroku se tvor zastavil. */
  for (const [name, clipName] of Object.entries(entry.breaks || {})) {
    const c = handle.action && clipName && find(gltf.animations, clipName);
    if (!c) continue;
    trimTail(c);
    const action = handle.mixer.clipAction(c).play();
    action.setEffectiveWeight(0);
    action.time = Math.random() * c.duration;
    handle.breaks[name] = action;
    handle.breakDur[name] = c.duration;
    if ((entry.gaits || []).includes(name)) {
      const st = strideOf(entry.glb + '|' + c.name, model, handle, c, action);
      if (st.cum) {
        handle.breakStride[name] = { bodies: st.travel * Math.abs(Math.sin(yaw)) / length,
                                     cum: st.cum };
      }
    }
  }

  if (LITE && grounded && entry.motion !== 'rocket') scene.add(handle.blob = blob());
  root.visible = false;                      // dokud scena nerekne kam
  scene.add(root);
  actors.add(handle);
  return handle;
}

export function place(handle, at) {
  const s = at.scale;
  handle.root.position.set(at.x, -at.y, depthOf(at.row, size.H));
  handle.root.scale.setScalar(s);
  const bank = typeof at.bank === 'number' ? at.bank : handle.bank;
  handle.root.rotation.z = bank * (at.face < 0 ? -1 : 1);
  if (handle.blob) {
    const wide = handle.length * s;
    handle.blob.visible = !at.hidden;
    handle.blob.position.set(at.x, -at.y, depthOf(at.row, size.H) - 1);
    handle.blob.scale.set(wide * (0.55 + 0.45 * Math.abs(at.face)), wide * 0.16, 1);
  }
  // face je -1..1: mezi tim se tvor otaci na miste a prochazi celem k divakovi
  // `turn` (volitelne) prebije natoceni z nacteni: scena tim tvora stoci po smeru chuze
  const yaw = typeof at.turn === 'number' ? FORWARD_YAW - at.turn : handle.yaw;
  handle.spin.rotation.y = at.face * yaw;
  handle.root.visible = !at.hidden;
}

export function speed(handle, timeScale) {
  if (handle.action) handle.action.timeScale = timeScale;
}

/* Kolik délek těla tvor ujde za dt při aktuálním timeScale — po kumulativní
   křivce klipu, ne průměrem. Čte action.time, ale neposouvá ho: mixer ho
   v render() posune o totéž dt. */
export function walked(handle, dt) {
  if (!handle.action || !handle.phaseCum) return null;
  return travelled(handle.action, handle.phaseCum, handle.strideBodies, dt);
}

/* Totez pro zastavku, ktera se taky chodi (beh): po krivce jejiho klipu. */
export function walkedBreak(handle, name, dt) {
  const st = handle.breakStride[name];
  if (!st || !handle.breaks[name]) return 0;
  return travelled(handle.breaks[name], st.cum, st.bodies, dt);
}

/* Natural tempo klipu zastavky v delkach tela za sekundu (pri timeScale 1). */
export function breakNatural(handle, name) {
  const st = handle.breakStride[name];
  return st ? st.bodies / handle.breakDur[name] : 0;
}

export function breakSpeed(handle, name, timeScale) {
  if (handle.breaks[name]) handle.breaks[name].timeScale = timeScale;
}

function travelled(a, cum, bodies, dt) {
  const dur = a.getClip().duration;
  const adv = dt * a.timeScale;
  const f = (t) => {
    const p = (t / dur) * (cum.length - 1);
    const i = Math.min(cum.length - 2, Math.floor(p));
    return cum[i] + (p - i) * (cum[i + 1] - cum[i]);
  };
  const t0 = a.time % dur, t1 = t0 + adv;
  const whole = Math.floor(t1 / dur);
  return bodies * (whole + f(t1 - whole * dur) - f(t0));
}

/* Tahač pod raketou: jedna geometrie pro všechny, kdo ho nepotřebuje, žádný nemá. */
let truckShape = null, truckPaint = null;
export function truck(handle, at, depthScale) {
  if (!at) { if (handle.truck) handle.truck.visible = false; return; }
  if (!handle.truck) {
    truckShape = truckShape || Space.crawler({ deck: DECK });
    truckPaint = truckPaint || Kit.material();
    handle.truck = new THREE.Mesh(truckShape, truckPaint);
    handle.truck.castShadow = handle.truck.receiveShadow = true;
    handle.truck.frustumCulled = false;
    scene.add(handle.truck);
  }
  Kit.seat(handle.truck, { x: at.x, row: at.row, tilt: 0.16 }, size.W, size.H, depthScale);
  handle.truck.visible = true;
}

/* Plamen a kouř z trysky; volá se až po `place`. `ground` = řádek země pod raketou, nebo null. */
export function exhaust(handle, { burn, puff, ground }, dt) {
  if (!(burn > 0 || puff > 0)) return;
  Plume.attach(scene);
  const { position: p, scale, rotation } = handle.root;
  const jets = handle.jets.map((j) => j.getWorldPosition(new THREE.Vector3()));
  Plume.exhaust({ x: p.x, y: p.y, z: p.z, jets, angle: rotation.z, size: handle.height * scale.y, ground: ground == null ? null : -ground * size.H, burn, puff }, dt);
}

/* Tvor bez stínu na zemi (letí vysoko nad ní). */
export function unshade(handle) { handle.root.traverse((o) => { if (o.isMesh) o.castShadow = false; }); }

/* Jiskry za kometou: trousí se z ohonu a zůstávají viset v prostoru. */
const _spot = new THREE.Vector3();
export function stardust(handle, dt) {
  Plume.attach(scene);
  const long = handle.length * handle.root.scale.x, high = handle.height * handle.root.scale.y;
  Plume.sparks({ rate: 34, long, high, at: (u, v) => _spot.set((0.30 - 0.80 * u) * long, v * high * 0.42 * (1 - 0.6 * u), 0).applyAxisAngle(_zAxis, handle.root.rotation.z).add(handle.root.position) }, dt);
  const p = handle.root.position;
  Plume.glow({ x: p.x + long * 0.22, y: p.y, z: p.z - 40, r: high * 1.05, rgb: [1.0, 0.62, 0.26], a: 0.55 });
}
const _zAxis = new THREE.Vector3(0, 0, 1);

/* Záře za hvězdičkou. */
export function halo(handle, a) {
  Plume.attach(scene);
  const p = handle.root.position, r = handle.height * handle.root.scale.y;
  Plume.glow({ x: p.x, y: p.y, z: p.z - r * 0.4, r: r * 0.95, rgb: [1.0, 0.80, 0.34], a });
}

/* Prach, který se zvedne, když skokan dopadne na Měsíc. */
export function moondust(handle, row) {
  Plume.attach(scene);
  const p = handle.root.position;
  Plume.thud({ x: p.x, y: -row * size.H, z: p.z, size: handle.height * handle.root.scale.y });
}

/* Vahy zastavenych poz najednou ({jmeno: vaha}); chuze dostane zbytek do
   jednicky. Vic poz nez jedna se hodi pri prolinani stani do lehnuti — jedna
   klesa, druha roste, chuze zustava na nule. */
export function blendMix(handle, weights) {
  if (!handle.action) return;
  let on = 0;
  for (const [key, action] of Object.entries(handle.breaks)) {
    const w = weights[key] || 0;
    action.setEffectiveWeight(w);
    on += w;
  }
  handle.action.setEffectiveWeight(Math.max(0, 1 - Math.min(1, on)));
}

/* Skok se ma prehrat od zacatku, ne odkud prave bezi. */
export function restart(handle, name) {
  if (handle.breaks[name]) handle.breaks[name].time = 0;
}

/* Jednorazove prehrani zastavky s podrzenim krajni pozy: lehnuti (Death) se
   prehraje jednou a tvor zustane lezet (LoopOnce + clampWhenFinished);
   s `reverse` bezi tyz klip pozpatku od konce (timeScale -1) — vstavani. */
export function playClamped(handle, name, reverse = false) {
  const action = handle.breaks[name];
  if (!action) return;
  action.reset();                    // odparkuje paused/finished z minula
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.timeScale = reverse ? -1 : 1;
  if (reverse) action.time = action.getClip().duration;
  action.play();
}

/* Pohled k divakovi: weight 0..1 se k cili prolina rychlosti `fade`.
   `opts` z dat sceny smi prepsat strop (`max`, rad), naklon (`pitch`) a fade. */
export function look(handle, weight, opts) {
  const L = handle && handle.look;
  if (!L) return false;
  L.want = Math.max(0, Math.min(1, weight || 0));
  for (const k of ['max', 'pitch', 'fade']) {
    if (opts && typeof opts[k] === 'number' && isFinite(opts[k])) L[k] = opts[k];
  }
  return true;
}

/* Sklonění hlavy k zemi (0..1), když tvor jí. */
const BOW = 0.85;
export function bow(handle, k) { if (handle && handle.look) handle.look.bow = k; }

/* Kde má tvor na obrazovce tlamu (pixely). Špičku hlavy nese kost `Head_end`; kdo ji nemá,
   u toho se vezme kousek před kostí hlavy. */
const _mouth = new THREE.Vector3(), _ahead = new THREE.Vector3();
export function mouth(handle) {
  if (!handle || !handle.look) return null;
  const { head } = handle.look, tip = head.children.find((o) => /_end$/.test(o.name));
  handle.root.updateMatrixWorld(true);
  (tip || head).getWorldPosition(_mouth);
  handle.spin.getWorldQuaternion(_qw);
  _ahead.set(0, 0, 1).applyQuaternion(_qw).multiplyScalar(handle.length * handle.root.scale.x * (tip ? 0.01 : 0.06));
  _mouth.add(_ahead);
  return { x: _mouth.x, y: -_mouth.y };
}

const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _side = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qw = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _turn = new THREE.Quaternion();

/* Otoci kost o rotaci `qw` danou ve svete (kolem jejiho pocatku). Pocita se
   v lokalnim prostoru kosti pres svetovou rotaci rodice, takze nezalezi na
   tom, kam ma ktery model natocene osy kosti. */
function turnBone(bone, qw) {
  bone.parent.getWorldQuaternion(_qp);
  _q.copy(_qp).invert().multiply(qw).multiply(_qp);
  bone.quaternion.premultiply(_q);
  bone.updateMatrixWorld(true);
}

function applyLook(a, dt) {
  const L = a.look;
  L.w += Math.max(-dt / L.fade, Math.min(dt / L.fade, L.want - L.w));
  if (L.w <= 1e-3 && Math.abs(L.bow) < 1e-3) { L.w = Math.max(0, L.w); return false; }
  L.keepHead.copy(L.head.quaternion);
  if (L.neck) L.keepNeck.copy(L.neck.quaternion);

  a.root.updateMatrixWorld(true);
  // divak je na +Z (ortograficka kamera kouka podel -Z); smer tela je +Z
  // modelu po otoceni `spin`, uhel k divakovi se meri kolem osy "nahoru" tvora
  a.spin.getWorldQuaternion(_qw);
  _up.set(0, 1, 0).applyQuaternion(_qw);
  _fwd.set(0, 0, 1).applyQuaternion(_qw);
  const off = Math.atan2(_fwd.x, _fwd.z);      // 0 = celem k divakovi
  const yaw = -Math.sign(off) * Math.min(L.max, Math.abs(off)) * L.w;
  // naklon jen podle podilu natoceni, at tvor, co nekouka, nekyva hlavou
  const turned = L.max > 0 ? Math.abs(yaw) / L.max : 0;
  const pitch = L.pitch * turned + L.bow * BOW;
  // naklani se kolem boku uz natocene hlavy, jinak by se hlava naklopila do strany
  _fwd.applyAxisAngle(_up, yaw);
  _side.crossVectors(_up, _fwd).normalize();   // kladny uhel = hlava dolu

  const parts = L.neck ? [[L.neck, L.split], [L.head, 1 - L.split]] : [[L.head, 1]];
  for (const [bone, k] of parts) {
    _turn.setFromAxisAngle(_side, pitch * k)
         .multiply(_qw.setFromAxisAngle(_up, yaw * k));
    turnBone(bone, _turn);
  }
  return true;
}

export function remove(handle) {
  if (!handle) return;
  actors.delete(handle);
  handle.mixer.stopAllAction();
  handle.mixer.uncacheRoot(handle.mixer.getRoot());
  scene.remove(handle.root);
  if (handle.blob) {
    scene.remove(handle.blob);
    handle.blob.geometry.dispose();
    handle.blob.material.dispose();
  }
  if (handle.truck) scene.remove(handle.truck);
  // geometrie je sdilena z glbCache; televize si druh, ktery odesel, nenechava
  const last = LITE && ![...actors].some((a) => a.glb === handle.glb);
  if (last) glbCache.delete(handle.glb);
  handle.root.traverse((o) => {
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose();  // bone textura
    if (o.isMesh) o.material.dispose();
    if (o.isMesh && last) o.geometry.dispose();
  });
  dropTexture(handle.texUrl);
}

/* Televize drží paměť staré stránky, dokud ji sama neuklidí, a další se už nevejde. */
export function shut() {
  const r = renderer;
  renderer = null;
  if (r) { r.dispose(); r.forceContextLoss(); }
}

/* Diagnostika GPU pameti (pocty textur/geometrii), pro testy a kiosk. */
export function info() {
  return renderer ? { ...renderer.info.memory, shadows, sharp: slow.sharp } : null;
}

/* Jen posun animaci bez vykresleni — zrychleny chod sceny pro testy
   (DinoScene.fast) vola update + animate vickrat za snimek. */
export function animate(dt) {
  for (const a of actors) a.mixer.update(dt);
}

export function render(dt, real = dt) {
  if (!renderer) return;
  Kit.wind.value += dt;
  growScenery(real);
  watchSpeed(real);
  if (LITE) flattenNext();
  const looked = [];
  for (const a of actors) {
    a.mixer.update(dt);
    if (a.look && applyLook(a, dt)) looked.push(a);
  }
  Plume.update(dt);
  renderer.render(scene, camera);
  // pohled je jen pro tenhle snimek: kost, kterou zadny klip neanimuje, by se
  // jinak dotacela kazdy snimek o kus dal
  for (const a of looked) {
    a.look.head.quaternion.copy(a.look.keepHead);
    if (a.look.neck) a.look.neck.quaternion.copy(a.look.keepNeck);
  }
}
