"""Spocita berusku sedmitecnou: klenute krovky, stit, kloubove nohy, blanita kridla.

    python tools/make_ladybug.py

Konvence jako u motylka z `make_butterfly.py`: hlava k +y, rozpeti podel x, hrbet
k divakovi (+z). Tecky jsou vlastni material, takze je sablona obtahne. Co na listu
neni videt (telo pod krovkami, kridla), ma vlastni barvu a kresba se na to nepouzije.
"""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from meshkit import Builder, cut_circle, ellipsoid, grid, qmul, quat, smooth_path, tube  # noqa: E402

DST = ROOT / "data/models_src/ladybug.glb"

BODY, SPOT, SHIELD, LEG, INNER, WING, BODY2 = range(7)
MATERIALS = [("Krovky", (0.80, 0.07, 0.05)), ("Tecky", (0.02, 0.02, 0.03)),
             ("Stit", (0.05, 0.05, 0.06)), ("Nohy", (0.04, 0.04, 0.05)),
             ("Vnitrek", (0.018, 0.014, 0.014)), ("Blana", (0.62, 0.50, 0.36, 0.42)),
             ("Krovky2", (0.80, 0.07, 0.05))]    # jen aby sablona dostala sev

CENTRE, WIDTH = np.array([0.0, -0.12]), 0.46     # krovky v pohledu shora
FRONT, BACK, HEIGHT = 0.42, 0.50, 0.38
SEAM = 0.0006
# leva a prava krovka: (x, y, r); predni tecka u stitku je spolecna pul na pul
SPOTS = [(0.0, 0.17, 0.082), (0.27, 0.08, 0.088), (0.155, -0.17, 0.082), (0.30, -0.33, 0.075)]
LEGS = {1: (0.34, 0.40, 0.50), 2: (0.02, 0.02, -0.06), 3: (-0.20, -0.30, -0.44)}

SKELETON = [("Body", -1, (0, 0, 0)), ("Head", 0, (0, 0.44, 0.08))]
for _s, _x in (("L", 1), ("R", -1)):
    SKELETON += [(f"Antenna{_s}", 1, (_x * 0.07, 0.09, 0.02)),
                 (f"Elytra{_s}", 0, (_x * 0.09, 0.27, 0.20)),
                 (f"Wing{_s}", 0, (_x * 0.13, 0.20, 0.16)),
                 *((f"Leg{i}{_s}", 0, (_x * 0.17, y[0], -0.05)) for i, y in LEGS.items())]


def edge(theta):
    """Obrys krovek: theta 0 = vpredu na svu, pi = vzadu na svu."""
    s, c = np.sin(theta), np.cos(theta)
    y = np.where(c > 0, FRONT * np.abs(c) ** 0.72, -BACK * np.abs(c) ** 0.92)
    return np.stack([WIDTH * s ** 0.82, y], -1)


def dome(xy):
    """Vyska krovek nad bodem listu; vpredu nasedaji na stit, tak tam nekonci u zeme."""
    d = np.abs(xy - CENTRE * [1, 1])
    d[:, 1] = xy[:, 1] - CENTRE[1]
    th = np.linspace(0, np.pi, 721)
    e = edge(th)
    ang = np.arctan2(e[:, 0], e[:, 1])
    a = np.arctan2(d[:, 0], d[:, 1])
    r = np.hypot(d[:, 0], d[:, 1]) / np.interp(a, ang, np.hypot(e[:, 0], e[:, 1]))
    r = np.clip(r, 0, 1)
    rim = 0.19 * np.clip((np.cos(a) - 0.35) / 0.65, 0, 1) ** 1.2
    return rim + (HEIGHT - rim) * (1 - r ** 2.5) ** 0.58


def tucked(v, t, group: int, reach: float = 0.94):
    """Co je schovane pod krovkami, ma na listu jejich barvu; za letu by z toho byly fleky."""
    mid = v[t].mean(1)
    d = np.c_[np.abs(mid[:, 0]), mid[:, 1] - CENTRE[1]]
    e = edge(np.linspace(0, np.pi, 721))
    rim = np.interp(np.arctan2(*d.T), np.arctan2(*e.T), np.hypot(*e.T))
    return np.where(np.hypot(*d.T) < reach * rim, INNER, group)


def elytron(b: Builder, side: str, sx: int):
    rows, cols = 34, 72
    th = np.linspace(0, np.pi, cols)
    r = np.sin(np.linspace(0, np.pi / 2, rows)) ** 0.9      # hustsi u okraje, kde se klopi
    xy = CENTRE + (r[:, None, None] * edge(th)[None]).reshape(-1, 2)
    base = grid(rows, cols)
    pts, tris = xy, base
    for x, y, rad in SPOTS:
        pts, tris, _ = cut_circle(pts, tris, np.array([x, y]), rad)
    group = np.full(len(tris), BODY)
    for x, y, rad in SPOTS:
        group[np.hypot(*(pts[tris].mean(1) - [x, y]).T) < rad] = SPOT
    outer = np.c_[pts[:, 0] + SEAM, pts[:, 1], dome(pts)]
    shrink = CENTRE + (xy - CENTRE) * 0.965
    inner = np.c_[np.maximum(xy[:, 0] * 0.965, 0) + SEAM, shrink[:, 1], dome(xy) - 0.022]
    n = len(outer)
    # obvod: sev od okraje ke stredu a zpet, pak okraj dokola
    loop = np.r_[np.arange(rows) * cols, (rows - 1) * cols + np.arange(1, cols),
                 np.arange(rows - 2, -1, -1) * cols + cols - 1]
    a, c = loop[:-1], loop[1:]
    wall = np.r_[np.c_[a, c, a + n], np.c_[c, c + n, a + n]]
    v = np.vstack([outer, inner])
    v[:, 0] *= sx
    t = np.vstack([tris, base[:, ::-1] + n, wall[:, ::-1]])
    a, c, d = (v[t[:len(tris), k]] for k in range(3))
    if np.cross(c - a, d - a)[:, 2].sum() < 0:
        t = t[:, ::-1]
    group = np.r_[group, np.full(len(base) + len(wall), BODY)]
    if sx < 0:
        group[group == BODY] = BODY2
    b.add(v, t, group, f"Elytra{side}", closed=False)


def shield(b: Builder):
    """Stit (pronotum): siroky, vpredu vykrojeny pro hlavu, vzadu zajizdi pod krovky."""
    rows, cols = 16, 64
    th = np.linspace(0, 2 * np.pi, cols, endpoint=False)
    s, c = np.sin(th), np.cos(th)
    ex = 0.325 * np.sign(s) * np.abs(s) ** 0.75
    ey = np.where(c > 0, 0.150 * np.abs(c) ** 0.55, -0.13 * np.abs(c) ** 0.8)
    ey = ey - 0.050 * np.exp(-(ex / 0.13) ** 2) * (c > 0)
    r = np.linspace(0, 1, rows) ** 0.8
    x = r[:, None] * ex
    y = 0.335 + r[:, None] * ey
    rim = 0.055 + 0.10 * np.clip((0.40 - y) / 0.2, 0, 1)
    z = rim + (0.265 - 0.35 * np.clip(y - 0.33, 0, 1) - rim) * (1 - r[:, None] ** 2.6) ** 0.6
    top = np.stack([x, y, z], -1).reshape(-1, 3)
    bottom = top * [0.93, 1, 1] - [0, 0, 0.03]
    n, t = len(top), grid(rows, cols, wrap=True)
    k = np.arange(cols) + (rows - 1) * cols
    q = np.roll(k, -1)
    v = np.vstack([top, bottom])
    t = np.vstack([t, t[:, ::-1] + n, np.c_[k, q, k + n], np.c_[q, q + n, k + n]])
    b.add(v, t, tucked(v, t, SHIELD), "Body")


def hind_wing(b: Builder, side: str, sx: int):
    """Blanite kridlo ve slozene velikosti; klip Fly ho zvetsi a rozevre."""
    rows, cols = 14, 7
    u = np.linspace(0, 1, rows)
    chord = 0.028 + 0.105 * np.sin(np.pi * u ** 0.75) ** 0.8
    chord[-1] = 0.012
    lead = 0.02 * np.sin(np.pi * u)
    f = np.linspace(0, 1, cols)
    x = lead[:, None] - f[None] * chord[:, None]
    y = -0.40 * u[:, None] - 0.0 * f[None]
    z = 0.012 * np.sin(np.pi * f)[None] * np.sin(np.pi * u)[:, None]
    v = np.stack([x, np.broadcast_to(y, x.shape), np.broadcast_to(z, x.shape)], -1).reshape(-1, 3)
    root = np.array([sx * 0.13, 0.20, 0.16])
    flip = np.array([sx, 1, 1])
    b.add(v * flip + root, grid(rows, cols), WING, f"Wing{side}", closed=False)
    for k, reach in ((0, 1.0), (2, 0.86), (4, 0.6)):              # zilky
        m = int(rows * reach)
        line = v.reshape(rows, cols, 3)[:m, k] * flip + root
        tv, tt = tube(line, np.linspace(0.0055, 0.002, m), 5)
        b.add(tv, tt, INNER, f"Wing{side}")


def build() -> Builder:
    b = Builder(SKELETON)
    b.add(*ellipsoid((0, -0.13, 0.03), (0.40, 0.45, 0.15), 18, 32), INNER, "Body")
    b.add(*ellipsoid((0, 0.30, 0.04), (0.24, 0.17, 0.10)), INNER, "Body")
    shield(b)
    b.add(*ellipsoid((0, 0.475, 0.075), (0.165, 0.105, 0.085), 20, 32), SHIELD, "Head")
    for side, sx in (("L", 1), ("R", -1)):
        elytron(b, side, sx)
        hind_wing(b, side, sx)
        m = np.array([sx, 1, 1])
        path = smooth_path(np.array([[0.075, 0.545, 0.09], [0.125, 0.61, 0.12],
                                     [0.20, 0.645, 0.12], [0.265, 0.665, 0.10]]) * m, 14)
        r = np.interp(np.linspace(0, 1, 14), [0, 0.1, 0.62, 0.78, 0.94, 1],
                      [0.017, 0.013, 0.013, 0.026, 0.026, 0.012])
        b.add(*tube(path, r, 10), LEG, f"Antenna{side}")
        for i, (y0, y1, y2) in LEGS.items():
            reach = 1.0 if i == 2 else 0.93
            hip, knee = [0.17, y0, -0.05], [0.42 * reach, y1, 0.0]
            foot, toe = [0.555 * reach, (y1 + 2 * y2) / 3, -0.13], [0.635 * reach, y2, -0.155]
            for a, c, ra, rb in ((hip, knee, 0.034, 0.030), (knee, foot, 0.026, 0.019),
                                 (foot, toe, 0.017, 0.014)):
                f = np.linspace(0, 1, 8)[:, None]
                line = (np.array(a) * (1 - f) + np.array(c) * f) * m
                bulge = 1 + 0.25 * np.sin(np.pi * f[:, 0])
                v, t = tube(line, np.linspace(ra, rb, 8) * bulge, 10)
                b.add(v, t, tucked(v, t, LEG, 1.0), f"Leg{i}{side}")
            b.add(*ellipsoid(np.array(knee) * m, (0.03, 0.03, 0.03), 8, 12), LEG, f"Leg{i}{side}")
    return b


def clips(b: Builder) -> dict:
    rad, tau, ix = np.radians, 2 * np.pi, b.index
    X, Y, Z = np.eye(3)
    fly, rest = {}, {}

    def track(out, bone, dur, n, fn, path=None):
        t = np.linspace(0, 1, n + 1)
        out[(ix[bone], path) if path else ix[bone]] = (t * dur, np.array([fn(x) for x in t]))

    beats, dur, n = 6, 0.5, 48
    track(fly, "Body", dur, n, lambda t: quat(X, rad(3) * np.sin(tau * t)))
    track(fly, "Head", dur, n, lambda t: quat(X, rad(-8)))
    for s, sx in (("L", 1), ("R", -1)):
        # krovka se zvedne zadkem nahoru a vyklopi do strany
        track(fly, f"Elytra{s}", dur, n, lambda t: qmul(
            quat(Z, sx * rad(58 + 2 * np.sin(tau * t))),
            qmul(quat(X, rad(-34)), quat(Y, -sx * rad(22)))))
        track(fly, f"Wing{s}", dur, n, lambda t: qmul(
            quat(Y, -sx * rad(14 + 48 * np.sin(tau * beats * t))),
            quat(Z, sx * rad(80 + 10 * np.cos(tau * beats * t)))))
        track(fly, f"Wing{s}", dur, 1, lambda t: np.full(3, 3.0), "scale")
        track(fly, f"Antenna{s}", dur, n, lambda t: quat(Z, sx * rad(6 * np.sin(tau * t))))
        for i in LEGS:
            track(fly, f"Leg{i}{s}", dur, n, lambda t: qmul(
                quat(Y, sx * rad(28 + 4 * np.sin(tau * t + i))), quat(Z, -sx * rad(18 * (i - 1)))))
    dur, n = 4.0, 64
    track(rest, "Body", dur, n, lambda t: quat(X, 0.0))
    track(rest, "Head", dur, n, lambda t: quat(Z, rad(7) * np.sin(2 * tau * t)))
    for s, sx in (("L", 1), ("R", -1)):
        track(rest, f"Elytra{s}", dur, n, lambda t: quat(Z, sx * rad(1.2) * np.sin(tau * t) ** 2))
        track(rest, f"Wing{s}", dur, 1, lambda t: quat(X, 0.0))
        track(rest, f"Wing{s}", dur, 1, lambda t: np.ones(3), "scale")
        track(rest, f"Antenna{s}", dur, n,
              lambda t: quat(Z, sx * rad(12) * np.sin(3 * tau * t + (sx < 0)) * np.sin(np.pi * t)))
        for i in LEGS:
            track(rest, f"Leg{i}{s}", dur, 1, lambda t: quat(X, 0.0))
    return {"Fly": fly, "Rest": rest}


if __name__ == "__main__":
    model = build()
    model.write(DST, MATERIALS, clips(model))
