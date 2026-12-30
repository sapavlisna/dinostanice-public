"""Postaví obyvatele scény Vesmír.

    python tools/make_space.py              # všechny
    python tools/make_space.py ufo hvezda

    planeta       planeta s prstencem       satelit    družice se solárními panely
    kometa        hořící koule s ohonem      ufo        létající talíř s kupolí
    mimozemstan   tříoký mimozemšťan         kosmonaut  kosmonaut ve skafandru
    hvezda        usměvavá hvězdička

Kreslí se zepředu. V tomhle souboru se počítá v souřadnicích listu — h doprava, v nahoru,
d k divákovi — a teprve `write` je přehodí do os modelu (+Z doprava, +Y nahoru, −X k divákovi),
aby seděl výchozí bokorys předlohy. Oblá těla jsou hladce slité koule a kužely
(vzdálenostní pole + marching cubes, scikit-image), technika je z rotačních ploch a desek.

Klipy: `Sheet` klidová póza předlohy, `Fly` vznášení, `Wave` mávání nebo jiný kousek.
Po vytištění listů tvary neměnit.
"""
import sys
from pathlib import Path

import numpy as np
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from dinostanice.glbexport import write_skinned  # noqa: E402
from make_bird import _orient, axis_quat, ellipsoid  # noqa: E402
from make_rocket import lathe  # noqa: E402

OUT = ROOT / "data/models_src"
SKIN, DARK, SHINE = range(3)
NAMES = ["Telo", "Vnitrek", "Odlesk"]          # Vnitrek a Odlesk mají ve scéně vlastní barvu
COLOURS = [[0.8, 0.82, 0.88], [0.05, 0.05, 0.08], [1.0, 1.0, 1.0]]
W = 2 * np.pi


# ------------------------------------------------------------------ vzdálenostní pole

def sm(a, b, k):
    """Hladké sjednocení."""
    u = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - u) + a * u - k * u * (1 - u)


def ball(p, c, r):
    r = np.asarray(r, float) * np.ones(3)
    q = (p - np.asarray(c, float)) / r
    n = np.linalg.norm(q, axis=-1)
    return n * (n - 1) / np.maximum(np.linalg.norm(q / r, axis=-1), 1e-9)


def limb(p, a, b, ra, rb):
    """Kužel s kulatými konci."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - (ra + (rb - ra) * t)


def chain(p, pts, k=0.02):
    out = None
    for (a, ra), (b, rb) in zip(pts, pts[1:]):
        q = limb(p, a, b, ra, rb)
        out = q if out is None else sm(out, q, k)
    return out


def box(p, c, half, r):
    q = np.abs(p - np.asarray(c, float)) - (np.asarray(half, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r


def surface(field, lo, hi, step=0.03):
    """Povrch pole f(p) = 0; normály z gradientu pole."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.ceil((hi - lo) / step).astype(int) + 1
    axes = [lo[i] + np.arange(n[i]) * step for i in range(3)]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    v, t, _, _ = marching_cubes(field(grid), 0.0)
    v = v * step + lo
    e = step * 0.5
    g = np.stack([field(v + d) - field(v - d) for d in np.eye(3) * e], -1)
    g /= np.linalg.norm(g, axis=1)[:, None] + 1e-12
    return v, g, _orient(v, g, t)


def relax(shape, rounds):
    """Uhladí hřebeny: vrcholy se posunou k průměru sousedů."""
    v, n, t = shape
    e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    e = np.unique(np.sort(np.vstack([e, e[:, ::-1]]), 1), axis=0)
    count = np.bincount(e.ravel(), minlength=len(v))[:, None]
    for _ in range(rounds):
        for q in (0.55, -0.50):                      # druhý krok vrací objem
            near = np.zeros_like(v)
            np.add.at(near, e[:, 0], v[e[:, 1]])
            np.add.at(near, e[:, 1], v[e[:, 0]])
            v = v + q * (near / count - v)
    face = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    m = np.zeros_like(v)
    for i in range(3):
        np.add.at(m, t[:, i], face)
    m /= np.linalg.norm(m, axis=1)[:, None] + 1e-12
    return v, m * np.sign((m * n).sum(1))[:, None], t


def rot(axis, deg):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    k = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer(a, a)


def slab(half, r, n=5):
    """Kvádr se zaoblenými hranami (h, v, d)."""
    v, m, t = [], [], []
    for ax in range(3):
        for sg in (-1, 1):
            o = [i for i in range(3) if i != ax]
            u = np.linspace(-1, 1, 2 * n)
            at = len(v)
            for i in range(2 * n):
                for j in range(2 * n):
                    q = np.zeros(3)
                    q[ax] = sg
                    q[o[0]], q[o[1]] = np.tan(u[i] * np.pi / 4), np.tan(u[j] * np.pi / 4)
                    d = q / np.linalg.norm(q)
                    s = np.array([sg if k == ax else (1 if u[i if k == o[0] else j] > 0 else -1) for k in range(3)])
                    v.append(s * (np.asarray(half) - r) + d * r)
                    m.append(d)
            for i in range(2 * n - 1):
                for j in range(2 * n - 1):
                    a = at + i * 2 * n + j
                    t += [[a, a + 1, a + 2 * n], [a + 1, a + 2 * n + 1, a + 2 * n]]
    v, m = np.array(v), np.array(m)
    return v, m, _orient(v, m, np.array(t))


def arc(centre, big, small, a0, a1, d, bend=0.0, nu=26, nv=10):
    """Oblouček (úsměv) v rovině listu; konce kulaté."""
    v, m, t = [], [], []
    for i in range(nu):
        a = a0 + (a1 - a0) * i / (nu - 1)
        out = np.array([np.cos(a), np.sin(a), 0])
        s = small * np.sqrt(max(0.02, 1 - (2 * i / (nu - 1) - 1) ** 6))
        z = d - bend * (np.cos(a) ** 2)
        for k in range(nv):
            b = W * k / nv
            q = out * np.cos(b) + np.array([0, 0, 1]) * np.sin(b)
            v.append(np.array([*centre, 0]) + out * big + np.array([0, 0, z]) + q * s)
            m.append(q)
    for i in range(nu - 1):
        for k in range(nv):
            a, b, q = i * nv + k, (i + 1) * nv + k, (k + 1) % nv
            t += [[a, b, i * nv + q], [b, (i + 1) * nv + q, i * nv + q]]
    v, m = np.array(v), np.array(m)
    return v, m, _orient(v, m, np.array(t))


class Body:
    """Díly tvora; `bones` = [(jméno, rodič, bod)], kost 0 je celé tělo."""

    def __init__(self, bones):
        self.bones, self.parts = bones, []

    def add(self, shape, group=SKIN, bone=0, turn=None, at=None):
        v, n, t = shape
        if turn is not None:
            v, n = v @ turn.T, n @ turn.T
        if at is not None:
            v = v + np.asarray(at, float)
        if not callable(bone):
            w = np.zeros((len(v), len(self.bones)))
            w[:, bone] = 1
        else:
            w = bone(v)
        self.parts.append((v, n, t, group, w))

    def soft(self, segments, sharp=5):
        """Váhy podle vzdálenosti od úseček kostí: {kost: (a, b, poloměr)}."""
        def weigh(v):
            w = np.zeros((len(v), len(self.bones)))
            for bone, (a, b, r) in segments.items():
                w[:, bone] = 1 / np.maximum(limb(v, a, b, 0, 0) / r, 0.05) ** sharp
            return w / w.sum(1)[:, None]
        return weigh

    def eye(self, c, r, bone=0, pupil=0.52, look=(0, 0)):
        """Bílé oko s černou zorničkou a odleskem."""
        c = np.asarray(c, float)
        self.add(ellipsoid(c, (r, r, r * 0.6), nu=26, nv=17), SHINE, bone)
        self.dot(c + [look[0] * r, look[1] * r, r * 0.42], r * pupil, bone)

    def dot(self, c, r, bone=0, tall=1.0):
        """Černá zornička s odleskem."""
        c = np.asarray(c, float)
        self.add(ellipsoid(c, (r, r * tall, r * 0.45), nu=22, nv=15), DARK, bone)
        self.add(ellipsoid(c + [r * 0.32, r * 0.36 * tall, r * 0.36], (r * 0.26, r * 0.26, r * 0.14), nu=12, nv=9), SHINE, bone)

    def write(self, key, clips):
        at, V, N, T, G, J, WT = 0, [], [], [], [], [], []
        for v, n, t, g, w in self.parts:
            order = np.argsort(-w, 1)[:, :4]
            top = np.take_along_axis(w, order, 1)
            if order.shape[1] < 4:
                pad = 4 - order.shape[1]
                order, top = np.pad(order, ((0, 0), (0, pad))), np.pad(top, ((0, 0), (0, pad)))
            V.append(v), N.append(n / np.linalg.norm(n, axis=1)[:, None]), T.append(t + at)
            G.append(np.full(len(t), g, np.int32)), J.append(order.astype(np.uint8)), WT.append(top / top.sum(1)[:, None])
            at += len(v)
        axes = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)      # h → +Z, v → +Y, d → −X
        verts, normals = np.vstack(V) @ axes, np.vstack(N) @ axes
        tris = _orient(verts, normals, np.vstack(T))
        points = [np.asarray(b[2], float) @ axes for b in self.bones]
        skeleton = [(name, parent, tuple(points[i] - (points[parent] if parent >= 0 else 0)))
                    for i, (name, parent, _) in enumerate(self.bones)]
        turned = {}
        for name, tracks in clips.items():
            turned[name] = {}
            for track, (times, values) in tracks.items():
                values = np.asarray(values, float)
                kind = track[1] if isinstance(track, tuple) else "rotation"
                if kind == "rotation":
                    values = np.hstack([values[:, :3] @ axes, values[:, 3:]])
                elif kind == "scale":
                    values = values[:, [2, 1, 0]]
                else:
                    bone = track[0]
                    values = values @ axes + skeleton[bone][2]
                turned[name][track] = (times, values)
        dst = OUT / f"{key}.glb"
        write_skinned(dst, verts=verts, normals=normals, tris=tris, tri_group=np.concatenate(G), colours=COLOURS,
                      joints=np.vstack(J), weights=np.vstack(WT).astype(np.float32), names=NAMES, skeleton=skeleton, clips=turned)
        size = np.ptp(verts, axis=0)
        print(f"{dst.name:18} {dst.stat().st_size // 1024:5} kB, {len(verts)} vrcholů, {len(tris)} ploch, {size[2]:.2f} × {size[1]:.2f}")


# ------------------------------------------------------------------ klipy

def turns(period, axis, fn, frames=25):
    t = np.linspace(0, period, frames)
    return t, np.array([axis_quat(axis, np.radians(fn(x / period))) for x in t])


def scales(period, fn, frames=25):
    t = np.linspace(0, period, frames)
    k = np.array([fn(x / period) for x in t])
    return t, np.stack([k ** -0.5, k, k ** -0.5], 1)


def swing(deg, phase=0.0, n=1, mid=0.0):
    return lambda u: mid + deg * np.sin(W * (n * u + phase))


ROLL, NOD, YAW = (0, 0, 1), (1, 0, 0), (0, 1, 0)       # kladný ROLL naklání proti hodinám
STILL = {0: (np.array([0.0, 1.0]), np.tile([0.0, 0, 0, 1], (2, 1)))}


# ------------------------------------------------------------------ tvorové

def planeta():
    k = Body([("Body", -1, (0, 0, 0)), ("Ring", 0, (0, 0, 0))])
    k.add(ellipsoid((0, 0, 0), (0.72, 0.72, 0.72), nu=56, nv=37))
    tilt = rot(ROLL, 14) @ rot(NOD, 25)
    prof = [(0.93, -0.014), (1.0, -0.026), (1.12, -0.030), (1.30, -0.026), (1.345, -0.012), (1.352, 0.0),
            (1.345, 0.012), (1.30, 0.026), (1.12, 0.030), (1.0, 0.026), (0.93, 0.014), (0.922, 0.0), (0.93, -0.014)]
    v, n, t = lathe(prof, 90)
    # vnější normály profilu míří od osy; vnitřní hrana a vršek se spočítají z tvaru
    flat = np.abs(v[:, 1]) > 0.013
    n = np.where(flat[:, None], np.stack([0 * v[:, 0], np.sign(v[:, 1]), 0 * v[:, 0]], 1), n)
    inner = np.hypot(v[:, 0], v[:, 2]) < 0.95
    n[inner & ~flat] *= -1
    k.add((v, n, _orient(v, n, t)), SKIN, 1, tilt)
    k.write("planeta", {"Sheet": STILL,
                        "Fly": {0: turns(6, YAW, swing(9)), 1: turns(6, ROLL, swing(2.5))},
                        "Wave": {0: turns(1.6, ROLL, swing(9)), 1: turns(1.6, ROLL, swing(-13)),
                                 (0, "scale"): scales(1.6, lambda u: 1 + 0.05 * np.sin(W * 2 * u))}})


def hvezda():
    k = Body([("Body", -1, (0, 0, 0)), *[(f"Tip{i}", 0, (0.45 * np.cos(a), 0.45 * np.sin(a), 0))
                                         for i, a in enumerate(np.pi / 2 + np.arange(5) * W / 5)]])

    def flat(p):
        """Obrys: pět kulatých cípů slitých dohromady."""
        out = np.linalg.norm(p[..., :2], axis=-1) - 0.44
        q = p.copy()
        q[..., 2] = 0
        for a in np.pi / 2 + np.arange(5) * W / 5:
            c = np.array([np.cos(a), np.sin(a), 0])
            out = sm(out, limb(q, c * 0.25, c * 0.90, 0.33, 0.115), 0.05)
        return out

    def field(p):
        s = np.clip(-flat(p), -1, 0.46)
        return (p[..., 2] ** 2 - 0.30 * s * (1 - 0.35 * s / 0.46)) / 0.6
    seg = {0: ((-0.1, 0, 0), (0.1, 0, 0), 0.42)}
    for i, a in enumerate(np.pi / 2 + np.arange(5) * W / 5):
        c = np.array([np.cos(a), np.sin(a), 0])
        seg[1 + i] = (c * 0.6, c * 0.95, 0.2)
    k.add(relax(surface(field, (-1.15, -1.1, -0.5), (1.15, 1.15, 0.5), 0.034), 14), SKIN, k.soft(seg))
    for s in (-1, 1):
        k.dot((s * 0.165, 0.10, 0.305), 0.075, tall=1.35)
    k.add(arc((0, -0.02), 0.155, 0.019, np.radians(205), np.radians(335), 0.315, 0.03), DARK)
    fly = {0: turns(5, ROLL, swing(5)), (0, "scale"): scales(2.5, lambda u: 1 + 0.03 * np.sin(W * u))}
    wave = {0: turns(1.2, ROLL, swing(10)), (0, "scale"): scales(1.2, lambda u: 1 + 0.10 * np.sin(W * 2 * u))}
    for i in range(5):
        fly[1 + i] = turns(2.5, ROLL, swing(6, i / 5))
        wave[1 + i] = turns(1.2, ROLL, swing(16 if i in (1, 4) else 8, 0 if i < 3 else 0.5, 2))
    k.write("hvezda", {"Sheet": STILL, "Fly": fly, "Wave": wave})


def kometa():
    """Hlava vpravo, za ní pět plamenných jazyků."""
    k = Body([("Body", -1, (0.72, 0, 0)), ("Tail1", 0, (0.20, 0, 0)), ("Tail2", 1, (-0.35, 0, 0)), ("Tail3", 2, (-0.90, 0, 0))])
    tongues = [((0.62, 0.0), (-0.40, 0.03), (-1.55, 0.0), 0.40, 0.23),
               ((0.60, 0.22), (-0.15, 0.36), (-1.12, 0.40), 0.30, 0.17),
               ((0.60, -0.22), (-0.15, -0.34), (-1.18, -0.37), 0.30, 0.17),
               ((0.66, 0.34), (0.15, 0.56), (-0.52, 0.72), 0.20, 0.12),
               ((0.66, -0.34), (0.15, -0.54), (-0.58, -0.70), 0.20, 0.12)]

    def field(p):
        q = p * [1, 1, 1.35]                  # ohon je zploštělý
        out = None
        for a, b, c, ra, rb in tongues:
            f = chain(q, [((*a, 0), ra), ((*b, 0), rb), ((*c, 0), 0.036)], 0.05)
            out = f if out is None else sm(out, f, 0.035)
        return sm(out, ball(p, (0.72, 0, 0.02), 0.50), 0.05)
    seg = {0: ((0.6, 0, 0), (0.95, 0, 0), 0.45), 1: ((0.05, 0, 0), (-0.05, 0, 0), 0.5),
           2: ((-0.55, 0, 0), (-0.6, 0, 0), 0.5), 3: ((-1.2, 0, 0), (-1.5, 0, 0), 0.5)}
    k.add(relax(surface(field, (-1.7, -0.9, -0.62), (1.3, 0.9, 0.62), 0.036), 4), SKIN, k.soft(seg, 4))
    for c, r in (((0.70, 0.13, 0.475), 0.074), ((1.0, 0.13, 0.385), 0.066)):
        k.dot(c, r, tall=1.35)
    v, n, t = arc((0.86, -0.02), 0.15, 0.019, np.radians(200), np.radians(340), 0.0)
    v[:, 2] += np.sqrt(np.maximum(0.05, 0.25 - (v[:, 0] - 0.72) ** 2 - v[:, 1] ** 2)) + 0.025
    k.add((v, n, t), DARK)
    k.write("kometa", {"Sheet": STILL,
                       "Fly": {0: turns(1.6, ROLL, swing(2)), **{i: turns(1.6, ROLL, swing(5 + i, -i * 0.17)) for i in (1, 2, 3)}},
                       "Wave": {0: turns(0.8, ROLL, swing(6)), **{i: turns(0.8, ROLL, swing(9 + i, -i * 0.17)) for i in (1, 2, 3)}}})


def ufo():
    k = Body([("Body", -1, (0, 0, 0)), ("Dome", 0, (0, 0.17, 0)), ("Antenna", 1, (0, 0.66, 0)),
              *[(f"Leg{i}", 0, (x, -0.22, 0)) for i, x in enumerate((-0.42, 0.42))]])
    hull = [(0.003, -0.300), (0.28, -0.290), (0.34, -0.265), (0.42, -0.225), (0.70, -0.150), (0.96, -0.080), (1.060, -0.045), (1.095, 0.0),
            (1.060, 0.045), (0.96, 0.075), (0.74, 0.130), (0.56, 0.185), (0.500, 0.215), (0.490, 0.230), (0.44, 0.232)]
    k.add(lathe(hull, 72))
    dome = [(0.455 * np.cos(a) ** 0.92, 0.225 + 0.47 * np.sin(a)) for a in np.linspace(0, np.pi / 2 - 0.02, 16)]
    k.add(lathe(dome, 56), SKIN, 1)
    for x in (-0.085, 0.085):                 # pasažér: obrys si dítě vybarví, oči a úsměv jsou hotové
        k.dot((x, 0.43, 0.402), 0.040, 1, 1.35)
    k.add(arc((0, 0.365), 0.062, 0.010, np.radians(205), np.radians(335), 0.434, 0.012), DARK, 1)
    k.add(lathe([(0.470, 0.195), (0.525, 0.205), (0.540, 0.232), (0.525, 0.258), (0.455, 0.266)], 56))
    k.add(lathe([(0.022, 0.685), (0.018, 0.86)], 14), SKIN, 2)
    k.add(ellipsoid((0, 0.90, 0), (0.062, 0.062, 0.062), nu=22, nv=15), SKIN, 2)
    for i in range(14):                       # světla po obvodu
        a = np.pi / 2 + i * W / 14
        k.add(ellipsoid((0.80 * np.cos(a), 0.105, 0.80 * np.sin(a)), (0.078, 0.070, 0.078), nu=20, nv=13))
    for i, s in enumerate((-1, 1)):
        k.add(surface(lambda p, s=s: limb(p, (s * 0.40, -0.20, 0), (s * 0.60, -0.47, 0), 0.042, 0.034), (s * 0.5 - 0.3, -0.6, -0.1), (s * 0.5 + 0.3, -0.1, 0.1), 0.025), SKIN, 3 + i)
        k.add(ellipsoid((s * 0.62, -0.495, 0.02), (0.125, 0.048, 0.10), nu=24, nv=13), SKIN, 3 + i)
    k.write("ufo", {"Sheet": STILL,
                    "Fly": {0: turns(3, ROLL, swing(3)), 2: turns(1.5, ROLL, swing(12)), 3: turns(3, ROLL, swing(4)), 4: turns(3, ROLL, swing(4))},
                    "Wave": {0: turns(1.2, ROLL, swing(12)), 1: (np.linspace(0, 1.2, 25), np.tile([0.0, 0, 0, 1], (25, 1))),
                             (1, "scale"): scales(1.2, lambda u: 1 + 0.10 * np.sin(W * 2 * u)), 2: turns(1.2, ROLL, swing(28, 0, 2)),
                             3: turns(1.2, ROLL, swing(10, 0, 2)), 4: turns(1.2, ROLL, swing(-10, 0, 2))}})


def satelit():
    k = Body([("Body", -1, (0, 0, 0)), ("PanelL", 0, (-0.36, 0, 0)), ("PanelR", 0, (0.36, 0, 0)), ("Dish", 0, (0.0, 0.42, 0)), ("Antenna", 0, (-0.2, 0.36, 0))])
    k.add(slab((0.36, 0.38, 0.30), 0.05))
    k.add(slab((0.30, 0.050, 0.25), 0.03), at=(0, 0.42, 0))
    k.add(slab((0.27, 0.045, 0.22), 0.03), at=(0, -0.42, 0))
    k.add(lathe([(0.075, -0.45), (0.10, -0.50), (0.155, -0.60), (0.150, -0.612), (0.11, -0.59)], 30))
    turn = rot(NOD, 90)
    k.add(lathe([(0.150, 0.0), (0.150, 0.045), (0.122, 0.060), (0.110, 0.045), (0.003, 0.040)], 36), SKIN, 0, turn, (0, 0.02, 0.29))      # objektiv
    k.add(ellipsoid((0, 0.02, 0.335), (0.108, 0.108, 0.045), nu=28, nv=15))
    k.add(ellipsoid((0.036, 0.062, 0.372), (0.026, 0.026, 0.012), nu=12, nv=9), SHINE)
    for i, s in enumerate((-1, 1)):
        k.add(lathe([(0.032, 0.0), (0.032, 0.22)], 16), SKIN, 1 + i, rot(ROLL, -90 * s), (s * 0.34, 0, 0))
        k.add(slab((0.415, 0.30, 0.026), 0.02), SKIN, 1 + i, at=(s * 0.95, 0, 0))
        k.add(slab((0.030, 0.33, 0.040), 0.02), SKIN, 1 + i, at=(s * 0.55, 0, 0))
    bowl = [(0.003, 0.0), (0.10, 0.012), (0.20, 0.052), (0.285, 0.118), (0.296, 0.125), (0.290, 0.136), (0.20, 0.076), (0.10, 0.036), (0.003, 0.024)]
    v, n, t = lathe(bowl, 44)
    top = len(v) - 44 * 4
    n[top:] = np.where(n[top:, 1:2] < 0, -n[top:], n[top:])
    aim = rot(YAW, 0) @ rot(ROLL, -28) @ rot(NOD, 52)
    k.add((v, n, _orient(v, n, t)), SKIN, 3, aim, (0.10, 0.62, 0.02))
    stick = lambda a, b, ra, rb, bone: k.add(surface(lambda p: limb(p, a, b, ra, rb), np.minimum(a, b) - 0.08, np.maximum(a, b) + 0.08, 0.02), SKIN, bone)
    stick(np.array([0.05, 0.42, 0.0]), np.array([0.09, 0.62, 0.0]), 0.034, 0.030, 3)
    tip = np.array([0.10, 0.62, 0.02]) + aim @ np.array([0, 0.20, 0])
    stick(np.array([0.10, 0.62, 0.02]) + aim @ np.array([0, 0.02, 0]), tip, 0.016, 0.014, 3)
    k.add(ellipsoid(tip, (0.040, 0.040, 0.040), nu=18, nv=11), SKIN, 3)
    stick(np.array([-0.20, 0.42, 0.0]), np.array([-0.34, 0.80, 0.0]), 0.018, 0.014, 4)
    k.add(ellipsoid((-0.35, 0.83, 0), (0.048, 0.048, 0.048), nu=18, nv=11), SKIN, 4)
    k.write("satelit", {"Sheet": STILL,
                        "Fly": {0: turns(6, ROLL, swing(3)), 1: turns(6, NOD, swing(14)), 2: turns(6, NOD, swing(14)), 3: turns(6, ROLL, swing(8, 0.2))},
                        "Wave": {0: turns(1.4, ROLL, swing(6)), 1: turns(1.4, ROLL, swing(12, 0, 2)), 2: turns(1.4, ROLL, swing(-12, 0, 2)),
                                 3: turns(1.4, ROLL, swing(16, 0, 2)), 4: turns(1.4, ROLL, swing(18, 0, 2))}})


def figure_clips(arm=(14, 10), leg=9, head=5, extra=None):
    """Vznášení a mávání postavy; kosti 1 hlava, 2–3 levá paže, 4–5 pravá, 6–7 nohy."""
    p = 4.0
    fly = {0: turns(p, ROLL, swing(3)), 1: turns(p, ROLL, swing(head, 0.25)),
           2: turns(p, ROLL, swing(arm[0], 0.1)), 3: turns(p, ROLL, swing(arm[1], 0.3)),
           4: turns(p, ROLL, swing(-arm[0], 0.2)), 5: turns(p, ROLL, swing(-arm[1], 0.4)),
           6: turns(p, ROLL, swing(leg, 0.0)), 7: turns(p, ROLL, swing(leg, 0.4))}
    q = 1.6
    wave = {0: turns(q, ROLL, swing(4)), 1: turns(q, ROLL, swing(-8)), 2: turns(q, ROLL, swing(10)), 3: turns(q, ROLL, swing(8, 0.2)),
            4: turns(q, ROLL, swing(10, 0, 2, -8)), 5: turns(q, ROLL, swing(22, 0.1, 2, -4)),
            6: turns(q, ROLL, swing(6)), 7: turns(q, ROLL, swing(6))}
    for b in extra or []:
        fly[b], wave[b] = turns(p, ROLL, swing(9, 0.13 * b, 2)), turns(q, ROLL, swing(20, 0.13 * b, 2))
    return {"Sheet": STILL, "Fly": fly, "Wave": wave}


def mimozemstan():
    k = Body([("Body", -1, (0, -0.32, 0)), ("Head", 0, (0, 0.06, 0)), ("ArmL", 0, (-0.27, -0.10, 0)), ("HandL", 2, (-0.60, -0.30, 0)),
              ("ArmR", 0, (0.27, -0.10, 0)), ("HandR", 4, (0.62, 0.02, 0)), ("LegL", 0, (-0.16, -0.62, 0)), ("LegR", 0, (0.16, -0.62, 0)),
              ("FeelL", 1, (-0.24, 0.86, 0)), ("FeelR", 1, (0.24, 0.86, 0))])

    def hand(p, wrist, out):
        f = ball(p, wrist, (0.092, 0.092, 0.080))
        for a in (-48, 0, 48):
            d = rot(ROLL, a) @ np.array([*out, 0.0])
            f = sm(f, chain(p, [((*wrist[:2], 0), 0.050), (tuple(np.array(wrist) + d * 0.165), 0.046)]), 0.025)
        return f

    def field(p):
        f = ball(p, (0, -0.32, 0), (0.33, 0.40, 0.29))
        f = sm(f, limb(p, (0, -0.05, 0), (0, 0.12, 0), 0.17, 0.17), 0.10)
        f = sm(f, ball(p, (0, 0.47, 0), (0.66, 0.46, 0.44)), 0.05)
        f = sm(f, chain(p, [((-0.24, -0.12, 0), 0.100), ((-0.58, -0.27, 0.0), 0.078), ((-0.80, -0.12, 0.0), 0.070)], 0.04), 0.045)
        f = sm(f, chain(p, [((0.24, -0.12, 0), 0.100), ((0.60, -0.18, 0.0), 0.078), ((0.80, 0.08, 0.0), 0.070)], 0.04), 0.045)
        f = sm(f, hand(p, (-0.86, -0.06, 0), (-0.62, 0.78)), 0.03)
        f = sm(f, hand(p, (0.85, 0.16, 0), (0.42, 0.90)), 0.03)
        for s in (-1, 1):
            f = sm(f, limb(p, (s * 0.15, -0.55, 0), (s * 0.20, -0.86, 0), 0.125, 0.098), 0.05)
            f = sm(f, ball(p, (s * 0.255, -0.925, 0.05), (0.185, 0.100, 0.17)), 0.04)
            f = sm(f, chain(p, [((s * 0.22, 0.84, 0), 0.048), ((s * 0.30, 1.02, 0), 0.036), ((s * 0.42, 1.14, 0), 0.034)], 0.03), 0.045)
            f = sm(f, ball(p, (s * 0.46, 1.19, 0), 0.092), 0.012)
        return f
    seg = {0: ((0, -0.15, 0), (0, -0.45, 0), 0.30), 1: ((0, 0.45, 0), (0, 0.55, 0), 0.40)}
    seg.update({2: ((-0.38, -0.18, 0), (-0.55, -0.26, 0), 0.10), 3: ((-0.72, -0.2, 0), (-0.95, 0.08, 0), 0.12),
                4: ((0.38, -0.15, 0), (0.55, -0.18, 0), 0.10), 5: ((0.72, -0.02, 0), (0.92, 0.3, 0), 0.12),
                6: ((-0.18, -0.72, 0), (-0.24, -0.95, 0), 0.14), 7: ((0.18, -0.72, 0), (0.24, -0.95, 0), 0.14),
                8: ((-0.30, 1.02, 0), (-0.46, 1.19, 0), 0.10), 9: ((0.30, 1.02, 0), (0.46, 1.19, 0), 0.10)})
    k.add(surface(field, (-1.15, -1.1, -0.55), (1.15, 1.36, 0.55), 0.032), SKIN, k.soft(seg))
    for x, y, r in ((-0.31, 0.50, 0.150), (0.31, 0.50, 0.150), (0.0, 0.62, 0.180)):
        z = 0.44 * np.sqrt(max(0, 1 - (x / 0.66) ** 2 - ((y - 0.47) / 0.46) ** 2))
        k.eye((x, y, z - 0.010), r, 1, look=(-0.10 * np.sign(x), -0.05))
    v, n, t = arc((0, 0.33), 0.20, 0.022, np.radians(212), np.radians(328), 0.0)
    v[:, 2] += 0.44 * np.sqrt(np.maximum(0, 1 - (v[:, 0] / 0.66) ** 2 - ((v[:, 1] - 0.47) / 0.46) ** 2)) + 0.006
    k.add((v, n, t), DARK, 1)
    k.write("mimozemstan", figure_clips(extra=[8, 9]))


def kosmonaut():
    k = Body([("Body", -1, (0, -0.15, 0)), ("Head", 0, (0, 0.28, 0)), ("ArmL", 0, (-0.32, 0.14, 0)), ("HandL", 2, (-0.62, 0.02, 0)),
              ("ArmR", 0, (0.32, 0.14, 0)), ("HandR", 4, (0.62, 0.24, 0)), ("LegL", 0, (-0.17, -0.42, 0)), ("LegR", 0, (0.17, -0.42, 0))])

    def field(p):
        f = box(p, (0, -0.12, 0), (0.345, 0.375, 0.25), 0.16)                                          # trup
        f = np.minimum(f, box(p, (0, 0.0, -0.27), (0.43, 0.36, 0.17), 0.09))                              # batoh
        f = sm(f, chain(p, [((-0.27, 0.10, 0), 0.150), ((-0.58, 0.00, 0.02), 0.128), ((-0.80, 0.14, 0.05), 0.112)], 0.05), 0.04)
        f = sm(f, chain(p, [((0.27, 0.10, 0), 0.150), ((0.58, 0.18, 0.02), 0.128), ((0.76, 0.42, 0.05), 0.112)], 0.05), 0.04)
        for wrist, d in (((-0.905, 0.225, 0.06), (-0.55, 0.83, 0)), ((0.825, 0.545, 0.06), (0.36, 0.93, 0))):
            w, d = np.array(wrist), np.array(d)
            side = np.array([-d[1], d[0], 0]) * (1 if wrist[0] > 0 else -1)
            g = sm(ball(p, w, (0.118, 0.118, 0.095)), limb(p, w, w + d * 0.155, 0.095, 0.080), 0.03)
            f = np.minimum(f, sm(g, limb(p, w, w + side * 0.150 + d * 0.05, 0.052, 0.046), 0.025))
        for s in (-1, 1):
            f = sm(f, chain(p, [((s * 0.165, -0.38, 0), 0.170), ((s * 0.230, -0.66, 0.02), 0.145), ((s * 0.270, -0.88, 0.0), 0.135)], 0.05), 0.04)
            f = np.minimum(f, sm(limb(p, (s * 0.275, -0.93, 0), (s * 0.280, -1.0, 0), 0.150, 0.150), ball(p, (s * 0.30, -1.045, 0.06), (0.200, 0.110, 0.215)), 0.04))
        return np.minimum(f, ball(p, (0, 0.60, 0.0), (0.415, 0.405, 0.40)))
    seg = {0: ((0, 0.0, -0.1), (0, -0.25, -0.1), 0.34), 1: ((0, 0.55, 0), (0, 0.65, 0), 0.36),
           2: ((-0.38, 0.08, 0), (-0.55, 0.02, 0), 0.12), 3: ((-0.72, 0.08, 0), (-0.95, 0.35, 0), 0.13),
           4: ((0.38, 0.12, 0), (0.55, 0.17, 0), 0.12), 5: ((0.70, 0.32, 0), (0.88, 0.70, 0), 0.13),
           6: ((-0.20, -0.58, 0), (-0.28, -1.05, 0), 0.17), 7: ((0.20, -0.58, 0), (0.28, -1.05, 0), 0.17)}
    k.add(surface(field, (-1.15, -1.25, -0.55), (1.15, 1.1, 0.55), 0.032), SKIN, k.soft(seg))
    v, n, t = lathe([(0.36, -0.045), (0.385, -0.03), (0.39, 0.0), (0.385, 0.03), (0.36, 0.045)], 48)              # obruč pod helmou
    k.add((v, n, t), SKIN, 0, at=(0, 0.255, 0))
    k.add(ellipsoid((0, 0.60, 0.115), (0.325, 0.270, 0.318), nu=48, nv=31), SKIN, 1)                              # hledí
    k.add(ellipsoid((0.155, 0.715, 0.358), (0.030, 0.052, 0.012), rot=rot(ROLL, 35), nu=14, nv=9), SHINE, 1)
    for s in (-1, 1):
        k.add(ellipsoid((s * 0.425, 0.60, 0.0), (0.055, 0.115, 0.115), nu=24, nv=15), SKIN, 1)
    k.add(slab((0.185, 0.115, 0.045), 0.03), SKIN, 0, at=(0, -0.10, 0.255))                                     # ovládání na hrudi
    for x in (-0.10, 0.0, 0.10):
        k.add(ellipsoid((x, -0.135, 0.300), (0.030, 0.030, 0.022), nu=16, nv=11), SKIN, 0)
    k.write("kosmonaut", figure_clips(arm=(10, 8), leg=8, head=4))


BUILD = {f.__name__: f for f in (planeta, satelit, kometa, ufo, mimozemstan, kosmonaut, hvezda)}


def main():
    for key in sys.argv[1:] or BUILD:
        BUILD[key]()


if __name__ == "__main__":
    main()
