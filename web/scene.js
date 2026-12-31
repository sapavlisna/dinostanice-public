/* The living scene: keeps the cast, moves them through their habitats and
   listens for new arrivals. Drawing the landscape is backdrop's job, posing a
   3D creature is scene3d's; this file only decides who is where.

   Tvorove se kresli do WebGL vrstvy nad krajinou (scene3d), krajina a efekty
   do 2D platna pod ni. */

import * as Scene3D from './scene3d.js';
import * as Tune from './tune.js';
import * as Roster from './roster.js';
import * as Logic from './scenelogic.js';
import * as Rockets from './rockets.js';
import * as Cosmos from './cosmos.js';
import { seatGuests, swoop } from './feast.js';
import { clearRow, freeX } from './obstacles.js';
import { ramp, settle } from './crowd.js';
import { LITE, pixelRatio } from './backdrops/landscape.js';

/* Stanice: tajny odkaz /tv/<token> ze spravy. Holé /tv vezme odkaz, ke
   kteremu byla televize naposled pripojena (localStorage), jinak ukaze
   parovaci kod a ceka, az ho spravce zada. `?scene=` bez odkazu je ladici
   rezim (tools/) nad domaci stanici. Token se na stanici (`SID`, kterou
   pouziva API a dětský QR) prelozi pri startu. */
const STORE_KEY = 'dino.tv';
const PARAMS = new URLSearchParams(location.search);
function storedToken() {
  try { return localStorage.getItem(STORE_KEY) || ''; } catch (e) { return ''; }
}
function rememberToken(token) {
  try {
    if (token) localStorage.setItem(STORE_KEY, token); else localStorage.removeItem(STORE_KEY);
  } catch (e) { /* bez uloziste se jen nepamatuje */ }
}
const URL_TOKEN = (location.pathname.match(/^\/tv\/([A-Za-z0-9_-]+)/) || [])[1] || '';
const TOKEN = URL_TOKEN || storedToken();
let SID = TOKEN ? '' : (PARAMS.get('scene') ? 'tv' : '');
let SIDQ = 's=' + encodeURIComponent(SID);

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const fx = document.getElementById('stagefx');
const fxCtx = fx.getContext('2d');
const gl = document.getElementById('stage3d');
const toastEl = document.getElementById('toast');
const errEl = document.getElementById('err');
const hintEl = document.getElementById('hint');
const qrBtn = document.getElementById('qrbtn');

const MAX_ACTORS = 18;
// Jen pojistka proti grotesknimu tempu animace; cil urcuje strideRate
// z katalogu (per druh) nebo z definice sceny (default per motion).
// Max 2.4: rybi klipy maji jeden zaber na 2,3 s, zivemu ocasu to nestaci.
// Min 0.2: pomalejsi cile (bod 9) x0.75 zadni drahy (bod 1) legitimne
// potrebuji rate ~0.23 (trex), drivejsich 0.4 by zpomaleni tise orezalo.
const GAIT_RATE = { min: 0.2, max: 2.4 };
// Jak dlouho trvaji prechody scen: odchod tvora (zmenseni do ztracena)
// a prolnuti krajin.
const LEAVE_S = 0.8;
// Kdo je cely za okrajem, pospichá (podil sirky za s): nikdo ho nevidi a snek by
// jinak na sve predstaveni sel minutu.
const OFFSTAGE_SPEED = 0.05;
const XFADE_S = 1.6;
// Odchod se odehrava (bod 11): tvor dojde/doleti/dopluje za okraj vlastnim
// tempem; kdyz se EXIT_TIMEOUT_S nehne z mista (bug, zasek), spadne na
// stary fade. TAG_S je jmenovka nad novym ulovkem.
const EXIT_TIMEOUT_S = 20;
const TAG_S = 6;
// Prekvapeni z mobilu (bod 11): darek pada FEED_FALL_S, pak se otevre a jeho obsah
// lezi nejdele FEED_LIFE_S; ryba si kousne ve vzdalenosti FEED_REACH.
const FEED_FALL_S = 1.2;
const FEED_LIFE_S = 28;
const FEED_REACH = 0.04;
const BITE_S = 2.6;         // jedno sousto: sehnout se, utrhnout a sezvykat
const DIP_S = 0.6;          // ...z toho sehnuti
const JOY_S = 1.9;          // srdicka nad nakrmenym

/* Scena jako data (bod 8): vsechno, co je vlastnost krajiny — pasy, chovani
   pohybu, osvetleni, backdrop — zije v definici scenes/<key>/render.js. scene.js
   je jeden genericky stroj nad aktivni definici. Vyber sceny: `?scene=` v URL
   prebiji, jinak plati hodnota session ze serveru; zpravou `scene` z WS se
   prepina za behu. */
const SCENE_OVERRIDE = new URLSearchParams(location.search).get('scene') || '';
let sceneDef = null;      // aktivni definice sceny
let backdrop = null;      // instance kreslice krajiny {draw, drawFront, ...}
let space = null;         // vesmír (web/cosmos.js), jen scena s `motions.space`
let port = null;          // kosmodrom (web/rockets.js), jen scena s `motions.rocket`
let solids = [];          // prekazky krajiny (backdrop.solids), chodci je obchazeji
let xfade = null;         // { old, t, buf } — prolnuti stare krajiny do nove
let switching = true;     // behem startu a prepnuti se nedoplnuje ani neobnovuje
let wantScene = '';       // krajina, kterou chce server; prepina se, dokud nesedi
let epoch = 0;            // poradi krajiny: co se zacalo nacitat pro starou, do nove nesmi
const arrivals = new Map();   // ohlasene ulovky (`add`), ktere cekaji na svou krajinu

function motionCfg(motion) {
  const m = (sceneDef && sceneDef.motions) || {};
  return m[motion] || m.walk || {};
}

const actors = [];
const byKey = new Map();
let ambientQueue = [];
let ambientSeq = 0;
let spawnSeq = 0;
let has3D = false;
let dpr = 1, W = 0, H = 0, lastFrame = 0, sceneTime = 0;
// Prechod krajin bezi podle skutecneho casu: `sceneTime` se na pomale televizi
// zpozduje a nova zvirata by chodila jeste po stare krajine.
let realTime = 0;
// Prazdna vs ukazkova krajina (bod c) — pri vypnutem se ambientni tvorove
// nemazou, jen se prestanou doplnovat; init hodnota se nacte z /api/scene/settings.
let ambientEnabled = true;

function resize() {
  dpr = pixelRatio();
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  for (const c of [canvas, fx]) {
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  Scene3D.resize(W, H);
}
window.addEventListener('resize', resize);

/* Pasy aktivni sceny, ktere umi dany pohyb. Chodec nikdy nespadne do vody,
   protoze zadny walk pas ji neobsahuje. Kdyz scena pro pohyb zadny pas nema
   (definice se nenacetla), plati nouzovy pas uprostred, at nic nespadne. */
function bandsFor(motion, key) {
  const all = (sceneDef && sceneDef.bands) || [];
  const fit = all.filter(b => (b.motions || []).includes(motion)
    && !(b.except || []).includes(key) && (!b.only || b.only.includes(key)));
  return fit.length ? fit
                    : [{ name: 'nouze', y0: 0.55, y1: 0.85, motions: [motion] }];
}

/* Novy tvor padne s sanci farChance na nekterou vedlejsi lane (vzdaleny breh),
   at ma scena hloubku; jinak jde hlavni (blizkou) lane. */
function pickBand(motion, key) {
  const fit = bandsFor(motion, key);
  if (fit.length === 1) return fit[0];
  const near = fit.find(b => b.lane !== 'far') || fit[0];
  const rest = fit.filter(b => b !== near);
  return Math.random() < (motionCfg(motion).farChance || 0)
    ? rest[Math.floor(Math.random() * rest.length)] : near;
}

/* Svisly drift se skaluje vyskou pasu: v uzkem vzdalenem brehu by tvor s plnym
   driftem kmital mezi okraji kazde ~4 s. Reference je vyska predniho brehu.
   Pas s diskretnimi drahami (lanes) drift nema — tvor drzi svou linku. */
function driftFor(band, motion) {
  const cfg = motionCfg(motion);
  if (!cfg.drift || laneList(band)) return 0;
  return (Math.random() * 2 - 1) * cfg.drift
       * Math.min(1, (band.y1 - band.y0) / (cfg.driftRefHeight || 0.15));
}

/* Diskretni drahy pasu (bod 2): `lanes` v definici pasu je bud explicitni
   seznam y, nebo pocet rovnomerne rozlozenych linek. Pas bez `lanes` funguje
   postaru (nahodne y + drift) — letci a plavci drahy nepotrebuji. */
function laneList(band) {
  if (Array.isArray(band.lanes)) return band.lanes;
  if (band.lanes > 1) {
    const pad = (band.y1 - band.y0) * 0.1;
    return Array.from({ length: band.lanes }, (_, i) =>
      band.y0 + pad + (band.y1 - band.y0 - 2 * pad) * i / (band.lanes - 1));
  }
  return null;
}

/* Cilove tempo druhu × rateScale pasu (bod 1): zadni pas zpomali TEMPO cyklu
   a rychlost po scene se z nej dopocita — chodidla tak drzi na zemi, jen se
   slape volneji. Vola se pri spawnu i pri kazdem prehozeni pasu. */
function setWalkRate(a) {
  if (!a.natural) return;
  const want = a.strideWant * (a.band.rateScale || 1);
  a.autoRate = Math.max(GAIT_RATE.min, Math.min(GAIT_RATE.max, want / a.natural))
             * a.rateJitter;
  a.autoSpeed = a.natural * a.autoRate * bodyFrac(a);
}

/* Kolik tvoru tehoz pohybu uz je na dane vodorovne lince (draha i trasa po
   ni). Pohyb se bere od tvora, kteremu se draha hleda — jinak by se plavci
   pocitali mezi chodce a vsichni by skoncili na jedne hloubce. */
function laneCount(y, skip) {
  const motion = skip ? skip.motion : 'walk';
  let n = 0;
  for (const b of actors) {
    if (b === skip || b.motion !== motion || b.leaving) continue;
    // podle prideleneho lane, ne podle aktualniho y: plavec se od drahy
    // vzdaluje vlnenim a uhybanim, takze by se na sve vlastni drahe
    // "nepocital" a nove ryby by se sesypaly na uz obsazenou hloubku
    const at = b.route ? b.yFrac : (b.laneY != null ? b.laneY : b.yFrac);
    if (Math.abs(at - y) < LANE_TOL) n++;
  }
  return n;
}

/* Plavec má vedle výšky i vzdálenost od diváka: `rows` pásu jsou řádky dna, nad kterými
   se plave (viz ARCHITECTURE.md, „Pozadí"). Nová ryba dostane ten nejprázdnější. */
function emptiestRow(rows, skip) {
  const n = rows.map((r) => actors.filter((b) => b !== skip && !b.leaving && b.homeRow === r).length);
  const low = Math.min(...n), free = rows.filter((_, i) => n[i] === low);
  return free[Math.floor(Math.random() * free.length)];
}

/* Usazeni tvora na pas: pas s drahami mu prideli jednu pevnou linku (drzi ji
   az do prehozeni pasu za okrajem), pas bez drah nahodne y a drift postaru.
   Draha se vybira nejmene obsazena — nahodna volba umi poslat vetsinu tvoru
   na jednu linku a kolizni fronty (bod 3) pak zastavi celou drahu. */
function dropOnBand(a, band) {
  a.band = band;
  const lanes = laneList(band);
  if (lanes) {
    let low = Infinity, best = [];
    for (const y of lanes) {
      const n = laneCount(y, a);
      if (n < low) { low = n; best = [y]; }
      else if (n === low) best.push(y);
    }
    a.laneY = best[Math.floor(Math.random() * best.length)];
    a.yFrac = a.laneY;
    a.drift = 0;
  } else {
    a.laneY = null;
    a.yFrac = band.y0 + Math.random() * (band.y1 - band.y0);
    a.drift = driftFor(band, a.motion);
  }
  // klidova hloubka plavce: kolem ni se vlni a driftuje (swimDepth), za jidlem
  // se od ni docasne vzdali a pak se k ni vrati
  a.restY = a.yFrac;
  a.homeY = a.yFrac;
  a.homeRow = band.rows ? emptiestRow(band.rows, a) : null;
  a.row = a.homeRow;
  setWalkRate(a);
}

function depthScale(yFrac) {
  if (backdrop && backdrop.depthScale) return backdrop.depthScale(yFrac);
  return 0.35 + 0.65 * Math.max(0, Math.min(1, (yFrac - 0.35) / 0.55));
}

function span([lo, hi]) {
  return lo + Math.random() * (hi - lo);
}

/* Trasy (bod 9): tvor s trasou jde po lomené čáře z definice scény — trasa
   je prostě napsaná v datech, žádný uživatelský editor. Souřadnice bodů
   jsou podíly obrazovky; vzdálenost po čáře se měří izotropně (y škálované
   poměrem stran), aby svislý kus úsečky nebyl "zadarmo". Trasa je autorita
   nad pásy: autor ji kreslí po břehu, scéna ji tvrdě neclampuje. */
// Zeme je videt pod plochym uhlem, takze krok do hloubky zabere na obrazovce jen
// zlomek vysky. Bez toho by zvire na cesticce k divakovi ujizdelo nohám.
const GROUND_DEPTH = 2.5;
const ROUTE_GAP = 0.14;     // nejmenší odstup dvou chodců téže trasy (podíl šířky)
const ROUTE_CHANCE = 0.5;   // jen část chodců, ať scéna není vláček po lince

function aspect() {
  return W ? H / W : 0.5625;
}

function segCount(path) {
  return path.loop ? path.points.length : path.points.length - 1;
}

function segAt(path, seg) {
  const pts = path.points;
  return [pts[seg % pts.length], pts[(seg + 1) % pts.length]];
}

function segLen(path, seg) {
  const [p0, p1] = segAt(path, seg);
  return Math.hypot(p1.x - p0.x, (p1.y - p0.y) * aspect() * GROUND_DEPTH) || 1e-6;
}

/* Nejbližší místo na trase k dané pozici — nový tvor se na trasu zavěsí tam,
   kde zrovna je (příchozí od okraje na její ocas za okrajem, doplněk
   z katalogu kdekoli po délce), takže se všichni nesesypou na start. */
function snapRoute(path, x, y) {
  const k = aspect();
  let best = { seg: 0, s: 0, d: Infinity };
  for (let i = 0; i < segCount(path); i++) {
    const [p0, p1] = segAt(path, i);
    const dx = p1.x - p0.x, dy = (p1.y - p0.y) * k;
    const len2 = dx * dx + dy * dy || 1e-9;
    const s = Math.max(0, Math.min(1, ((x - p0.x) * dx + (y - p0.y) * k * dy) / len2));
    const d = Math.hypot(x - p0.x - s * dx, (y - p0.y) * k - s * dy);
    if (d < best.d) best = { seg: i, s, d };
  }
  return best;
}

function routePos(a) {
  const [p0, p1] = segAt(a.route.path, a.route.seg);
  a.xFrac = p0.x + (p1.x - p0.x) * a.route.s;
  a.yFrac = p0.y + (p1.y - p0.y) * a.route.s;
  const dx = (p1.x - p0.x) * a.route.dir;
  if (dx) a.dir = dx > 0 ? 1 : -1;   // svislý úsek směr pohledu nemění
}

/* Posun po trase o `go` (podíl šířky obrazovky, z fázově vázaného `walked`).
   Na dosaženém waypointu se vykoná jeho `do`: stop zapne stávající rest
   mašinerii s dwell intervalem, turn obrátí směr průchodu; konec trasy
   znamená u loop pokračovat dokola, jinak ping-pong. */
function followRoute(a, go) {
  const r = a.route, pts = r.path.points;
  const n = segCount(r.path);
  if (n < 1) return;
  if (r.seg >= n) { r.seg = n - 1; r.s = 1; }   // pojistka proti vadným datům
  let left = go;
  let guard = pts.length * 2 + 4;   // dva turn body vedle sebe nesmí zacyklit
  while (left > 0 && guard-- > 0) {
    const len = segLen(r.path, r.seg);
    const room = (r.dir > 0 ? 1 - r.s : r.s) * len;
    if (left < room) { r.s += r.dir * left / len; break; }
    left -= room;
    const at = r.dir > 0 ? (r.seg + 1) % pts.length : r.seg;   // dosažený bod
    const pt = pts[at] || {};
    if (pt.do === 'turn') {
      // zůstává na témže segmentu, jen jím jde zpátky
      r.s = r.dir > 0 ? 1 : 0;
      r.dir = -r.dir;
    } else if (r.dir > 0) {
      if (r.seg + 1 < n) { r.seg += 1; r.s = 0; }
      else if (r.path.loop) { r.seg = 0; r.s = 0; }
      else { r.dir = -1; r.s = 1; }
    } else {
      if (r.seg > 0) { r.seg -= 1; r.s = 1; }
      else if (r.path.loop) { r.seg = n - 1; r.s = 1; }
      else { r.dir = 1; r.s = 0; }
    }
    if (pt.do === 'stop' && !a.hold && canStop(a)) {
      const R = motionCfg(a.motion).rest;
      a.hold = 'route';
      a.fade = R.fade;
      a.holdUntil = sceneTime + span(pt.dwell || R.stand);
      break;   // zbytek kroku propadne, tvor zastavuje
    }
  }
}

/* Přiřazení trasy při příchodu: jen chodci, jen když scéna trasu pro jeho
   druh má, a i pak jen s šancí ROUTE_CHANCE — zbytek bloumá postaru po
   pásech, ať má scéna obojí. */
function pickRoute(a) {
  if (a.motion !== 'walk' || !sceneDef || Math.random() >= ROUTE_CHANCE) return null;
  const fit = (sceneDef.paths || []).filter(p =>
    (!p.species || p.species === a.key) && !(p.except || []).includes(a.key)
    && p.points.length >= 2);
  if (!fit.length) return null;
  const path = fit[Math.floor(Math.random() * fit.length)];
  // kapacita: trasa vedena po draze je magnet — bez limitu se na jeji lince
  // sejde vetsina chodcu a kolizni fronta (bod 3) drahu zastavi
  if (laneCount(path.points[0].y, a) >= 2) return null;
  const { seg, s } = snapRoute(path, a.xFrac, a.yFrac);
  const [p0, p1] = segAt(path, seg);
  // dva tvory na jednom kousku trasy by splynuli v jednoho: kdo by se zavěsil
  // těsně za/před jiného chodce té trasy, bloumá po pásu
  const sx = p0.x + (p1.x - p0.x) * s, sy = p0.y + (p1.y - p0.y) * s;
  if (actors.some(b => b !== a && b.route && b.route.path === path
      && Math.hypot(b.xFrac - sx, (b.yFrac - sy) * aspect()) < ROUTE_GAP)) return null;
  // po trase se vydá směrem, kterým už byl otočený, pokud to segment dovolí
  const dir = (p1.x - p0.x) * a.dir >= 0 ? 1 : -1;
  return { path, seg, s, dir };
}

/* Odstup obcasnych otocek pro dany pohyb. Chodec ma default (TURN_EVERY),
   ostatni jen kdyz to definice sceny rekne (`turnEvery`) — letec by se otockou
   jen sam sobe pletl do cesty. */
function turnEvery(motion) {
  const cfg = motionCfg(motion);
  return cfg.turnEvery || (motion === 'walk' ? TURN_EVERY : null);
}

/* Je tvor ve scene? Kdo uz odchazi, se nepocita: tentyz ulovek se smi hned vratit. */
function present(id) {
  return actors.some(a => a.id === id && !a.exiting && !a.leaving);
}

function addActor(what, opts) {
  // dedup podle id: race pri startu (connect bezi soubezne s restoreCast) nebo
  // rekonciliace po reconnectu nesmi privest tehoz tvora dvakrat
  if (what.id && present(what.id)) {
    Scene3D.remove(what.m3);    // uz nacteny klon nesmi leaknout
    return null;
  }
  const motion = what.motion || 'walk';
  const cfg = motionCfg(motion);
  const band = pickBand(motion, what.key);
  // Novy ulovek (ne-silent) ma ohlaseny vstup: vzdy zleva, at dite vi, kam
  // koukat (teamLab vzor) — mobil po uploadu rika „sleduj levy kraj".
  const silent = !!(opts && opts.silent);
  const dir = silent ? (Math.random() < 0.5 ? 1 : -1) : 1;
  // rychlost i tempo cyklu maji jednu spolecnou nahodu, aby rychlejsi tvor
  // zaroven casteji maval kridly nebo vesloval
  const pace = 0.75 + Math.random() * 0.5;
  // Rychlost a tempo podle velikosti druhu (`speedSize`/`beatSize`): rychlost
  // roste s telem pomaleji nez telo samo, takze velka ryba se sune a mala
  // svihá, a tempo animace jde naopak dolu — velky tvor mrska ocasem volneji.
  const sc = speciesScale(motion, what.key);
  const te = turnEvery(motion);
  const actor = {
    ...what, motion, yFrac: band.y0, dir, band, pace,
    // Tvory, kteri uz ve sceně "byli" (obnovene ulovky, doplnek z katalogu),
    // rozsazuje zlaty rez, ne nahoda: nahodnych sest cisel se casto sesype do
    // jednoho rohu a pul obrazovky zustane prazdna.
    xFrac: silent ? (spawnSeq++ * 0.6180339887 + 0.1) % 1 : -0.15,
    speed: (cfg.baseSpeed || 0.03) * pace * Math.pow(sc, cfg.speedSize || 0),
    bob: Math.random() * Math.PI * 2,
    // vlneni a drift plavce (swimDepth): kazdy s vlastni fazi i frekvenci, at
    // celé akvárium nekmita jako jeden kus
    swayPh: Math.random() * Math.PI * 2,
    swayRate: span(cfg.swayRate || [0.05, 0.12]) * Math.PI * 2,
    waveRate: span(cfg.waveRate || [1, 1.6]) * Math.PI * 2,
    hold: '',          // vnejsi duvod stat: 'queue' | 'route' | 'food'
    holdUntil: 0,
    plan: null,        // planovac cinnosti (setupPlan), jen kdo ma nabidku
    acts: null,
    poseW: { stand: 1 },
    runK: 0,
    looking: false,
    // ulovek od deti se zastavi pozdravit, jakmile je cely v obraze
    lookFirst: !silent,
    turnAt: te ? sceneTime + span(te) : Infinity,
    shown: '',
    fade: cfg.rest ? cfg.rest.fade : 0.7,
    mix: 0,
    face: dir,
    drift: 0,
    born: sceneTime,
    label: what.label || 'tvor',
    who: (opts && opts.who) || '',
    ambient: !!(opts && opts.ambient),
    keep: !!(opts && opts.keep),     // stalý doplněk sceny, do ambientMin se nepočítá
    // jmenovka nad novym ulovkem: jen kdyz fotka nese jmeno a vstup se ohlasuje
    tagUntil: !silent && opts && opts.who ? sceneTime + (motion === 'rocket' ? TAG_S * 2.5 : TAG_S) : 0,   // tahač jede pomalu
  };
  actor.autoRate = 1;
  actor.autoSpeed = actor.speed;
  // Fazova vazba na krok patri jen pohybu, ktery ma cilove tempo chuze
  // (`strideRate` z katalogu nebo z definice pohybu). Plavec kontakt se zemi
  // nema, i kdyby mu mereni kroku nejakou hodnotu vratilo.
  if (actor.m3.strideBodies && (actor.strideRate || cfg.strideRate)) {
    // Chodec: tempo cyklu se vybere kolem prirozeneho tempa druhu a rychlost po
    // scene se z nej dopocita, ne naopak — chodidla tak zustanou na zemi.
    // Cilove tempo (tel/s) je vlastnost druhu (katalog), default dava scena;
    // vylosovany cil a jitter se pamatuji, aby sel prepocitat pri zmene pasu.
    actor.natural = actor.m3.strideBodies / actor.m3.duration;   // delek tela/s
    const [lo, hi] = actor.strideRate || cfg.strideRate || [0.12, 0.22];
    actor.strideWant = lo + Math.random() * (hi - lo);
    actor.rateJitter = 0.94 + 0.12 * Math.random();
  } else {
    // letec: rychleji maka kridly, rychleji leti; u plavce jde tempo jeste dolu
    // s velikosti druhu (beatSize) — velryba nemrska ocasem jako klaun
    actor.autoRate = pace * Math.pow(sc, cfg.beatSize || 0);
  }
  dropOnBand(actor, band);
  setupPlan(actor, what.activities);
  actor.route = pickRoute(actor);
  if (actor.route) {
    routePos(actor);
    // trasa urcuje drahu: pas (a jeho rateScale) se prevezme podle y trasy
    const on = bandsFor('walk', actor.key).find(b =>
      actor.yFrac >= b.y0 - 0.02 && actor.yFrac <= b.y1 + 0.02);
    if (on) { actor.band = on; setWalkRate(actor); }
    actor.face = actor.dir;
    actor.drift = 0;
  }
  // Tichy spawn nesmi tvora porodit do prekryvu na teze drahe/trase — kolizni
  // stop (bod 3) by prekryte tvory zmrazil na miste. Par pokusu najit volno:
  // na trase jinam po jeji delce, na pasu jina draha nebo posun x.
  for (let t = 0; silent && t < 10 && crowded(actor); t++) {
    if (actor.route) {
      actor.route.seg = Math.floor(Math.random() * segCount(actor.route.path));
      actor.route.s = Math.random();
      routePos(actor);
    } else if (t % 2) {
      dropOnBand(actor, actor.band);
    } else {
      actor.xFrac = (actor.xFrac + 0.37) % 1;
    }
  }
  applyGait(actor);
  if (motion === 'rocket') Rockets.arrive(rocketPort(), actor, sceneTime, Math.random, !silent);
  if (motion === 'space') {
    const way = Cosmos.arrive(cosmos(), actor, sceneTime, Math.random, !silent, (row) => halfHeight(actor, row)).way;
    if (way !== 'hop') Scene3D.unshade(actor.m3);     // z oblohy by padal stin i na kopule v dalce
  }
  actors.push(actor);
  while (liveCount() > MAX_ACTORS) {
    // nejdriv odejde doplnek z katalogu, teprve pak nejstarsi ulovek —
    // odchod se odehrava (beginExit), zdroje drzi az do dropActor
    const victim = actors.find(a => a.ambient && !a.exiting && !a.leaving)
                || actors.find(a => !a.exiting && !a.leaving);
    if (!victim || victim === actor) break;
    beginExit(victim);
  }
  while (actors.length > MAX_ACTORS + 6) {
    // tvrdy strop na drzene zdroje: nahromadene odchazejici zmizi hned
    const i = actors.findIndex(a => a.exiting || a.leaving);
    dropActor(i >= 0 ? i : 0);
  }
  Roster.cast(actors.filter(a => !a.keep), sceneDef && sceneDef.nouns);
  return actor;
}

/* Obsazeni sceny bez odchazejicich: odchazejici tvor uz se nepocita, aby
   topUp/makeRoom necekaly, az dojde k okraji (Scene3D zdroje ale drzi
   az do dropActor). */
function liveCount() {
  let n = 0;
  for (const a of actors) if (!a.exiting && !a.leaving && !a.keep) n++;
  return n;
}

/* Odchod vzdy odehrat (bod 11): tvor opusti trasu, otoci se k blizsimu okraji
   a odejde/odleti/odpluje za nej vlastnim tempem; dropActor az za okrajem.
   Zachranna brzda: kdyz se do EXIT_TIMEOUT_S nedostane ven, fade jako drive. */
function beginExit(a) {
  if (!a || a.exiting || a.leaving) return;
  a.exiting = true;
  a.exitWatch = { x: a.xFrac, at: sceneTime };   // hlidac „nehybe se"
  a.route = null;
  a.feed = a.seat = a.meal = null;
  Scene3D.bow(a.m3, 0);
  a.hold = '';
  a.blocked = false;
  a.holdUntil = 0;
  a.debugLook = false;
  a.drift = 0;
  a.dir = a.xFrac >= 0.5 ? 1 : -1;
}

/* Relativni velikost druhu (`scale` v motions.<typ>): `sizePx` modelu je
   odmocnina z plochy siluety, takze na obrazovce vychazeji vsichni stejne
   velci. U dinosauru to nevadi (vsichni jsou velci), v akvariu ano — bez teto
   mapy by byl zralok stejne velky jako klaun. Klice katalogu nesou casto
   pripon "3d" (trex3d), mapa je psana holymi jmeny druhu. */
function speciesScale(motion, key) {
  const cfg = motionCfg(motion);
  const map = cfg.scale;
  const s = map && key && (map[key] || map[key.replace(/3d$/, '')]);
  return s || cfg.scaleDefault || 1;
}

/* Velikost tvora ve sceně jako podil sirky obrazovky (odmocnina z plochy
   siluety) — meritko pasu × relativni velikost druhu. */
function sizeFrac(a) {
  const cfg = motionCfg(a.motion);
  return (cfg.sizeFraction || motionCfg('walk').sizeFraction || 0.234)
       * speciesScale(a.motion, a.key);
}

/* Podil sirky obrazovky, ktery zabere telo tvora — z nej se pocita rychlost po
   scene, aby vzdaleny tvor slapal stejne a jen se posouval pomaleji. */
function bodyFrac(a) {
  return sizeFrac(a) * depthScale(a.row != null ? a.row : a.yFrac) * a.m3.length / a.m3.sizePx;
}

/* Tempo cyklu a rychlost po scene. Obojí se dá přeladit v ladicím panelu
   (klávesa d): `rate` je tempo animace, `speed` násobek dopočítané rychlosti.
   Když se mění jen tempo, rychlost jde s ním, aby chodidla zůstala na zemi. */
function applyGait(a) {
  const t = Tune.of(a.key);
  a.rate = t.rate || a.autoRate;
  a.speedMul = t.speed || 1;
  a.speed = a.autoSpeed * (a.rate / a.autoRate) * a.speedMul;
}

function dropActor(i) {
  const [gone] = actors.splice(i, 1);
  if (!gone) return;
  if (gone.rk) Rockets.leave(gone.rk.port, gone);
  if (gone.sp) Cosmos.leave(gone.sp.space, gone);
  Scene3D.remove(gone.m3);
  Roster.cast(actors.filter(a => !a.keep), sceneDef && sceneDef.nouns);
}

function ambientMin() {
  const n = (sceneDef && sceneDef.ambientMin) || 0;
  return LITE ? Math.min(n, 4) : n;
}

function nextAmbient() {
  if (!ambientQueue.length) {
    ambientQueue = [...byKey.values()].filter(e => !e.extra)
      .sort(() => Math.random() - 0.5);
  }
  return ambientQueue.shift();
}

let topping = -1;       // epocha, pro kterou se prave doplnuje

async function topUp() {
  // dve soubezna volani by prelila ambientMin; behem prepnuti sceny se ceka
  const mine = epoch;
  if (topping === mine || switching || !has3D || !byKey.size || !ambientEnabled) return;
  topping = mine;
  try {
    // vznasejici se doplnky sceny (andel, hvezda) tu jsou vzdycky aspon jeden
    for (const key of (sceneDef && sceneDef.ambientExtras) || []) {
      const spec = byKey.get(key);
      if (!spec || actors.some(a => a.key === key && !a.exiting && !a.leaving)) continue;
      try {
        await loadModel({ creature: key, texture: spec.texture, id: `katalog-${key}-${ambientSeq++}` },
                        { silent: true, ambient: true, keep: true });
      } catch (e) {
        note('katalog: ' + e.message);
        return;
      }
      if (mine !== epoch) return;
    }
    while (mine === epoch && ambientEnabled && liveCount() < ambientMin()) {
      const spec = nextAmbient();
      try {
        await loadModel({ creature: spec.key, texture: spec.texture,
                          id: `katalog-${spec.key}-${ambientSeq++}` },
                        { silent: true, ambient: true });
      } catch (e) {
        note('katalog: ' + e.message);
        return;
      }
    }
  } finally {
    if (topping === mine) topping = -1;
  }
}

function makeRoom() {
  // ulovek ma prednost pred tvorem z katalogu; ten odejde, at scena nezhoustne
  if (liveCount() <= ambientMin()) return;
  beginExit(actors.find(a => a.ambient && !a.keep && !a.exiting && !a.leaving));
}

/* Po obchuzi scény přejde tvor na další lane téhož pohybu: kdo šel vzadu,
   vrací se vepředu. Každý dinosaurus se tak aspoň jednou ukáže zblízka a scéna
   nemá pořád stejné obsazení popředí. Pohyb s jedinou lane žádný přeskok nemá;
   přeskok padne za okraj obrazovky, takže ho není vidět. */
function swapBand(a) {
  const fit = bandsFor(a.motion, a.key);
  // i na jedinem pasu se za okrajem prehodi draha, at se sestava linek meni;
  // dropOnBand zaroven prepocita tempo podle rateScale noveho pasu (bod 1)
  const next = fit.length < 2 ? a.band
             : fit[(fit.indexOf(a.band) + 1) % fit.length];
  dropOnBand(a, next);
}

function toward(value, goal, step) {
  return value + Math.max(-step, Math.min(step, goal - value));
}

/* Jako `toward`, ale k cíli dobrzdí, místo aby se zarazil. */
function glide(value, goal, rate, dt) {
  return toward(value, value + (goal - value) * Math.min(1, dt * 5), rate * dt);
}

/* Zastavky, otocky a cinnosti.

   Chodec ma planovac cinnosti (web/scenelogic.js): vetsinu casu jde, obcas
   se zastavi a podiva na deti, rozhledne se, sedne si, lehne (a z lehu
   usne), vyskoci, dupne si nebo si kratce zabehne. Nabidka s vahami
   a delkami je v datech sceny (`motions.walk.activities`), druh ji smi
   prepsat (`activities` ve scene.json); co druh nema v klipech, se
   nenabizi. Vnejsi duvody stat zustavaji: kolizni fronta (holdStill),
   zastavka trasy, jidlo — planovac do nich jen vybere, co tvor na miste
   dela. Novy ulovek od deti se zastavi pozdravit, jakmile je cely v obraze.

   `mix` je podil zastavene pozy: rychlost po scene i tempo animace se jim krati
   stejne, takze pri zpomalovani chodidla drzi na zemi zrovna tak jako za chuze.
   Zastavit se muze jen ten, kdo ma do ceho prolnout (klip stani) — letec ne,
   ten by spadl, a chodec bez Idle by zamrzl v pulce kroku.

   Otoceni: tvor se prehoupne celem k divakovi na druhou stranu; dokud se
   otaci (face != dir), drzi se `mix` na jednicce, aby se tocil na miste. */
const RUN_FADE = 0.5;       // prolnuti chuze <-> behu (s)
const IDLE_FADE = 0.3;      // prolnuti poz uvnitr stani bez cinnosti

function canStop(a) {
  return !!(motionCfg(a.motion).rest && a.m3.action && a.m3.breaks.stand);
}

/* Nabidka cinnosti a schopnosti tvora (klipy, hlava) — jednou pri prichodu. */
function setupPlan(a, speciesActs) {
  const cfg = motionCfg(a.motion);
  if (!cfg.activities || !a.m3.action) return;
  const clips = {};
  for (const [role, d] of Object.entries(a.m3.breakDur)) if (d > 0) clips[role] = d;
  // beh se pocita jen s klipem, jehoz krok jde zmerit (jinak by klouzal)
  if (!a.m3.breakStride.run) delete clips.run;
  const table = Logic.mergeTable(cfg.activities, speciesActs);
  const cp = Logic.caps({ clips, head: !!a.m3.look });
  a.acts = { table, caps: cp, names: Logic.offered(table, cp) };
  a.plan = {
    act: null, born: sceneTime, restEnd: null, greet: a.lookFirst,
    // tvorove, co uz ve scene "byli", se nerozhoduji vsichni naraz
    walkUntil: sceneTime + Logic.span((table.walk || {}).dur || [10, 20]) * Math.random(),
  };
}

function inView(a) {
  const half = bodyFrac(a) / 2;
  return a.xFrac - half > 0.04 && a.xFrac + half < 0.96;
}

const actStats = {};

function planStep(a, spinning) {
  const p = a.plan;
  const before = p.act;
  const view = inView(a);
  const cmds = Logic.plan(p, {
    now: sceneTime,
    stopped: a.mix >= 0.99 && !spinning,
    hold: a.hold,
    holdLeft: a.hold === 'queue' ? Infinity : a.holdUntil - sceneTime,
    canDecide: !a.exiting && !a.leaving && !a.feed && a.face === a.dir,
    onScreen: view, greetReady: view,
    exiting: !!(a.exiting || a.leaving),
  }, a.acts.table, a.acts.caps, a.acts.names);
  if (p.act && p.act !== before) actStats[p.act.name] = (actStats[p.act.name] || 0) + 1;
  for (const c of cmds) {
    if (c.do === 'play') Scene3D.playClamped(a.m3, c.clip, c.reverse);
    else if (c.do === 'restart') Scene3D.restart(a.m3, c.clip);
    else if (c.do === 'look') setLook(a, c.on);
  }
  if (a.looking && !a.debugLook && !(p.act && p.act.phase === 'hold')) setLook(a, false);
  const asleep = !!(p.act && /^sleep/.test(p.act.phase));
  if (asleep && !a.slept) actStats.sleep = (actStats.sleep || 0) + 1;
  a.slept = asleep;
}

function setLook(a, on) {
  if (!a.m3.look || a.looking === on) return;
  a.looking = on;
  Scene3D.look(a.m3, on ? 1 : 0, motionCfg(a.motion).look);
}

/* Skok na list (`motions.walk.perch`): kobylka z cesty vyskočí na list stébla
   (`backdrop.perches`, druh 'leaf'), chvíli na něm sedí a seskočí zpátky na místo,
   odkud vyrazila — cesta pak pokračuje, jako by se nic nestalo. Pozici nepřepisuje,
   jen k ní přičítá `perch.dx/dy` a svisle zvedá `perch.lift`; po dobu skoku drží
   tvora na místě stejný `hold` jako fronta nebo jídlo. */
function updatePerch(a, dt) {
  const P = motionCfg(a.motion).perch;
  if (!P || !P.species.includes(a.key)) return;
  const s = a.perch || (a.perch = { phase: 'idle', t: 0, at: sceneTime + span(P.every) * Math.random(),
                                    dx: 0, dy: 0, lift: 0, spot: null });
  const end = () => {
    if (s.spot != null) claimPerch(s.spot, 0);
    Object.assign(s, { phase: 'idle', t: 0, dx: 0, dy: 0, lift: 0, spot: null, at: sceneTime + span(P.every) });
    a.hold = '';
  };
  s.t += dt;
  if (s.phase === 'idle') {
    if (sceneTime < s.at || a.exiting || a.leaving || a.feed || a.hold || a.face !== a.dir
        || (a.plan && a.plan.act)) return;
    const fx = a.xFrac + (a.xOff || 0), fy = a.yFrac + (a.yOff || 0);
    const sp = freeSpot(a, 'leaf', { x: fx, y: fy, dx: P.reach.x, dy: P.reach.y });
    if (!sp) { s.at = sceneTime + 3; return; }
    claimPerch(sp.i, sceneTime + 60);
    Object.assign(s, { phase: 'crouch', t: 0, spot: sp.i, to: { dx: sp.x - fx, dy: sp.y - fy, lift: sp.lift } });
    a.dir = sp.x > fx ? 1 : -1;
  }
  if (a.exiting || a.leaving) { end(); return; }
  a.hold = 'perch';
  a.holdUntil = sceneTime + 1;
  if (s.phase === 'crouch') {
    if (s.t > 0.3 && a.mix >= 0.97 && a.face === a.dir) { s.phase = 'up'; s.t = 0; }
    return;
  }
  if (s.phase === 'sit') {
    if (s.t >= s.sitFor) { s.phase = 'down'; s.t = 0; }
    return;
  }
  const e = Math.min(1, s.t / P.hop);
  const k = (s.phase === 'up' ? e : 1 - e);
  const ease = k * k * (3 - 2 * k);
  s.dx = s.to.dx * ease;
  s.dy = s.to.dy * ease;
  s.lift = s.to.lift * ease + P.arc * Math.sin(Math.PI * e);
  if (e >= 1) {
    if (s.phase === 'up') { s.phase = 'sit'; s.t = 0; s.sitFor = span(P.sit); }
    else end();
  }
}

function rest(a, dt) {
  const cfg = motionCfg(a.motion);
  const R = cfg.rest;
  // uvolneni vnejsiho duvodu stat (kolizni fronta si holdUntil prodluzuje
  // kazdy snimek); rozehrana cinnost drzi mix na jednicce i po uvolneni
  if (a.hold && sceneTime > a.holdUntil) {
    a.blocked = false;
    a.hold = '';
  }
  a.face = toward(a.face, a.dir, dt / (cfg.spin || (R && R.spin) || 0.5));
  // Chodec se otaci na miste (drzi `mix` na jednicce, dokud se neprehoupne),
  // plavec v pohybu (`turnMoving`) — ten se otacenim nesmi zastavit, jinak by
  // ryba viset ve vode. Chodec bez klipu stani se otaci v chuzi ze stejneho
  // duvodu. Posun v otocce resi `face` v update().
  const stops = canStop(a);
  const spinning = a.face !== a.dir && !cfg.turnMoving && stops;
  if (a.plan) planStep(a, spinning);
  const act = a.plan && a.plan.act;
  const still = a.plan ? Logic.wantsStill(a.plan) : !!a.hold;
  a.mix = toward(a.mix, stops && (still || spinning) ? 1 : 0, dt / a.fade);
  const rush = !!a.seat && !a.meal && Math.abs(a.seat.x - a.xFrac) > 0.03;
  const canRun = a.m3.breakStride.run && a.natural;
  a.runK = toward(a.runK, (act && act.name === 'run' && act.phase === 'go') || (rush && canRun) ? 1 : 0,
                  dt / RUN_FADE);
  // kdo nema klip behu, k jidlu aspon rychleji cupita
  a.trot = toward(a.trot || 0, rush && !canRun ? 1 : 0, dt / RUN_FADE);
  Scene3D.speed(a.m3, Logic.walkTimeScale(a.rate * (1 + 1.5 * a.trot), a.mix));
  if (canRun) {
    // beh je o `speed` rychlejsi nez chuze, ale tempo klipu se drzi v mezich,
    // at Run nevypada jako zrychleny nebo zpomaleny film
    const spec = (a.acts && a.acts.table.run) || {};
    const nat = Scene3D.breakNatural(a.m3, 'run');
    const want = a.natural * a.rate * (rush ? 3 : spec.speed || 1.8);
    a.runRate = nat ? Math.max(0.5, Math.min(rush ? 1.6 : 1.4, want / nat)) : 1;
    Scene3D.breakSpeed(a.m3, 'run', a.runRate * (1 - a.mix));
  }
  // Prolinana poza se drzi, dokud se nedomixuje: kdyby se prepnula hned, jak
  // se tvor rozejde, cuknul by do stojaci pozy.
  const posing = act && act.kind !== 'move';
  a.poseW = Logic.blendToward(a.poseW, posing ? act.pose : { stand: 1 },
                              dt / (posing ? act.fade : IDLE_FADE));
  const w = {};
  for (const [k, v] of Object.entries(a.poseW)) w[k] = a.mix * v;
  if (a.runK > 0) w.run = (w.run || 0) + (1 - a.mix) * a.runK;
  // kdo zabere za jidlem, prepne do rychleho klipu, kdyz ho katalog ma
  if (a.feed && a.feed.sink && a.m3.breaks.fast) w.fast = 1 - a.mix;
  Scene3D.blendMix(a.m3, w);
}

/* Kolize na draze (bod 3). Diskretni drahy delaji ze srazek 1D ulohu: resi
   se jen chodci na teze vodorovne lince (y v toleranci — pokryva i tvora na
   trase vedene po draze). Dojizdejici zastavi stavajici rest masinerii
   (obcas si skoci) a stoji, dokud se odstup nezvetsi. Protijdouci: otoci se
   submisivnejsi (mensi na obrazovce) — je to jednodussi nez vynucovat jeden
   smer na drahu, protoze novy ulovek vchazi vzdy zleva a tvorove se navic
   otaceji nahodne pri zastavkach. Letcu a plavcu se kolize netykaji.
   Tvoru je <= MAX_ACTORS, O(n^2) kazdy snimek je levne. */
const LANE_TOL = 0.02;      // stejna draha = y se rovna v teto toleranci
const STOP_AT = 1.15;       // nasobek prumerne delky tel: tady dojizdejici stoji
const RESUME_AT = 1.35;     // ...a stoji, dokud odstup nepreroste tuhle mez
const MEET_AT = 1.35;       // protijdouci: vzdalenost, kdy se mensi otoci
const MEET_CD_S = 4;        // po otocce ze setkani chvili neotacet znovu —
                            // jinak tvor sevreny mezi dvema protijdoucimi
                            // flipuje smer kazdy snimek a fronta zamrzne
// Bez nahodnych zastavek by chodec bez trasy nikdy nezmenil smer (otocku
// driv vezla zastavka) a drahy by zdegenerovaly na pruvod jednim smerem.
// Obcasna otocka na miste — pres stavajici face/mix mechaniku, kratka a bez
// postavani — vraci scene pestrost; tvor s trasou se toci podle trasy.
const TURN_EVERY = [20, 45];

/* Míjení bez otáčení. Zvířata, která by se na obrazovce prolnula, se rozestoupí: kdo jde
   vodorovně, do hloubky (jeden blíž k divákovi, druhý dál), kdo jde po cestičce svisle, do
   stran. Kam přesně, počítá crowd.js i s obcházením keřů a pařezů; odsun je posun navrch
   k dráze či trase (`xOff`/`yOff`, u ryb rovnou `row`), plynulý a po minutí zmizí — chůze se
   nezastavuje a nikdo se kvůli tomu neotáčí. Zastavení zbývá jen u dojíždění zezadu (traffic). */
const OFF_RATE_Y = 0.13;    // podíl výšky za sekundu
const OFF_RATE_X = 0.12;    // podíl šířky za sekundu
const ROW_RATE = 0.16;      // totéž pro ryby, které couvají a najíždějí k divákovi
const ROW_SWAY = 0.012;     // jak daleko plavec pomalu couvá a najíždí k divákovi
const EDGE = 0.03;          // o kolik smí odsun vyvést zvíře z pásu
const met = { walk: new Map(), swim: new Map(), fly: new Map() };

function bodyLenFrac(a) {
  return bodyFrac(a);
}

/* Kde tvor skutečně stojí: dráha/trasa plus odsun. */
function footX(a) {
  return a.xFrac + (a.xOff || 0) + (a.perch ? a.perch.dx : 0);
}
function footY(a) {
  return a.yFrac + (a.yOff || 0) + (a.perch ? a.perch.dy : 0);
}

/* Řádek země, podle kterého se tvor zmenšuje do dálky. */
function groundRow(a) {
  if (a.row != null) return a.row;
  return a.bf && a.bf.row != null ? a.bf.row : footY(a);
}

/* Jde zvíře po trase spíš napříč řádky než podél nich? */
function climbing(a) {
  if (!a.route) return false;
  const [p, q] = segAt(a.route.path, a.route.seg);
  return Math.abs(q.y - p.y) * aspect() > Math.abs(q.x - p.x);
}

let cramped = [];           // dvojice chodců, kteří se vedle sebe nevejdou (řeší traffic)

/* Za okrajem se tvor přesune na druhou stranu scény: jeho vliv na ostatní tam musí být nulový,
   jinak by při přeskoku cukli. */
function seen(a) {
  return ramp(Math.abs(a.xFrac - 0.5), 0.6, 0.74);
}

function spread() {
  const asp = aspect();
  const lenAt = (a, row) => sizeFrac(a) * depthScale(row) * a.m3.length / a.m3.sizePx;
  const clear = (a, x, home, len) => {
    const sides = a.sides || (a.sides = new Map());
    return (row) => clearRow(solids, x, home, row, len, asp, depthScale, sides);
  };
  const groups = { walk: [], swim: [], fly: [] };
  for (const a of actors) {
    if (a.leaving) continue;
    if (a.homeRow != null) {
      const len = lenAt(a, a.homeRow);
      const y = a.homeRow + Math.sin(sceneTime * a.swayRate * 0.7 + a.swayPh * 2) * ROW_SWAY;
      const rows = a.band.rows;
      groups.swim.push({ a, id: a.id, x: a.xFrac, y, len, seen: seen(a),
                         lo: Math.min(...rows) - EDGE, hi: Math.max(...rows) + 2 * EDGE,
                         free: 1, z: a.yFrac, tall: halfHeight(a, a.homeRow) * 2, clear: clear(a, a.xFrac, a.homeRow, len) });
    } else if (a.motion === 'walk') {
      const jumping = a.perch && a.perch.phase !== 'idle';
      const len = lenAt(a, a.yFrac), x = a.xFrac + (a.xOff || 0);
      // nohy musi zustat na zemi, kde se smi chodit
      const free = a.route || a.feed;
      const b = { a, id: a.id, x, y: a.yFrac, len, seen: seen(a), up: climbing(a),
                  lo: Math.min(a.yFrac, free ? 0.505 : a.band.y0 - EDGE), hi: Math.max(a.yFrac, free ? 0.965 : Math.min(0.965, a.band.y1 + EDGE)),
                  free: 1 - 0.8 * a.mix, clear: clear(a, x, a.yFrac, len) };
      if (a.seat) { b.guest = true; b.lo = b.hi = a.yFrac; }
      if (jumping) { b.y = b.lo = b.hi = a.yFrac + (a.yOff || 0); b.clear = null; }
      groups.walk.push(b);
    } else if (a.motion === 'fly' && !a.swoop && !a.meal) {
      groups.fly.push({ a, id: a.id, seen: seen(a), x: a.xFrac, y: a.yFrac, len: lenAt(a, a.yFrac), lo: a.band.y0, hi: a.band.y1, free: 1 });
    }
  }
  for (const [kind, list] of Object.entries(groups)) {
    const tight = settle(list, met[kind], asp);
    if (kind === 'walk') cramped = tight;
    for (const b of list) {
      if (kind === 'swim') b.a.wantRow = b.row;
      else { b.a.gx = b.side; b.a.gy = b.row - b.a.yFrac; }
    }
  }
}

/* Rozehrana cinnost, kterou nejde prerusit otockou (klip, sed, leh). */
function busy(a) {
  const act = a.plan && a.plan.act;
  return !!(act && (act.kind === 'clip' || act.kind === 'pose'));
}

/* Ma tvor na sve drahe nekoho tehoz pohybu tak blizko, ze by se s nim
   prekryval? (Jen pri usazovani noveho tvora — plavci se za behu klidne
   miji.) */
function crowded(a) {
  return actors.some(b => b !== a && b.motion === a.motion && !b.leaving
    && Math.abs(b.yFrac - a.yFrac) < LANE_TOL
    && Math.abs(b.xFrac - a.xFrac)
       < (bodyLenFrac(a) + bodyLenFrac(b)) / 2 * 1.2);
}

/* Plynule zastaveni pres rest masinerii; drzi se, dokud to traffic() kazdy
   snimek prodluzuje. Kratke holdUntil po uvolneni samo dobehne a tvor jde. */
function holdStill(a) {
  // bez klipu stani by zastaveni zmrazilo krok; takovy tvor jde dal a mine se
  // uhnutim (viz traffic), nikdy se neotaci
  if (!canStop(a)) return;
  if (a.hold !== 'queue') {
    a.hold = 'queue';
    a.fade = motionCfg(a.motion).rest.fade;
    a.holdUntil = sceneTime + 0.8;
  } else {
    a.holdUntil = Math.max(a.holdUntil, sceneTime + 0.8);
  }
  if (!a.blocked) a.blockedAt = sceneTime;
  a.blocked = true;   // co dela pri delsim cekani, vybira planovac (wait)
}

/* Kdo se v úzkém průchodu zastavil jen tak a čeká se za ním, jde dál, ať nevznikne zácpa. */
function makeWay(a) {
  if (a.hold === 'route') a.holdUntil = Math.min(a.holdUntil, sceneTime + 0.5);
  const act = !a.hold && a.plan && a.plan.act;
  if (act && act.kind !== 'move' && !act.cut) Logic.interrupt(act);
}

/* Kdo se vedle druhého nevejde (`cramped`): dojíždějící zastaví, dokud se odstup nezvětší,
   z protijdoucích se jeden otočí. Na širokém pásu se zvířata rozestoupí a sem nedojde. */
function traffic() {
  for (const { a: { a }, b: { a: b } } of cramped) {
    if (a.feed || b.feed) continue;            // kdo bezi k jidlu, nestoji ve fronte
    const gap = b.xFrac - a.xFrac, len = (bodyLenFrac(a) + bodyLenFrac(b)) / 2;
    if (a.dir === b.dir) {
      // hystereze proti cukani stop-start
      const back = (gap > 0) === (a.dir > 0) ? a : b;
      if (!back.exiting && Math.abs(gap) < len * (back.blocked ? RESUME_AT : STOP_AT)) {
        holdStill(back);
        makeWay(back === a ? b : a);
      }
    } else if ((gap > 0) === (a.dir > 0) && Math.abs(gap) > len * 0.6 && Math.abs(gap) < len * MEET_AT) {
      const turns = [a, b].filter(v => !v.route && !v.exiting && v.face === v.dir && !(v.meetCd > sceneTime) && inView(v));
      const v = turns.sort((p, q) => bodyLenFrac(p) - bodyLenFrac(q))[0];
      if (!v) continue;
      v.dir = -v.dir;
      v.meetCd = sceneTime + MEET_CD_S;
      if (Number.isFinite(v.turnAt)) v.turnAt = sceneTime + span(turnEvery(v.motion));
    }
  }
}

/* Míjení plavců (`dodge` v definici pohybu). Plavci nezastavují ani se neřadí
   do fronty jako chodci. Od těla se drží v hloubce scény (spread), a když se potkají ve
   stejné výšce, ještě si trochu uhnou: menší nahoru, větší dolů, a po minutí se vrátí ke
   své dráze. Uhnutí jen posune cíl, o zbytek se stará swimDepth.

   Aby se uhýbání nerozkmitalo, rozhoduje se podle CÍLOVÉ výšky (swimTargetY), ne podle
   aktuální, kdo jde nahoru, se vybere jednou za setkání, a uhnutí s blížením plynule roste. */
const DODGE_X = 1.2;       // násobek délky těla, kde je uhnutí plné
const DODGE_X_OUT = 2.6;   // ...a kde začíná

/* Cílová hloubka plavce bez vlnění a bez uhnutí: dráha, nebo jídlo, když ryba
   loví. Míjení se rozhoduje podle ní, ne podle `yFrac` — v tom je vlnění i už
   započítané uhnutí, takže uhnutí ruší podmínku, která ho vyvolala. */
function swimTargetY(a) {
  return a.feed && !a.feed.gone ? a.feed.y : a.restY;
}

/* Rozehraná setkání: "idA|idB" -> která z dvojice jde nahoru. */
const dodging = new Map();

function swimTraffic() {
  const fish = actors.filter(a => motionCfg(a.motion).dodge && !a.leaving);
  for (const a of fish) a.dodge = 0;
  const live = new Set();
  for (let i = 0; i < fish.length; i++) {
    for (let j = i + 1; j < fish.length; j++) {
      const a = fish[i], b = fish[j];
      const len = (bodyLenFrac(a) + bodyLenFrac(b)) / 2;
      const k = ramp(Math.abs(a.xFrac - b.xFrac), len * DODGE_X, len * DODGE_X_OUT)
              * seen(a) * seen(b) * ramp(Math.abs(swimTargetY(a) - swimTargetY(b)), LANE_TOL, LANE_TOL * 4);
      if (k <= 0) continue;
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (!dodging.has(key)) dodging.set(key, bodyLenFrac(a) <= bodyLenFrac(b) ? a.id : b.id);
      live.add(key);
      const up = dodging.get(key) === a.id ? -1 : 1;
      a.dodge += up * k;
      b.dodge -= up * k;
    }
  }
  for (const a of fish) a.dodge = Math.max(-1, Math.min(1, a.dodge));
  for (const key of [...dodging.keys()]) if (!live.has(key)) dodging.delete(key);
}

/* Hloubka plavce. Ryba nemá jet po pravítku, ale zastávky ani odrazy od kraje
   pásu do vody nepatří, tak se hloubka skládá ze tří kusů:

   - `homeY` je hloubka, ke které ryba táhne. Normálně je to střed přidělené
     dráhy (`restY`), za jídlem se plynule přesune k němu a po nakrmení se
     stejně plynule vrátí — `chase` je, kolik výšky obrazovky za sekundu.
   - `sway` je pomalý drift mezi hloubkami kolem `homeY`, `wave` mírné vlnění
     (dech plavce). Obojí se počítá ze scénického času, ne integrací, takže se
     nemá kde nasekat a ryba nikdy neuteče z pásu.
   - amplituda se škáluje hloubkou scény (`depthScale`), aby se vzdálená ryba
     vlnila v perspektivě stejně jako blízká. */
function swimDepth(a, dt, cfg) {
  const hunt = a.feed && !a.feed.gone;
  // u jidla se uhnuti krati, at ryba k vlockam dosahne, ale nestoji v tele druhe
  const dodge = (a.dodge || 0) * (cfg.dodge || 0) * (hunt ? 0.6 : 1);
  const want = swimTargetY(a) + dodge;
  const goal = Math.max(a.band.y0, Math.min(a.band.y1, want));
  a.homeY = glide(a.homeY, goal, cfg.chase || 0.12, dt);
  const k = depthScale(a.row != null ? a.row : a.homeY);
  let y = a.homeY;
  if (cfg.sway) y += Math.sin(sceneTime * a.swayRate + a.swayPh) * cfg.sway * k;
  if (cfg.wave) y += Math.sin(sceneTime * a.waveRate + a.bob) * cfg.wave * k;
  a.yFrac = Math.max(a.band.y0, Math.min(a.band.y1, y));
}

function update(dt) {
  // odchazejici tvorove: fade (prepnuti sceny / zachranna brzda) zmizi po
  // doztraceni, odehrany odchod az za okrajem obrazovky
  for (let i = actors.length - 1; i >= 0; i--) {
    const a = actors[i];
    if (a.leaving && realTime - a.leaving > LEAVE_S) { dropActor(i); continue; }
    if (a.rk && a.rk.gone) { dropActor(i); topUp(); continue; }
    if (a.exiting && !a.leaving && !a.rk) {
      if (a.xFrac > 1.3 || a.xFrac < -0.3) {
        dropActor(i);
        topUp();
      } else if (Math.abs(a.xFrac - a.exitWatch.x) > 0.02) {
        a.exitWatch = { x: a.xFrac, at: sceneTime };
      } else if (sceneTime - a.exitWatch.at > EXIT_TIMEOUT_S) {
        a.leaving = realTime;   // zasek (bug, stop) → fade jako drive
      }
    }
  }
  updateFoods();
  spread();
  traffic();
  swimTraffic();
  for (const a of actors) {
    const cfg = motionCfg(a.motion);
    if (a.motion === 'bird') { updateBird(a, dt); continue; }
    if (a.motion === 'butterfly') { updateButterfly(a, dt); continue; }
    if (a.motion === 'hover' || a.motion === 'twinkle') { updateHover(a, dt); continue; }
    if (a.motion === 'glide') { updateGlide(a, dt); continue; }
    if (a.motion === 'rocket') { updateRocket(a, dt); continue; }
    if (a.motion === 'space') { updateSpace(a, dt); continue; }
    if (a.swoop) { updateSwoop(a, dt); continue; }
    if (a.motion === 'fly' && a.meal) airMeal(a, dt);
    a.yOff = glide(a.yOff || 0, a.gy || 0, OFF_RATE_Y, dt);
    a.xOff = glide(a.xOff || 0, a.gx || 0, OFF_RATE_X, dt);
    if (a.wantRow != null) a.row = glide(a.row, a.wantRow, ROW_RATE, dt);
    if (a.feed && a.feed.sink) hunt(a);
    else if (a.feed) feast(a, dt);
    // obcasna otocka (viz turnEvery): u chodce bez trasy jediny zdroj zmeny
    // smeru mimo kolize, u plavce to, proc neplave po pravitku od okraje
    // k okraji. Kdo se prave otaci, novou otocku nezacina.
    updatePerch(a, dt);
    const every = turnEvery(a.motion);
    if (every && !a.route && !a.exiting && !a.hold && !(a.plan && a.plan.act) && !a.feed
        && a.face === a.dir && sceneTime > a.turnAt) {
      a.dir = -a.dir;
      a.meetCd = sceneTime + MEET_CD_S;
      a.turnAt = sceneTime + span(every);
    }
    rest(a, dt);
    if (a.natural) {
      // hloubka se mení chuzí po pásu, a s ní i to, kolik pixelů je jeden krok
      a.autoSpeed = a.natural * a.autoRate * bodyFrac(a);
      applyGait(a);
    }
    // 3D chodec jede po kumulativni krivce klipu, ne prumernou rychlosti —
    // stojna noha se v klipu nesune konstantne a prumer nechava chodidla
    // klouzat. `walked` cte timeScale, takze zastavka (mix) je v tom zdarma.
    const stepBodies = a.natural ? Scene3D.walked(a.m3, dt) : null;
    // zaber za jidlem (`dash`): plavec za vlockami vyrazi, nesune se k nim
    const dash = a.feed && a.feed.sink && cfg.dash ? cfg.dash : 1 + 1.5 * (a.trot || 0);
    const runStep = a.runK > 0 ? Scene3D.walkedBreak(a.m3, 'run', dt) : 0;
    let go = stepBodies !== null
      ? Logic.travel(stepBodies, runStep, a.runK) * bodyFrac(a) * a.speedMul
      : a.speed * (1 - a.mix) * dt * dash;
    if (Math.abs(a.xFrac - 0.5) > 0.51 + bodyFrac(a) / 2) {
      go = Math.max(go, OFFSTAGE_SPEED * (1 - a.mix) * dt);
    }
    if (a.seat) {
      // k jidlu primou carou i do hloubky; na miste uz jen stoji
      const dx = a.seat.x - a.xFrac, dy = a.seat.y - a.yFrac, d = Math.hypot(dx, dy * aspect() * GROUND_DEPTH);
      if (!a.meal && d > 1e-5 && a.face === a.dir) { const k = Math.min(1, go / d); a.xFrac += dx * k; a.yFrac += dy * k; }
      continue;
    }
    if (a.route && a.route.path.points.length >= 2) {
      // Trasa je autorita: zadne obchazeni okraje ani swapBand — odchod a
      // navrat resi body za okrajem, ktere si autor nakreslil sam.
      followRoute(a, go);
      routePos(a);
      continue;
    }
    // Plavec se otaci v pohybu: posouva se podle `face`, ne `dir`, takze do
    // otocky zpomali, projde celem k divakovi a zabere na druhou stranu —
    // misto aby klouzal pozadu, dokud se hlava nedotoci.
    a.xFrac += (cfg.turnMoving || !canStop(a) ? a.face : a.dir) * go;
    // Za okrajem tvor obejde scenu dokola, misto aby se odrazil. Odraz vypadal
    // prirozene, ale vsichni se odrazeji od tehoz mista a casem se sesypou do
    // jednoho hloucku; takhle si rozestupy drzi napovad, protoze kazdy chodi
    // jinak rychle. Odchazejici tvor se neotaci ani neteleportuje — jde ven.
    if (!a.exiting) {
      if (a.xFrac > 1.25) { a.xFrac = -0.25; swapBand(a); }
      if (a.xFrac < -0.25) { a.xFrac = 1.25; swapBand(a); }
    }
    if (cfg.bob) {
      a.yFrac += Math.sin(sceneTime * 0.35 + a.bob) * 0.012 * dt;
      a.yFrac = Math.max(a.band.y0, Math.min(a.band.y1, a.yFrac));
    } else if (cfg.wave || cfg.sway) {
      swimDepth(a, dt, cfg);
    } else if (a.laneY != null && a.motion === 'walk') {
      a.yFrac = toward(a.yFrac, a.laneY, go * 0.5);     // od jidla se vraci na svou drahu
    } else if (a.drift) {
      // Sunuti po pasu brehu: na kraji se odrazi, protoze za nim uz je voda
      // nebo les. Svisle se posouva pomerem `drift` k vodorovne rychlosti.
      a.yFrac += go * a.drift;
      if (a.yFrac < a.band.y0 || a.yFrac > a.band.y1) {
        a.yFrac = Math.max(a.band.y0, Math.min(a.band.y1, a.yFrac));
        a.drift = -a.drift;
      }
    }
  }
}

/* Prekvapeni z mobilu (bod 11): zprava `feed` shodi do sceny darek. Po dopadu se otevre
   a vypadne z nej, co krajina nabizi (`food.look`): chodci se k tomu sebehnou, rozestavi
   se kolem (web/feast.js) a sousto po soustu to snedi, letci si pro kus sletnou a snedi ho
   ve vzduchu, motyli a broucci si prisednou, ryby plavou za vlockami. */
const foods = [];

/* Jak se ve scene krmi: `food` v definici sceny. Na brehu (default) jidlo
   spadne na predni pas a lezi; v akvariu (`sink`) dopadne na hladinu a klesa
   ke dnu, takze ryby za nim plavou do hloubky. */
function foodCfg() {
  return (sceneDef && sceneDef.food) || {};
}

function dropFood(x) {
  const cfg = foodCfg();
  const xx = Math.max(0.05, Math.min(0.95, x));
  if (cfg.motion === 'rocket') {
    const to = port && Rockets.fuel(port, xx);
    foods.push({ x: to ? to.rk.x + 0.055 * depthScale(to.rk.row) : xx, y: to ? to.rk.row + 0.012 : 0.93, to,
                 born: sceneTime, claimed: false, gone: false, bites: 1, left: 1 });
    return;
  }
  if (cfg.motion === 'space') {
    const f = { x: xx, y: cfg.y || 0.36, born: sceneTime, claimed: false, gone: false, ready: false, bites: 1, left: 1 };
    foods.push(f);
    Cosmos.treat(cosmos(), f);
    return;
  }
  if (cfg.sink) {
    foods.push({
      x: xx, y: cfg.top != null ? cfg.top : 0.12, sink: true,
      bites: cfg.bites || 4, left: cfg.bites || 4, spin: Math.random() * Math.PI,
      born: sceneTime, claimed: false, gone: false,
    });
    return;
  }
  const fit = bandsFor(cfg.motion || 'walk');
  // za vodou stoji vsichni a vepredu nikdo: darek spadne za nimi
  const far = cfg.from && !actors.some((a) => (a.motion === 'walk' && a.yFrac >= cfg.from || a.motion === 'fly') && inView(a) && !a.exiting && !a.leaving)
    && fit.find(b => b.lane === 'far');
  const band = far || fit.find(b => b.lane !== 'far') || fit[0];
  const row = band.y0 + (0.3 + Math.random() * 0.4) * (band.y1 - band.y0);
  foods.push({
    x: freeX(solids, xx, row, 0.05, aspect(), depthScale),
    y: row, far: far || null,
    born: sceneTime, claimed: false, gone: false,
    bites: 4, left: 4,        // kolik soust je a kolik jich zbyva; upresni se podle hostu
  });
}

/* Komu prekvapeni patri. V lese a na dvorku pribehnou i ti zezadu; kde je mezi brehy voda
   (`food.from`), jen kdo stoji vepredu. */
function claimFood(f) {
  f.claimed = true;
  const cfg = foodCfg();
  const free = actors.filter((a) => !a.exiting && !a.leaving && !a.feed && !a.meal && !a.swoop && !(a.perch && a.perch.phase !== 'idle'));
  if (f.sink) {
    for (const a of free) if (a.motion === 'swim' && Math.abs(a.xFrac - f.x) < (cfg.radius || 0.5)) { a.feed = f; a.eaten = 0; }
    return;
  }
  const walkers = free.filter((a) => a.motion === 'walk' && canStop(a) && a.xFrac > -0.2 && a.xFrac < 1.2 && (f.far ? a.yFrac < cfg.from : a.yFrac >= (cfg.from || 0)));
  const seats = seatGuests(f, walkers.map((a) => ({ a, x: a.xFrac, half: sizeFrac(a) * depthScale(f.y) * a.m3.length / a.m3.sizePx / 2,
                                                    row: a.band.only ? a.laneY != null ? a.laneY : a.yFrac : null })), ...(f.far ? [f.far.y0, f.far.y1, 0.3] : [0.76, 0.955]));
  for (const g of seats) {
    g.a.route = null;
    g.a.feed = f;
    g.a.seat = g;
    g.a.drift = 0;
  }
  let late = 0.3;
  for (const a of free) {
    if (a.motion === 'fly' && a.xFrac > -0.05 && a.xFrac < 1.05) {
      a.feed = f;
      a.swoop = { wait: late, t: 0, plan: null };
      late += 1.5;
    } else if (a.motion === 'butterfly' && a.bf) {
      releasePerch(a.bf);
      const k = (late += 0.2);
      Object.assign(a.bf, { food: f, phase: 'fly', land: true, t: 0, until: 20, tx: f.x + 0.05 * Math.sin(k * 9), ty: f.y - 0.045, wantRow: f.y + 0.012 });
    }
  }
  const fliers = actors.filter((a) => a.swoop && a.feed === f).length;
  f.bites = f.left = Math.max(4, seats.length * 2 + fliers + 3 * actors.filter((a) => a.bf && a.bf.food === f).length);
}

/* Ryba plave za vlockami, kousne si, propluje a vrati se pro dalsi sousto. */
function hunt(a) {
  const f = a.feed;
  if (f.gone || a.eaten >= 3) { a.feed = null; return; }
  const dx = f.x - a.xFrac;
  if (sceneTime >= (a.biteAt || 0) && Math.abs(dx) < FEED_REACH && Math.abs(a.yFrac - f.y) < FEED_REACH * 1.8) {
    a.biteAt = sceneTime + 0.9;
    crumbs(mouthOf(a), 5);
    if (++a.eaten >= 3) a.joy = sceneTime + JOY_S;
    if (--f.left <= 0) f.gone = true;
  }
  if (Math.abs(dx) > 0.075) a.dir = dx > 0 ? 1 : -1;
}

/* Chodec u prekvapeni: dobehne na sve misto, otoci se k nemu a ji. */
function feast(a, dt) {
  const f = a.feed;
  if (a.meal) { meal(a, dt); return; }
  if (f.gone || f.left <= 0) { doneEating(a); return; }
  const act = a.plan && a.plan.act;
  if (act && act.kind !== 'move' && act.name !== 'eat') {
    // kdo sedi nebo lezi, nejdriv vstane; za jidlem se otoci az pak
    if (!act.cut) Logic.interrupt(act);
    return;
  }
  // zastávka na trase nebo fronta z doby před jídlem: jinak by ho plánovač pořád dokola
  // stavěl a hostina zvedala, a zvíře by kmitalo mezi stáním a chůzí
  if (a.hold) { a.hold = ''; a.blocked = false; }
  const dx = a.seat.x - a.xFrac, dy = a.seat.y - a.yFrac;
  if (Math.abs(dx) > 0.006 || Math.abs(dy) > 0.004) {
    if (Math.abs(dx) > 0.006) a.dir = dx > 0 ? 1 : -1;
    return;
  }
  a.dir = a.seat.dir;
  if (a.face !== a.dir) return;
  a.meal = { t: 0, bite: 0, piece: 0 };
  a.hold = 'food';
  a.fade = 0.35;
  a.holdUntil = sceneTime + 60;
}

/* Sousto za soustem: sehnout se, utrhnout kus a sezvykat ho. Druh s klipem pastvy ji
   rovnou ze zeme, ostatni zvednou kus v tlame. */
function meal(a, dt) {
  const m = a.meal, f = a.feed, grazes = !!a.m3.breaks.eat, before = m.t;
  m.t += dt;
  if (before < DIP_S && m.t >= DIP_S) {
    if (f.left <= 0) { doneEating(a, m.bite > 0); return; }
    f.left--;
    m.bite++;
    m.piece = grazes ? 0 : 1;
    crumbs(mouthOf(a), 6);
  }
  const u = (m.t - DIP_S) / (BITE_S - DIP_S);
  if (u > 0) {
    m.piece = grazes ? 0 : Math.max(0, 1 - u * 1.1);
    if (Math.floor(before / 0.45) !== Math.floor(m.t / 0.45)) crumbs(mouthOf(a), 2);
  }
  // sklon hlavy: k zemi a zpatky, pak pokyvuje, jak zvyka
  const down = m.t < DIP_S ? Math.sin(Math.PI / 2 * m.t / DIP_S) : Math.max(0, 1 - (m.t - DIP_S) / 0.45);
  Scene3D.bow(a.m3, grazes ? 0 : down + (u > 0.25 ? 0.10 + 0.08 * Math.sin(m.t * 14) : 0));
  if (m.t < BITE_S) return;
  m.t = 0;
  if (f.left <= 0 || m.bite >= 2) doneEating(a, true);
}

function doneEating(a, fed) {
  if (fed) a.joy = sceneTime + JOY_S;
  Scene3D.bow(a.m3, 0);
  if (a.hold === 'food') { a.hold = ''; a.holdUntil = 0; }
  if (a.plan && a.plan.act && a.plan.act.kind !== 'move') Logic.interrupt(a.plan.act);
  const far = a.seat && Math.abs(a.seat.y - (a.laneY != null ? a.laneY : a.yFrac)) > 0.1;
  a.feed = a.seat = a.meal = null;
  if (a.motion !== 'walk' || !(far || a.laneY == null)) return;
  // prisel z dalky nebo z trasy: dal chodi po nejblizsi draze tady
  const band = bandsFor('walk', a.key).find((b) => a.yFrac >= b.y0 - 0.02 && a.yFrac <= b.y1 + 0.02), lanes = band && laneList(band);
  if (!lanes) return;
  a.band = band;
  a.laneY = lanes.reduce((m, y) => (Math.abs(y - a.yFrac) < Math.abs(m - a.yFrac) ? y : m));
  a.restY = a.homeY = a.laneY;
  setWalkRate(a);
}

/* Letec: chvili pocka, strmhlav pro kus jidla a s nim zpatky do vysky. */
function updateSwoop(a, dt) {
  const s = a.swoop, f = a.feed;
  s.t += dt;
  if (!s.plan) {
    if (s.t < s.wait) { a.xFrac += a.dir * a.speed * dt; return; }
    if (!f || f.gone || f.left <= 0 || a.exiting) { a.swoop = a.feed = null; return; }
    s.home = a.yFrac;
    s.plan = swoop({ x: a.xFrac, y: a.yFrac }, { x: f.x, y: f.y - halfHeight(a, f.y) * 0.80 }, a.dir);
    s.t = 0;
    s.row = f.y;
  }
  const p = s.plan.at(s.t);
  a.xFrac = p.x;
  a.yFrac = p.y;
  a.row = s.home + (s.row - s.home) * p.low;
  a.dir = s.plan.way;
  a.face = toward(a.face, a.dir, dt / 0.4);
  const pitch = Math.atan2(-p.vy * aspect(), Math.abs(p.vx) + 0.02);
  a.bank = a.m3.bank + Math.max(-0.75, Math.min(0.6, pitch * 0.8));
  // dolu plachti, pri popadnuti a stoupani zabira
  Scene3D.speed(a.m3, a.rate * (s.t < s.plan.grabAt - 0.35 ? 0.45 : 1.7));
  if (!s.took && s.t >= s.plan.grabAt) {
    s.took = true;
    if (f.left > 0) { f.left--; a.meal = { t: 0, piece: 1 }; crumbs(mouthOf(a), 8); }
  }
  if (s.t < s.plan.time) return;
  a.swoop = a.feed = null;
  a.row = null;
  a.bank = undefined;
  a.yFrac = s.home;
  Scene3D.speed(a.m3, a.rate);
}

/* Kus z letu snedeny nahore. */
function airMeal(a, dt) {
  const m = a.meal, before = m.t;
  m.t += dt;
  m.piece = Math.max(0, 1 - m.t / 3.2);
  if (Math.floor(before / 0.4) !== Math.floor(m.t / 0.4)) crumbs(mouthOf(a), 2);
  if (m.t >= 3.2) { a.meal = null; a.joy = sceneTime + JOY_S; }
}

/* Tlama na obrazovce (pixely); kdo hlavu nema, dostane predek tela. */
function mouthOf(a) {
  return Scene3D.mouth(a.m3) || { x: footX(a) * W, y: footY(a) * H };
}

const CRUMB = { meat: ['#c9705a', '#e8a08c', '#8a3f22'], apples: ['#f3e3b0', '#d9503a', '#e9d27a'], hay: ['#d8b04a', '#f0d27a', '#b98f34'], flakes: ['#eab861', '#f2d79c'] };
const bits = [];
function crumbs(at, n) {
  const cols = CRUMB[foodCfg().look] || CRUMB.apples;
  for (let i = 0; i < (LITE ? Math.ceil(n / 2) : n); i++) {
    if (bits.length > 90) bits.shift();
    bits.push({ x: at.x, y: at.y, vx: (Math.random() - 0.5) * 0.10 * H, vy: -(0.02 + 0.09 * Math.random()) * H, born: sceneTime,
                r: H * (0.0022 + 0.0030 * Math.random()), col: cols[i % cols.length] });
  }
}

function drawBits() {
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i], t = sceneTime - b.born;
    if (t > 0.8) { bits.splice(i, 1); continue; }
    fxCtx.globalAlpha = 1 - t / 0.8;
    fxCtx.fillStyle = b.col;
    fxCtx.beginPath(); fxCtx.arc(b.x + b.vx * t, b.y + b.vy * t + 0.32 * H * t * t, b.r, 0, Math.PI * 2); fxCtx.fill();
  }
  fxCtx.globalAlpha = 1;
}

/* Kus v tlame a srdicka nad tim, kdo dojedl. */
function drawMeals() {
  const look = foodCfg().look || 'fern';
  for (const a of actors) {
    if (a.leaving || a.hidden) continue;
    if (a.meal && a.meal.piece > 0.05) {
      const p = mouthOf(a), s = W * 0.024 * depthScale(groundRow(a)) * (a.motion === 'fly' ? 1.5 : 1);
      drawFoodItem(fxCtx, look, p.x, p.y + s * 0.55, s * (0.45 + 0.55 * a.meal.piece), 1, 0.25);
    }
    if (a.joy > sceneTime) {
      const t = 1 - (a.joy - sceneTime) / JOY_S, p = mouthOf(a), k = Math.max(0.55, depthScale(groundRow(a)));
      for (let i = 0; i < 3; i++) {
        const u = t * 1.5 - i * 0.22;
        if (u <= 0 || u >= 1) continue;
        heart(fxCtx, p.x + (i - 1) * H * 0.030 * k + Math.sin(u * 7 + i) * H * 0.006, p.y - H * (0.045 + 0.10 * u) * k, H * 0.017 * k * (0.6 + 0.4 * Math.min(1, u * 5)), 1 - u * u);
      }
    }
  }
}

function heart(c, x, y, r, alpha) {
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.beginPath();
  c.moveTo(0, r);
  c.bezierCurveTo(-r * 1.9, -r * 0.3, -r * 0.9, -r * 1.5, 0, -r * 0.5);
  c.bezierCurveTo(r * 0.9, -r * 1.5, r * 1.9, -r * 0.3, 0, r);
  c.fillStyle = '#ff4f7b';
  c.fill();
  c.lineWidth = Math.max(1, r * 0.14);
  c.strokeStyle = 'rgba(255,255,255,0.85)';
  c.stroke();
  c.restore();
}

function updateFoods() {
  const cfg = foodCfg();
  const motion = cfg.motion || 'walk';
  for (let i = foods.length - 1; i >= 0; i--) {
    const f = foods[i];
    const age = sceneTime - f.born;
    if (f.sink) {
      // klesa ke dnu; je videt od zacatku, takze si ho ryby vsimnou hned
      f.y = Math.min(cfg.floor != null ? cfg.floor : 0.65,
                     (cfg.top != null ? cfg.top : 0.12) + Math.max(0, age - FEED_FALL_S) * (cfg.sinkRate || 0.05));
      if (!f.claimed && age >= FEED_FALL_S) claimFood(f);
      if (f.gone || age > (cfg.life || FEED_LIFE_S)) {
        f.gone = true;
        foods.splice(i, 1);
      }
      continue;
    }
    if (motion === 'rocket') {
      if (!f.claimed && age < FEED_FALL_S + 1.0) continue;
      // cílová raketa mezitím mohla odletět; pak palivo čeká na další
      const to = f.claimed ? null : f.to && f.to.rk.phase === 'stand' && actors.includes(f.to) ? f.to : port && Rockets.fuel(port, f.x);
      if (to) {
        Rockets.ignite(to);
        f.claimed = true;
        f.born = sceneTime - FEED_FALL_S - (cfg.life || FEED_LIFE_S) + 1.5;      // vypito: kanystr zmizí
      }
    } else if (motion === 'space') {
      f.ready = age >= FEED_FALL_S;
    } else if (!f.claimed && age >= FEED_FALL_S) {
      claimFood(f);   // laka az po dopadu, ne behem letu vzduchem
    }
    if (f.left <= 0 && f.eatenAt == null) f.eatenAt = sceneTime;
    if (age > FEED_FALL_S + (cfg.life || FEED_LIFE_S) || (f.eatenAt != null && sceneTime - f.eatenAt > 0.4)) {
      f.gone = true;
      foods.splice(i, 1);
    }
  }
}

/* Trs kapradi kresleny primo do fx vrstvy — zadny asset. */
function drawFern(c, x, y, s, alpha) {
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.lineCap = 'round';
  c.fillStyle = 'rgba(24, 20, 10, 0.28)';
  c.beginPath();
  c.ellipse(0, s * 0.05, s * 0.55, s * 0.13, 0, 0, Math.PI * 2);
  c.fill();
  for (let i = -2; i <= 2; i++) {
    const ang = -Math.PI / 2 + i * 0.38;
    const len = s * (1 - Math.abs(i) * 0.14);
    const ex = Math.cos(ang) * len, ey = Math.sin(ang) * len;
    c.strokeStyle = '#2f7a3d';
    c.lineWidth = Math.max(1.5, s * 0.07);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(ex * 0.4, ey * 0.75, ex, ey);
    c.stroke();
    c.strokeStyle = '#48a75c';
    c.lineWidth = Math.max(1, s * 0.05);
    for (let k = 1; k <= 4; k++) {
      const px = ex * k / 5, py = ey * k / 5 * 0.9;
      const ll = s * 0.22 * (1 - k / 6);
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px - ll, py - ll * 0.35);
      c.moveTo(px, py);
      c.lineTo(px + ll, py - ll * 0.35);
      c.stroke();
    }
  }
  c.restore();
}

/* Vlocky krmiva pro ryby: par supinek, ktere se pri klesani otaceji a mirne
   rozestupuji. Ubyva jich, jak si ryby kousaji. Kresleno procedurálně. */
function drawFlakes(c, f, s, alpha) {
  const n = Math.max(1, f.left);
  c.save();
  c.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    const a = f.spin + i * 2.4;
    const wide = 0.7 + 0.45 * Math.sqrt(i);
    const x = f.x * W + Math.cos(a) * s * wide + Math.sin(sceneTime * 1.3 + a) * s * 0.4;
    const y = f.y * H + Math.sin(a) * s * wide * 0.6;
    c.save();
    c.translate(x, y);
    c.rotate(a + sceneTime * 0.9 * (i % 2 ? 1 : -1));
    c.fillStyle = i % 3 === 0 ? '#eab861' : (i % 3 === 1 ? '#c8813a' : '#f2d79c');
    c.beginPath();
    c.ellipse(0, 0, s * 0.30, s * 0.12, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.restore();
}

/* Darek: pada, pri dopadu se zmackne a otevre — viko odleti a vyprskne konfety.
   `t` = vteriny od dopadu (zaporne = jeste leti). */
const CONFETTI = ['#ffd34d', '#ff5d7a', '#4fc3ff', '#7be07b', '#c58bff', '#ff9d3c'];
function drawGift(c, x, y, s, t, seed) {
  if (t > 1.1) return;
  const w = s * 1.25, h = s * 1.0, open = Math.max(0, t), squash = t < 0 ? 1.06 : 1 - 0.22 * Math.exp(-open * 9) * Math.cos(open * 26);
  c.save();
  c.translate(x, y);
  if (t < 0) c.rotate(Math.sin(t * 7 + seed) * 0.16);
  const alpha = open > 0.25 ? Math.max(0, 1 - (open - 0.25) / 0.35) : 1;
  c.globalAlpha = alpha;
  c.save();
  c.scale(1 / Math.sqrt(squash), squash);
  c.fillStyle = '#e8384f'; c.fillRect(-w / 2, -h, w, h);
  c.fillStyle = 'rgba(0,0,0,0.13)'; c.fillRect(w * 0.18, -h, w * 0.32, h);
  c.fillStyle = '#ffd34d'; c.fillRect(-w * 0.10, -h, w * 0.20, h);
  c.restore();
  // viko s masli
  c.translate(w * 0.9 * open, -h * squash - s * 3.4 * open + s * 4.6 * open * open);
  c.rotate(open * 5);
  c.fillStyle = '#f5506a'; c.fillRect(-w * 0.57, -s * 0.26, w * 1.14, s * 0.28);
  c.fillStyle = '#ffe07a'; c.fillRect(-w * 0.11, -s * 0.26, w * 0.22, s * 0.28);
  c.fillStyle = '#ffd34d';
  for (const k of [-1, 1]) { c.beginPath(); c.ellipse(k * s * 0.24, -s * 0.42, s * 0.27, s * 0.15, k * -0.5, 0, Math.PI * 2); c.fill(); }
  c.beginPath(); c.arc(0, -s * 0.33, s * 0.10, 0, Math.PI * 2); c.fill();
  c.restore();
  if (t <= 0) return;
  c.save();
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + (((i * 0.618 + seed) % 1) - 0.5) * 2.5, v = s * (3.2 + 3.4 * ((i * 0.377 + seed) % 1));
    c.globalAlpha = Math.max(0, 1 - open / 1.1);
    c.fillStyle = CONFETTI[i % CONFETTI.length];
    c.save();
    c.translate(x + Math.cos(a) * v * open * (1 - 0.35 * open), y - h * 0.8 + Math.sin(a) * v * open + s * 4.2 * open * open);
    c.rotate(i + open * (6 + i % 5));
    c.fillRect(-s * 0.08, -s * 0.04, s * 0.16, s * 0.08 * (0.3 + Math.abs(Math.sin(open * 11 + i))));
    c.restore();
  }
  c.restore();
}

/* Jidlo na zemi podle `food.look` ve scene: trs kapradi (default), jablka, seno,
   cukrovi. S kazdym soustem ubude: jablek/cukrovi je `left` kusu, kapradi
   a seno se zmensuji. */
/* Flak masa na kosti pro dinosaury; s kazdym soustem ho ubude, kost zustava. */
function drawMeat(c, x, y, s, alpha, share) {
  const m = 0.35 + 0.65 * share;
  c.save();
  c.globalAlpha = alpha;
  const ell = (fill, cx, cy, rx, ry, rot = 0) => {
    c.fillStyle = fill;
    c.beginPath(); c.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); c.fill();
  };
  c.translate(x, y);
  ell('rgba(24, 20, 10, 0.28)', -s * 0.1, 0, s * 0.8, s * 0.13);

  // kost vlevo: drik a kloub ze dvou hlavic
  const bone = '#f1ead8', boneEdge = '#c9bc9c';
  for (const [col, wd, r] of [[boneEdge, 0.2, 0.15], [bone, 0.14, 0.12]]) {
    c.strokeStyle = col;
    c.lineCap = 'round';
    c.lineWidth = s * wd;
    c.beginPath(); c.moveTo(-s * 0.05, -s * 0.28); c.lineTo(-s * 0.72, -s * 0.16); c.stroke();
    c.fillStyle = col;
    c.beginPath(); c.arc(-s * 0.8, -s * 0.27, s * r, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(-s * 0.76, -s * 0.05, s * r, 0, Math.PI * 2); c.fill();
  }

  // flak vpravo: opeceny povrch, krcek ke kosti, nahore naříznutá plocha
  const mx = s * 0.28, my = -s * 0.4;
  const g = c.createRadialGradient(mx - s * 0.12 * m, my - s * 0.12 * m, s * 0.05,
                                   mx, my, s * 0.55 * m);
  g.addColorStop(0, '#c97a3e');
  g.addColorStop(1, '#7a3818');
  ell(g, mx - s * 0.32 * m, my + s * 0.1 * m, s * 0.24 * m, s * 0.17 * m, -0.2);
  ell(g, mx, my, s * 0.52 * m, s * 0.44 * m, -0.35);
  const fx = mx + s * 0.14 * m, fy = my - s * 0.08 * m;
  ell('#f4dcb2', fx, fy, s * 0.33 * m, s * 0.3 * m, -0.35);
  ell('#e0605a', fx, fy, s * 0.26 * m, s * 0.23 * m, -0.35);
  ell('#ec8a80', fx - s * 0.06 * m, fy - s * 0.06 * m, s * 0.12 * m, s * 0.08 * m, -0.35);
  ell(bone, fx + s * 0.02 * m, fy + s * 0.02 * m, s * 0.06 * m, s * 0.055 * m);
  ell('rgba(255, 240, 220, 0.35)', mx - s * 0.22 * m, my + s * 0.12 * m,
      s * 0.12 * m, s * 0.05 * m, -0.6);
  c.restore();
}

/* Kanystr s palivem. */
function drawFuel(c, x, y, s, alpha) {
  const w = s * 0.95, h = s * 1.15;
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.fillStyle = 'rgba(10, 8, 34, 0.35)';
  c.beginPath(); c.ellipse(0, 0, w * 0.62, s * 0.13, 0, 0, Math.PI * 2); c.fill();
  c.lineJoin = 'round';
  c.lineWidth = s * 0.16;
  c.strokeStyle = c.fillStyle = '#e0453a';
  c.beginPath();
  c.moveTo(-w * 0.40, -s * 0.08); c.lineTo(w * 0.40, -s * 0.08); c.lineTo(w * 0.40, -h * 0.66);
  c.lineTo(w * 0.16, -h * 0.90); c.lineTo(-w * 0.40, -h * 0.90); c.closePath();
  c.fill(); c.stroke();
  c.strokeStyle = '#b22f2c';
  c.lineWidth = s * 0.09;
  c.beginPath(); c.moveTo(-w * 0.30, -h * 1.0); c.lineTo(-w * 0.26, -h * 1.16); c.lineTo(w * 0.08, -h * 1.16); c.lineTo(w * 0.12, -h * 1.0); c.stroke();
  c.fillStyle = '#ffc93c';
  c.beginPath(); c.arc(w * 0.34, -h * 0.90, s * 0.10, 0, Math.PI * 2); c.fill();
  c.beginPath();                                   // plamínek na etiketě
  c.moveTo(0, -h * 0.74);
  c.quadraticCurveTo(w * 0.34, -h * 0.40, w * 0.02, -h * 0.17);
  c.quadraticCurveTo(-w * 0.34, -h * 0.30, 0, -h * 0.74);
  c.fill();
  c.restore();
}

/* Hrst hvězdného prachu: zářící hvězda a kolem ní krouží drobné. */
function drawStardust(c, x, y, s, alpha) {
  const star = (px, py, r, a, col) => {
    c.globalAlpha = alpha * a;
    c.fillStyle = col;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const q = i * Math.PI / 4 + sceneTime * 0.6, k = i % 2 ? r * 0.34 : r;
      c.lineTo(px + Math.cos(q) * k, py + Math.sin(q) * k);
    }
    c.closePath(); c.fill();
  };
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = alpha;
  const R = s * 2.6, g = c.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, 'rgba(255,232,150,0.75)'); g.addColorStop(0.35, 'rgba(255,190,110,0.25)'); g.addColorStop(1, 'rgba(255,170,120,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2); c.fill();
  star(x, y, s * (1 + 0.12 * Math.sin(sceneTime * 5)), 1, '#fff6d0');
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4 + sceneTime * (0.5 + 0.05 * (i % 5)), r = s * (0.9 + 1.7 * ((i * 0.618) % 1));
    star(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.75, s * (0.14 + 0.12 * ((i * 0.37) % 1)), 0.55 + 0.45 * Math.sin(sceneTime * 4 + i), i % 3 ? '#ffe08a' : '#bfe0ff');
  }
  c.restore();
}

function drawFoodItem(c, look, x, y, s, alpha, share) {
  if (look === 'fern') { drawFern(c, x, y, s * (0.45 + 0.55 * share), alpha); return; }
  if (look === 'meat') { drawMeat(c, x, y, s, alpha, share); return; }
  if (look === 'fuel') { drawFuel(c, x, y, s, alpha); return; }
  if (look === 'stardust') { drawStardust(c, x, y, s, alpha); return; }
  c.save();
  c.globalAlpha = alpha;
  const n = Math.max(1, Math.ceil(share * 4 - 1e-6));
  if (look === 'hay') {
    c.strokeStyle = '#d8b04a';
    c.lineCap = 'round';
    c.lineWidth = Math.max(1, s * 0.04);
    for (let i = 0; i < 26 * share + 3; i++) {
      const u = (i * 0.618) % 1;
      c.strokeStyle = i % 3 ? '#d8b04a' : '#b98f34';
      c.beginPath();
      c.moveTo(x + (u - 0.5) * s * 1.1, y);
      c.lineTo(x + (u - 0.5) * s * 1.5 + Math.sin(i) * s * 0.15, y - s * (0.25 + 0.45 * ((i * 0.37) % 1)) * (0.6 + 0.4 * share));
      c.stroke();
    }
  } else {
    for (let i = 0; i < n; i++) {
      const px = x + (i - (n - 1) / 2) * s * 0.55, py = y - (i % 2) * s * 0.12;
      if (look === 'apples') {
        c.fillStyle = i % 2 ? '#c8372d' : '#d9503a';
        c.beginPath(); c.arc(px, py - s * 0.28, s * 0.28, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.beginPath(); c.arc(px - s * 0.09, py - s * 0.36, s * 0.08, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#4a3220'; c.lineWidth = Math.max(1, s * 0.04);
        c.beginPath(); c.moveTo(px, py - s * 0.55); c.lineTo(px + s * 0.04, py - s * 0.68); c.stroke();
      } else {      // sweets
        const cols = ['#e0457b', '#3d9be0', '#f2c230', '#58b857'];
        c.fillStyle = cols[i % 4];
        c.beginPath(); c.ellipse(px, py - s * 0.2, s * 0.24, s * 0.15, 0.3 * (i - 1), 0, Math.PI * 2); c.fill();
        c.fillStyle = cols[(i + 1) % 4];
        c.beginPath(); c.moveTo(px - s * 0.24, py - s * 0.2); c.lineTo(px - s * 0.4, py - s * 0.33);
        c.lineTo(px - s * 0.4, py - s * 0.07); c.closePath(); c.fill();
        c.beginPath(); c.moveTo(px + s * 0.24, py - s * 0.2); c.lineTo(px + s * 0.4, py - s * 0.33);
        c.lineTo(px + s * 0.4, py - s * 0.07); c.closePath(); c.fill();
      }
    }
  }
  c.restore();
}

function drawFoods() {
  const fcfg = foodCfg();
  for (const f of foods) {
    const age = sceneTime - f.born, since = age - FEED_FALL_S, life = fcfg.life || FEED_LIFE_S;
    const top = f.sink ? (fcfg.top != null ? fcfg.top : 0.12) : f.y, row = f.sink ? fcfg.row || f.y : fcfg.motion === 'space' ? 0.85 : f.y;
    const t = Math.min(1, age / FEED_FALL_S), s = W * 0.042 * depthScale(row);
    if (f.seed == null) f.seed = Math.random();
    if (since >= 0) {
      const grow = Math.min(1, 0.35 + since * 4), fade = f.eatenAt != null ? 1 - (sceneTime - f.eatenAt) / 0.4 : (life - since) / 2;
      if (f.sink) drawFlakes(fxCtx, f, s * grow, Math.max(0, Math.min(1, fade)));
      else drawFoodItem(fxCtx, fcfg.look || 'fern', f.x * W, f.y * H, s * grow, Math.max(0, Math.min(1, fade)), Math.max(0.08, f.left / f.bites));
    }
    // pad shora se zrychlenim
    drawGift(fxCtx, f.x * W, (top - (top + 0.12) * (1 - t * t)) * H, s * 1.15, since, f.seed);
  }
}

/* Jmenovka nad novym ulovkem (bod 11): poloprupustna tmava pilulka s bilym
   jmenem z fotky, sleduje tvora ~TAG_S sekund, pismo skalovane s hloubkou. */
function drawTags() {
  for (const a of actors) {
    if (!a.tagUntil || sceneTime >= a.tagUntil || !a.who || a.leaving || a.hidden) continue;
    const scale = depthScale(groundRow(a));
    const s = W * sizeFrac(a) * scale / a.m3.sizePx;
    const top = footY(a) * H - a.m3.height * s;
    const alpha = Math.max(0, Math.min(1, (a.tagUntil - sceneTime) / 0.5,
                                       (sceneTime - a.born) / 0.5));
    const fs = Math.max(12, Math.round(17 * scale));
    const x = footX(a) * W;
    const cy = Math.max(fs, top - fs * 1.2);
    fxCtx.save();
    fxCtx.globalAlpha = alpha * 0.9;
    fxCtx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
    fxCtx.textAlign = 'center';
    fxCtx.textBaseline = 'middle';
    const w = fxCtx.measureText(a.who).width;
    const padX = fs * 0.7, padY = fs * 0.42;
    fxCtx.fillStyle = 'rgba(8, 22, 30, 0.6)';
    fxCtx.beginPath();
    if (fxCtx.roundRect) {
      fxCtx.roundRect(x - w / 2 - padX, cy - fs / 2 - padY,
                      w + 2 * padX, fs + 2 * padY, fs);
    } else {
      fxCtx.rect(x - w / 2 - padX, cy - fs / 2 - padY, w + 2 * padX, fs + 2 * padY);
    }
    fxCtx.fill();
    fxCtx.fillStyle = '#f2f6f8';
    fxCtx.fillText(a.who, x, cy);
    fxCtx.restore();
  }
}

/* "Zzz" nad spicim tvorem: tri pismenka stoupaji a mizi, kresleno do fx
   vrstvy jako jmenovky. Spanek z boku jinak od lehu odlisi jen hlava. */
function drawZzz() {
  for (const a of actors) {
    const act = a.plan && a.plan.act;
    if (!act || !/^sleep/.test(act.phase) || a.leaving) continue;
    const scale = depthScale(footY(a));
    const s = W * sizeFrac(a) * scale / a.m3.sizePx;
    const len = a.m3.length * s;
    const base = act.phase === 'sleepIn' ? 1 - Math.max(0, act.until - sceneTime) / act.fade
               : act.phase === 'sleepOut' ? Math.max(0, act.until - sceneTime) / act.fade : 1;
    const x0 = footX(a) * W + a.face * len * 0.3;
    const y0 = footY(a) * H - a.m3.height * s * 0.45;
    const fs = Math.max(12, Math.round(24 * scale));
    fxCtx.save();
    fxCtx.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
    fxCtx.textAlign = 'center';
    fxCtx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const t = ((sceneTime / 2.4) + i / 3) % 1;
      fxCtx.globalAlpha = base * Math.sin(Math.PI * t) * 0.85;
      fxCtx.fillStyle = '#f4f8ff';
      fxCtx.strokeStyle = 'rgba(20, 30, 60, 0.55)';
      fxCtx.lineWidth = Math.max(2, fs * 0.14);
      const x = x0 + a.face * t * fs * 1.6, y = y0 - t * fs * 2.6;
      fxCtx.font = `700 ${Math.round(fs * (0.7 + 0.5 * t))}px "Segoe UI", system-ui, sans-serif`;
      fxCtx.strokeText('z', x, y);
      fxCtx.fillText('z', x, y);
    }
    fxCtx.restore();
  }
}

let fatal = false;

function note(msg) {
  if (fatal) return;
  errEl.textContent = msg;
  clearTimeout(note._t);
  // bezna stiznost nema na televizi svitit navzdy; fatalni z die() zustava
  note._t = setTimeout(() => { if (!fatal) errEl.textContent = ''; }, 15000);
}

function die(msg) {
  // fatalni hlaska uz se necha prepsat: jinak ji prekryje prvni nasledna
  // stiznost, ktera z ni jenom vyplyva
  fatal = true;
  errEl.classList.add('fatal');
  errEl.textContent = msg;
}

/* Krajina, pripadne prolnuti stare do nove pri prepnuti sceny: stara se
   kresli primo, nova do bufferu a pres ni s rostouci alfou — jeji kreslic
   si uvnitr nastavuje vlastni globalAlpha, takze pruhledne primo kreslit
   nejde. Buffer zije jen po dobu prechodu. */
function drawBackdrop(dt) {
  if (xfade && (xfade.t += dt / XFADE_S) >= 1) xfade = null;
  if (xfade && backdrop) {
    xfade.old.draw(ctx, W, H, sceneTime);
    if (!xfade.buf || xfade.buf.width !== canvas.width
                   || xfade.buf.height !== canvas.height) {
      xfade.buf = document.createElement('canvas');
      xfade.buf.width = canvas.width;
      xfade.buf.height = canvas.height;
    }
    const bctx = xfade.buf.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    backdrop.draw(bctx, W, H, sceneTime);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(1, xfade.t);
    ctx.drawImage(xfade.buf, 0, 0);
    ctx.restore();
  } else if (backdrop) {
    backdrop.draw(ctx, W, H, sceneTime);
  } else {
    ctx.fillStyle = '#123';
    ctx.fillRect(0, 0, W, H);
  }
}

/* Ptáci (motion 'bird'): vybarvený pták přiletí z okraje, usedne na volné místo
   na větvi (`backdrop.perches`), chvíli sedí a rozhlíží se a odletí; po pauze
   znovu. Dvojrozměrní ptáci z krajiny sedí na týchž místech, proto si místo
   předem zabere (`backdrop.claim`) — a bere jen to, které je právě volné.
   Křídla se skládají a rozkládají samy, protože sezení (Perch) a let (Fly) jsou
   dva klipy téhož modelu a prolínají se vahou. */
const BIRD_IN = 3.4, BIRD_OUT = 2.8;

function birdCurve(sx, sy, cx, cy, ex, ey, e) {
  const k = 1 - e;
  return [k * k * sx + 2 * k * e * cx + e * e * ex, k * k * sy + 2 * k * e * cy + e * e * ey,
          2 * k * (cx - sx) + 2 * e * (ex - cx), 2 * k * (cy - sy) + 2 * e * (ey - cy)];
}

function freePerch(a) {
  const spots = backdrop && backdrop.perches ? backdrop.perches(sceneTime) : [];
  const free = spots.map((p, i) => ({ ...p, i }))
    .filter(p => p.free && !actors.some(b => b !== a && b.bird && b.bird.spot === p.i));
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}

function updateBird(a, dt) {
  const b = a.bird || (a.bird = { phase: 'wait', t: 0, wait: a.lookFirst ? 0.4 : 1 + Math.random() * 6 });
  b.t += dt;
  const k = aspect();
  let pitch = 0, flap = 1;
  if (b.phase === 'wait') {
    a.hidden = true;
    if (b.t >= b.wait) {
      const sp = freePerch(a);
      if (!sp) { b.t = b.wait - 1.5; }
      else {
        const left = sp.x < 0.5 ? Math.random() < 0.7 : Math.random() < 0.3;
        Object.assign(b, { phase: 'in', t: 0, spot: sp.i, at: sp, sit: 14 + Math.random() * 18,
                           from: { x: left ? -0.08 : 1.08, y: 0.10 + Math.random() * 0.22 },
                           to: { x: Math.random() < 0.5 ? -0.08 : 1.08, y: 0.05 + Math.random() * 0.2 } });
        claimPerch(sp.i, sceneTime + BIRD_IN + b.sit + BIRD_OUT + 1);
        a.hidden = false;
      }
    }
  }
  if (b.phase === 'in') {
    const p = Math.min(1, b.t / BIRD_IN);
    const e = 1 - Math.pow(1 - p, 2.2);
    const f = b.from, t = b.at;
    const [x, y, dx, dy] = birdCurve(f.x, f.y, f.x + (t.x - f.x) * 0.55, Math.min(f.y, t.y) - 0.12, t.x, t.y, e);
    a.xFrac = x; a.yFrac = y;
    if (Math.abs(dx) > 1e-4) a.dir = dx > 0 ? 1 : -1;
    pitch = Math.atan2(-dy * k, Math.abs(dx));
    const land = Math.max(0, (p - 0.8) / 0.2);
    flap = 1 + land * 0.6;
    pitch += land * 0.5;
    if (p >= 1) { b.phase = 'sit'; b.t = 0; }
  } else if (b.phase === 'sit') {
    a.xFrac = b.at.x; a.yFrac = b.at.y;
    a.dir = b.at.face;
    if (b.t >= b.sit) { b.phase = 'out'; b.t = 0; }
  } else if (b.phase === 'out') {
    const p = Math.min(1, b.t / BIRD_OUT);
    const t = b.at, o = b.to;
    const [x, y, dx, dy] = birdCurve(t.x, t.y, t.x + (o.x - t.x) * 0.4, Math.min(t.y, o.y) - 0.10, o.x, o.y, p * p);
    a.xFrac = x; a.yFrac = y;
    if (Math.abs(dx) > 1e-4) a.dir = dx > 0 ? 1 : -1;
    pitch = Math.atan2(-dy * k, Math.abs(dx));
    flap = 1.5 - 0.4 * p;
    if (p >= 1) {
      b.phase = 'wait'; b.t = 0; b.wait = 8 + Math.random() * 18; a.hidden = true;
    }
  }
  a.face = toward(a.face, a.dir, dt / 0.3);
  const sitting = b.phase === 'sit' || b.phase === 'wait';
  a.mix = toward(a.mix, sitting ? 1 : (b.phase === 'in' && b.t > BIRD_IN - 0.35 ? 0.5 : 0), dt / 0.35);
  Scene3D.blendMix(a.m3, { stand: a.mix });
  Scene3D.speed(a.m3, flap);
  a.bank = Math.max(-0.6, Math.min(0.7, pitch * 0.8));
}

/* Motýlek (motion 'butterfly'): poletuje po louce od cíle k cíli a občas si
   sedne na „květ" (klip Rest). Kreslí se pořád zepředu, takže se jen mírně
   nakláněním do směru letu. Nový vybarvený vlétne zleva. */
function startButterfly(a) {
  const left = !!a.lookFirst;
  return { x: left ? -0.08 : 0.15 + Math.random() * 0.7, y: left ? 0.55 : 0.5 + Math.random() * 0.3,
           vx: 0, vy: 0, tx: 0.2, ty: 0.6, until: 0, t: 0, phase: 'fly', land: false };
}

/* Volné místo k přistání daného druhu (`backdrop.perches`); `near` = {x, y, dx, dy}
   omezí výběr na dosah (kobylka skáče jen do okolí) a bere nejbližší. */
function freeSpot(a, kind, near) {
  const spots = backdrop && backdrop.perches ? backdrop.perches(sceneTime) : [];
  const ok = spots.map((p, i) => ({ ...p, i }))
    .filter(p => p.kind === kind && p.free && p.x > 0.05 && p.x < 0.95
      && (!near || (Math.abs(p.x - near.x) < near.dx && Math.abs(p.y - near.y) < near.dy)));
  if (!ok.length) return null;
  if (near) return ok.reduce((m, p) => Math.abs(p.x - near.x) < Math.abs(m.x - near.x) ? p : m);
  return ok[Math.floor(Math.random() * ok.length)];
}

/* Obsadi (nebo cas 0 uvolni) misto k sezeni. Pri prepnuti krajiny jeste dobihaji
   tvorove te stare a nova krajina zadna mista mit nemusi. */
function claimPerch(i, until) {
  if (backdrop && backdrop.claim) backdrop.claim(i, until);
}

function releasePerch(b) {
  if (b.spot != null) { claimPerch(b.spot, 0); b.spot = null; }
}

function updateButterfly(a, dt) {
  const b = a.bf || (a.bf = startButterfly(a));
  b.t += dt;
  const cfg = motionCfg(a.motion);
  if (b.phase === 'rest') {
    b.vx += (0 - b.vx) * Math.min(1, dt * 3);
    b.vy += (0 - b.vy) * Math.min(1, dt * 3);
    if (b.food) {
      // prisedl si k prekvapeni a uzdibuje
      if (Math.floor((b.t - dt) / 1.6) !== Math.floor(b.t / 1.6)) { crumbs(mouthOf(a), 3); if (b.food.left > 0) b.food.left--; }
      if (b.food.left <= 0) b.until = Math.min(b.until, b.t);
    }
    if (b.t > b.until) {
      if (b.food) { b.food = null; a.joy = sceneTime + JOY_S; }
      releasePerch(b); b.phase = 'fly'; b.t = 0; b.until = 0;
    }
  } else {
    const dist = Math.hypot(b.tx - b.x, (b.ty - b.y) * aspect());
    if (b.food && (b.food.gone || b.food.left <= 0)) { b.food = null; b.until = 0; }
    if (b.until === 0 || b.t > b.until || dist < 0.025) {
      if (b.land && dist < 0.04) {
        b.phase = 'rest'; b.t = 0; b.until = 4 + Math.random() * 6; b.land = false;
        if (b.spot != null) claimPerch(b.spot, sceneTime + b.until + 2);
      } else {
        releasePerch(b);
        b.food = null;
        b.land = Math.random() < 0.3;
        // krajina s místy k přistání (`backdrop.perches`): sedá se jen na květ, jinak náhodně
        const spot = b.land ? freeSpot(a, 'flower') : null;
        if (spot) {
          b.spot = spot.i; b.tx = spot.x; b.ty = spot.y - 0.012; b.wantRow = spot.row;
          claimPerch(spot.i, sceneTime + 40);
        } else {
          if (b.land && backdrop && backdrop.perches) b.land = false;
          b.tx = 0.08 + Math.random() * 0.84;
          // `vSpread`: nepřistávající let se drží kolem aktuální výšky (vodorovný let)
          b.ty = b.land ? 0.62 + Math.random() * 0.22
            : cfg.vSpread ? Math.max(0.46, Math.min(0.82, b.y + (Math.random() - 0.5) * cfg.vSpread))
            : 0.46 + Math.random() * 0.36;
          b.wantRow = Math.max(b.ty + 0.05, 0.6 + Math.random() * 0.36);
        }
        b.t = 0; b.until = spot ? 9 : 3 + Math.random() * 4;
      }
    }
    const sp = (cfg.baseSpeed || 0.07) * (b.food ? 1.9 : 1);
    const dx = b.tx - b.x, dy = (b.ty - b.y) * aspect();
    const d = Math.hypot(dx, dy) || 1;
    b.vx += (dx / d * sp - b.vx) * Math.min(1, dt * 1.4);
    b.vy += (dy / d * sp / aspect() - b.vy) * Math.min(1, dt * 1.4);
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  // v krajine s rekvizitami leti nad urcitym radkem zeme: za keri mizi, pred nimi je vetsi
  if (solids.length) b.row = b.row == null ? 0.8 : b.row + ((b.wantRow || 0.8) - b.row) * Math.min(1, dt * 0.9);
  a.xFrac = b.x;
  a.yFrac = b.y + (b.phase === 'rest' ? 0 : Math.sin(sceneTime * 6 + a.bob) * 0.006);
  a.dir = b.vx >= 0 ? 1 : -1;
  a.face = a.dir;
  a.mix = toward(a.mix, b.phase === 'rest' ? 1 : 0, dt / 0.5);
  Scene3D.blendMix(a.m3, { stand: a.mix });
  Scene3D.speed(a.m3, b.phase === 'rest' ? 1
    : ((cfg.beat || {})[a.key] || 1) * (1 + Math.min(0.5, Math.hypot(b.vx, b.vy) * 4)));
  // z boku `bank` naklání nos: nahoru, když tvor stoupá
  a.bank = cfg.side
    ? Math.max(-0.25, Math.min(0.25, 0.5 * Math.atan2(-b.vy * aspect(), Math.abs(b.vx) + 0.02)))
    : Math.max(-0.5, Math.min(0.5, -b.vx * 4));
}

/* Vznášející se doplněk (motion 'hover' = postava, 'twinkle' = hvězda): přiletí
   shora na volné místo z `motions.<typ>.spots` v definici scény (třeba nad
   chlévek), tam se pomalu houpe a mírně se natáčí. Když je míst málo, bere
   náhodný bod v `area`. Odlétá se scénou. */
function pickHoverSpot(a, cfg) {
  const taken = actors.filter(b => b !== a && b.hov).map(b => b.hov.spot);
  const free = (cfg.spots || []).filter(s => !taken.includes(s));
  if (free.length) return free[0];
  const ar = cfg.area || { x: [0.2, 0.8], y: [0.15, 0.4] };
  return { x: ar.x[0] + Math.random() * (ar.x[1] - ar.x[0]),
           y: ar.y[0] + Math.random() * (ar.y[1] - ar.y[0]) };
}

function updateHover(a, dt) {
  const cfg = motionCfg(a.motion);
  const h = a.hov || (a.hov = { spot: pickHoverSpot(a, cfg), t: 0, ph: Math.random() * 6.28,
                                x: a.lookFirst ? -0.08 : Math.random(), y: -0.1 });
  h.t += dt;
  const sx = h.spot.x + Math.sin(h.t * 0.35 + h.ph) * 0.012;
  const sy = h.spot.y + Math.sin(h.t * 0.8 + h.ph) * (cfg.bob || 0.012);
  const k = 1 - Math.exp(-dt * 0.9);
  h.x += (sx - h.x) * k;
  h.y += (sy - h.y) * k;
  a.xFrac = h.x;
  a.yFrac = h.y;
  a.dir = 1;
  a.face = 1;
  a.pulse = 1 + (cfg.pulse || 0) * Math.sin(h.t * 2.3 + h.ph);
  a.bank = Math.sin(h.t * 0.6 + h.ph) * 0.06;
  Scene3D.speed(a.m3, 1);
}

/* Papírová postavička (motion 'glide'): kresba vybarvené šablony čelem k divákovi,
   bez pohybu končetin. Postava pomalu putuje po `area` z místa na místo, cestou
   se kolébá (`hop` = poskakování, `rock` = houpání ze strany na stranu) a mezi
   přesuny chvíli postojí. Druhy v `floaters` se nevedou po zemi, ale vznášejí
   se nad ní a jen se pomalu houpou. Model je zmrazený v klidové póze, takže
   se hýbe jen jako celek, jak by to dělal vystřižený obrázek. */
function pickGlideTarget(a, cfg, from) {
  const ar = cfg.area || { x: [0.1, 0.5], y: [0.82, 0.94] };
  for (let i = 0; i < 12; i++) {
    const t = { x: ar.x[0] + Math.random() * (ar.x[1] - ar.x[0]),
                y: ar.y[0] + Math.random() * (ar.y[1] - ar.y[0]) };
    const far = !from || Math.hypot(t.x - from.x, (t.y - from.y) * 0.5) > 0.12;
    // postavičky si nelezou do cesty: cíl ani poloha ostatních nesmí být těsně vedle
    const free = actors.every((o) => o === a || !o.glide ||
      (Math.abs(o.glide.x - t.x) > 0.12 && (!o.glide.to || Math.abs(o.glide.to.x - t.x) > 0.12)));
    if (far && (free || i === 11)) return t;
  }
  return { x: ar.x[0] + Math.random() * (ar.x[1] - ar.x[0]), y: ar.y[0] };
}

function updateGlide(a, dt) {
  const cfg = motionCfg(a.motion);
  let g = a.glide;
  if (!g) {
    const p = pickGlideTarget(a, cfg, null);
    g = a.glide = { x: p.x, y: p.y, to: null, wait: 0.5 + Math.random() * 3, v: 0, t: 0,
                    ph: Math.random() * 6.28, hopPh: 0,
                    float: (cfg.floaters || []).includes(a.key) };
  }
  g.t += dt;
  if (a.exiting && !a.leaving) a.leaving = realTime;
  const sp = (cfg.speed || 0.03) * (g.float ? 1.3 : 1);
  let vx = 0;
  if (g.to) {
    const dx = g.to.x - g.x, dy = (g.to.y - g.y) * aspect();
    const d = Math.hypot(dx, dy);
    if (d < 0.004) {
      g.to = null;
      g.wait = (cfg.dwell ? cfg.dwell[0] + Math.random() * (cfg.dwell[1] - cfg.dwell[0]) : 4);
    } else {
      g.v = toward(g.v, sp, sp * dt / 0.8);
      const step = Math.min(d, g.v * dt);
      vx = dx / d * g.v;
      g.x += dx / d * step;
      g.y += dy / d * step / aspect();
    }
  }
  if (!g.to) {
    g.v = toward(g.v, 0, sp * dt / 0.6);
    g.wait -= dt;
    if (g.wait <= 0) g.to = pickGlideTarget(a, cfg, g);
  }
  const k = g.v / sp;
  let lift = 0, rock;
  if (g.float) {
    lift = (cfg.floatLift || 0.035) + Math.sin(g.t * 1.1 + g.ph) * (cfg.floatBob || 0.012);
    rock = Math.sin(g.t * 0.7 + g.ph) * 0.05;
  } else {
    g.hopPh += dt * (cfg.hopRate || 7) * k;
    lift = Math.abs(Math.sin(g.hopPh)) * (cfg.hop || 0.012) * k;
    rock = Math.sin(g.hopPh) * (cfg.rock || 0.09) * k + Math.sin(g.t * 0.8 + g.ph) * 0.012;
  }
  a.xFrac = g.x;
  a.yFrac = g.y - lift;
  a.dir = 1;
  a.face = 1;
  a.bank = rock + Math.max(-0.06, Math.min(0.06, -vx * 1.5));
  Scene3D.speed(a.m3, 0);
}

/* Raketa (motion 'rocket'): co zrovna dělá, řídí web/rockets.js, tady se jen přenese
   na model. Sdílený kosmodrom vznikne s první raketou krajiny. */
function rocketPort() {
  const cfg = motionCfg('rocket');
  if (!port || port.cfg !== cfg) port = Rockets.createPort(cfg, depthScale);
  return port;
}

function updateRocket(a, dt) {
  const r = a.rk;
  Rockets.step(r.port, a, sceneTime, dt);
  a.xFrac = r.x;
  a.yFrac = r.y;
  a.row = r.row;
  a.dir = a.face = 1;
  a.bank = r.bank;
  a.tilt = r.turn;
  a.hidden = r.hidden;
  const flying = r.phase === 'lift' || r.phase === 'orbit' ? 1 - r.shake : 0;
  a.mix = toward(a.mix, 1 - flying, dt / 0.3);
  Scene3D.blendMix(a.m3, { stand: Math.max(0, a.mix - r.shake), shake: r.shake });
}

/* Obyvatel vesmíru (motion 'space'): kudy letí, řídí web/cosmos.js. */
function cosmos() {
  const cfg = motionCfg('space');
  if (!space || space.cfg !== cfg) space = Cosmos.createSpace(cfg, aspect());
  return space;
}

function halfHeight(a, row) {
  return W * sizeFrac(a) * depthScale(row) / a.m3.sizePx * a.m3.height / H / 2;
}

function updateSpace(a, dt) {
  const s = a.sp;
  Cosmos.step(s.space, a, sceneTime, dt);
  a.xFrac = s.x;
  a.yFrac = s.y + (s.bob || 0);
  a.row = s.row;
  a.dir = a.exiting ? a.dir : 1;
  a.face = 1;
  a.bank = s.bank;
  a.tilt = s.turn;
  a.hidden = s.hidden;
  Scene3D.blendMix(a.m3, { wave: s.wave });
}

/* Kužel světla, kterým talíř občas posvítí na Měsíc. */
function drawBeams() {
  for (const a of actors) {
    const k = a.sp && a.sp.beam > 0 && !a.leaving ? Cosmos.beamOf(a.sp) : 0;
    if (k <= 0) continue;
    const h = halfHeight(a, a.row) * H, x = a.xFrac * W, y = a.yFrac * H + h * 0.35, end = Math.min(H * 0.97, a.row * H + H * 0.03), w0 = h * 0.42, w1 = w0 + (end - y) * 0.34;
    const g = fxCtx.createLinearGradient(0, y, 0, end);
    g.addColorStop(0, `rgba(190,255,214,${0.55 * k})`); g.addColorStop(1, `rgba(150,240,255,${0.10 * k})`);
    fxCtx.save();
    fxCtx.globalCompositeOperation = 'lighter';
    fxCtx.fillStyle = g;
    fxCtx.beginPath();
    fxCtx.moveTo(x - w0, y); fxCtx.lineTo(x + w0, y); fxCtx.lineTo(x + w1, end);
    fxCtx.ellipse(x, end, w1, w1 * 0.16, 0, 0, Math.PI); fxCtx.closePath();
    fxCtx.fill();
    fxCtx.fillStyle = `rgba(200,255,230,${0.20 * k})`;
    fxCtx.beginPath(); fxCtx.ellipse(x, end, w1, w1 * 0.16, 0, 0, Math.PI * 2); fxCtx.fill();
    fxCtx.restore();
  }
}

/* Odpočet nad raketou a „START!“ při zážehu. */
function drawCountdown() {
  for (const a of actors) {
    if (!a.rk || a.rk.digit == null || a.leaving) continue;
    const scale = depthScale(a.row), t = sceneTime - a.rk.at, beat = a.rk.digit ? t % 1 : t;
    const s = W * sizeFrac(a) * scale / a.m3.sizePx, R = H * 0.075 * (0.55 + 0.45 * scale);
    const x = a.xFrac * W, y = Math.max(R * 1.3, a.rk.row * H - a.m3.height * s - R * 1.5);
    const c = fxCtx, pop = 1 + 0.35 * Math.max(0, 1 - beat * 5);
    c.save();
    c.translate(x, y);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    if (a.rk.digit) {
      c.fillStyle = 'rgba(16,14,48,0.72)';
      c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.fill();
      c.lineWidth = R * 0.13; c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,255,255,0.20)';
      c.beginPath(); c.arc(0, 0, R * 0.90, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#ffc93c';
      c.beginPath(); c.arc(0, 0, R * 0.90, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - beat)); c.stroke();
    } else {
      c.globalAlpha = Math.max(0, Math.min(1, (1.6 - t) / 0.5));
    }
    c.font = `800 ${Math.round(R * (a.rk.digit ? 1.25 : 1.0) * pop)}px "Segoe UI", system-ui, sans-serif`;
    c.strokeStyle = 'rgba(16,14,48,0.8)'; c.lineWidth = R * 0.18;
    c.fillStyle = a.rk.digit ? '#ffffff' : '#ffd34d';
    const text = a.rk.digit ? String(a.rk.digit) : 'START!';
    if (!a.rk.digit) c.strokeText(text, 0, 0);
    c.fillText(text, 0, R * 0.05);
    c.restore();
  }
}

/* Chodec se dívá tam, kam jde. Z rychlosti na obrazovce se odvodí, o kolik se
   má natočit k divákovi (nahoru po obrazovce = od diváka): cestou z dálky
   dopředu jde zvíře čelem, ne bokem. Rychlost svisle na obrazovce je kvůli
   perspektivě zkrácená, `headingK` ji zpět zvětší. Textura je bokorys a ze
   šikmého pohledu se roztahuje, ale chodec na takové cestě je malý, takže to
   nevadí. Zastavený tvor drží poslední natočení. */
function heading(a, dt) {
  if (a.motion !== 'walk' || !(dt > 0)) return;
  const cfg = motionCfg(a.motion);
  const base = typeof cfg.turn === 'number' ? cfg.turn : 0.34;
  const x = footX(a), y = footY(a);
  if (a.tilt === undefined) a.tilt = base;
  if (a.perch && a.perch.phase === 'sit') {        // na listu sedí bokem, ne čelem po skoku
    a.tilt = toward(a.tilt, base, dt * 1.6);
    return;
  }
  if (a.hx === undefined || Math.abs(x - a.hx) > 0.3) {
    a.hx = x; a.hy = y; a.vx = 0; a.vy = 0;
    return;
  }
  const k = Math.min(1, dt * 4);
  a.vx += ((x - a.hx) / dt - a.vx) * k;
  a.vy += ((y - a.hy) * aspect() / dt - a.vy) * k;
  a.hx = x; a.hy = y;
  if (Math.hypot(a.vx, a.vy) < Math.min(0.012, a.speed * 0.25)) return;
  const comp = Math.atan2(a.vy * (cfg.headingK || 2.2), Math.abs(a.vx));
  const t = Math.min(1, Math.abs(comp) / 0.35);
  const goal = comp > base || comp < 0 ? base + (comp - base) * t : base;
  a.tilt = toward(a.tilt, Math.max(-1.2, Math.min(1.45, goal)), dt * 1.6);
}

/* Řádek země, na kterém tvor je: chodec tam, kde stojí nohama, letec nad řádkem, kde
   letí nebo sedí (`row` květu či stromu). Sedící je kousek před tím, na čem sedí. */
function depthRow(a, fy) {
  if (a.row != null) return a.row;
  if (a.bf && a.bf.row != null) return a.bf.row + 0.02;
  if (a.bird && a.bird.at && a.bird.at.row != null) return a.bird.at.row + 0.02;
  return fy + (a.perch && a.perch.phase !== 'idle' ? 0.012 : 0);
}

/* Nová krajina: s ní se vymění 3D rekvizity i překážky, které chodci obcházejí. */
function setBackdrop(bd) {
  backdrop = bd;
  solids = (bd && bd.solids) || [];
  Scene3D.setScenery(bd && bd.scenery ? bd.scenery() : null, depthScale, bd && bd.air);
  step('krajina');
}

/* Plátna krajiny a popředí se na televizi překreslují jen každý třetí snímek a každé v jiný,
   zvířata v každém. `cost` = průměrné ms částí snímku, jde do logu (scene.html). */
const cost = { update: 0, land: 0, beasts: 0, front: 0, dt: 0 };
let tick = 0, landDue = 0;
function spent(what, ms) { cost[what] += (ms - cost[what]) * 0.05; }

function draw(dt, real) {
  tick++;
  landDue += real;
  const t0 = performance.now();
  if (!LITE || tick % 3 === 1) { drawBackdrop(landDue); landDue = 0; }
  const t1 = performance.now();

  // hloubku resi WebGL vrstva pres `depth`, tady uz poradi nerozhoduje
  for (const a of actors) {
    const fy = footY(a);
    const scale = depthScale(groundRow(a));
    const age = sceneTime - a.born;
    let pop = age < 0.9 ? 0.72 + 0.28 * Math.min(1, age / 0.9) : 1;
    // odchod pri prepnuti sceny: zmenseni do ztracena, obraceny "pop"
    if (a.leaving) pop *= Math.max(0, 1 - (realTime - a.leaving) / LEAVE_S);
    // kobylka na listu: `lift` je výška listu nad patou stébla, hloubka zůstává podle paty
    const x = footX(a) * W, y = (fy - (a.perch ? a.perch.lift : 0)) * H;
    heading(a, dt);

    // u 3D tvora je yFrac primo cara, na ktere stoji nohama
    const s = W * sizeFrac(a) * scale / a.m3.sizePx;
    Scene3D.place(a.m3, { x, y, face: a.face, scale: s * pop * (a.pulse || 1), turn: a.tilt,
                          hidden: a.hidden, bank: a.bank,
                          row: depthRow(a, fy) });
    if (a.rk) {
      Scene3D.truck(a.m3, a.leaving ? null : Rockets.truckAt(a.rk), depthScale);
      const low = a.rk.phase === 'orbit' || a.rk.phase === 'away';
      if (!a.leaving) Scene3D.exhaust(a.m3, { burn: a.rk.burn, puff: a.rk.puff, ground: low ? null : a.rk.row }, dt);
    }
    if (a.sp && !a.leaving && !a.hidden) {
      if (a.sp.way === 'flyby') Scene3D.stardust(a.m3, dt);
      if (a.key === 'hvezda') Scene3D.halo(a.m3, 0.55 + 0.12 * Math.sin(sceneTime * 2 + a.bob) + 0.35 * a.sp.wave);
      if (a.sp.dust) { a.sp.dust = false; Scene3D.moondust(a.m3, a.sp.row); }
    }
  }

  Scene3D.render(dt, real);
  const t2 = performance.now();
  spent('land', t1 - t0);
  spent('beasts', t2 - t1);
  if (LITE && tick % 3 !== 2) return;

  fxCtx.clearRect(0, 0, W, H);
  if (backdrop && backdrop.drawFront) backdrop.drawFront(fxCtx, W, H, sceneTime);
  drawBeams();
  drawFoods();
  drawMeals();
  drawBits();
  drawTags();
  drawZzz();
  drawCountdown();
  spent('front', performance.now() - t2);
}

let frameErrors = 0;
let fastSteps = 1;

function frame(now) {
  // preplanovat driv, nez muze cokoli spadnout — jedna vyjimka nesmi scenu
  // na televizi zastavit navzdy
  requestAnimationFrame(frame);
  if (LITE && now - lastFrame < 30) return;      // 30 snímků: víc by slabá grafika stejně nedala
  try {
    const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
    const real = lastFrame ? Math.min(0.35, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    realTime += real;
    // zrychleny chod (DinoScene.fast, jen pro testy): vic kroku simulace na
    // snimek, kazdy s posunem animaci, at krok a chodidla drzi spolu
    for (let i = 1; i < fastSteps; i++) {
      sceneTime += dt;
      update(dt);
      Scene3D.animate(dt);
    }
    sceneTime += dt;
    const t0 = performance.now();
    update(dt);
    spent('update', performance.now() - t0);
    spent('dt', real * 1000);
    draw(dt, real);
    frameErrors = 0;
  } catch (e) {
    note('snímek: ' + (e && e.message || e));
    // opakovana chyba v kazdem snimku se sama nespravi; reload je posledni pomoc
    if (++frameErrors >= 30) location.reload();
  }
}

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), 4200);
}

/* Kam az se televize pri nacitani dostala — kdyz ji to shodi, zbude to v logu serveru. */
function step(what) {
  if (LITE && window.__diag) window.__diag('krok', what);
}

async function loadModel(item, opts) {
  const mine = epoch;
  const spec = byKey.get(item.creature);
  if (!spec) throw new Error('neznámý model: ' + item.creature);
  if (!has3D) throw new Error('WebGL není k dispozici');
  // role klipu (pohyb, stani, skok) rika katalog — jmena se nehadaji ve scene
  const cf = spec.clipFor || {};
  const clip = spec.clips[cf.move] || spec.pose;
  const breaks = {};
  for (const [role, short] of Object.entries(cf)) {
    if (role !== 'move' && spec.clips[short]) breaks[role] = spec.clips[short];
  }
  // natoceni k divakovi patri ke vzhledu krajiny, ne k 3D vrstve — bere se
  // z definice sceny presne pro tenhle pohyb (bez fallbacku na walk, aby
  // letec nedostal uhel chodce); kdyz ho scena nema, plati default 3D vrstvy
  const mo = ((sceneDef && sceneDef.motions) || {})[spec.motion] || {};
  const m3 = await Scene3D.spawn({
    id: item.id, glb: spec.glb, motion: spec.motion, clip, breaks, gaits: ['run'], stride: spec.stride,
    turn: mo.turn, bank: mo.bank, side: mo.side, pitch: (mo.pitch || {})[spec.key], bump: spec.bump, material: spec.material,
    texture: item.texture || (item.url || `/catch/${item.id}/`) + 'texture.png',
  });
  step(spec.key);
  if (mine !== epoch) {         // mezitim se prepla krajina, tenhle do nove nepatri
    Scene3D.remove(m3);
    return null;
  }
  return addActor({ m3, id: item.id, key: spec.key, strideRate: spec.strideRate,
                    motion: spec.motion, label: spec.label,
                    activities: spec.activities }, opts);
}

function arrive(item, opts) {
  return loadModel(item, opts);
}

async function fetchCatalogue(def) {
  const res = await fetch('/api/dino3d' + (def ? '?scene=' + encodeURIComponent(def.catalogue) : ''));
  if (!res.ok) throw new Error('katalog ' + res.status);
  return res.json();
}

function setCatalogue(list) {
  byKey.clear();
  ambientQueue = [];
  for (const e of list) byKey.set(e.key, e);
}

async function catalogue() {
  try {
    setCatalogue(await fetchCatalogue(sceneDef));
  } catch (e) {
    note('katalog: ' + e.message);
  }
}

async function fetchSettings() {
  try {
    const s = await (await fetch('/api/scene/settings?' + SIDQ)).json();
    ambientEnabled = !!s.ambient;
    qrSetBar(!!s.qrbar);
    if (s.stream) streamed(true);
  } catch (e) {
    /* necháme výchozí (zapnuto) — scéna se dá ladit i bez serveru */
  }
}

/* Vyprazdneni z adminu (bod d): ulovky zmizi, ambientni doplnky z katalogu
   zustanou. Jeden souhrnny zaznam v listě mísi vypadá lip nez zaplaveni N
   jednotlivymi "odešel". */
function clearCatches() {
  // odchod se odehrava i tady
  for (const a of actors) {
    if (!a.ambient) beginExit(a);
  }
  topUp();
}

async function fetchCast() {
  // scoped na scenu: ulovky cizi krajiny se nenacitaji (a nemazou) — objevi
  // se zase po prepnuti zpatky
  const scope = sceneDef ? '&scene=' + encodeURIComponent(sceneDef.key) : '';
  const res = await fetch('/api/rigs?' + SIDQ + scope);
  if (!res.ok) return null;
  const data = await res.json();
  // server zatim limit neumi; po tydnech provozu by scena bootovala minuty
  // a drzela vsechny textury, tak se bere jen cerstvy konec seznamu
  return (data.rigs || data).slice(-MAX_ACTORS);
}

async function restoreCast() {
  const mine = epoch;
  try {
    const items = await fetchCast();
    for (const item of (items || [])) {
      if (mine !== epoch) return;
      if (arrivals.has(item.id) || present(item.id)) continue;
      try {
        await arrive(item, { silent: true, who: item.name });
      } catch (e) {
        note('úlovek: ' + e.message);
      }
    }
  } catch (e) {
    /* scéna se dá ladit i bez běžícího serveru */
  }
}

/* Události z výpadku WS jsou ztracené, tak se po (re)connectu stav srovná se
   serverem: nejdřív krajina, pak podle id úlovky — chybějící se přivedou, ty,
   které server už nezná, odejdou. Katalogových (ambientních) tvorů se
   rekonciliace netýká. */
async function reconcile() {
  if (!SCENE_OVERRIDE) {
    const before = wantScene;
    try {
      const res = await fetch('/api/scene/active?' + SIDQ);
      const key = res.ok && (await res.json()).scene;
      if (before === wantScene) switchScene(key);     // jinak uz prisla novejsi zprava
    } catch (e) { /* server zase spadl, srovna to dalsi connect */ }
  }
  // start i prepnuti si obsazeni prinesou samy
  if (switching) return;
  const mine = epoch;
  let items;
  try {
    items = await fetchCast();
  } catch (e) {
    return;
  }
  if (!items || mine !== epoch) return;
  const known = new Set(items.map(i => i.id));
  for (const a of actors) {
    if (!a.ambient && !known.has(a.id)) beginExit(a);
  }
  for (const item of items) {
    if (mine !== epoch) return;
    if (present(item.id)) continue;
    try {
      if (await arrive(item, { silent: true, who: item.name })) makeRoom();
    } catch (e) {
      note('úlovek: ' + e.message);
    }
  }
  topUp();
}

/* Definice = vykreslení ze scenes/<key>/render.js + jméno, sada tvorů a texty
   ze scene.json (přes /api/scenes; scene.json čte jen server). */
let sceneMeta = null;
async function sceneList() {
  if (!sceneMeta) {
    try {
      sceneMeta = await (await fetch('/api/scenes')).json();
    } catch (e) { sceneMeta = []; }
  }
  return sceneMeta;
}
async function loadSceneDef(key) {
  const meta = (await sceneList()).find((s) => s.key === key) || { key, label: key, catalogue: key };
  const render = (await import(`/scenes/${key}/render.js`)).default;
  return { ...render, ...meta };
}

/* Přepnutí scény za běhu (zpráva `scene` z WS): tvorové odejdou zmenšením do
   ztracena, krajina se prolne do nové, 3D vrstva dostane nové osvětlení a po
   odchodu staré sestavy se přivedou úlovky a doplňky nové scény. Úlovky cizí
   krajiny se nenačítají a nemažou — čekají na přepnutí zpátky.

   `wantScene` je poslední přání serveru. Když přijde další během přepínání,
   rozdělané se dokončí nebo zahodí a jede se rovnou na to poslední. */
const SWITCH_RETRY_MS = 5000;
let switchFails = 0;

function switchScene(key) {
  if (!key) return;
  wantScene = key;
  if (!switching && sceneDef && sceneDef.key !== key) runSwitch();
}

async function runSwitch() {
  while (sceneDef && sceneDef.key !== wantScene) {
    switching = true;
    const key = wantScene;
    try {
      // vsechno nacist predem: kdyz neco selze, bezi dal cela stara krajina,
      // ne nova krajina se starymi zviraty
      const def = await loadSceneDef(key);
      const [bd, list] = await Promise.all([def.backdrop(), fetchCatalogue(def)]);
      if (key !== wantScene) continue;
      switchFails = 0;
      epoch++;
      for (const a of actors) if (!a.leaving) a.leaving = realTime;
      foods.length = 0;
      if (backdrop) xfade = { old: backdrop, t: 0, buf: null };
      sceneDef = def;
      setCatalogue(list);
      Scene3D.setLighting(def.lighting);
      setBackdrop(bd);
      qrInvite();
      toast('Krajina: ' + def.label);
      // nova zvirata az do nove krajiny; strop je pro okno na pozadi, kde se nekresli
      for (let left = 4000; left > 0 && (actors.some(a => a.leaving) || (xfade && xfade.t < 0.8)); left -= 100) {
        await new Promise((ok) => setTimeout(ok, 100));
      }
      for (let i = actors.length - 1; i >= 0; i--) if (actors[i].leaving) dropActor(i);
    } catch (e) {
      note('scéna: ' + (e && e.message || e));
      if (key !== wantScene) continue;
      switchFails++;
      switching = false;
      setTimeout(() => switchScene(wantScene), SWITCH_RETRY_MS * Math.min(12, switchFails));
      return;
    }
  }
  switching = false;
  await fillScene();
}

/* Obsazeni prave zapnute krajiny: ohlasene ulovky napred (dite na ne ceka),
   pak ostatni ulovky a nakonec doplnky z katalogu. */
async function fillScene() {
  const mine = epoch;
  for (const msg of [...arrivals.values()]) {
    await announce(msg);
    if (mine !== epoch) return;
  }
  await restoreCast();
  if (mine === epoch) await topUp();
}

/* Novy ulovek od ditete: prijde zleva a scena ho ohlasi. */
async function announce(msg) {
  const mine = epoch;
  if (!byKey.has(msg.creature)) { arrivals.delete(msg.id); return; }   // patri do jine krajiny
  try {
    const a = await arrive(msg, { who: msg.name });
    if (mine !== epoch) return;       // krajina se zmenila, zkusi to ta dalsi
    arrivals.delete(msg.id);
    if (!a) return;
    makeRoom();
    toast(msg.name ? msg.name + ' přivádí: ' + a.label + '!'
                   : 'Nově ve scéně: ' + a.label + '!');
  } catch (e) {
    arrivals.delete(msg.id);
    note('add: ' + e.message);
  }
}

let wsDelay = 3000;

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(proto + '://' + location.host + '/ws?tv=1&' + SIDQ);
  let ping = 0;
  ws.onopen = () => {
    wsDelay = 3000;
    // Keepalive: server na ping neodpovida, takze watchdog na prijate zpravy
    // by zabijel zdrava, jen ticha spojeni. Pravidelny send ale drzi NAT pri
    // zivote a na mrtvem TCP spojeni se neodeslana data nahromadi, az OS
    // socket zavre — onclose pak spusti reconnect a rekonciliaci.
    ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('ping');
    }, 25000);
    fetchSettings();              // zmena behem vypadku by jinak propadla
    reconcile();
  };
  ws.onmessage = async (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.type === 'add') {
      qrArrived();      // zmenseni patri kazdemu prirustku
      idleHide();       // upload = touch na serveru, odpocet uz nebezi
      // behem prepinani pocka: obsazeni nove krajiny si ho vezme (fillScene)
      arrivals.set(msg.id, msg);
      if (!switching) announce(msg);
    } else if (msg.type === 'remove') {
      arrivals.delete(msg.id);
      for (const a of actors) {
        if (a.id === msg.id) beginExit(a);
      }
      topUp();
    } else if (msg.type === 'feed') {
      dropFood(typeof msg.x === 'number' ? msg.x : 0.5);
    } else if (msg.type === 'settings') {
      ambientEnabled = !!msg.ambient;
      qrSetBar(!!msg.qrbar);
      if (ambientEnabled) topUp();
      if (msg.stream) streamed(true);
    } else if (msg.type === 'cleared') {
      arrivals.clear();
      clearCatches();
    } else if (msg.type === 'scene') {
      switchScene(msg.scene);
    } else if (msg.type === 'idle') {
      idleWarn(msg.seconds_left);
    } else if (msg.type === 'sleep') {
      sleepScene();
    } else if (msg.type === 'wake') {
      wakeScene();
    } else if (msg.type === 'ended') {
      // spravce stanici ukoncil: televize se vrati na parovani
      rememberToken('');
      location.href = '/tv';
    }
  };
  ws.onclose = () => {
    clearInterval(ping);
    setTimeout(connect, wsDelay);
    wsDelay = Math.min(30000, wsDelay * 2);
  };
  ws.onerror = () => ws.close();
}

/* Ladici panel: co ukazat u kazdeho druhu, ktery je prave ve scene. Rychlost je
   v pixelech za sekundu, at se da porovnat s tim, co je videt. */
Tune.init({
  apply: () => actors.forEach(applyGait),
  read: () => {
    const rows = new Map();
    for (const a of actors) {
      let r = rows.get(a.key);
      if (!r) rows.set(a.key, r = { key: a.key, label: a.label, count: 0,
                                    autoRate: 0, rate: 0, px: 0, cycle: 0,
                                    autoSpeed: 1,
                                    stride: a.m3.strideBodies });
      r.count++;
      r.autoRate += a.autoRate;
      r.rate += a.rate;
      r.px += a.speed * W;
      r.cycle += a.m3.duration ? a.m3.duration / a.rate : 0;
    }
    // vic jedincu tehoz druhu se lisi hloubkou i nahodou, tak prumer
    return [...rows.values()].map(r => ({
      ...r, autoRate: r.autoRate / r.count, rate: r.rate / r.count,
      px: r.px / r.count, cycle: r.cycle / r.count,
    }));
  },
});

/* QR panel v pravem hornim rohu (bod a): plny prvnich QR_FULL_MS po startu,
   pak mini; hned mini po prvnim WS `add`; po QR_IDLE_MS klidu (zadny `add`)
   se jednou na QR_REMIND_MS plynule pripomene. Casy se daji docasne zkratit
   pres window.QR_*_MS pred nactenim stranky (Playwright), zdrojak zustava
   netknuty. Klavesa H je rucni override: prebiji vzhled uplnym skryti/
   zobrazenim a od prvniho stisku natrvalo vypne automatiku.

   Rezim "QR v liste" (nastaveni stanice `qrbar`): panel je schovany, ukaze ho
   tlacitko v dolni liste (nebo H) a za QR_FULL_MS se schova sam. Sam se objevi
   jen pri odpoctu do uspani, protoze ten k naskenovani vyzyva. */
const QR_FULL_MS = window.QR_FULL_MS || 90000;
const QR_IDLE_MS = window.QR_IDLE_MS || 10 * 60000;
const QR_REMIND_MS = window.QR_REMIND_MS || 20000;

let qrManual = false;
let qrBar = false;
let qrShrinkTimer = 0, qrIdleTimer = 0, qrRemindTimer = 0;

function qrSetMini(mini) {
  hintEl.classList.toggle('mini', mini);
}

function qrClearTimers() {
  clearTimeout(qrShrinkTimer);
  clearTimeout(qrIdleTimer);
  clearTimeout(qrRemindTimer);
}

function qrShow(on) {
  hintEl.classList.toggle('away', !on);
  qrBtn.setAttribute('aria-expanded', String(on));
}

function qrBarToggle() {
  const on = hintEl.classList.contains('away');
  clearTimeout(qrShrinkTimer);
  qrShow(on);
  if (on) qrShrinkTimer = setTimeout(() => qrShow(false), QR_FULL_MS);
}

function qrSetBar(on) {
  if (on === qrBar) return;
  qrBar = on;
  qrBtn.hidden = !on;
  qrManual = false;
  hintEl.style.opacity = '';
  qrInit();
}

qrBtn.addEventListener('click', qrBarToggle);
hintEl.addEventListener('click', () => { if (qrBar) qrBarToggle(); });

/* Vyzva na QR panelu patri scene: v akvariu se nevypousti dinosaurus. */
function qrInvite() {
  const t = (sceneDef && sceneDef.invite) || {};
  const b = hintEl.querySelector('b'), s = hintEl.querySelector('span');
  if (b && t.title) b.textContent = t.title;
  if (s && t.sub) s.textContent = t.sub;
}

function qrScheduleIdleRemind() {
  clearTimeout(qrIdleTimer);
  qrIdleTimer = setTimeout(() => {
    if (!qrManual) {
      qrSetMini(false);
      qrRemindTimer = setTimeout(() => { if (!qrManual) qrSetMini(true); }, QR_REMIND_MS);
    }
    qrScheduleIdleRemind();       // pripominka se opakuje po kazdych QR_IDLE_MS klidu
  }, QR_IDLE_MS);
}

function qrArrived() {
  if (qrBar) return;
  clearTimeout(qrShrinkTimer);
  clearTimeout(qrRemindTimer);
  if (!qrManual) qrSetMini(true);
  qrScheduleIdleRemind();         // klid se pocita znovu od posledniho prirustku
}

function qrInit() {
  qrClearTimers();
  qrSetMini(false);
  qrShow(!qrBar);
  if (qrBar) return;
  qrShrinkTimer = setTimeout(() => { if (!qrManual) qrSetMini(true); }, QR_FULL_MS);
  qrScheduleIdleRemind();
}

/* Uspavani (bod 6). Server posila `idle` s odpoctem (prubezne, kazdy tick),
   pak `sleep`; probuzeni skenem QR / touch prijde jako `wake`. Nic se nemaze
   a rAF smycka jede dal — spanek je jen ztmaveni + velke QR. Default session
   "tv" server neuspava, tyhle stavy tam nikdy neprijdou. */
const idleEl = document.getElementById('idlebar');
const sleepEl = document.getElementById('sleep');
let idleDeadline = 0, idleTicker = 0;

function fmtLeft(s) {
  const m = Math.floor(s / 60), ss = Math.max(0, Math.floor(s % 60));
  return m + ':' + String(ss).padStart(2, '0');
}

function idleRender() {
  const left = Math.max(0, (idleDeadline - performance.now()) / 1000);
  idleEl.textContent = 'Stanice za ' + fmtLeft(left)
                     + ' usne 🌙 — naskenuj QR, ať zůstane vzhůru';
}

function idleWarn(secondsLeft) {
  idleDeadline = performance.now() + (secondsLeft || 0) * 1000;
  idleRender();
  idleEl.classList.add('show');
  if (!idleTicker) {
    idleTicker = setInterval(idleRender, 500);
    if (qrBar) { clearTimeout(qrShrinkTimer); qrShow(true); }
  }
  if (!qrManual) qrSetMini(false);   // velke QR, at jde naskenovat pres mistnost
}

function idleHide() {
  if (qrBar && idleTicker) qrShow(false);
  clearInterval(idleTicker);
  idleTicker = 0;
  idleEl.classList.remove('show');
}

function sleepScene() {
  idleHide();
  document.body.classList.add('sleeping');
  sleepEl.classList.add('show');
}

function wakeScene() {
  idleHide();
  document.body.classList.remove('sleeping');
  sleepEl.classList.remove('show');
  if (!qrManual) qrInit();  // probuzeni = novy start panelu
}

function qrToggleManual() {
  if (qrBar) { qrBarToggle(); return; }
  qrManual = true;
  qrClearTimers();
  hintEl.style.opacity = hintEl.style.opacity === '0' ? '1' : '0';
}

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.target.tagName === 'INPUT') return;      // v panelu se pise
  if (k === 'd') Tune.toggle();
  if (k === 'i') Roster.toggle();
  if (k === 'f') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  }
  if (k === 'h') qrToggleManual();
});

window.DinoScene = {
  actors,
  add: arrive,                 // rucni pridani tvora, pro tools/shot_scene.py
  drop: (id) => {              // rucni odebrani, zrcadli WS remove (pro testy)
    for (let i = actors.length - 1; i >= 0; i--) if (actors[i].id === id) dropActor(i);
  },
  gpu: () => Scene3D.info(),
  cost: () => Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, +v.toFixed(1)])),
  where: () => actors.map(a => ({
    id: a.id, label: a.label, key: a.key, motion: a.motion,
    band: a.band.name, lane: a.band.lane || null,
    laneY: a.laneY != null ? +a.laneY.toFixed(3) : null,
    rateScale: a.band.rateScale || 1,
    blocked: !!a.blocked,
    hold: a.hold || null,
    rocket: a.rk ? a.rk.phase : undefined,
    space: a.sp ? a.sp.way + ':' + a.sp.phase : undefined,
    perch: a.perch ? a.perch.phase : (a.bf && a.bf.spot != null ? 'flower' : null),
    lift: a.perch ? +a.perch.lift.toFixed(3) : null,
    act: a.plan && a.plan.act ? a.plan.act.name : null,
    phase: a.plan && a.plan.act ? a.plan.act.phase : null,
    offered: a.acts ? a.acts.names : [],
    mix: +a.mix.toFixed(2),
    run: +a.runK.toFixed(2),
    turning: a.face !== a.dir,
    looking: !!a.looking,
    route: a.route ? a.route.path.name || '' : null,
    ambient: a.ambient,
    exiting: !!a.exiting, feeding: !!a.feed,
    x: +a.xFrac.toFixed(3), y: +a.yFrac.toFixed(3), fy: +(a.row != null ? a.row : footY(a)).toFixed(3),
    tilt: a.tilt === undefined ? null : +a.tilt.toFixed(2), len: +bodyFrac(a).toFixed(3), dir: a.dir,
    // tempo za plne chuze (bez zastavek), at se da merit bez sahani do kosti
    speedPx: +(a.speed * W).toFixed(1),
    bodiesPerS: a.natural ? +(a.natural * a.rate * a.speedMul).toFixed(4) : null,
    cycle: a.m3.duration ? +(a.m3.duration / a.rate).toFixed(3) : null,
  })),
  foods: () => foods.map(f => ({ x: f.x, y: +f.y.toFixed(3),
                                 age: +(sceneTime - f.born).toFixed(2) })),
  feed: dropFood,                  // rucni krmeni (Playwright/ladeni)
  // scenicky cas pro merici nastroje: frame() klampuje dt na 0.05 s, takze
  // pri pomalem renderu (headless SwiftShader) bezi sceneTime pomaleji nez
  // wall-clock — tempo se musi merit proti nemu, viz tools/gait_report.py
  time: () => sceneTime,
  // planovac cinnosti: kolikrat ktera cinnost zacala (od nacteni stranky)
  stats: () => ({ ...actStats }),
  // zrychleny chod sceny pro dlouhe testy (k kroku simulace na snimek)
  fast: (k = 1) => { fastSteps = Math.max(1, Math.min(20, Math.round(k))); },
  // vynutit cinnost tvoru i (Playwright/screenshoty); `dur` prebije delku
  debugAct: (i, name, dur) => {
    const a = actors[i];
    if (!a || !a.plan) return false;
    if (a.plan.act) Logic.interrupt(a.plan.act);
    a.plan.act = Logic.begin(name, a.acts.table, a.acts.caps, sceneTime, Math.random,
                             dur != null ? { dur } : {});
    actStats[name] = (actStats[name] || 0) + 1;
    return true;
  },
  ambient: () => ambientEnabled,   // pro ladeni a testy bodu c)
  session: () => SID,
  scene: () => sceneDef && sceneDef.key,   // aktivni krajina (bod 8)
  switchScene,                             // rucni prepnuti (Playwright/ladeni)
  // ladici vstupy do spaciho UI (Playwright): server je jediny, kdo tyhle
  // stavy doopravdy ridi, ale vizual se musi dat prohlednout i bez cekani
  debugIdle: (s) => idleWarn(s == null ? 120 : s),
  debugSleep: sleepScene,
  debugWake: wakeScene,
  // pohled k detem na pevny uhel (stupne) pro screenshoty: tvor i zastavi a
  // stoji, dokud se nezavola debugLook(i, null)
  debugLook: (i, deg = 35) => {
    const a = actors[i];
    if (!a || !a.m3.look || !a.plan) return false;
    if (deg == null) {
      a.debugLook = false;
      if (a.plan.act) Logic.interrupt(a.plan.act);
      a.looking = false;
      Scene3D.look(a.m3, 0, motionCfg(a.motion).look);
      return true;
    }
    a.dir = a.face = Math.sign(a.face) || 1;
    if (a.plan.act) Logic.interrupt(a.plan.act);
    a.plan.act = Logic.begin('stand', a.acts.table, a.acts.caps, sceneTime, Math.random,
                             { dur: Infinity });
    a.debugLook = true;
    a.looking = true;
    return Scene3D.look(a.m3, deg > 0 ? 1 : 0, { max: deg * Math.PI / 180 });
  },
};

const qr = document.getElementById('qr');
qr.onerror = () => { hintEl.style.display = qrBtn.style.display = 'none'; };

Roster.init();
Scene3D.onNote(note);
const glError = Scene3D.init(gl);
has3D = !glError;
if (glError) {
  die('Tenhle prohlížeč neumí WebGL, takže scéna zůstane prázdná. '
      + 'Zkus zapnout hardwarovou akceleraci (v Chrome chrome://gpu).');
  console.error('WebGL:', glError);
}
resize();

/* Start: nejdriv zjistit, jaka krajina plati (?scene= prebiji hodnotu session
   ze serveru), nacist jeji definici a backdrop, pak katalog a ulovky. Scena
   se da ladit i bez serveru — pak plati default. */
async function boot(settings) {
  let key = SCENE_OVERRIDE;
  if (!key) {
    try {
      const res = await fetch('/api/scene/active?' + SIDQ);
      if (res.status === 404) { stationGone(); return; }
      key = wantScene || (await res.json()).scene;
    } catch (e) { /* bez serveru plati default */ }
  }
  // nahradni krajina je prvni z registru (scene.json s nejnizsim `order`)
  const fallback = ((await sceneList())[0] || {}).key || 'cretaceous';
  try {
    sceneDef = await loadSceneDef(key || fallback);
    qrInvite();
  } catch (e) {
    try {
      sceneDef = await loadSceneDef(fallback);
      note('scéna ' + key + ' se nenačetla, jede ' + fallback);
    } catch (e2) {
      die('Definice scény se nenačetla: ' + (e2 && e2.message || e2));
      window.__ready = true;
      return;
    }
  }
  Scene3D.setLighting(sceneDef.lighting);
  try {
    setBackdrop(await sceneDef.backdrop());
  } catch (e) {
    note('krajina: ' + (e && e.message || e));
  }
  await Promise.all([catalogue(), settings]);
  switching = false;
  // zprava o jine krajine mohla prijit uz behem nacitani
  if (wantScene && wantScene !== key) await runSwitch();
  else await fillScene();
  window.__ready = true;
}

/* Stanice neexistuje (ukoncena, nebo stary odkaz): zapamatovany odkaz se
   zapomene a televize jde parovat; odkaz primo v adrese jen rekne, ze nebezi. */
function stationGone() {
  rememberToken('');
  if (!URL_TOKEN) { location.href = '/tv'; return; }
  die('Tahle stanice už neběží. Nový odkaz pro televizi najdeš ve správě.');
  window.__ready = true;
}

/* Parovani: kratky kod z /api/pair, cekani na WS `paired`. Kod plati deset
   minut; pak (nebo kdyz spojeni spadne) se vyzada novy. */
async function pairing() {
  const box = document.getElementById('pair');
  box.classList.add('show');
  hintEl.style.display = 'none';
  document.getElementById('pairurl').textContent = location.host;
  let code = '';
  try {
    code = (await (await fetch('/api/pair', { method: 'POST' })).json()).code;
  } catch (e) {
    setTimeout(pairing, 5000);
    return;
  }
  document.getElementById('paircode').textContent = code;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(proto + '://' + location.host + '/ws?pair=' + code);
  let done = false;
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.type === 'paired' && msg.tv) {
      done = true;
      rememberToken(msg.tv);
      location.href = '/tv/' + msg.tv;
    }
  };
  ws.onclose = () => { if (!done) setTimeout(pairing, 2000); };
}

/* Televize, ktera scenu sama neutahne, dostane misto ni video, pokud ho server pro tuhle
   stanici vysila (stream/). Jinde adresa neexistuje a scena se kresli tady.
   `forced` (nastaveni stanice `stream`) tam posle kazdou televizi, ktera HLS prehraje;
   stranka s videem se pak po vypnuti volby vrati sem. `?lite=` kresli vzdycky — diky
   tomu ho pouziva i prohlizec, ze ktereho se stream nataci (stream/kiosk.sh). */
async function streamed(forced) {
  if (!TOKEN || PARAMS.has('lite') || !(LITE || forced)) return false;
  if (!LITE && !document.createElement('video').canPlayType('application/vnd.apple.mpegurl')) return false;
  const url = '/stream/' + encodeURIComponent(TOKEN);
  try {
    if (!(await fetch(url + '/live/live.m3u8')).ok) return false;
  } catch (e) { return false; }
  location.replace(url + (forced ? '?vynuceno' : ''));
  return true;
}

async function start() {
  if (TOKEN) {
    try {
      const res = await fetch('/api/tv/' + encodeURIComponent(TOKEN));
      if (res.status === 404) { stationGone(); return; }
      const st = await res.json();
      SID = st.s;
      SIDQ = 's=' + encodeURIComponent(SID);
      rememberToken(TOKEN);
      if (await streamed(st.stream)) return;
    } catch (e) {
      setTimeout(start, 5000);   // server zrovna nebezi — zkusit znovu
      return;
    }
  }
  if (SID) {
    qr.src = '/api/qr?' + SIDQ;
    document.getElementById('sleepqr').src = qr.src;
    const settings = fetchSettings();
    settings.then(() => { if (!qrBar) qrInit(); });
    boot(settings);
    connect();
    return;
  }
  // televize krajinu za kodem nenacita: scena by se nahravala dvakrat hned po sobe
  if (LITE) {
    window.__ready = true;
    pairing();
    return;
  }
  // v pozadi bezi prvni krajina s ukazkovymi zviraty, ale bez stanice
  window.__ready = false;
  (async () => {
    sceneDef = await loadSceneDef(((await sceneList())[0] || {}).key || 'cretaceous');
    Scene3D.setLighting(sceneDef.lighting);
    setBackdrop(await sceneDef.backdrop());
    await catalogue();
    switching = false;
    await topUp();
    window.__ready = true;
  })().catch((e) => note('krajina: ' + (e && e.message || e)));
  pairing();
}

if (LITE) {
  document.documentElement.classList.add('lite');
  window.addEventListener('pagehide', () => Scene3D.shut());
}
start();
requestAnimationFrame(frame);
