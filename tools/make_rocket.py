"""Postaví rakety pro kosmodrom: kreslenou a pět podle skutečných.

    python tools/make_rocket.py              # všechny
    python tools/make_rocket.py raketoplan

    raketa          kreslená raketa s oknem a čtyřmi ploutvemi
    mesicni         třístupňová měsíční raketa s únikovou věžičkou (Saturn V)
    raketoplan      raketoplán na nádrži se dvěma pomocnými raketami (Space Shuttle)
    trojita         tři stejné válce vedle sebe (Falcon Heavy)
    sojuz           čtyři kuželové bloky kolem středu (Sojuz)
    hvezdna_lod     dvoustupňová loď s klapkami (Starship)

Skutečné rakety jsou tenké jako tužka; tyhle jsou schválně baculatější, ať je na listu co
vybarvovat. +Y je nahoru a divák kouká ze strany −X (proto je tam raketoplán), kresba se
promítá z boku. Na listu leží naležato špičkou doprava (`axes`, `flip` ve scene.json).

Klipy: `Sheet` klidová póza předlohy, `Idle` stání, `Shake` chvění při odpočtu, `Fly` let.
Kosti `Jet…` jsou ústí trysek, z nich scéna kreslí plameny. Po vytištění listů tvary neměnit.
"""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from dinostanice.glbexport import write_skinned  # noqa: E402
from make_bird import _orient, axis_quat, ellipsoid  # noqa: E402

OUT = ROOT / "data/models_src"

BODY = [(0.262, 0.250), (0.300, 0.262), (0.315, 0.300), (0.330, 0.380),
        (0.372, 0.392), (0.380, 0.405), (0.380, 0.475), (0.372, 0.488),      # spodní pás
        (0.348, 0.500), (0.366, 0.700), (0.374, 0.900), (0.374, 1.100), (0.362, 1.300), (0.342, 1.450),
        (0.366, 1.462), (0.374, 1.475), (0.372, 1.545), (0.360, 1.558)]      # horní pás
NOSE = [(0.330, 1.560), (0.318, 1.640), (0.292, 1.740), (0.252, 1.850), (0.202, 1.955),
        (0.148, 2.045), (0.094, 2.120), (0.052, 2.170), (0.030, 2.200)]
NOZZLE = [(0.150, 0.300), (0.165, 0.250), (0.190, 0.190), (0.226, 0.120), (0.252, 0.070),
          (0.250, 0.056), (0.222, 0.070)]
# ploutev v rovině (vzdálenost od osy, výška), proti směru hodin
FIN = [(0.300, 0.900), (0.420, 0.800), (0.540, 0.640), (0.625, 0.440), (0.660, 0.220), (0.662, 0.030),
       (0.640, 0.000), (0.590, 0.000), (0.560, 0.030), (0.510, 0.170), (0.430, 0.265), (0.300, 0.300)]
FIN_THICK = 0.044
WINDOW = (1.190, 0.196, 0.040)      # výška, poloměr rámu, tloušťka rámu

BODY_G, NOSE_G, NOZZLE_G, FIN_G, FRAME_G, GLASS_G, SHINE_G, INSIDE_G = range(8)
NAMES = ["Telo", "Spicka", "Tryska", "Ploutev", "Ram", "Sklo", "Odlesk", "Vnitrek"]
COLOURS = [[0.90, 0.90, 0.92], [0.86, 0.20, 0.16], [0.36, 0.38, 0.42], [0.86, 0.20, 0.16],
           [0.95, 0.72, 0.18], [0.45, 0.75, 0.92], [1.0, 1.0, 1.0], [0.10, 0.08, 0.08]]


def lathe(profile, n=56):
    """Rotační plocha; ostré zlomy profilu mají vlastní normály na obě strany."""
    p = np.array(profile, float)
    d = np.diff(p, axis=0)
    seg = np.stack([d[:, 1], -d[:, 0]], 1) / np.linalg.norm(d, axis=1)[:, None]
    seg *= np.sign(seg[:, :1] + 1e-9)
    rows = []
    for i, q in enumerate(p):
        a = seg[max(i - 1, 0)]
        b = seg[min(i, len(seg) - 1)]
        if a @ b > 0.85:
            m = a + b
            rows.append((q, m / np.linalg.norm(m)))
        else:
            rows += [(q, a), (q, b)]
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    ring = np.stack([np.cos(t), np.zeros(n), np.sin(t)], 1)
    verts = np.vstack([ring * q[0] + [0, q[1], 0] for q, _ in rows])
    normals = np.vstack([ring * m[0] + [0, m[1], 0] for _, m in rows])
    tris = []
    for r in range(len(rows) - 1):
        if np.allclose(rows[r][0], rows[r + 1][0]):
            continue
        for i in range(n):
            a, b = r * n + i, r * n + (i + 1) % n
            tris += [[a, a + n, b], [b, a + n, b + n]]
    return verts, normals, _orient(verts, normals, np.array(tris))


def torus(centre, big, small, side, nu=36, nv=12):
    """Prstenec s osou ±X (`side`)."""
    v, n, t = [], [], []
    for i in range(nu):
        a = 2 * np.pi * i / nu
        out = np.array([0, np.cos(a), np.sin(a)])
        for k in range(nv):
            b = 2 * np.pi * k / nv
            m = out * np.cos(b) + np.array([side, 0, 0]) * np.sin(b)
            v.append(np.asarray(centre) + out * big + m * small)
            n.append(m)
            j, q = (i + 1) % nu, (k + 1) % nv
            t += [[i * nv + k, j * nv + k, i * nv + q], [j * nv + k, j * nv + q, i * nv + q]]
    v, n = np.array(v), np.array(n)
    return v, n, _orient(v, n, np.array(t))


def smooth(poly, steps=3):
    p = np.array(poly, float)
    for _ in range(steps):
        a, b = p, np.roll(p, -1, axis=0)
        q = np.empty((len(p) * 2, 2))
        q[0::2], q[1::2] = 0.8 * a + 0.2 * b, 0.2 * a + 0.8 * b
        p = q
    return p


def plate(poly, thick, angle=0.0, at=(0.0, 0.0, 0.0), rounds=3):
    """Deska se zaoblenou hranou. `poly` = [(vzdálenost od osy, výška), …], `angle` = směr
    od osy v rovině x-z (0 = +X, 90° = +Z); obrys se směrem do boku stahuje dovnitř."""
    p = smooth(poly, rounds)
    d = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    out = np.stack([d[:, 1], -d[:, 0]], 1) / np.linalg.norm(d, axis=1)[:, None]
    if (out * (p - p.mean(0))).sum() < 0:
        out = -out
    rows = []
    for u in np.linspace(-1, 1, 9):
        a = u * np.pi / 2
        rows.append((p - out * thick * (1 - np.cos(a)), np.sin(a) * thick, np.cos(a), np.sin(a)))
    n = len(p)
    v = np.vstack([np.stack([q[:, 0], q[:, 1], np.full(n, z)], 1) for q, z, _, _ in rows])
    m = np.vstack([np.stack([out[:, 0] * c, out[:, 1] * c, np.full(n, s)], 1) for _, _, c, s in rows])
    t = []
    for r in range(len(rows) - 1):
        for i in range(n):
            a, b = r * n + i, r * n + (i + 1) % n
            t += [[a, a + n, b], [b, a + n, b + n]]
    for r, sign in ((0, -1.0), (len(rows) - 1, 1.0)):       # boky: vějíř ze středu plochy
        ring = v[r * n:(r + 1) * n]
        at0 = len(v)
        c = np.array([[*ring[:, :2].mean(0), ring[0, 2]]])
        v = np.vstack([v, ring, c])
        m = np.vstack([m, np.tile([0, 0, sign], (n + 1, 1))])
        t += [[at0 + i, at0 + (i + 1) % n, at0 + n] for i in range(n)]
    tri = _orient(v, m, np.array(t))
    c, s = np.cos(angle), np.sin(angle)
    rot = np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])      # +X -> (cos, sin) v rovině x-z
    return v @ rot.T + np.asarray(at), m @ rot.T, tri


def on_hull(y):
    p = np.array(BODY)
    return float(np.interp(y, p[8:14, 1], p[8:14, 0]))


class Rocket:
    """Díly rakety; kost 0 tělo, 1 špička, 2 tryska, 3–6 ploutve, dál ústí trysek."""

    def __init__(self, nose=1.56):
        self.parts, self.nose, self.jets = [], nose, []

    def add(self, shape, group, bone=0, at=None):
        v, n, t = shape
        self.parts.append((v if at is None else v + np.asarray(at, float), n, t, group, bone))

    def spin(self, profile, group, bone=0, x=0.0, z=0.0, n=56):
        self.add(lathe(profile, n), group, bone, (x, 0, z))

    def bell(self, r, top, x=0.0, z=0.0, h=0.16, jet=False):
        """Zvonová tryska s tmavým vnitřkem; `jet` = šlehá z ní plamen."""
        y = top - h
        self.spin([(r * 0.55, top), (r * 0.62, top - h * 0.3), (r * 0.82, y + h * 0.3), (r, y + 0.012), (r * 0.97, y),
                   (r * 0.86, y + 0.012)], NOZZLE_G, 2, x, z, 28)
        v, n, t = lathe([(0.001, y + h * 0.4), (r * 0.5, y + h * 0.35), (r * 0.86, y + 0.012)], 28)
        self.add((v, -n, t[:, ::-1]), INSIDE_G, 2, (x, 0, z))
        if jet:
            self.jets.append((x, y, z))

    def fins(self, poly, thick, angles, group=FIN_G):
        for a in angles:
            self.add(plate(poly, thick, a), group, 3 + int(round(a / (np.pi / 2))) % 4)

    def window(self, y, big, small, x, bulge):
        """Kulaté okno na obou bocích."""
        for side in (1, -1):
            c = side * x
            self.add(torus((c, y, 0), big, small, side), FRAME_G)
            self.add(ellipsoid((c - side * 0.012, y, 0), (bulge, big, big), nu=28, nv=17), GLASS_G)
            k = big * 0.42
            tilt = np.array([[1, 0, 0], [0, np.cos(0.75), -np.sin(0.75)], [0, np.sin(0.75), np.cos(0.75)]])
            self.add(ellipsoid((c + side * bulge * 0.72, y + k, k * 0.9), (bulge * 0.18, big * 0.10, big * 0.24),
                               rot=tilt, nu=14, nv=9), SHINE_G)

    def write(self, key):
        V, N, T, G, J, at = [], [], [], [], [], 0
        for v, n, t, g, bone in self.parts:
            V.append(v)
            N.append(n / np.linalg.norm(n, axis=1)[:, None])
            T.append(t + at)
            G.append(np.full(len(t), g, np.int32))
            J.append(np.full(len(v), bone, np.uint8))
            at += len(v)
        verts = np.vstack(V)
        joints = np.zeros((at, 4), np.uint8)
        joints[:, 0] = np.concatenate(J)
        weights = np.zeros((at, 4), np.float32)
        weights[:, 0] = 1.0
        lift = np.array([0, -verts[:, 1].min(), 0])       # stojí na y = 0
        dst = OUT / f"{key}.glb"
        write_skinned(dst, verts=verts + lift, normals=np.vstack(N), tris=np.vstack(T), tri_group=np.concatenate(G),
                      colours=COLOURS, joints=joints, weights=weights, names=NAMES, clips=clips(),
                      skeleton=[("Body", -1, (0.0, 0.0, 0.0)), ("Nose", 0, (0.0, self.nose, 0.0)), ("Nozzle", 0, (0.0, 0.28, 0.0)),
                                *[(f"Fin{i}", 0, (0.34 * np.cos(i * np.pi / 2), 0.55, 0.34 * np.sin(i * np.pi / 2)))
                                  for i in range(4)],
                                *[(f"Jet{i}", 0, tuple(np.array(j) + lift)) for i, j in enumerate(self.jets)]])
        print(f"{dst.name:20} {dst.stat().st_size // 1024} kB, {len(verts)} vrcholů, výška {np.ptp(verts[:, 1]):.2f}, "
              f"šířka {np.ptp(verts[:, 2]):.2f}")


QUARTERS = [i * np.pi / 2 for i in range(4)]
SIDES = [np.pi / 2, 3 * np.pi / 2]


def dome(r, y0, y1, n=9, blunt=1.0):
    """Oblá špička: od válce o poloměru `r` ve výšce `y0` po vrchol `y1`."""
    u = np.linspace(0, 1, n)
    return [(max(0.002, r * np.cos(a * np.pi / 2) ** blunt), y0 + (y1 - y0) * np.sin(a * np.pi / 2)) for a in u]


def band(r, y, h=0.07, out=0.014):
    return [(r, y), (r + out, y + 0.010), (r + out, y + h - 0.010), (r, y + h)]


def raketa():
    k = Rocket()
    k.spin(BODY, BODY_G)
    k.spin(NOSE, NOSE_G, 1)
    k.add(ellipsoid((0, 2.235, 0), (0.062, 0.062, 0.062), nu=20, nv=13), FRAME_G, 1)
    k.spin(NOZZLE, NOZZLE_G, 2)
    v, n, t = lathe([(0.001, 0.150), (0.120, 0.140), (0.222, 0.072)])
    k.add((v, -n, t[:, ::-1]), INSIDE_G, 2)
    k.jets.append((0, 0.056, 0))
    y, big, small = WINDOW
    k.window(y, big, small, on_hull(y) - 0.004, 0.066)
    k.fins(FIN, FIN_THICK, QUARTERS)
    return k


def mesicni():
    k = Rocket(nose=1.95)
    k.bell(0.125, 0.20, h=0.20, jet=True)
    for a in QUARTERS:
        k.bell(0.110, 0.20, 0.235 * np.cos(a), 0.235 * np.sin(a), h=0.18)
    k.spin([(0.330, 0.170), (0.405, 0.180), (0.408, 0.250), (0.372, 0.420), *band(0.370, 0.470),
            (0.370, 0.900), *band(0.370, 0.920), (0.370, 1.360), *band(0.370, 1.370)], BODY_G)
    k.spin([(0.368, 1.440), (0.262, 1.600), *band(0.262, 1.610, 0.05), (0.262, 1.920), *band(0.262, 1.925, 0.05)], BODY_G)
    k.spin([(0.262, 1.975), (0.168, 2.100), (0.168, 2.240), (0.180, 2.248), (0.180, 2.262), (0.058, 2.420)], NOSE_G, 1)
    k.spin([(0.034, 2.400), (0.034, 2.560), (0.050, 2.566), (0.050, 2.600), (0.004, 2.690)], NOSE_G, 1, n=24)
    k.fins([(0.330, 0.470), (0.430, 0.400), (0.560, 0.200), (0.585, 0.060), (0.560, 0.020), (0.480, 0.090), (0.330, 0.180)], 0.030, QUARTERS)
    return k


def trojita():
    k = Rocket(nose=1.95)
    for z in (-0.405, 0, 0.405):
        side = bool(z)
        for dx, dz in ((0, 0), (0, 0.105), (0, -0.105), (0.105, 0), (-0.105, 0)):
            k.bell(0.058, 0.13, dx, z + dz, h=0.11, jet=not dx and not dz)
        top = 1.560 if side else 1.780
        k.spin([(0.170, 0.110), (0.196, 0.122), (0.196, 0.340), (0.190, 0.352), (0.190, 0.800), *band(0.190, 0.810, 0.05, 0.010),
                (0.190, top - 0.18), *band(0.190, top - 0.17, 0.06, 0.010), (0.190, top)], BODY_G, z=z)
        if side:
            k.spin(dome(0.190, top, top + 0.40, blunt=0.85), NOSE_G, 1, z=z)
            for a in QUARTERS:                      # roštová kormidla nahoře na bocích
                k.add(plate([(0.185, top - 0.02), (0.292, top - 0.02), (0.292, top - 0.105), (0.185, top - 0.105)], 0.016, a, (0, 0, z), 1), FIN_G)
            foot = np.sign(z) * np.pi / 2
        for a in ([foot] if side else [np.pi]):     # složené nohy
            k.add(plate([(0.175, 0.62), (0.215, 0.56), (0.262, 0.16), (0.256, 0.08), (0.175, 0.10)], 0.050, a, (0, 0, z)), FIN_G)
    k.spin([(0.190, 1.780), (0.252, 1.900), (0.260, 1.930), *dome(0.260, 2.200, 2.660, 10, 0.8)], NOSE_G, 1)
    return k


def sojuz():
    k = Rocket(nose=1.75)
    k.bell(0.085, 0.16, h=0.13, jet=True)
    k.spin([(0.150, 0.150), (0.165, 0.165), (0.165, 0.90), (0.215, 1.180), *band(0.215, 1.190, 0.05), (0.215, 1.330)], BODY_G)
    k.spin([(0.200, 1.330), (0.200, 1.390)], FRAME_G)
    k.spin([(0.215, 1.390), (0.222, 1.400), (0.222, 1.760), *band(0.222, 1.765, 0.05), (0.236, 1.830), (0.236, 2.080),
            (0.130, 2.260), (0.062, 2.330)], BODY_G)
    k.spin([(0.050, 2.320), (0.050, 2.480), (0.074, 2.500), (0.074, 2.530), (0.042, 2.560), (0.042, 2.620), (0.003, 2.700)], NOSE_G, 1, n=28)
    lean = 0.150
    for i, a in enumerate(QUARTERS):
        c, s = np.cos(a), np.sin(a)
        v, n, t = lathe([(0.150, 0.110), (0.172, 0.125), (0.176, 0.300), (0.160, 0.420), (0.094, 0.860), (0.040, 1.120), (0.003, 1.190)], 40)
        off = 0.345 - lean * np.clip((v[:, 1:2] - 0.30) / 0.85, 0, 1)      # nahoře se bloky opírají o střed
        k.add((v + off * np.array([[c, 0, s]]), n, t), BODY_G, 3 + i)
        k.bell(0.092, 0.12, 0.345 * c, 0.345 * s, h=0.12, jet=abs(s) > 0.5)
        k.add(plate([(0.480, 0.330), (0.560, 0.250), (0.572, 0.110), (0.490, 0.120)], 0.020, a), FIN_G, 3 + i)
    return k


def hvezdna_lod():
    k = Rocket(nose=1.95)
    for i in range(6):
        a = i * np.pi / 3
        k.bell(0.075, 0.13, 0.185 * np.cos(a), 0.185 * np.sin(a), h=0.11)
    k.bell(0.085, 0.13, h=0.12, jet=True)
    k.spin([(0.290, 0.110), (0.306, 0.122), (0.306, 0.330), (0.300, 0.340), (0.300, 0.820), *band(0.300, 0.830, 0.04, 0.008),
            (0.300, 1.290), (0.312, 1.300), (0.312, 1.390), (0.300, 1.400), (0.300, 1.560), *band(0.300, 1.570, 0.04, 0.008), (0.300, 1.960)], BODY_G)
    k.spin(dome(0.300, 1.960, 2.640, 13, 0.82), NOSE_G, 1)
    for a in QUARTERS:
        k.add(plate([(0.290, 1.245), (0.440, 1.245), (0.440, 1.130), (0.290, 1.130)], 0.022, a, rounds=1), FRAME_G, 3 + int(round(a / (np.pi / 2))) % 4)
    k.fins([(0.280, 0.560), (0.345, 0.480), (0.372, 0.160), (0.350, 0.090), (0.280, 0.100)], 0.040, QUARTERS)
    k.fins([(0.270, 1.880), (0.360, 1.800), (0.500, 1.600), (0.505, 1.455), (0.270, 1.440)], 0.026, SIDES)
    k.fins([(0.150, 2.420), (0.270, 2.360), (0.385, 2.200), (0.385, 2.080), (0.240, 2.060)], 0.022, SIDES)
    return k


def raketoplan():
    k = Rocket(nose=1.95)
    tank = 0.14
    k.spin([(0.120, 0.300), (0.250, 0.345), (0.300, 0.430), *band(0.300, 0.560, 0.05), (0.300, 1.380), *band(0.300, 1.400, 0.05),
            (0.298, 1.720), (0.278, 1.880), (0.232, 2.050), (0.158, 2.200), (0.080, 2.300), (0.036, 2.350), (0.004, 2.400)], BODY_G, 0, tank)
    for s in (-1, 1):
        z = s * 0.455
        k.bell(0.105, 0.13, tank, z, h=0.12, jet=True)
        k.spin([(0.118, 0.105), (0.168, 0.115), (0.140, 0.300), (0.132, 0.310), (0.132, 0.560), *band(0.132, 0.570, 0.04, 0.010),
                (0.132, 1.060), *band(0.132, 1.070, 0.04, 0.010), (0.132, 1.560)], FRAME_G, 0, tank, z, 36)
        k.spin([(0.132, 1.560), (0.142, 1.575), (0.142, 1.610), (0.118, 1.690), (0.060, 1.830), (0.003, 1.900)], NOSE_G, 1, tank, z, 36)
        k.add(plate([(0.20, 0.62), (0.34, 0.62), (0.34, 0.58), (0.20, 0.58)], 0.018, s * np.pi / 2, (tank, 0, 0), 1), FRAME_G)
    ship = -0.255
    v, n, t = lathe([(0.150, 0.250), (0.172, 0.262), (0.178, 0.340), (0.178, 1.200), (0.170, 1.330), (0.148, 1.450), (0.110, 1.550),
                     (0.062, 1.620), (0.003, 1.650)], 48)
    flat = np.array([0.92, 1, 1])
    k.add((v * flat, n / flat, t), GLASS_G, 0, (ship, 0, 0))
    wing = [(0.140, 1.200), (0.200, 1.020), (0.300, 0.780), (0.560, 0.500), (0.600, 0.420), (0.600, 0.330), (0.560, 0.300), (0.140, 0.270)]
    for a in SIDES:
        k.add(plate(wing, 0.028, a, (ship + 0.10, 0, 0)), FIN_G)
    k.add(plate([(0.120, 0.690), (0.200, 0.600), (0.400, 0.330), (0.410, 0.230), (0.330, 0.215), (0.120, 0.300)], 0.026, np.pi, (ship, 0, 0)), FIN_G)
    for s in (-1, 1):
        k.add(ellipsoid((ship - 0.105, 0.400, s * 0.105), (0.080, 0.185, 0.066), nu=24, nv=15), BODY_G)
        k.bell(0.058, 0.260, ship - 0.10, s * 0.105, h=0.09)
        k.add(ellipsoid((ship - 0.118, 1.462, s * 0.047), (0.026, 0.040, 0.034), nu=18, nv=11), INSIDE_G)      # okna kabiny
    k.bell(0.070, 0.270, ship, 0, h=0.12, jet=True)
    return k


def clips():
    def scale(times, fn):
        """Pružení na výšku; objem zůstává, takže se do stran roztáhne."""
        k = np.array([fn(t) for t in times])
        return times, np.stack([k ** -0.5, k, k ** -0.5], 1)

    def turn(times, axis, fn):
        return times, np.array([axis_quat(axis, fn(t)) for t in times])

    w = 2 * np.pi
    still = np.array([0.0, 1.0])
    idle = np.linspace(0, 4.0, 33)
    shake = np.linspace(0, 0.6, 37)
    fly = np.linspace(0, 0.8, 33)
    out = {
        "Sheet": {0: turn(still, [0, 0, 1], lambda t: 0.0)},
        "Idle": {(0, "scale"): scale(idle, lambda t: 1 + 0.006 * np.sin(w * t / 4.0))},
        "Shake": {(0, "scale"): scale(shake, lambda t: 0.955 + 0.012 * np.sin(w * t / 0.2)),
                  0: turn(shake, [1, 0, 0], lambda t: np.radians(1.1) * np.sin(w * t / 0.12))},
        "Fly": {(0, "scale"): scale(fly, lambda t: 1.035 + 0.010 * np.sin(w * t / 0.4)),
                1: turn(fly, [1, 0, 0], lambda t: np.radians(0.6) * np.sin(w * t / 0.8)),
                2: turn(fly, [1, 0, 0], lambda t: np.radians(4) * np.sin(w * t / 0.8))},
    }
    for i in range(4):
        a = i * np.pi / 2
        axis = [-np.sin(a), 0, np.cos(a)]        # kladný úhel zvedá ploutev od osy
        out["Fly"][3 + i] = turn(fly, axis, lambda t, k=i: np.radians(1.5) * np.sin(w * (t / 0.4 + k / 4)))
    return out


BUILD = [raketa, mesicni, raketoplan, trojita, sojuz, hvezdna_lod]


def main():
    keys = sys.argv[1:]
    for make in BUILD:
        if not keys or make.__name__ in keys:
            make().write(make.__name__)


if __name__ == "__main__":
    main()
