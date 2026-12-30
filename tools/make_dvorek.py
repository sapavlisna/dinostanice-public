"""Zvířata scény `dvorek`: stažený tvar se zaoblí a slije, dostane kostru a klipy.

    python tools/make_dvorek.py                 prase, ovečka, slepice, králík
    python tools/make_dvorek.py hen             jen vybrané
    python tools/make_dvorek.py hen --shape     i znovu vyrobit tvar (Blender)

Zdroje jsou v `scenes/dvorek/zdroje/` (autoři v ZDROJE.md). Tvar bez kostry se ukládá
do `data/models_src/<tvor>_tvar.glb`, hotový model do `data/models_src/<tvor>.glb`.
"""
import argparse
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
sys.stdout.reconfigure(encoding="utf-8")

from dinostanice.glbexport import write_skinned  # noqa: E402
from dinostanice.gltf import Model  # noqa: E402
from dinostanice.refine import subdivide, top4, vertex_normals  # noqa: E402

SRC = ROOT / "scenes/dvorek/zdroje"
DST = ROOT / "data/models_src"
FAR = "L"          # na listu je blíž pravý bok (viz orthoview)

# turn: hlava zdroje míří k -Z. drop: krabice (střed kusu) s očima, ty dodá refine.add_eyes.
# fat: (krabice, o kolik ztlustit) — co je na televizi i na papíře moc tenké.
SHAPES = {
    "pig": {"file": "pig.glb", "drop": [((-.1, .54, .37), (.1, .59, .41))],
            "fat": [((-1, .3, -.5), (1, .5, -.43), .007)]},
    "ovecka": {"file": "sheep.glb", "drop": [((-.07, .55, .38), (.07, .58, .42))], "fat": []},
    "hen": {"file": "hen.glb", "drop": [((-.07, 1.12, .38), (-.03, 1.16, .41)), ((.03, 1.12, .38), (.07, 1.16, .41))],
            "fat": [((-1, -.1, 0), (1, .19, .24), .008), ((-.03, 1.0, .33), (.03, 1.3, .48), .008)]},
    "rabbit": {"file": "rabbit.glb", "turn": True, "drop": [((-.09, .5, .38), (.09, .57, .43))], "fat": []},
}


def pieces(tris, n):
    parent = np.arange(n)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in tris:
        for x, y in ((a, b), (b, c)):
            parent[find(x)] = find(y)
    return np.array([find(i) for i in range(n)])


def inside(p, lo, hi):
    return ((p >= lo) & (p <= hi)).all(-1)


def melt(key):
    """Zaoblí jednotlivé kusy zdroje (původní vrcholy zůstanou) a slije je v Blenderu."""
    import scena
    spec = SHAPES[key]
    m = Model(SRC / spec["file"])
    p = m.positions * ([-1, 1, -1] if spec.get("turn") else 1)
    lo, hi = p.min(0), p.max(0)
    p = (p - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) / (hi[2] - lo[2])
    _, first, inv = np.unique(np.round(p * 1e4).astype(int), axis=0, return_index=True, return_inverse=True)
    v, t = p[first], inv.reshape(-1)[m.indices]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    part = pieces(t, len(v))
    for c in np.unique(part):
        centre = (v[part == c].min(0) + v[part == c].max(0)) / 2
        if any(inside(centre, *box) for box in spec["drop"]):
            t = t[part[t[:, 0]] != c]
    used, t = np.unique(t, return_inverse=True)
    v, t = v[used], t.reshape(-1, 3)
    v, _, t, _ = subdivide(v, np.ones((len(v), 1)), t, np.zeros(len(t), int), levels=2, keep=0.85)
    normal = vertex_normals(v, t)
    for a, b, r in spec["fat"]:
        v = v + normal * (r * inside(v, a, b))[:, None]
    tmp = ROOT / "tmp/dvorek" / f"{key}_kusy.glb"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    zero = np.zeros((len(v), 4))
    write_skinned(tmp, verts=v, normals=normal, tris=t, tri_group=np.zeros(len(t), int), colours=[[.8, .8, .8]],
                  joints=zero, weights=zero + [1, 0, 0, 0], skeleton=[("Body", -1, (0, 0, 0))], clips={})
    out = DST / f"{key}_tvar.glb"
    blender = scena.read_env("BLENDER") or scena.DEFAULT_BLENDER
    r = subprocess.run([blender, "-b", "--factory-startup", "--python", str(ROOT / "tools/blender_melt.py"),
                        "--", str(tmp), str(out), spec.get("melt", "{}")], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if "MELT" not in r.stdout:
        sys.exit(f"Blender selhal u {key}:\n{r.stdout[-2000:]}\n{r.stderr[-2000:]}")


# --- kostra ------------------------------------------------------------------
# Osy: +Z dopředu, +Y nahoru. Kosti nemají klidové natočení, všechny úhly jsou kolem
# světových os; kladný úhel kolem X sklání čumák k zemi.

def ss(a, b, x):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def rot(x=0.0, y=0.0, z=0.0):
    (cx, sx), (cy, sy), (cz, sz) = ((np.cos(a), np.sin(a)) for a in np.radians([x, y, z]))
    return (np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
            @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]))


def quat(m):
    w = np.sqrt(max(0.0, 1 + np.trace(m))) / 2
    if w > 1e-3:
        return np.array([m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], 4 * w * w]) / (4 * w)
    v = np.linalg.eigh((m + m.T) / 2)[1][:, -1]
    return np.r_[v, 0.0]


class Rig:
    """`bones` = [(jméno, rodič, bod v klidu)], `legs` = {noha: (kořen, koleno, kotník, špička)}."""

    def __init__(self, bones, legs):
        self.bones, self.legs = list(bones), {}
        for leg, (parent, *points) in legs.items():
            for side, sx in (("L", 1), ("R", -1)):
                names = [f"{leg}Upper.{side}", f"{leg}Lower.{side}", f"{leg}Pastern.{side}", f"{leg}Leg.{side}_end"]
                for k, (n, (x, y, z)) in enumerate(zip(names, points)):
                    self.bones.append((n, names[k - 1] if k else parent, (sx * x, y, z)))
                self.legs[f"{leg}.{side}"] = names
        self.index = {b[0]: i for i, b in enumerate(self.bones)}
        self.at = {b[0]: np.array(b[2], float) for b in self.bones}
        self.parent = {b[0]: b[1] for b in self.bones}
        self.offset = {n: self.at[n] - (self.at[p] if p else 0) for n, p in self.parent.items()}

    def solve(self, pose, feet):
        """Lokální rotace a posuny všech kostí. `pose` = {kost: (rotace, posun)}, `feet` = {noha:
        (dopředu, nahoru, sklon chodidla)} vůči klidu na zemi, nebo None = noha visí na těle."""
        R, P, out = {}, {}, {}
        ends = {n for leg in self.legs.values() for n in leg}
        for name, parent, _ in self.bones:
            if name in ends:
                continue
            r, move = pose.get(name, (np.eye(3), (0, 0, 0)))
            Rp, Pp = (R[parent], P[parent]) if parent else (np.eye(3), np.zeros(3))
            R[name], P[name] = Rp @ r, Pp + Rp @ (self.offset[name] + move)
            out[name] = (r, move)
        for leg, (up, low, pas, end) in self.legs.items():
            goal = feet.get(leg, (0, 0, 0))
            if goal is None:
                for n in (up, low, pas):
                    out[n] = pose.get(n, (np.eye(3), (0, 0, 0)))
                continue
            Rp, Pp = R[self.parent[up]], P[self.parent[up]]
            pitch = np.degrees(np.arctan2(Rp[2, 1], Rp[1, 1]))
            hip = (Pp + Rp @ self.offset[up])[1:]
            a, b = self.offset[low][1:], self.offset[pas][1:]
            la, lb = np.linalg.norm(a), np.linalg.norm(b)
            fwd, lift, tilt = goal
            # chodidlo se naklání kolem špičky, kotník jde s ním
            tip = self.at[end][1:] + [lift, fwd]
            t = np.radians(tilt)
            back = -self.offset[end][1:]
            ankle = tip + [back[0] * np.cos(t) - back[1] * np.sin(t), back[0] * np.sin(t) + back[1] * np.cos(t)]
            d = ankle - hip
            dist = np.clip(np.linalg.norm(d), abs(la - lb) + 1e-4, (la + lb) * 0.9995)
            ang = lambda v: np.degrees(np.arctan2(v[1], v[0]))  # noqa: E731
            bend = np.sign(a[0] * b[1] - a[1] * b[0]) or 1.0
            inner = np.degrees(np.arccos(np.clip((la ** 2 + dist ** 2 - lb ** 2) / (2 * la * dist), -1, 1)))
            wa = ang(d) - bend * inner - ang(a)
            knee = hip + la * np.array([np.cos(np.radians(wa + ang(a))), np.sin(np.radians(wa + ang(a)))])
            wb = ang(hip + d / np.linalg.norm(d) * dist - knee) - ang(b)
            out[up], out[low], out[pas] = ((rot(x), (0, 0, 0)) for x in (wa - pitch, wb - wa, tilt - wb))
        return out

    def clip(self, seconds, fn, fps=24):
        n = max(2, round(seconds * fps)) + 1
        times = np.linspace(0, seconds, n)
        frames = [self.solve(*fn(t / seconds)) for t in times]
        tracks = {}
        for name, i in self.index.items():
            if name not in frames[0]:
                continue
            q = np.array([quat(f[name][0]) for f in frames])
            for k in range(1, n):
                if q[k] @ q[k - 1] < 0:
                    q[k] = -q[k]
            tracks[i] = (times, q)
            move = np.array([f[name][1] for f in frames], float)
            if np.abs(move).max() > 1e-6:
                tracks[(i, "translation")] = (times, move + self.offset[name])
        return tracks


def skin(rig, v, claims):
    """`claims` = [(kost, podíl 0..1 na vrchol)]; další v pořadí ubírá předchozím."""
    w = np.zeros((len(v), len(rig.bones)))
    w[:, 0] = 1
    for bone, f in claims:
        f = np.clip(f, 0, 1)[:, None]
        w *= 1 - f
        w[:, rig.index[bone]] += f[:, 0]
    return w


def leg_claims(rig, v, leg, top, knee, ankle, reach, spread=(1.0, 1.0)):
    """Sloup nohy: `top`, `knee`, `ankle` = výšky (od, do) přechodu, `reach` = poloměr (plný, nulový)."""
    out = []
    for side in "LR":
        up, low, pas, _ = rig.legs[f"{leg}.{side}"]
        c = rig.at[low]
        r = np.hypot((v[:, 0] - c[0]) / spread[0], (v[:, 2] - c[2]) / spread[1])
        near = (1 - ss(reach[0], reach[1], r)) * (np.sign(v[:, 0]) == np.sign(c[0]))
        for bone, (hi, lo) in ((up, top), (low, knee), (pas, ankle)):
            out.append((bone, near * (1 - ss(lo, hi, v[:, 1]))))
    return out


TAU = 2 * np.pi
wave = lambda t, n=1, ph=0.0: np.sin(TAU * (n * t + ph))  # noqa: E731


def pulse(t, a, b, soft=0.06):
    """1 mezi `a` a `b`, s měkkým náběhem."""
    return ss(a, a + soft, t) * (1 - ss(b - soft, b, t))


def step(phase, sweep, lift, stance):
    """Noha stojí a rovnoměrně ujíždí dozadu, pak se zvedne a přenese dopředu."""
    p = phase % 1
    if p < stance:
        return sweep * (0.5 - p / stance), 0.0, 0.0
    u = (p - stance) / (1 - stance)
    return sweep * (ss(0, 1, u) - 0.5), lift * np.sin(np.pi * u) ** 1.5, 22 * np.sin(np.pi * u) * (1 - u)


# --- prase a ovečka ------------------------------------------------------------

def quadruped(rig, *, walk, sweep, lift, sink, graze, belly, tail_wag):
    legs = {"Hind.L": 0.0, "Front.L": 0.25, "Hind.R": 0.5, "Front.R": 0.75}
    still = {}

    def ears(a, b=None):
        b = a if b is None else b
        return {"Ear.L": (rot(z=a), (0, 0, 0)), "Ear.R": (rot(z=-b), (0, 0, 0))}

    def go(t):
        nod = 3.0 * wave(t, 2, 0.1)
        pose = {"Body": (rot(x=0.8 * wave(t, 2), z=1.6 * wave(t)), (0, -sink + 0.006 * wave(t, 2, 0.3), 0)),
                "Neck": (rot(x=nod, y=1.5 * wave(t)), (0, 0, 0)), "Head": (rot(x=-nod * 0.4), (0, 0, 0)),
                "Tail": (rot(y=tail_wag * wave(t, 2)), (0, 0, 0)), **ears(5 * wave(t, 2, 0.2))}
        return pose, {k: step(t + ph, sweep, lift, 0.64) for k, ph in legs.items()}

    def idle(t):
        flick = 18 * pulse(t, 0.55, 0.68, 0.03) * wave(t, 12)
        pose = {"Body": (np.eye(3), (0, 0.003 * wave(t, 2) - 0.003, 0)),
                "Neck": (rot(x=2 * wave(t), y=4 * wave(t, 1, 0.2)), (0, 0, 0)),
                "Tail": (rot(y=tail_wag * 1.6 * wave(t, 5) * pulse(t, 0.1, 0.5)), (0, 0, 0)), **ears(flick, 0)}
        return pose, still

    def look(t):
        turn = 26 * (pulse(t, 0.06, 0.42, 0.12) - pulse(t, 0.52, 0.92, 0.12))
        up = -6 * pulse(t, 0.05, 0.93, 0.12)
        pose = {"Body": (np.eye(3), (0, 0.003 * wave(t, 3) - 0.003, 0)), "Neck": (rot(x=up, y=turn * 0.5), (0, 0, 0)),
                "Head": (rot(y=turn * 0.7), (0, 0, 0)), "Tail": (rot(y=tail_wag * wave(t, 4)), (0, 0, 0)),
                **ears(-10 * pulse(t, 0.05, 0.93))}
        return pose, still

    def eat(t):
        chew = wave(t, 4)
        pitch, neck, head, drop = graze
        pose = {"Body": (rot(x=pitch), (0, -drop, 0)),
                "Neck": (rot(x=neck + 2 * wave(t), y=7 * wave(t)), (0, 0, 0)),
                "Head": (rot(x=head + 4 * chew, y=3 * wave(t, 2)), (0, 0, 0)),
                "Tail": (rot(y=tail_wag * 1.4 * wave(t, 3)), (0, 0, 0)), **ears(6 * wave(t, 2))}
        return pose, still

    def lying(u, breath=0.0, doze=0.0):
        """u 0 = stojí, 1 = leží; nejdřív pokrčí přední nohy, pak si sedne zadkem."""
        front, rear = ss(0, 0.6, u), ss(0.35, 1.0, u)
        down = belly * (front + rear) / 2
        pose = {"Body": (rot(x=9 * (front - rear)), (0, -down + 0.004 * breath, 0)),
                "Neck": (rot(x=8 * front - 4 * rear + 26 * doze + breath, y=20 * doze), (0, 0, 0)),
                "Head": (rot(x=14 * doze), (0, 0, 0)), **ears(8 * doze)}
        feet = {f"Front.{s}": (0.10 * front, 0.0, 0.0) for s in "LR"}
        return pose, feet

    def sheet(_t):
        # vzdálenější nohy o kus vedle, ať jsou na papíře vidět všechny čtyři
        return {"Body": (np.eye(3), (0, -sink, 0))}, {f"Front.{FAR}": (0.105, 0.012, 0), f"Hind.{FAR}": (0.105, 0.012, 0)}

    return {"Walk": rig.clip(walk, go), "Idle": rig.clip(4.0, idle), "LookAround": rig.clip(4.6, look),
            "Eating": rig.clip(2.4, eat), "LieDown": rig.clip(2.0, lying),
            "Sleep": rig.clip(4.0, lambda t: lying(1.0, wave(t), 1.0)), "Sheet": rig.clip(1.0, sheet)}


def pig(v):
    x, y, z = v.T
    rig = Rig([("Body", None, (0, .36, -.10)), ("Neck", "Body", (0, .42, .08)), ("Head", "Neck", (0, .47, .18)),
               ("Head_end", "Head", (0, .47, .49)), ("Tail", "Body", (0, .37, -.44)),
               ("Ear.L", "Head", (.11, .61, .23)), ("Ear.R", "Head", (-.11, .61, .23))],
              {"Front": ("Body", (.11, .25, .02), (.11, .13, .035), (.11, .04, .02), (.11, .0, .04)),
               "Hind": ("Body", (.11, .25, -.24), (.11, .13, -.255), (.11, .04, -.24), (.11, .0, -.22))})
    s = z + .53 * (y - .6)
    ear = ss(.09, .14, abs(x)) * ss(.59, .65, y) * ss(.12, .17, z)
    w = skin(rig, v, [("Neck", ss(-.02, .13, s)), ("Head", ss(.05, .20, s)), ("Tail", 1 - ss(-.47, -.43, z)),
                      ("Ear.L", ear * (x > 0)), ("Ear.R", ear * (x < 0)),
                      *leg_claims(rig, v, "Front", (.25, .15), (.17, .09), (.06, .025), (.085, .13)),
                      *leg_claims(rig, v, "Hind", (.25, .15), (.17, .09), (.06, .025), (.085, .13))])
    return rig, w, quadruped(rig, walk=0.95, sweep=.15, lift=.045, sink=.012, graze=(9, 26, 22, .03), belly=.125,
                             tail_wag=16)


def ovecka(v):
    x, y, z = v.T
    rig = Rig([("Body", None, (0, .45, -.12)), ("Neck", "Body", (0, .47, .12)), ("Head", "Neck", (0, .56, .25)),
               ("Head_end", "Head", (0, .5, .49)), ("Tail", "Body", (0, .46, -.46)),
               ("Ear.L", "Head", (.09, .625, .30)), ("Ear.R", "Head", (-.09, .625, .30))],
              {"Front": ("Body", (.09, .33, .09), (.09, .18, .105), (.09, .05, .09), (.09, .0, .11)),
               "Hind": ("Body", (.09, .34, -.32), (.09, .19, -.345), (.09, .05, -.32), (.09, .0, -.29))})
    ear = ss(.095, .125, abs(x)) * ss(.55, .59, y) * ss(.25, .28, z)
    w = skin(rig, v, [("Neck", ss(.05, .22, z)), ("Head", ss(.19, .30, z)), ("Tail", (1 - ss(-.49, -.465, z)) * (y < .47)),
                      ("Ear.L", ear * (x > 0)), ("Ear.R", ear * (x < 0)),
                      *leg_claims(rig, v, "Front", (.32, .20), (.22, .14), (.07, .03), (.08, .14)),
                      *leg_claims(rig, v, "Hind", (.32, .20), (.22, .14), (.07, .03), (.08, .14))])
    return rig, w, quadruped(rig, walk=1.05, sweep=.20, lift=.055, sink=.012, graze=(6, 52, 22, .035), belly=.235,
                             tail_wag=12)


# --- slepice -------------------------------------------------------------------

def hen(v):
    x, y, z = v.T
    rig = Rig([("Body", None, (0, .45, .03)), ("Neck", "Body", (0, .78, .22)), ("Head", "Neck", (0, 1.08, .34)),
               ("Head_end", "Head", (0, 1.1, .5)), ("Tail", "Body", (0, .74, -.28))],
              {"Bird": ("Body", (.12, .32, .10), (.125, .155, .045), (.13, .035, .075), (.14, .0, .17))})
    front = ss(-.02, .12, z)
    toes = [(rig.legs[f"Bird.{s}"][2], (1 - ss(.035, .07, y)) * (np.sign(x) == sx)) for s, sx in (("L", 1), ("R", -1))]
    w = skin(rig, v, [("Neck", ss(.74, .98, y) * front), ("Head", ss(1.02, 1.12, y) * front),
                      ("Tail", (1 - ss(-.40, -.24, z)) * ss(.62, .74, y)),
                      *leg_claims(rig, v, "Bird", (.25, .19), (.17, .13), (.05, .02), (.07, .11)), *toes])

    def bob(t):
        """Hlava při kroku chvíli stojí na místě, pak se vymrští dopředu: -1..1."""
        p = (2 * t) % 1
        return 1 - 2 * p / .7 if p < .7 else -1 + 2 * ss(.7, 1, p)

    def head_at(dz, dy=0.0, nod=0.0, turn=0.0):
        """Posun hlavy o `dz` přes sklon krku, hlava zůstane vodorovně."""
        return {"Neck": (rot(x=dz), (0, dy, 0)), "Head": (rot(x=-dz + nod, y=turn), (0, 0, 0))}

    def go(t):
        feet = {f"Bird.{s}": step(t + ph, .24, .075, .60) for s, ph in (("L", 0.0), ("R", 0.5))}
        feet = {k: (f, l, a * 1.6) for k, (f, l, a) in feet.items()}
        return {"Body": (rot(x=1.5 * wave(t, 2), z=3 * wave(t, 1, .1)), (0, -.012 + .01 * wave(t, 2, .2), 0)),
                **head_at(9 * bob(t + .05)), "Tail": (rot(x=-4 * wave(t, 2)), (0, 0, 0))}, feet

    def idle(t):
        turn = 16 * pulse(t, .12, .38, .03) - 20 * pulse(t, .55, .85, .03)
        return {"Body": (np.eye(3), (0, .004 * wave(t, 2) - .004, 0)), **head_at(2 * wave(t), nod=2 * wave(t, 2), turn=turn),
                "Tail": (rot(x=6 * pulse(t, .42, .5, .02)), (0, 0, 0))}, {}

    def look(t):
        turn = sum(a * pulse(t, p, p + .17, .025) for a, p in ((38, .05), (-30, .24), (-46, .43), (26, .62), (44, .79)))
        return {"Body": (np.eye(3), (0, .004 * wave(t, 3) - .004, 0)),
                **head_at(-6 * pulse(t, .04, .96), dy=.02 * pulse(t, .04, .96), nod=5 * wave(t, 3), turn=turn)}, {}

    def eat(t):
        # tři klovnutí za sebou, mezi nimi se rozhlédne
        peck = sum(pulse(t, p, p + .13, .055) for p in (.06, .22, .38))
        low = max(pulse(t, .0, .60, .10), 0)
        return {"Body": (rot(x=26 * low + 20 * peck), (0, -.02 * low, -.05 * low)),
                "Neck": (rot(x=42 * low + 54 * peck), (0, 0, 0)),
                "Head": (rot(x=-14 * low + 14 * peck, y=22 * pulse(t, .66, .8, .03) - 18 * pulse(t, .82, .97, .03)), (0, 0, 0)),
                "Tail": (rot(x=6 * low), (0, 0, 0))}, {}

    def brood(u, breath=0.0, doze=0.0):
        d = ss(0, 1, u)
        feet = {f"Bird.{s}": (.02 * d, 0, 0) for s in "LR"}
        return {"Body": (rot(x=-3 * d), (0, -.17 * d + .006 * breath, 0)),
                "Neck": (rot(x=-16 * d + 6 * doze + breath, y=0), (0, -.05 * d - .05 * doze, -.02 * d)),
                "Head": (rot(x=14 * d + 22 * doze, y=14 * doze), (0, 0, 0))}, feet

    def sheet(_t):
        return {}, {f"Bird.{FAR}": (.13, .02, 0)}

    return rig, w, {"Walk": rig.clip(.85, go), "Idle": rig.clip(4.0, idle), "LookAround": rig.clip(4.0, look),
                    "Eating": rig.clip(3.0, eat), "LieDown": rig.clip(1.6, brood),
                    "Sleep": rig.clip(4.0, lambda t: brood(1.0, wave(t), 1.0)), "Sheet": rig.clip(1.0, sheet)}


# --- králík --------------------------------------------------------------------

def rabbit(v):
    x, y, z = v.T
    ears = [(f"Ear{k}.{s}", f"Ear1.{s}" if k == 2 else "Head", (sx * px, py, pz))
            for s, sx in (("L", 1), ("R", -1)) for k, (px, py, pz) in ((1, (.045, .62, .22)), (2, (.06, .74, .20)))]
    rig = Rig([("Body", None, (0, .26, -.20)), ("Chest", "Body", (0, .30, .02)), ("Neck", "Chest", (0, .40, .18)),
               ("Head", "Neck", (0, .47, .24)), ("Head_end", "Head", (0, .44, .5)), ("Tail", "Body", (0, .17, -.39)), *ears],
              {"Hind": ("Body", (.13, .20, -.19), (.15, .14, -.08), (.14, .045, -.24), (.13, .0, -.07)),
               "Front": ("Chest", (.08, .24, .13), (.08, .14, .10), (.08, .045, .20), (.08, .0, .32))})
    s = z + .4 * (y - .45)
    claims = [("Chest", ss(-.08, .12, z)), ("Neck", ss(.12, .24, s)), ("Head", ss(.18, .30, s)),
              ("Tail", 1 - ss(-.42, -.38, z))]
    for side, sx in (("L", 1), ("R", -1)):
        mine = np.sign(x) == sx
        claims += [(f"Ear1.{side}", ss(.595, .655, y) * mine), (f"Ear2.{side}", ss(.69, .79, y) * mine)]
        up, low, pas, _ = rig.legs[f"Hind.{side}"]
        back = (1 - ss(-.05, .0, z)) * ss(-.40, -.33, z) * mine
        claims += [(up, ss(.10, .17, abs(x)) * (1 - ss(.20, .34, y)) * back * .85),
                   (low, ss(.04, .10, abs(x)) * (1 - ss(.06, .13, y)) * back),
                   (pas, ss(.03, .07, abs(x)) * (1 - ss(.045, .08, y)) * back)]
        up, low, pas, _ = rig.legs[f"Front.{side}"]
        fore = ss(.02, .08, z) * mine
        claims += [(up, ss(.0, .05, abs(x)) * (1 - ss(.13, .22, y)) * fore), (low, ss(.0, .04, abs(x)) * (1 - ss(.07, .13, y)) * fore),
                   (pas, (1 - ss(.04, .075, y)) * ss(.14, .20, z) * mine)]
    w = skin(rig, v, claims)

    def ear(back=0.0, tip=0.0, side=0.0, twist=0.0):
        return {f"Ear{k}.{s}": (rot(x=-(back if k == 1 else tip) - (twist if s == "L" else 0), z=-sx * side * (k == 1)), (0, 0, 0))
                for s, sx in (("L", 1), ("R", -1)) for k in (1, 2)}

    def hop(t):
        """Odraz zadníma (0–0,30), let, dopad na přední (0,50–0,80), zadní se přitáhnou."""
        def foot(on, ahead, lift, tilt):
            p = (t - on) % 1
            if p < .30:
                return ahead - .27 * p / .30, 0.0, tilt * ss(.14, .30, p)
            u = (p - .30) / .70
            return ahead - .27 * (1 - ss(0, 1, u)), lift * np.sin(np.pi * u) ** .8, tilt * (1 - ss(0, .45, u))
        up = .11 * np.sin(np.pi * np.clip((t - .24) / .42, 0, 1)) ** 1.3
        nose = -11 * pulse(t, .10, .50, .18) + 9 * pulse(t, .48, .86, .16)
        curl = 12 * (1 - pulse(t, .16, .62, .16)) - 5
        lag = 12 * wave(t, 1, -.25)
        pose = {"Body": (rot(x=nose - curl * .4), (0, up - .012, 0)), "Chest": (rot(x=curl), (0, 0, 0)),
                "Neck": (rot(x=-nose * .6 - curl * .5), (0, 0, 0)), "Head": (rot(x=-nose * .3), (0, 0, 0)),
                "Tail": (rot(x=8 * wave(t)), (0, 0, 0)), **ear(10 + lag, 6 + lag)}
        feet = {f"Hind.{s}": foot(0, .13, .07, 26) for s in "LR"}
        feet.update({"Front.L": foot(.48, .11, .09, 20), "Front.R": foot(.52, .11, .09, 20)})
        return pose, feet

    def idle(t):
        sniff = 1.6 * wave(t, 14) * (.4 + .6 * pulse(t, .1, .7, .1))
        return {"Body": (np.eye(3), (0, .004 * wave(t, 3) - .004, 0)), "Neck": (rot(x=2 * wave(t), y=5 * wave(t)), (0, 0, 0)),
                "Head": (rot(x=sniff), (0, 0, 0)), **ear(3 * wave(t), 0, twist=22 * pulse(t, .72, .86, .04))}, {}

    def look(t):
        turn = 32 * (pulse(t, .06, .40, .08) - pulse(t, .50, .92, .08))
        return {"Body": (np.eye(3), (0, .004 * wave(t, 4) - .004, 0)), "Neck": (rot(x=-8 * pulse(t, .04, .95), y=turn * .4), (0, 0, 0)),
                "Head": (rot(x=1.2 * wave(t, 14), y=turn * .7), (0, 0, 0)), **ear(-6 * pulse(t, .04, .95), 0, twist=.4 * turn)}, {}

    def eat(t):
        return {"Body": (rot(x=3), (0, -.006, 0)), "Chest": (rot(x=9), (0, 0, 0)), "Neck": (rot(x=26 + 2 * wave(t)), (0, -.02, .02)),
                "Head": (rot(x=24 + 3 * wave(t, 8), y=5 * wave(t)), (0, 0, 0)), **ear(58, 10 + 3 * wave(t, 2))}, {}

    def begging(u):
        """Panáčkuje: sedne na zadní a zvedne přední."""
        d, paws = ss(0, 1, u), ss(.1, .6, u)
        pose = {"Body": (rot(x=-38 * d), (0, .03 * d, .02 * d)), "Chest": (rot(x=-12 * d), (0, 0, 0)),
                "Neck": (rot(x=26 * d), (0, 0, 0)), "Head": (rot(x=18 * d), (0, 0, 0)), "Tail": (rot(x=30 * d), (0, 0, 0)), **ear(-4 * d)}
        for s in "LR":
            pose[f"FrontUpper.{s}"] = (rot(x=20 * paws), (0, 0, 0))
            pose[f"FrontLower.{s}"] = (rot(x=30 * paws), (0, 0, 0))
            pose[f"FrontPastern.{s}"] = (rot(x=35 * paws), (0, 0, 0))
        return pose, {"Front.L": None, "Front.R": None}

    def lying(u, breath=0.0, doze=0.0):
        d = ss(0, 1, u)
        feet = {f"Front.{s}": (.05 * d, 0, 0) for s in "LR"}
        return {"Body": (np.eye(3), (0, -.016 * d + .004 * breath, 0)), "Chest": (rot(x=11 * d), (0, 0, 0)),
                "Neck": (rot(x=2 * d + 14 * doze + breath), (0, -.02 * doze, 0)), "Head": (rot(x=4 * doze), (0, 0, 0)),
                **ear(30 * d + 32 * doze, 14 * d)}, feet

    def sheet(_t):
        return {f"Ear1.{FAR}": (rot(x=17), (0, 0, 0))}, {}

    return rig, w, {"Walk": rig.clip(.72, hop, fps=36), "Idle": rig.clip(4.0, idle), "LookAround": rig.clip(4.0, look),
                    "Eating": rig.clip(2.4, eat), "Sit": rig.clip(1.0, begging), "LieDown": rig.clip(1.4, lying),
                    "Sleep": rig.clip(4.0, lambda t: lying(1.0, wave(t), 1.0)), "Sheet": rig.clip(1.0, sheet)}


ANIMALS = {"pig": pig, "ovecka": ovecka, "hen": hen, "rabbit": rabbit}


def build(key):
    m = Model(DST / f"{key}_tvar.glb")
    _, first, inv = np.unique(np.round(m.positions * 1e5).astype(int), axis=0, return_index=True, return_inverse=True)
    v, t = m.positions[first], inv.reshape(-1)[m.indices]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    rig, w, clips = ANIMALS[key](v)
    near = np.zeros_like(w)                    # přechody vah rozetřít po povrchu, ať se kůže neláme
    edges = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0)
    count = np.bincount(edges.reshape(-1), minlength=len(v))[:, None]
    for _ in range(2):
        near[:] = 0
        np.add.at(near, edges[:, 0], w[edges[:, 1]])
        np.add.at(near, edges[:, 1], w[edges[:, 0]])
        w = (w + near / np.maximum(count, 1)) / 2
    j, w = top4(w)
    skeleton = [(n, rig.index[p] if p else -1, rig.offset[n]) for n, p, _ in rig.bones]
    out = DST / f"{key}.glb"
    write_skinned(out, verts=v, normals=vertex_normals(v, t), tris=t, tri_group=np.zeros(len(t), int),
                  colours=[[.8, .7, .6]], names=["Telo"], joints=j, weights=w, skeleton=skeleton, clips=clips)
    print(f"{out.name}: {len(t)} trojúhelníků, {out.stat().st_size // 1024} kB, klipy {', '.join(clips)}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("keys", nargs="*", default=list(SHAPES))
    ap.add_argument("--shape", action="store_true", help="znovu vyrobit tvar ze zdroje")
    args = ap.parse_args()
    for key in args.keys or SHAPES:
        if args.shape or not (DST / f"{key}_tvar.glb").exists():
            melt(key)
        build(key)


if __name__ == "__main__":
    main()
