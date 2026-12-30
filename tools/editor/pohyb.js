/* Kostra jako loutka: pózy, IK nohou, plynulý přechod a zapečení do stop.

   Póza se neukládá v osách jednotlivých kostí (ty jsou v každém modelu jinak),
   ale jako odchylka od výchozí pózy v osách zvířete: +Z dopředu, +Y nahoru.
   Díky tomu jde póza zrcadlit a přenést na model s jinak natočenými kostmi.
   Posun těla je v násobcích výšky kyčlí, posun tlapy v násobcích délky její
   nohy, aby póza seděla na různě velké a různě nohaté tvory. */
import * as THREE from 'three';

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const D2R = Math.PI / 180;
export const FPS = 24;

// největší odchylka jedné skupiny od klidu ve stupních (součet přes řetěz)
const LIMIT = { body: 80, spine: 60, neck: 80, head: 60, tail: 160, ear: 90, arm: 110, foot: 80 };

// nejmenší výška středu kolene nad zemí v násobcích délky nohy
const KNEE_UP = 0.12;

/* `rot` a `feet` nastavuje myš. `shift` (posun kosti) a `rot` kostí bez táhla
   (kyčle, prsty) vznikají jen převzetím pózy z klipu, který s nimi hýbe. */
export const emptyPose = () => ({ body: { move: [0, 0, 0], rot: [0, 0, 0, 1] }, rot: {}, shift: {}, feet: {} });

/* Řetězy kostí, které spolu ohýbá jedno táhlo. */
function chains(map) {
  const out = { spine: map.spine, neck: map.neck, head: [map.head], tail: map.tail || [] };
  for (const s of ['L', 'R']) out['ear' + s] = [1, 2, 3, 4].map((i) => `Ear${i}.${s}`);
  for (const [key, l] of Object.entries(map.legs)) {
    if (l.ik === false) out[key] = [l.upper, l.lower, l.foot];
  }
  return out;
}

/* Póza z tvora s mapou `from` na tvora `rig`. Krk se třemi kostmi a krk s jednou
   se ohnou o stejný celkový úhel; co cílový tvor nemá, vypadne. */
export function transfer(pose, from, rig) {
  if (JSON.stringify(from) === JSON.stringify(rig.map)) return pose;
  const out = emptyPose();
  out.body = JSON.parse(JSON.stringify(pose.body));
  const target = chains(rig.map);
  for (const [id, bones] of Object.entries(chains(from))) {
    const src = bones.filter((b) => pose.rot[b]);
    const dst = (target[id] || []).filter((b) => rig.nodes.has(b));
    if (!src.length || !dst.length) continue;
    if (src.every((b) => dst.includes(b))) {
      for (const b of src) out.rot[b] = [...pose.rot[b]];
      continue;
    }
    const total = src.reduce((q, b) => q.multiply(Q().fromArray(pose.rot[b])), Q());
    if (total.w < 0) total.set(-total.x, -total.y, -total.z, -total.w);
    for (const b of dst) out.rot[b] = Q().slerp(total, 1 / dst.length).toArray();
  }
  for (const [key, f] of Object.entries(pose.feet)) {
    if (rig.legs[key]) out.feet[key] = JSON.parse(JSON.stringify(f));
  }
  return out;
}

export class Rig {
  constructor(model, map, animations) {
    this.model = model;
    this.map = map;
    this.nodes = new Map();
    model.traverse((o) => this.nodes.set(o.userData.name || o.name, o));
    this.animations = animations;
    this.setBase();
    this.makeLegs();
    this.makeHandles();
    this.makeTrunk();
  }

  bone(name) {
    const b = this.nodes.get(name);
    if (!b) throw new Error('kost v modelu chybí: ' + name);
    return b;
  }

  /* Výchozí póza = první snímek Idle. Na ni navazují všechny klipy ve scéně,
     takže pohyb, který z ní vychází, se prolne bez skoku. */
  setBase() {
    const idle = this.animations.find((c) => /(^|_)Idle$/.test(c.name.split('|').pop()));
    if (!idle) throw new Error('model nemá klip Idle');
    this.baseClip = idle.name;
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(idle).play();
    mixer.setTime(0);
    this.base = new Map();
    this.model.updateMatrixWorld(true);
    for (const [name, o] of this.nodes) {
      this.base.set(name, {
        o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(),
        wp: o.getWorldPosition(V()), wq: o.getWorldQuaternion(Q()),
        pq: o.parent ? o.parent.getWorldQuaternion(Q()) : Q(),
        ps: o.parent ? o.parent.getWorldScale(V()) : V().set(1, 1, 1),
      });
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    this.reset();
  }

  reset() {
    for (const b of this.base.values()) {
      b.o.position.copy(b.p); b.o.quaternion.copy(b.q); b.o.scale.copy(b.s);
    }
    this.model.updateMatrixWorld(true);
  }

  makeLegs() {
    this.legs = {};
    const hips = [];
    for (const [key, l] of Object.entries(this.map.legs)) {
      if (key.startsWith('back')) hips.push(this.base.get(l.upper).wp);
      if (l.ik === false) continue;
      const hip = this.base.get(l.upper).wp, knee = this.base.get(l.lower).wp;
      const foot = this.base.get(l.foot).wp;
      this.legs[key] = {
        ...l, a: hip.distanceTo(knee), b: knee.distanceTo(foot), foot0: foot,
        len: hip.distanceTo(knee) + knee.distanceTo(foot),
        pole: knee.clone().sub(hip),
        ankleLocal: this.bone(l.lower).worldToLocal(foot.clone()),
      };
    }
    this.pivot = hips.reduce((s, h) => s.add(h), V()).divideScalar(hips.length);
    const ground = Math.min(...Object.values(this.legs).map((l) => l.foot0.y));
    this.unit = this.pivot.y - ground;
  }

  /* Táhla pro myš. V jednoduchém režimu ovládá jedno táhlo celý řetěz kostí
     (krk, ocas), v podrobném má každá kost vlastní. */
  makeHandles() {
    const m = this.map, simple = [], detail = [];
    const tip = (name) => this.bone(name).children.find((c) => c.isBone)
      || this.bone(name).children[0] || this.bone(name);
    const chain = (id, label, group, bones) => {
      bones = bones.filter((b) => this.nodes.has(b));
      if (!bones.length) return;
      simple.push({ id, label, group, kind: 'fk', bones, tip: tip(bones[bones.length - 1]) });
      bones.forEach((b, i) => detail.push({
        id: b, label: bones.length > 1 ? `${label} ${i + 1}` : label, group, kind: 'fk',
        bones: [b], share: bones.length, tip: bones[i + 1] ? this.bone(bones[i + 1]) : tip(b),
      }));
    };
    const body = { id: 'body', label: 'Celé tělo', group: 'body', kind: 'body', bones: [m.body] };
    simple.push(body); detail.push(body);
    const C = chains(m);
    chain('spine', 'Hřbet', 'spine', C.spine);
    chain('neck', 'Krk', 'neck', C.neck);
    chain('head', 'Hlava', 'head', C.head);
    chain('tail', 'Ocas', 'tail', C.tail);
    for (const [s, side] of [['L', 'levé'], ['R', 'pravé']]) {
      chain('ear' + s, `Ucho ${side}`, 'ear', C['ear' + s]);
    }
    const names = { back_l: 'Zadní levá', back_r: 'Zadní pravá', front_l: 'Přední levá', front_r: 'Přední pravá' };
    for (const [key, l] of Object.entries(m.legs)) {
      if (this.legs[key]) {
        const h = { id: key, label: names[key] + ' noha', group: 'foot', kind: 'foot', leg: key, bones: [l.foot] };
        simple.push(h); detail.push(h);
      } else chain(key, names[key] + ' ruka', 'arm', C[key]);
    }
    this.handles = { simple, detail };
    this.groupOf = {};
    for (const h of detail) for (const b of h.bones) this.groupOf[b] = { group: h.group, n: h.share || 1 };
  }

  apply(pose, clamp = true) {
    for (const b of this.base.values()) {
      b.o.position.copy(b.p); b.o.quaternion.copy(b.q); b.o.scale.copy(b.s);
    }
    const body = this.base.get(this.map.body);
    const R = this.limited(Q().fromArray(pose.body.rot), LIMIT.body, clamp);
    const at = body.wp.clone().sub(this.pivot).applyQuaternion(R).add(this.pivot)
      .addScaledVector(V().fromArray(pose.body.move), this.unit);
    this.model.updateMatrixWorld(true);
    body.o.position.copy(body.o.parent.worldToLocal(at));
    this.setDelta(this.map.body, R);
    for (const [name, r] of Object.entries(pose.rot)) {
      if (!this.nodes.has(name)) continue;
      const g = this.groupOf[name], q = Q().fromArray(r);
      this.setDelta(name, g ? this.limited(q, LIMIT[g.group] / g.n, clamp) : q);
    }
    for (const [name, m] of Object.entries(pose.shift || {})) {
      const b = this.base.get(name);
      if (b) b.o.position.add(this.inParent(b, V().fromArray(m).multiplyScalar(this.unit)));
    }
    this.model.updateMatrixWorld(true);
    this.reach = {};
    for (const key of Object.keys(this.legs)) this.solveLeg(key, pose.feet[key], R, clamp);
  }

  limited(q, deg, clamp) {
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const a = 2 * Math.acos(Math.min(1, q.w));
    return clamp && a > deg * D2R ? Q().slerp(q, deg * D2R / a) : q;
  }

  // odchylka R v osách zvířete -> lokální otočení kosti, a zpátky
  setDelta(name, R) {
    const b = this.base.get(name);
    b.o.quaternion.copy(b.pq).invert().multiply(R).multiply(b.pq).multiply(b.q).normalize();
  }

  // směr v osách zvířete -> osy rodiče kosti (včetně měřítka armatury)
  inParent(b, v) {
    return v.applyQuaternion(b.pq.clone().invert()).divide(b.ps);
  }

  getDelta(name) {
    const b = this.base.get(name);
    return b.pq.clone().multiply(b.o.quaternion).multiply(b.q.clone().invert())
      .multiply(b.pq.clone().invert()).normalize();
  }

  // otočení kosti o qw daném ve světě, kolem jejího počátku
  turn(o, qw) {
    const p = o.parent.getWorldQuaternion(Q());
    o.quaternion.premultiply(p.clone().invert().multiply(qw).multiply(p)).normalize();
    o.updateMatrixWorld(true);
  }

  // kam míří koleno v klidu, kolmo na osu nohy; ležícímu na boku se točí s tělem
  pole(l, axis, bodyRot) {
    const pole = l.pole.clone().applyQuaternion(bodyRot);
    pole.addScaledVector(axis, -pole.dot(axis));
    if (pole.length() < 1e-3 * l.a) pole.set(0, 0, 1).addScaledVector(axis, -axis.z);
    return pole.normalize();
  }

  /* Koleno pod zemí se vytočí kolem osy nohy jen tak daleko, aby bylo `need` nad
     jejím středem: sedícímu tvorovi jdou kolena do stran, ne do podlahy. */
  liftKnee(l, pole, axis, bow, need) {
    const up = V().set(0, 1, 0).addScaledVector(axis, -axis.y), lift = up.length() * bow;
    if (pole.y * bow >= need || lift < 1e-6) return;
    up.normalize();
    const side = axis.clone().cross(up);
    let s = pole.dot(side);
    if (Math.abs(s) < 0.3) s = side.x * l.foot0.x;          // rovně dolů: ven od těla
    const c = Math.min(1, Math.max(-1, need / lift));
    pole.copy(up).multiplyScalar(c).addScaledVector(side, Math.sign(s || 1) * Math.sqrt(1 - c * c));
  }

  /* Chodidlo je u většiny modelů samostatná kost mimo nohu (pozůstatek IK
     z Blenderu). Otočit jen stehno by nohu od tlapy odtrhlo, proto se noha
     vždycky dopočítá k chodidlu, stejně jako v tools/blender_clips.py. */
  solveLeg(key, f, bodyRot, clamp) {
    const l = this.legs[key];
    const up = this.bone(l.upper), low = this.bone(l.lower), foot = this.bone(l.foot);
    const move = f?.move || [0, 0, 0];
    const target = l.foot0.clone().addScaledVector(V().fromArray(move), l.len);
    const hip = up.getWorldPosition(V());
    const eps = 1e-4 * (l.a + l.b), min = Math.abs(l.a - l.b) + eps, max = l.a + l.b - eps;
    // tělo skoro na zemi: noha se nesloží víc, než dovolí kosti, tak tlapa vyjede od
    // kyčle po zemi; ta, se kterou nikdo nehýbal, dopředu
    const near = target.distanceTo(hip) < min;
    if (near) {
      const dy = target.y - hip.y, out = V().set(target.x - hip.x, 0, target.z - hip.z);
      if (!f || out.length() < eps) out.set(target.x - hip.x, 0, min);
      out.setLength(Math.sqrt(Math.max(0, min * min - dy * dy)) + eps);
      target.x = hip.x + out.x;
      target.z = hip.z + out.z;
    }
    const to = target.clone().sub(hip);
    const d = Math.min(Math.max(to.length(), min), max);
    this.reach[key] = to.length() > max * 1.002 ? 'far' : near ? 'near' : '';
    const axis = to.normalize();
    const pole = this.pole(l, axis, bodyRot).applyAxisAngle(axis, f?.knee || 0);
    const along = (l.a * l.a - l.b * l.b + d * d) / (2 * d);
    const bow = Math.sqrt(Math.max(l.a * l.a - along * along, 0));
    const mid = hip.clone().addScaledVector(axis, along);
    this.liftKnee(l, pole, axis, bow, this.ground + KNEE_UP * l.len - mid.y);
    const knee = mid.addScaledVector(pole, bow);
    const unit = (a, b) => a.clone().sub(b).normalize();
    this.turn(up, Q().setFromUnitVectors(unit(low.getWorldPosition(V()), hip), unit(knee, hip)));
    const end = hip.clone().addScaledVector(axis, d);
    const ankle = low.localToWorld(l.ankleLocal.clone());
    this.turn(low, Q().setFromUnitVectors(unit(ankle, knee), unit(end, knee)));
    const free = foot.parent !== low;
    if (free) foot.position.copy(foot.parent.worldToLocal(end.clone()));
    const wq = this.limited(Q().fromArray(f?.rot || [0, 0, 0, 1]), LIMIT.foot, clamp).multiply(this.base.get(l.foot).wq);
    foot.quaternion.copy(foot.parent.getWorldQuaternion(Q()).invert().multiply(wq)).normalize();
    foot.updateMatrixWorld(true);
  }

  /* Póza zrcadlově: levá strana na pravou a naopak. */
  mirror(pose) {
    const flip = ([x, y, z, w]) => [x, -y, -z, w];
    const swap = (n) => n.replace(/\.(L|R)$/, (_, s) => (s === 'L' ? '.R' : '.L'))
      .replace(/_(l|r)$/, (_, s) => (s === 'l' ? '_r' : '_l'));
    const side = ([x, y, z]) => [-x, y, z];
    const out = emptyPose();
    out.body = { move: side(pose.body.move), rot: flip(pose.body.rot) };
    for (const [n, r] of Object.entries(pose.rot)) out.rot[swap(n)] = flip(r);
    for (const [n, m] of Object.entries(pose.shift || {})) out.shift[swap(n)] = side(m);
    for (const [n, f] of Object.entries(pose.feet)) {
      out.feet[swap(n)] = { move: side(f.move || [0, 0, 0]), rot: flip(f.rot || [0, 0, 0, 1]), knee: -(f.knee || 0) };
    }
    return out;
  }

  /* Póza z existujícího klipu v čase `t`. Převede se na stejné odchylky, jaké
     dělá myš, takže jde dál upravovat. */
  capture(clip, t) {
    this.reset();
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(clip).play();
    mixer.setTime(Math.min(t, clip.duration * 0.9999));
    this.model.updateMatrixWorld(true);
    const turned = (name) => this.bone(name).getWorldQuaternion(Q())
      .multiply(this.base.get(name).wq.clone().invert()).normalize();
    const pose = emptyPose(), R = turned(this.map.body);
    pose.body.rot = R.toArray();
    pose.body.move = this.bone(this.map.body).getWorldPosition(V()).sub(this.pivot)
      .sub(this.base.get(this.map.body).wp.clone().sub(this.pivot).applyQuaternion(R))
      .divideScalar(this.unit).toArray();
    const legs = Object.values(this.legs), solved = new Set(legs.flatMap((l) => [l.upper, l.lower, l.foot]));
    const inside = (o) => { for (; o; o = o.parent) if (o === this.bone(this.map.body)) return true; return false; };
    const feet = legs.map((l) => this.bone(l.foot));
    for (const [name, b] of this.base) {
      if (name === this.map.body || !b.o.isBone) continue;
      if (!inside(b.o) && !feet.some((f) => f !== b.o && b.o.parent === f)) continue;
      if (!solved.has(name)) {
        const r = this.getDelta(name);
        if (Math.abs(r.w) < 0.99999) pose.rot[name] = r.toArray();
      }
      if (legs.some((l) => l.lower === name || l.foot === name)) continue;
      const m = b.o.position.clone().sub(b.p).multiply(b.ps).applyQuaternion(b.pq).divideScalar(this.unit);
      if (m.length() > 0.002) pose.shift[name] = m.toArray();
    }
    for (const [key, l] of Object.entries(this.legs)) {
      pose.feet[key] = {
        move: this.bone(l.foot).getWorldPosition(V()).sub(l.foot0).divideScalar(l.len).toArray(),
        rot: turned(l.foot).toArray(),
        knee: this.kneeAngle(l, R),
      };
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    this.reset();
    return pose;
  }

  // o kolik je koleno v aktuální póze modelu vytočené proti tomu, co by dal výpočet
  kneeAngle(l, bodyRot) {
    const hip = this.bone(l.upper).getWorldPosition(V());
    const axis = this.bone(l.foot).getWorldPosition(V()).sub(hip).normalize();
    const k = this.bone(l.lower).getWorldPosition(V()).sub(hip);
    k.addScaledVector(axis, -k.dot(axis));
    if (k.length() < 0.05 * l.a) return 0;                  // natažená noha směr kolene nemá
    const pole = this.pole(l, axis, bodyRot);
    return Math.atan2(pole.clone().cross(k).dot(axis), pole.dot(k));
  }

  /* Vrcholy trupu, krku a hlavy (každý čtvrtý): čím si tvor sedá nebo lehá na zem. */
  makeTrunk() {
    const off = new Set(Object.values(this.map.legs).flatMap((l) => [l.upper, l.lower, l.foot]));
    for (const [b, g] of Object.entries(this.groupOf)) {
      if (['tail', 'ear', 'arm', 'foot'].includes(g.group)) off.add(b);
    }
    const isOff = (o) => {
      for (; o && o !== this.model; o = o.parent) if (off.has(o.userData.name || o.name)) return true;
      return false;
    };
    this.trunk = [];
    this.model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const { skinIndex: J, skinWeight: W } = o.geometry.attributes;
      const skip = o.skeleton.bones.map(isOff);
      for (let i = 0; i < J.count; i += 4) {
        let k = 0;
        for (let c = 1; c < 4; c++) if (W.getComponent(i, c) > W.getComponent(i, k)) k = c;
        if (!skip[J.getComponent(i, k)]) this.trunk.push([o, i]);
      }
    });
    this.ground = this.lowest();
  }

  /* Nejnižší bod kůže; `points` = jen vybrané vrcholy, jinak každý osmý. */
  lowest(points) {
    let low = Infinity;
    const v = V();
    const look = (o, i) => { low = Math.min(low, o.localToWorld(o.getVertexPosition(i, v)).y); };
    if (points) for (const [o, i] of points) look(o, i);
    else this.model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      for (let i = 0; i < o.geometry.attributes.position.count; i += 8) look(o, i);
    });
    return low;
  }

  /* Spustí (nebo zvedne) tělo tak, aby se trupem právě dotklo země. */
  settle(pose, clamp = true) {
    const out = JSON.parse(JSON.stringify(pose));
    for (let i = 0; i < 3; i++) {
      this.apply(out, clamp);
      out.body.move[1] -= (this.lowest(this.trunk) - this.ground) / this.unit;
    }
    this.apply(out, clamp);
    return out;
  }
}

/* --- čas ------------------------------------------------------------------ */

/* mode: 'zpet'    klid -> pózy -> klid (jednorázová činnost)
         'drz'     klid -> pózy a poslední podrží (cílový stav)
         'smycka'  pózy dokola */
export function timeline(motion) {
  const keys = [];
  let t = 0;
  const put = (pose, hold) => {
    keys.push({ t, pose });
    if (hold > 0) { t += hold; keys.push({ t, pose }); }
  };
  const P = motion.poses;
  if (!P.length) return { keys: [{ t: 0, pose: emptyPose() }], duration: 0, starts: [] };
  const starts = [];
  if (motion.mode === 'smycka') {
    P.forEach((p, i) => { if (i) t += p.move; starts.push(t); put(p.pose, p.hold); });
    t += P[0].move;
    keys.push({ t, pose: P[0].pose });
  } else {
    put(emptyPose(), 0);
    for (const p of P) { t += p.move; starts.push(t); put(p.pose, p.hold); }
    if (motion.mode === 'zpet') { t += motion.back; keys.push({ t, pose: emptyPose() }); }
  }
  return { keys, duration: t, starts, loop: motion.mode === 'smycka' };
}

/* Monotónní kubika (PCHIP): průchozí pózou pohyb proletí bez zastavení, v krajní
   se sám zbrzdí a nikdy pózu nepřestřelí — víčko ani čelist neprojedou dál, než
   kam ji uživatel nastavil. */
function curve(T, y, t, loop) {
  const n = T.length;
  if (n === 1 || t <= T[0]) return y[0];
  if (t >= T[n - 1]) return y[n - 1];
  let i = 0;
  while (t > T[i + 1]) i++;
  const h = (k) => T[k + 1] - T[k];
  const s = (k) => (y[k + 1] - y[k]) / h(k);
  const slope = (k) => {
    let a, b, ha, hb;
    if (k > 0 && k < n - 1) { a = s(k - 1); b = s(k); ha = h(k - 1); hb = h(k); }
    else if (loop) { a = s(n - 2); b = s(0); ha = h(n - 2); hb = h(0); }
    else return 0;
    if (a * b <= 0) return 0;
    const w1 = 2 * hb + ha, w2 = hb + 2 * ha;
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const H = h(i), u = (t - T[i]) / H, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * H * slope(i)
       + (3 * u2 - 2 * u3) * y[i + 1] + (u3 - u2) * H * slope(i + 1);
}

export function sample(line, t) {
  const { keys, loop } = line;
  const T = keys.map((k) => k.t);
  const vec = (get, dflt, quat) => {
    const vals = keys.map((k) => [...(get(k.pose) || dflt)]);
    if (quat) {
      for (let i = 1; i < vals.length; i++) {
        if (vals[i].reduce((s, x, c) => s + x * vals[i - 1][c], 0) < 0) vals[i] = vals[i].map((x) => -x);
      }
    }
    const out = dflt.map((_, c) => curve(T, vals.map((v) => v[c]), t, loop));
    if (!quat) return out;
    const len = Math.hypot(...out);
    return out.map((x) => x / len);
  };
  const Z = [0, 0, 0], I = [0, 0, 0, 1];
  const out = emptyPose();
  out.body.move = vec((p) => p.body.move, Z);
  out.body.rot = vec((p) => p.body.rot, I, true);
  for (const n of new Set(keys.flatMap((k) => Object.keys(k.pose.rot)))) {
    out.rot[n] = vec((p) => p.rot[n], I, true);
  }
  for (const n of new Set(keys.flatMap((k) => Object.keys(k.pose.shift || {})))) {
    out.shift[n] = vec((p) => p.shift?.[n], Z);
  }
  for (const n of new Set(keys.flatMap((k) => Object.keys(k.pose.feet)))) {
    out.feet[n] = { move: vec((p) => p.feet[n]?.move, Z), rot: vec((p) => p.feet[n]?.rot, I, true),
                    knee: vec((p) => (p.feet[n] ? [p.feet[n].knee || 0] : null), [0])[0] };
  }
  return out;
}

/* Hotové stopy pro GLB. Zapisují se VŠECHNY uzly, které hýbe kterýkoli klip
   modelu: mixer by jinak kost bez stopy při prolnutí táhl do bind pózy. */
export function bake(rig, motion) {
  const line = timeline(motion);
  const n = Math.max(1, Math.round(line.duration * FPS));
  const names = new Set([rig.map.body, ...Object.keys(rig.groupOf),
    ...motion.poses.flatMap(({ pose }) => [...Object.keys(pose.rot), ...Object.keys(pose.shift || {})])
      .filter((k) => rig.nodes.has(k))]);
  const bySafe = new Map([...rig.nodes].map(([k, o]) => [o.name, k]));
  for (const c of rig.animations) for (const tr of c.tracks) {
    const k = bySafe.get(tr.name.slice(0, tr.name.lastIndexOf('.')));
    if (k) names.add(k);
  }
  for (const l of Object.values(rig.legs)) [l.upper, l.lower, l.foot].forEach((x) => names.add(x));
  const tracks = {};
  for (const k of names) tracks[k] = { rotation: [], translation: [], scale: [] };
  for (let f = 0; f <= n; f++) {
    rig.apply(sample(line, line.duration * f / n), motion.clamp !== false);
    for (const k of names) {
      const o = rig.nodes.get(k), tr = tracks[k];
      const q = o.quaternion.toArray(), last = tr.rotation[tr.rotation.length - 1];
      if (last && q.reduce((s, x, i) => s + x * last[i], 0) < 0) q.forEach((x, i) => { q[i] = -x; });
      tr.rotation.push(q); tr.translation.push(o.position.toArray()); tr.scale.push(o.scale.toArray());
    }
  }
  const r = (x) => +x.toFixed(7);
  for (const tr of Object.values(tracks)) for (const [p, vals] of Object.entries(tr)) {
    const still = vals.every((v) => v.every((x, i) => Math.abs(x - vals[0][i]) < 1e-6));
    tr[p] = (still ? [vals[0]] : vals).map((v) => v.map(r));
  }
  return { duration: line.duration, frames: n + 1, tracks };
}
