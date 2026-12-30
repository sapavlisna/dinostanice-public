import * as THREE from 'three';
import { OrbitControls } from '/web/vendor/OrbitControls.js';
import { GLTFLoader } from '/web/vendor/GLTFLoader.js';
import { Rig, emptyPose, timeline, sample, bake, transfer } from './pohyb.js';

const json = (url) => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
});
// tvor -> mapa kostí (tools/clipmaps); druhy se stejnou kostrou ji sdílejí
const [MAPS, CATALOGUE] = await Promise.all([
  json('/tvorove.json'),
  json('/models3d/catalogue3d.json').then((l) => Object.fromEntries(l.map((e) => [e.key, e]))),
]);
const clipmap = (key) => json(`/clipmaps/${MAPS[key]}.json`);
// činnost na televizi -> průběh, který k ní patří (dinostanice/motions.py, ROLE_MODE)
const ROLES = {
  play: ['Hrát si', 'zpet'], look: ['Rozhlédnout se', 'zpet'], jump: ['Skočit', 'zpet'],
  sit: ['Sednout si', 'drz'], lie: ['Lehnout si', 'drz'], eat: ['Jíst', 'smycka'],
};
const emptyMotion = () => ({ mode: 'zpet', role: null, back: 0.6, poses: [] });
const $ = (id) => document.getElementById(id);
const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const copy = (x) => JSON.parse(JSON.stringify(x));
const IDENT = [0, 0, 0, 1];

const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2028);
scene.add(new THREE.HemisphereLight(0xdce8ff, 0x5c5b4a, 1.5));
const sun = new THREE.DirectionalLight(0xfff2dc, 2);
sun.position.set(-3, 5, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 2000);
const orbit = new OrbitControls(camera, canvas);
const helpers = new THREE.Group();
scene.add(helpers);

const st = {
  key: '', rig: null, size: 1, centre: V(), grid: null,
  pose: emptyPose(), motion: emptyMotion(), saved: [],
  sel: null, current: -1, playing: false, t: 0, undo: [], redo: [], balls: [], rings: [], drag: null,
  file: '', confirm: '', dirty: false,      // otevřený pohyb, jméno čekající na potvrzení přepsání, neuloženo
};
st.cam = camera;
window.EDITOR = st;            // pro ověření v Playwrightu

const say = (text, bad) => { $('msg').textContent = text; $('msg').className = bad ? 'bad' : ''; };

/* --- načtení -------------------------------------------------------------- */

const loader = new GLTFLoader();
async function load(key) {
  const [gltf, map] = await Promise.all([loader.loadAsync(`/models3d/${key}.glb`), clipmap(key)]);
  const tex = new THREE.TextureLoader().load(`/models3d/${key}_texture.png`);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (st.rig) scene.remove(st.rig.model);
  const model = gltf.scene;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (o.material.name !== 'Oko') o.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  });
  scene.add(model);
  st.key = key;
  st.rig = new Rig(model, map, gltf.animations);
  const box = new THREE.Box3();
  for (const b of st.rig.base.values()) if (b.o.isBone && !/Pole/.test(b.o.name)) box.expandByPoint(b.wp);
  st.size = box.getSize(V()).length();
  box.getCenter(st.centre);
  if (st.grid) scene.remove(st.grid);
  st.grid = new THREE.GridHelper(st.size * 3, 24, 0x53657a, 0x2f3b49);
  scene.add(st.grid);
  Object.assign(st, { pose: emptyPose(), motion: emptyMotion(), sel: null, current: -1, playing: false,
                      t: 0, undo: [], redo: [], file: '', confirm: '', dirty: false });
  $('name').value = 'Pohyb';
  listClips();
  makeHelpers();
  view('side');
  await listSaved();
  refresh();
}

function view(which) {
  const d = st.size * 2.05;
  const dir = { side: [-1, 0.12, 0], front: [0, 0.12, 1], top: [-0.01, 1, 0], angle: [-0.8, 0.4, 0.7] }[which];
  camera.position.copy(st.centre).add(V().fromArray(dir).normalize().multiplyScalar(d));
  orbit.target.copy(st.centre);
  orbit.update();
}

/* --- táhla a kroužky ------------------------------------------------------- */

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const RING = [0xff6b5e, 0x74d680, 0x5aa9ff];
const COLOR = { foot: 0x74d680, body: 0xff6b5e, fk: 0xffb347 };

function makeHelpers() {
  helpers.clear();
  const list = st.rig.handles[$('detail').checked ? 'detail' : 'simple'];
  st.balls = list.map((h) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: COLOR[h.kind], depthTest: false, transparent: true }));
    m.renderOrder = 10;
    m.userData.h = h;
    helpers.add(m);
    return m;
  });
  st.rings = AXES.map((a, i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 8, 72),
      new THREE.MeshBasicMaterial({ color: RING[i], depthTest: false, transparent: true, opacity: 0.9 }));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V().fromArray(a));
    m.renderOrder = 11;
    m.userData.axis = V().fromArray(a);
    helpers.add(m);
    return m;
  });
  if (st.sel) st.sel = list.find((h) => h.id === st.sel.id) || null;
}

const boneAt = (n) => st.rig.bone(n).getWorldPosition(V());
function bodyAt() {
  return st.rig.pivot.clone().addScaledVector(V().fromArray(st.pose.body.move), st.rig.unit);
}
const pivotOf = (h) => (h.kind === 'body' ? bodyAt() : boneAt(h.bones[0]));
const gripOf = (h) => (h.kind === 'fk' ? h.tip.getWorldPosition(V()) : pivotOf(h));

function placeHelpers() {
  const k = (p) => camera.position.distanceTo(p) * Math.tan(camera.fov * Math.PI / 360);
  const seen = !st.playing;
  for (const b of st.balls) {
    b.position.copy(gripOf(b.userData.h));
    const on = st.sel === b.userData.h;
    b.scale.setScalar(k(b.position) * (on ? 0.026 : 0.019));
    b.material.opacity = on ? 1 : 0.8;
    b.visible = seen;
  }
  for (const r of st.rings) {
    r.visible = seen && !!st.sel;
    if (!st.sel) continue;
    r.position.copy(pivotOf(st.sel));
    r.scale.setScalar(k(r.position) * 0.2);
  }
}

/* --- úpravy pózy ------------------------------------------------------------ */

function remember() {
  st.undo.push(state());
  if (st.undo.length > 100) st.undo.shift();
  st.redo = [];
  st.dirty = true;
}
const state = () => JSON.stringify({ pose: st.pose, motion: st.motion, current: st.current, t: st.t });

/* Úprava patří vždycky nějaké póze. Když žádná vybraná není (začátek, nebo
   uživatel posunul čas mezi dvě pózy), založí se na tom místě nová. */
function edit() {
  remember();
  if (st.current >= 0) return;
  const P = st.motion.poses, line = timeline(st.motion);
  const i = line.starts.filter((t) => t <= st.t).length;
  const ends = line.starts.map((t, k) => t + P[k].hold);
  const from = i ? ends[i - 1] : 0;
  const move = P.length ? Math.max(0.1, +(st.t - from).toFixed(2)) : 0.6;
  const inside = i < P.length && st.motion.mode !== 'smycka' || (i > 0 && i < P.length);
  if (inside) P[i].move = Math.max(0.1, +(line.starts[i] - st.t).toFixed(2));
  P.splice(i, 0, { move: inside || !P.length ? move : 0.6, hold: 0.2, pose: copy(st.pose) });
  st.current = i;
}
function travel(from, to) {
  if (!from.length) return;
  to.push(state());
  Object.assign(st, JSON.parse(from.pop()));
  st.playing = false;
  st.dirty = true;
  refresh();
}

const footOf = (leg) => (st.pose.feet[leg] ||= { move: [0, 0, 0], rot: [...IDENT] });
const show = () => st.rig.apply(st.pose, $('clamp').checked);

/* Otočí díl ve světě; řetěz kostí si úhel rozdělí rovným dílem. */
function rotate(h, qw) {
  if (h.kind === 'body') {
    st.pose.body.rot = qw.clone().multiply(Q().fromArray(st.pose.body.rot)).normalize().toArray();
  } else if (h.kind === 'foot') {
    const f = footOf(h.leg);
    f.rot = qw.clone().multiply(Q().fromArray(f.rot)).normalize().toArray();
  } else {
    const part = Q().slerp(qw, 1 / h.bones.length);
    for (const b of h.bones) {
      st.rig.turn(st.rig.bone(b), part);
      st.pose.rot[b] = st.rig.getDelta(b).toArray();
    }
  }
  show();
}

function moveGrip(h, to) {
  const u = st.rig.unit;
  if (h.kind === 'body') {
    st.pose.body.move = to.clone().sub(st.rig.pivot).divideScalar(u).toArray();
  } else if (h.kind === 'foot') {
    const f = footOf(h.leg);
    const foot0 = st.rig.legs[h.leg].foot0;
    const m = to.clone().sub(foot0).divideScalar(st.rig.legs[h.leg].len);
    m.y = Math.max(0, m.y);                       // tlapa neprojde zemí
    f.move = m.toArray();
  } else {
    for (let i = 0; i < 4; i++) {                 // řetěz se k cíli dotočí postupně
      const p = pivotOf(h), a = gripOf(h).sub(p), b = to.clone().sub(p);
      if (a.length() < 1e-6 || b.length() < 1e-6) return;
      rotate(h, Q().setFromUnitVectors(a.normalize(), b.normalize()));
    }
    return;
  }
  show();
}

function deltaOf(h) {
  if (h.kind === 'body') return st.pose.body.rot;
  if (h.kind === 'foot') return st.pose.feet[h.leg]?.rot || IDENT;
  return st.pose.rot[h.bones[0]] || IDENT;
}
const parts = (h) => (h.kind === 'fk' ? h.bones.length : 1);

function setAngles(h, deg) {
  const n = parts(h);
  const q = Q().setFromEuler(new THREE.Euler(...deg.map((d) => d / n * Math.PI / 180), 'YXZ')).toArray();
  if (h.kind === 'body') st.pose.body.rot = q;
  else if (h.kind === 'foot') footOf(h.leg).rot = q;
  else for (const b of h.bones) st.pose.rot[b] = [...q];
  show();
}

function clearPart(h) {
  if (h.kind === 'body') st.pose.body = emptyPose().body;
  else if (h.kind === 'foot') delete st.pose.feet[h.leg];
  else for (const b of h.bones) delete st.pose.rot[b];
  show();
}

/* --- myš -------------------------------------------------------------------- */

const ray = new THREE.Raycaster();
const px = (e) => {
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2(e.clientX - r.left, e.clientY - r.top);
};
const aim = (p) => ray.setFromCamera(new THREE.Vector2(
  p.x / canvas.clientWidth * 2 - 1, 1 - p.y / canvas.clientHeight * 2), camera);
const onScreen = (v) => {
  const s = v.clone().project(camera);
  return new THREE.Vector2((s.x + 1) / 2 * canvas.clientWidth, (1 - s.y) / 2 * canvas.clientHeight);
};

canvas.addEventListener('pointerdown', (e) => {
  if (e.button || st.playing || !st.rig) return;
  const p = px(e);
  // kulička se hledá podle vzdálenosti na obrazovce, ať se do ní dá trefit
  let ball = null, best = 14;
  for (const b of st.balls) {
    const d = onScreen(b.position).distanceTo(p);
    if (d < best) { best = d; ball = b; }
  }
  if (ball) {
    st.sel = ball.userData.h;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      camera.getWorldDirection(V()), ball.position);
    st.drag = { h: st.sel, plane, p, moved: false };
  } else if (st.sel) {
    aim(p);
    const hit = ray.intersectObjects(st.rings)[0];
    if (!hit) return;
    const axis = hit.object.userData.axis, c = hit.object.position;
    const tangent = axis.clone().cross(hit.point.clone().sub(c));
    const along = onScreen(hit.point.clone().addScaledVector(tangent, 0.01))
      .sub(onScreen(hit.point)).multiplyScalar(100);          // px na radián
    st.drag = { h: st.sel, axis, along, p, moved: false };
  } else return;
  orbit.enabled = false;
  canvas.setPointerCapture(e.pointerId);
  panel();
}, true);

canvas.addEventListener('pointermove', (e) => {
  const d = st.drag;
  if (!d) return;
  const p = px(e);
  if (!d.moved) { if (p.distanceTo(d.p) < 2) return; edit(); d.moved = true; }
  if (d.axis) {
    const a = p.clone().sub(d.p).dot(d.along) / d.along.lengthSq();
    rotate(d.h, Q().setFromAxisAngle(d.axis, a));
    d.p = p;
  } else {
    aim(p);
    const to = ray.ray.intersectPlane(d.plane, V());
    if (to) moveGrip(d.h, to);
  }
  panel();
});
const drop = () => {
  if (st.drag?.moved) keep();
  st.drag = null;
  orbit.enabled = true;
};
canvas.addEventListener('pointerup', drop);
canvas.addEventListener('pointercancel', drop);

/* --- pózy a čas -------------------------------------------------------------- */

function keep() {
  const p = st.motion.poses[st.current];
  if (p) { p.pose = copy(st.pose); p.img = thumb(); st.t = timeline(st.motion).starts[st.current]; }
  drawPoses();
  check();
}

function thumb() {
  const hid = helpers.visible;
  helpers.visible = false;
  renderer.render(scene, camera);
  const c = document.createElement('canvas');
  c.width = 320; c.height = 156;
  const w = canvas.width, h = Math.min(canvas.height, w * 156 / 320), ww = h * 320 / 156;
  c.getContext('2d').drawImage(canvas, (w - ww) / 2, (canvas.height - h) / 2, ww, h, 0, 0, 320, 156);
  helpers.visible = hid;
  return c.toDataURL('image/jpeg', 0.7);
}

/* Další póza začíná jako kopie té vybrané, ať se dolaďuje jen rozdíl. */
function addPose() {
  remember();
  const P = st.motion.poses, i = st.current < 0 ? P.length : st.current + 1;
  if (st.current < 0 && P.length) st.pose = copy(P[P.length - 1].pose);
  P.splice(i, 0, { move: 0.6, hold: 0.2, pose: copy(st.pose) });
  show();
  P[i].img = thumb();
  pickPose(i);
}

function pickPose(i) {
  st.playing = false;
  st.current = i;
  st.pose = copy(st.motion.poses[i].pose);
  st.t = timeline(st.motion).starts[i];
  refresh();
}

function num(value, min, set) {
  const i = document.createElement('input');
  Object.assign(i, { type: 'number', min, max: 10, step: 0.1, value });
  i.addEventListener('change', () => {
    remember();
    set(Math.min(10, Math.max(min, Number(i.value) || min)));
    refresh();
  });
  i.addEventListener('click', (e) => e.stopPropagation());
  return i;
}
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

function drawPoses() {
  const M = st.motion, loop = M.mode === 'smycka';
  const cards = M.poses.map((p, i) => {
    const del = el('button', { textContent: '×', title: 'Smazat pózu', onclick: (e) => {
      e.stopPropagation();
      remember();
      M.poses.splice(i, 1);
      st.current = Math.min(st.current, M.poses.length - 1);
      refresh();
    } });
    del.setAttribute('aria-label', `Smazat pózu ${i + 1}`);
    return el('div', { className: 'pose' + (i === st.current ? ' on' : ''), onclick: () => pickPose(i) },
      el('img', { src: p.img || '', alt: '' }),
      el('b', {}, `Póza ${i + 1}`, del),
      el('div', { className: 't' }, 'Přechod sem (s)', num(p.move, 0.1, (v) => { p.move = v; }),
        'Vydržet (s)', num(p.hold, 0, (v) => { p.hold = v; })));
  });
  const rest = (text) => el('div', { className: 'pose fixed' }, text);
  const back = el('div', { className: 'pose fixed' }, 'Klid', el('div', { className: 't' }, 'za (s)',
    num(M.back, 0.1, (v) => { M.back = v; })));
  $('poses').replaceChildren(...(loop ? [] : [rest('Klid')]), ...cards,
    el('button', { id: 'add', textContent: '+ Přidat pózu', onclick: addPose }),
    ...(M.mode === 'zpet' && M.poses.length ? [back] : []));
  $('mode').value = M.mode;
  drawRoles();
  $('hint').textContent = st.current >= 0
    ? `Upravuješ pózu ${st.current + 1}. Na další pohyb si nejdřív přidej novou pózu.`
    : 'Chytni kuličku a táhni, tím vznikne nová póza. Tažením vedle otáčíš pohled.';
}

const cs = (x, n = 1) => x.toFixed(n).replace('.', ',');
function check() {
  const names = { front_l: 'přední levá', front_r: 'přední pravá', back_l: 'zadní levá', back_r: 'zadní pravá' };
  const far = Object.entries(st.rig.reach || {}).filter(([, v]) => v === 'far').map(([k]) => names[k]);
  const under = (points) => (st.rig.ground - st.rig.lowest(points)) / st.rig.unit > 0.06;
  $('warn').textContent = under(st.rig.trunk) ? 'Tělo je pod zemí, zvedni ho.'
    : under() ? 'Ocas nebo noha je pod zemí.'
    : far.length ? `Noha nedosáhne: ${far.join(', ')}.` : '';
}

const SLIDERS = ['Dolů/nahoru', 'Do strany', 'Náklon'];
function panel() {
  const h = st.sel;
  $('selName').textContent = h ? h.label : 'Nic nevybráno';
  $('zero').disabled = !h;
  $('undo').disabled = !st.undo.length;
  $('redo').disabled = !st.redo.length;
  if (!h) { $('sliders').replaceChildren('Klikni na kuličku na tvorovi.'); return; }
  const eu = new THREE.Euler().setFromQuaternion(Q().fromArray(deltaOf(h)), 'YXZ');
  const deg = [eu.x, eu.y, eu.z].map((a) => a * 180 / Math.PI * parts(h));
  const knee = h.kind === 'foot' ? st.pose.feet[h.leg]?.knee || 0 : 0;
  const names = h.kind === 'foot' ? [...SLIDERS, 'Koleno'] : SLIDERS;
  if ($('sliders').dataset.id !== h.id || !$('sliders').querySelector('input')) {
    $('sliders').dataset.id = h.id;
    $('sliders').replaceChildren(...names.map((name, i) => {
      const r = el('input', { type: 'range', min: i < 3 ? -120 : -180, max: i < 3 ? 120 : 180, step: 1 });
      r.setAttribute('aria-label', name);
      let live = false;
      r.addEventListener('input', () => {
        if (!live) { edit(); live = true; }
        const now = [...$('sliders').querySelectorAll('input')].map((x) => Number(x.value));
        now[i] = Number(r.value);
        if (i < 3) setAngles(h, now.slice(0, 3));
        else { footOf(h.leg).knee = now[3] * Math.PI / 180; show(); }
        r.parentNode.querySelector('output').textContent = `${r.value}°`;
      });
      r.addEventListener('change', () => { live = false; keep(); });
      return el('div', { className: 'slide' }, name, r, el('output'));
    }));
  }
  const values = [...deg, knee * 180 / Math.PI];
  $('sliders').querySelectorAll('.slide').forEach((row, i) => {
    row.querySelector('input').value = values[i];
    row.querySelector('output').textContent = `${Math.round(values[i])}°`;
  });
}

function refresh() {
  show();
  panel();
  drawPoses();
  check();
}

/* --- ukládání ---------------------------------------------------------------- */

async function listSaved() {
  st.saved = await json('/api/pohyby');
  const option = (m, text) => new Option(text, `${m.creature}/${m.name}`);
  const mine = st.saved.filter((m) => m.creature === st.key), others = st.saved.filter((m) => m.creature !== st.key);
  const group = el('optgroup', { label: 'Přenést z jiného tvora' },
    ...others.map((m) => option(m, `${CATALOGUE[m.creature].label}: ${m.name}`)));
  $('open').replaceChildren(new Option(st.saved.length ? 'vyber pohyb' : 'zatím žádný', ''),
    ...mine.map((m) => option(m, m.name)), ...(others.length ? [group] : []));
}

/* Pohyb jiného tvora se otevře jako nový: pózy se převedou na zdejší kostru
   a původní soubor zůstane, jak byl. */
async function open(file) {
  const d = await json(`/api/pohyby/${file}`);
  const own = d.creature === st.key;
  if (!own) {
    const from = await clipmap(d.creature);
    for (const p of d.poses) p.pose = transfer(p.pose, from, st.rig);
  }
  st.motion = { mode: d.mode, role: own ? d.role : null, back: d.back, poses: d.poses };
  $('clamp').checked = d.clamp !== false;
  $('name').value = d.name;
  Object.assign(st, { undo: [], redo: [], file: own ? d.name : '', confirm: '', dirty: !own });
  say(own ? '' : `Přeneseno z tvora ${CATALOGUE[d.creature].label}. Zkontroluj pózy a ulož.`);
  for (const p of st.motion.poses) { st.pose = copy(p.pose); show(); p.img = thumb(); }
  pickPose(0);
}

async function save() {
  if (!st.motion.poses.length) return say('Nejdřív přidej aspoň jednu pózu.', true);
  const name = $('name').value.trim(), motion = { ...st.motion, clamp: $('clamp').checked };
  const { mode, role, back, clamp } = motion;
  const data = {
    format: 'dino-pohyb/1', creature: st.key, name, mode, role, back, clamp, base: { clip: st.rig.baseClip, time: 0 },
    poses: st.motion.poses.map(({ move, hold, pose }) => ({ move, hold, pose })),
    baked: bake(st.rig, motion),
  };
  show();
  const sure = name === st.file || name === st.confirm;
  const r = await fetch('/api/pohyby' + (sure ? '?prepsat' : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' },
                                         body: JSON.stringify(data) });
  const out = await r.json();
  st.confirm = r.status === 409 ? name : '';
  if (!r.ok) return say(out.error + (st.confirm ? ' Klikni na Uložit znovu a přepíšu ho.' : ''), true);
  Object.assign(st, { file: name, dirty: false });
  await listSaved();
  drawRoles();
  say(`Uloženo.${out.replaced ? ` Pohyb ${out.replaced} už tuhle činnost nehraje.` : ''}`
    + ' Na televizi ho dostane úloha „Pohyby na televizi“ ve Spouštěči.');
}

/* --- činnost na televizi a pózy z klipů ---------------------------------------- */

function drawRoles() {
  const { clips, clipFor } = CATALOGUE[st.key];
  $('role').replaceChildren(new Option('zatím nikdy', ''), ...Object.entries(ROLES).map(([role, [label]]) => {
    const mine = st.saved.find((m) => m.creature === st.key && m.role === role);
    const now = mine ? `teď ${mine.name}` : clips[clipFor[role]] ? `teď klip ${clipFor[role]}` : 'zatím neumí';
    return new Option(`${label} (${now})`, role);
  }));
  $('role').value = st.motion.role || '';
}

$('role').onchange = () => {
  remember();
  const role = $('role').value || null;
  st.motion.role = role;
  if (role) st.motion.mode = ROLES[role][1];
  refresh();
};

const CLIPS = { Idle: 'stání', Walk: 'chůze', Run: 'běh', Gallop: 'cval', Jump: 'skok', Attack: 'útok', Death: 'pád na bok',
  Eating: 'žraní', Headbutt: 'trknutí', Kick: 'kopnutí', Sit: 'sednutí', LieDown: 'lehnutí', Sleep: 'spánek',
  LookAround: 'rozhlížení', 2: 'rozhlížení', HeadLow: 'hlava dole', Headlow: 'hlava dole',
  Left: 'krok vlevo', Right: 'krok vpravo', ToIdle: 'návrat do stání', toIdle: 'návrat do stání' };
function listClips() {
  const short = (c) => c.name.split('|').pop().split('_').pop();
  $('clip').replaceChildren(...st.rig.animations.map((c, i) => new Option(CLIPS[short(c)] || short(c), i)));
  $('cliptime').value = 0;
}
const fromClip = () => {
  const c = st.rig.animations[$('clip').value];
  return st.rig.capture(c, $('cliptime').value * c.duration);
};
// jen náhled; do pohybu se póza dostane až tlačítkem
const peek = () => { stop(); st.rig.apply(fromClip(), $('clamp').checked); };
$('clip').onchange = peek;
$('cliptime').oninput = peek;
$('take').onclick = () => { stop(); const p = fromClip(); edit(); st.pose = p; show(); keep(); panel(); };
$('settle').onclick = () => {
  edit();
  st.pose = st.rig.settle(st.pose, $('clamp').checked);
  keep();
  panel();
};

/* --- ovládání ----------------------------------------------------------------- */

const LOST = 'Máš neuložené změny. Zahodit je?';
for (const k of Object.keys(MAPS)) $('creature').append(new Option(CATALOGUE[k].label, k));
$('creature').onchange = () => {
  if (st.dirty && !confirm(LOST)) { $('creature').value = st.key; return; }
  st.dirty = false;
  location.hash = $('creature').value;
};
addEventListener('beforeunload', (e) => { if (st.dirty) e.preventDefault(); });
window.addEventListener('hashchange', start);
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => view(b.dataset.view); });
$('detail').onchange = () => { makeHelpers(); panel(); };
$('clamp').onchange = () => { st.dirty = true; refresh(); };
$('zero').onclick = () => { edit(); clearPart(st.sel); keep(); panel(); };
$('undo').onclick = () => travel(st.undo, st.redo);
$('redo').onclick = () => travel(st.redo, st.undo);
$('mirror').onclick = () => { edit(); st.pose = st.rig.mirror(st.pose); show(); keep(); panel(); };
$('rest').onclick = () => { edit(); st.pose = emptyPose(); show(); keep(); panel(); };
$('mode').onchange = () => {
  remember();
  const M = st.motion;
  M.mode = $('mode').value;
  if (M.role && ROLES[M.role][1] !== M.mode) {
    say(`„${ROLES[M.role][0]}“ s tímhle průběhem nejde, činnost jsem zrušil.`, true);
    M.role = null;
  }
  refresh();
};
$('save').onclick = () => save().catch((e) => say(String(e.message || e), true));
$('open').onchange = () => {
  const file = $('open').value;
  $('open').value = '';
  if (!file || (st.dirty && !confirm(LOST))) return;
  open(file).catch((e) => say(String(e.message || e), true));
};
$('new').onclick = () => {
  if (st.dirty && !confirm(LOST)) return;
  Object.assign(st, { pose: emptyPose(), motion: emptyMotion(), current: -1, t: 0, undo: [], redo: [],
                      file: '', confirm: '', dirty: false });
  $('name').value = 'Pohyb';
  stop();
  say('');
  refresh();
};
const stop = () => { st.playing = false; $('play').textContent = 'Přehrát'; };
$('play').onclick = () => {
  if (st.playing) { stop(); return; }
  if (!st.motion.poses.length) return say('Nejdřív přidej aspoň jednu pózu.', true);
  st.playing = true;
  st.t = 0;
  $('play').textContent = 'Zastavit';
};
$('time').oninput = () => {
  stop();
  const line = timeline(st.motion);
  st.t = $('time').value * line.duration;
  st.current = -1;
  st.pose = sample(line, st.t);
  refresh();
};
addEventListener('keydown', (e) => {
  if (/INPUT|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return;
  if (e.ctrlKey && e.key === 'z') { e.preventDefault(); $('undo').click(); }
  if (e.ctrlKey && e.key === 'y') { e.preventDefault(); $('redo').click(); }
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); $('play').click(); }
});

new ResizeObserver(() => {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe($('stage'));

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!st.rig) return;
  const line = timeline(st.motion);
  if (st.playing) {
    st.t += dt;
    // jednorázový pohyb se po dojetí chvíli podrží a pustí znovu
    if (st.t > line.duration + (line.loop ? 0 : 0.7)) st.t = line.loop ? st.t % line.duration : 0;
    st.rig.apply(sample(line, st.t), $('clamp').checked);
  } else if ($('play').textContent !== 'Přehrát') { stop(); show(); }
  $('time').value = line.duration ? Math.min(1, st.t / line.duration) : 0;
  $('clock').textContent = `${cs(Math.min(st.t, line.duration))} / ${cs(line.duration)} s`;
  orbit.update();
  placeHelpers();
  renderer.render(scene, camera);
}

async function start() {
  const key = MAPS[location.hash.slice(1)] ? location.hash.slice(1) : 'fox';
  $('creature').value = key;
  say('Načítám…');
  try { await load(key); say(''); window.READY = key; } catch (e) { console.error(e); say(String(e.message || e), true); }
}
start();
frame();
