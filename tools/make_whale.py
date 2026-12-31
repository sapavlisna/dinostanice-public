"""Postaví velrybu (keporkaka) a delfína pro akvárium.

    python tools/make_whale.py              # oba
    python tools/make_whale.py dolphin

Kreslí se z boku, hlavou doprava. Kytovci mají ocasní ploutev vodorovně, z boku by z ní
byla jen čárka; v klidové póze (`Sheet`) je proto ocas ohnutý a ploutev stočená hřbetem
k divákovi. V klipech `Swim` a `Fast` ocas máchá nahoru a dolů, jak se na kytovce sluší.

Tělo je řada eliptických řezů mezi obrysem hřbetu a břicha, ploutve jsou desky s oblou
hranou nad kresleným obrysem. Souřadnice a pomocníci jsou z tools/make_space.py:
h dopředu, v nahoru, d k divákovi. Oči přidá `refine.eyes` ze scene.json.
Po vytištění listů tvar ani pózu `Sheet` neměnit.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt, map_coordinates

sys.path.insert(0, str(Path(__file__).resolve().parent))

from make_space import ROLL, SKIN, YAW, W, Body, relax, sm, surface  # noqa: E402
from make_turtle import LONG, twist  # noqa: E402
from meshkit import smooth_path  # noqa: E402

NOSE = 0.10               # délka zakulacené špičky a konce těla


def body(sections):
    """Tělo z řezů [(h, hřbet, břicho, půlka šířky)]."""
    s = np.array(sorted(sections), float)
    top, low, wide = (PchipInterpolator(s[:, 0], s[:, i]) for i in (1, 2, 3))
    a, b = s[0, 0], s[-1, 0]

    def field(p):
        h = np.clip(p[..., 0], a, b)
        t, u, w = top(h), low(h), wide(h)
        q = np.clip(np.minimum(h - a, b - h) / NOSE, 0, 1)
        end = np.sqrt(np.maximum(1 - (1 - q) ** 2, 0.0025))
        tall, w = (t - u) / 2 * end, w * end
        r = np.sqrt(((p[..., 1] - (t + u) / 2) / tall) ** 2 + (p[..., 2] / w) ** 2 + 1e-9)
        return np.maximum((r - 1) * np.minimum(tall, w), np.maximum(a - p[..., 0], p[..., 0] - b))
    return field


def plate(outline, root, along, across, thick, edge):
    """Ploutev: deska nad obrysem [(podél, napříč)], uprostřed `thick`, k hraně se do `edge` ztenčí."""
    along = np.array(along, float) / np.linalg.norm(along)
    across = np.array(across, float) - along * np.dot(along, across)
    across /= np.linalg.norm(across)
    flat = np.cross(along, across)
    ring = smooth_path([*outline, outline[0]], 400)
    step, lo = 0.006, ring.min(0) - 0.3
    n = np.ceil((ring.max(0) + 0.3 - lo) / step).astype(int)
    x, y = np.meshgrid(*(lo[i] + np.arange(n[i]) * step for i in (0, 1)), indexing="ij")
    inside = np.zeros(x.shape, bool)
    for (x0, y0), (x1, y1) in zip(ring, np.roll(ring, -1, 0)):
        if y0 != y1:
            inside ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    depth = (distance_transform_edt(inside) - distance_transform_edt(~inside)) * step

    def field(p):
        q = p - np.asarray(root, float)
        at = np.stack([(q @ along - lo[0]) / step, (q @ across - lo[1]) / step])
        s = map_coordinates(depth, at.reshape(2, -1), order=1, mode="nearest").reshape(at.shape[1:])
        u = np.clip(s / edge, -4, 1)
        return np.abs(q @ flat) - thick * np.sqrt(np.maximum(u * (2 - u), 0)) + thick * np.maximum(-u, 0)
    return field


def spine(cuts, bones):
    """Váhy podél těla: `cuts` = [(h, půlka přechodu)] od hlavy k ocasu, mezi nimi `bones`."""
    def weigh(count):
        def fn(v):
            w, rest = np.zeros((len(v), count)), np.ones(len(v))
            for (h, half), bone in zip(cuts, bones):
                u = np.clip((h - v[:, 0]) / (2 * half) + 0.5, 0, 1)
                u = u * u * (3 - 2 * u)
                w[:, bone] += rest * (1 - u)
                rest = rest * u
            w[:, bones[-1]] += rest
            return w
        return fn
    return weigh


BODY, HEAD, T1, T2, T3, FLUKE, FINL, TIPL, FINR, TIPR = range(10)
CHAIN = [HEAD, BODY, T1, T2, T3, FLUKE]


def beat(period, amp, fin, body_roll, bob):
    """Záběr ocasem: vlna běží od těla k ploutvi, ta se v krajní poloze překlápí."""
    wave = lambda a, lag, mid=0.0: lambda u: mid + a * np.sin(W * (u - lag))
    t = np.linspace(0, period, 33)
    lift = np.stack([0 * t, bob * np.sin(W * (t / period + 0.20)), 0 * t], 1)
    c = {BODY: twist(period, [(ROLL, wave(body_roll, 0.55))]), (BODY, "translation"): (t, lift),
         HEAD: twist(period, [(ROLL, wave(body_roll * 0.9, 0.30))]),
         T1: twist(period, [(ROLL, wave(amp * 0.45, 0.0))]), T2: twist(period, [(ROLL, wave(amp * 0.75, 0.09))]),
         T3: twist(period, [(ROLL, wave(amp * 0.90, 0.19))]), FLUKE: twist(period, [(ROLL, wave(amp * 1.25, 0.32))])}
    for s, root, tip in ((1, FINL, TIPL), (-1, FINR, TIPR)):
        c[root] = twist(period, [(LONG, lambda u, s=s: -s * (fin[1] + fin[0] * np.sin(W * (u + 0.1)))), (ROLL, wave(fin[0] * 0.5, 0.35))])
        c[tip] = twist(period, [(LONG, lambda u, s=s: -s * fin[0] * 0.8 * np.sin(W * (u - 0.07)))])
    return c


def pose(rolls, turns):
    """Klidová póza: ohnutí a stočení kostí ocasu ve stupních."""
    return {b: twist(1.0, [(ROLL, lambda u, r=r: r), (LONG, lambda u, b=b: turns.get(b, 0))], 2) for b, r in rolls.items()}


def build(key, sections, cuts, joints, fluke, fin, dorsal, clips, step):
    """`fluke` = (h, v, půlka obrysu, tloušťka), `fin` = (kořen, směr, náběh, obrys, ohyb, tloušťka)."""
    root, way, chord, shape, bend, thick = fin
    n = np.array(way, float) / np.linalg.norm(way)
    k = Body([("Body", -1, (0, 0, 0)), ("Head", BODY, joints[0]), ("Tail1", BODY, joints[1]), ("Tail2", T1, joints[2]),
              ("Tail3", T2, joints[3]), ("Fluke", T3, joints[4]),
              *[(f"{name}{side}", parent, tuple((np.array(root) + n * far) * [1, 1, s]))
                for side, s, parent in (("L", 1, FINL), ("R", -1, FINR)) for name, far, parent in (("Fin", 0, BODY), ("Tip", bend, parent))]])
    weigh = spine(cuts, CHAIN)(len(k.bones))
    trunk = body(sections)
    if dorsal:
        top = plate(*dorsal)
        skin = lambda p: sm(trunk(p), top(p), 0.05)
    else:
        skin = trunk
    s = np.array(sections)
    lo, hi = (s[:, 0].min() - 0.05, s[:, 2].min() - 0.05, -s[:, 3].max() - 0.05), (s[:, 0].max() + 0.05, s[:, 1].max() + 0.50, s[:, 3].max() + 0.05)
    k.add(relax(surface(skin, lo, hi, step), 8), SKIN, weigh)

    h, v, half, wide = fluke
    ring = np.array([*half, *[(a, -b) for a, b in half[::-1] if b > 0]])
    tail = plate(ring, (h, v, 0), (-1, 0, 0), (0, 0, 1), wide, 0.13)
    span, long = ring[:, 1].max() + 0.06, ring[:, 0]
    k.add(relax(surface(tail, (h - long.max() - 0.06, v - wide - 0.05, -span), (h - long.min() + 0.06, v + wide + 0.05, span), 0.022), 6), SKIN, weigh)

    for s, bone in ((1, FINL), (-1, FINR)):
        side = np.array([1, 1, s])
        f = plate(shape, np.array(root) * side, np.array(way) * side, np.array(chord) * side, thick, 0.10)

        def soft(v, s=s, bone=bone):
            u = np.clip(((v * [1, 1, s] - root) @ n - bend + 0.18) / 0.36, 0, 1)
            w = np.zeros((len(v), len(k.bones)))
            w[:, bone + 1] = u * u * (3 - 2 * u)
            w[:, bone] = 1 - w[:, bone + 1]
            return w
        c = np.array(chord, float) - n * np.dot(n, chord)
        c /= np.linalg.norm(c)
        edge = (np.array(root) + np.array(shape)[:, :1] * n + np.array(shape)[:, 1:] * c) * side
        k.add(relax(surface(f, edge.min(0) - 0.12, edge.max(0) + 0.12, 0.022), 6), SKIN, soft)
    k.write(key, clips)


def whale():
    # (h, hřbet, břicho, půlka šířky): dlouhá placatá tlama, naditý vrásčitý hrdelní vak
    sections = [(2.20, 0.015, -0.075, 0.10), (2.05, 0.065, -0.235, 0.23), (1.75, 0.160, -0.450, 0.39), (1.35, 0.300, -0.63, 0.51),
                (0.85, 0.440, -0.715, 0.585), (0.30, 0.535, -0.67, 0.59), (-0.25, 0.51, -0.52, 0.52), (-0.80, 0.40, -0.335, 0.39),
                (-1.30, 0.26, -0.21, 0.26), (-1.75, 0.150, -0.145, 0.17), (-2.15, 0.085, -0.095, 0.13), (-2.42, 0.045, -0.050, 0.10)]
    fluke = [(-0.30, 0.0), (-0.22, 0.075), (-0.06, 0.135), (0.07, 0.30), (0.25, 0.60), (0.47, 0.88), (0.66, 1.03), (0.70, 0.96), (0.655, 0.74),
             (0.67, 0.55), (0.68, 0.34), (0.60, 0.14), (0.50, 0.0)]
    fin = [(-0.17, 0.0), (-0.10, 0.10), (0.02, 0.18), (0.16, 0.225), (0.34, 0.215), (0.52, 0.245), (0.72, 0.195), (0.90, 0.205), (1.08, 0.140), (1.24, 0.125),
           (1.42, 0.02), (1.47, -0.08), (1.38, -0.15), (1.15, -0.19), (0.85, -0.225), (0.50, -0.235), (0.20, -0.20), (0.0, -0.15), (-0.12, -0.08)]
    dorsal = ([(-0.52, -0.16), (-0.25, -0.07), (-0.02, 0.03), (0.16, 0.12), (0.30, 0.185), (0.39, 0.185), (0.41, 0.11), (0.47, 0.00), (0.62, -0.16)],
              (-0.62, 0.44, 0), (-1, -0.22, 0), (0, 1, 0), 0.095, 0.15)
    sheet = pose({BODY: 3, HEAD: 4, T1: -13, T2: -22, T3: -26, FLUKE: -12}, {T2: 14, T3: 30, FLUKE: 30})
    build("whale", sections, [(1.0, 0.45), (-0.45, 0.40), (-1.05, 0.32), (-1.60, 0.28), (-2.12, 0.20)],
          [(1.0, 0, 0), (-0.45, 0, 0), (-1.05, 0.03, 0), (-1.60, 0.02, 0), (-2.12, 0, 0)],
          (-2.12, 0.0, fluke, 0.058), ((0.72, -0.40, 0.50), (-0.52, -0.80, 0.26), (0.86, -0.50, 0), fin, 0.72, 0.062), dorsal,
          {"Sheet": sheet, "Swim": beat(4.2, 15, (13, 14), 2.2, 0.035), "Fast": beat(2.0, 20, (18, 16), 3.0, 0.05)}, 0.034)


def dolphin():
    sections = [(1.76, 0.015, -0.06, 0.075), (1.62, 0.055, -0.105, 0.115), (1.42, 0.085, -0.145, 0.150), (1.31, 0.165, -0.175, 0.205),
                (1.18, 0.285, -0.225, 0.265), (0.92, 0.390, -0.325, 0.325), (0.50, 0.440, -0.415, 0.360), (0.00, 0.425, -0.405, 0.340),
                (-0.50, 0.325, -0.300, 0.255), (-0.95, 0.205, -0.180, 0.165), (-1.35, 0.115, -0.105, 0.105), (-1.70, 0.070, -0.070, 0.090), (-1.90, 0.040, -0.040, 0.075)]
    fluke = [(-0.22, 0.0), (-0.16, 0.050), (-0.04, 0.090), (0.07, 0.22), (0.21, 0.42), (0.39, 0.60), (0.53, 0.68), (0.555, 0.62), (0.50, 0.47),
             (0.48, 0.32), (0.47, 0.20), (0.42, 0.09), (0.35, 0.0)]
    fin = [(-0.13, 0.0), (-0.07, 0.08), (0.04, 0.135), (0.15, 0.160), (0.28, 0.150), (0.46, 0.085), (0.62, -0.02), (0.72, -0.13), (0.68, -0.175), (0.52, -0.170),
           (0.32, -0.165), (0.12, -0.150), (0.0, -0.12), (-0.09, -0.06)]
    dorsal = ([(-0.42, -0.14), (-0.20, -0.06), (0.00, 0.10), (0.15, 0.27), (0.30, 0.41), (0.44, 0.475), (0.47, 0.42), (0.415, 0.29), (0.41, 0.15),
               (0.46, 0.03), (0.58, -0.14)], (0.02, 0.405, 0), (-1, 0.02, 0), (0, 1, 0), 0.070, 0.14)
    sheet = pose({BODY: 8, HEAD: -13, T1: 14, T2: 22, T3: 24, FLUKE: 10}, {T2: -12, T3: -28, FLUKE: -30})
    build("dolphin", sections, [(0.95, 0.35), (-0.25, 0.35), (-0.75, 0.28), (-1.22, 0.24), (-1.64, 0.17)],
          [(0.95, 0, 0), (-0.25, 0, 0), (-0.75, 0.02, 0), (-1.22, 0.01, 0), (-1.64, 0, 0)],
          (-1.64, 0.0, fluke, 0.046), ((0.66, -0.24, 0.29), (-0.50, -0.80, 0.32), (0.86, -0.50, 0), fin, 0.36, 0.048), dorsal,
          {"Sheet": sheet, "Swim": beat(1.7, 15, (9, 12), 3.0, 0.030), "Fast": beat(0.8, 20, (6, 8), 4.0, 0.035)}, 0.026)


if __name__ == "__main__":
    for name in sys.argv[1:] or ("whale", "dolphin"):
        {"whale": whale, "dolphin": dolphin}[name]()
