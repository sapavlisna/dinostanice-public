"""Spocita uzovku obojkovou: telo s brisnimi stitky, hlava, rozeklany jazyk a klipy.

    python tools/make_snake.py

Had je chodec (hlava +z, hrbet +y, lezi na y = 0), v zakladni poloze rovny. Vsechny pozy
jsou natoceni podel tela: `yaw` do stran a `pitch` vzhuru. Klip Walk je serpentina, ve
ktere kazdy kousek tela projede stejnym mistem na zemi, takze neklouze; kosti FootA/FootB
nic nenesou, jen rikaji scene (strideOf ve web/scene3d.js), jak rychle had leze. Klip
Sheet ho pro sablonu slozi do pismene S v rovine listu, aby bylo co vybarvovat.
"""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from meshkit import Builder, grid, qmul, quat, tube  # noqa: E402

DST = ROOT / "data/models_src/snake.glb"

LENGTH, HEAD_END, SEGMENTS = 21.0, 2.0, 52
AXIS = 0.42                                  # vyska kloubu nad zemi
BACK, BELLY, TONGUE = range(3)
MATERIALS = [("Hrbet", (0.24, 0.36, 0.22)), ("Bricho", (0.87, 0.83, 0.60)),
             ("Jazyk", (0.45, 0.03, 0.04))]

BOUNDS = np.r_[0.0, np.linspace(HEAD_END, LENGTH, SEGMENTS)]   # hranice clanku od cenichu
MID = (BOUNDS[1:] + BOUNDS[:-1]) / 2
ROOT_SEG = SEGMENTS // 2 - 4                 # clanek, na kterem visi oba konce retezu
WAVE = LENGTH / 2.05                         # delka vlny merena po tele
SWING = np.radians(58)

NAMES = ["Head", "Neck"] + [f"Body{i:02d}" for i in range(2, SEGMENTS)]


def skeleton() -> list:
    """Kloub clanku pred korenem lezi na jeho zadnim konci, za korenem na prednim."""
    pivot = [BOUNDS[i + 1] if i < ROOT_SEG else BOUNDS[i] for i in range(SEGMENTS)]
    z = lambda s: LENGTH / 2 - s
    order = [ROOT_SEG, *range(ROOT_SEG - 1, -1, -1), *range(ROOT_SEG + 1, SEGMENTS)]
    out, at = [("Root", -1, (0, 0, 0))], {}
    for i in order:
        if i == ROOT_SEG:
            parent, base = 0, 0.0
            shift = (0, AXIS, z(pivot[i]))
        else:
            p = i + 1 if i < ROOT_SEG else i - 1
            parent, base = at[p], z(pivot[p])
            shift = (0, 0, z(pivot[i]) - base)
        at[i] = len(out)
        out.append((NAMES[i], parent, shift))
    out.append(("Tongue", at[0], (0, -0.07, z(0.25) - z(pivot[0]))))
    out += [("FootA", -1, (0, 0, 0)), ("FootB", -1, (0, 0, 0))]
    return out


SKELETON = skeleton()
INDEX = {s[0]: i for i, s in enumerate(SKELETON)}

# --- tvar --------------------------------------------------------------------

SHAPE = np.array([  # od cenichu: vzdalenost, pul sirky, vyska nad osou, hloubka pod osou
    (0.00, 0.10, 0.06, 0.10), (0.05, 0.19, 0.12, 0.17), (0.16, 0.28, 0.18, 0.22),
    (0.38, 0.38, 0.27, 0.26), (0.75, 0.47, 0.37, 0.30), (1.10, 0.56, 0.40, 0.32),
    (1.40, 0.57, 0.38, 0.33), (1.70, 0.48, 0.35, 0.33), (2.05, 0.36, 0.33, 0.33),
    (2.60, 0.35, 0.34, 0.34), (4.0, 0.42, 0.42, 0.40), (6.5, 0.50, 0.49, 0.42),
    (11.0, 0.50, 0.49, 0.42), (14.0, 0.41, 0.40, 0.37), (17.0, 0.26, 0.26, 0.25),
    (19.5, 0.12, 0.12, 0.12), (20.7, 0.05, 0.05, 0.05), (21.0, 0.018, 0.018, 0.018)])
MOUTH = (0.03, 1.42)


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def profile(s):
    """Hladke prokladani tabulky SHAPE (monotonni kubika)."""
    x = SHAPE[:, 0]
    out = []
    for col in SHAPE[:, 1:].T:
        d = np.diff(col) / np.diff(x)
        m = np.r_[d[0], np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / (d[:-1] + d[1:] + 1e-12), 0), d[-1]]
        i = np.clip(np.searchsorted(x, s, side="right") - 1, 0, len(x) - 2)
        h = x[i + 1] - x[i]
        t = (s - x[i]) / h
        out.append((2 * t ** 3 - 3 * t ** 2 + 1) * col[i] + (t ** 3 - 2 * t ** 2 + t) * h * m[i]
                   + (3 * t ** 2 - 2 * t ** 3) * col[i + 1] + (t ** 3 - t ** 2) * h * m[i + 1])
    return np.array(out)


def weights(s) -> np.ndarray:
    """Vrchol patri dvema nejblizsim clankum; hlava je cela na jedne kosti."""
    w = np.zeros((len(s), len(SKELETON)))
    k = np.clip(np.searchsorted(MID, s) - 1, 0, SEGMENTS - 2)
    f = np.clip((s - MID[k]) / (MID[k + 1] - MID[k]), 0, 1)
    f = np.where(k == 0, smoothstep(s, 1.55, 2.25), f)
    rows = np.arange(len(s))
    col = np.array([INDEX[n] for n in NAMES])
    np.add.at(w, (rows, col[k]), 1 - f)
    np.add.at(w, (rows, col[k + 1]), f)
    return w


def body(b: Builder):
    s = np.r_[0.2 * np.linspace(0, 1, 9) ** 1.7, np.arange(0.26, 2.3, 0.075),
              np.linspace(2.35, LENGTH, 118)]
    half, top, low = profile(s)
    # uhly od hrbetu dolu; brisni stitky zacinaji az pod bokem, u hlavy na linii tlamy
    side = np.r_[np.linspace(0, 90, 10), 96, 101, 106, 111, 116, 119, 122, 127, 133, 142, 154, 167]
    a = np.radians(np.r_[side, 180, 360 - side[:0:-1]])
    cols = len(a)
    c, q = np.cos(a), np.sin(a)
    squash = 0.62 + 0.38 * smoothstep(s, 1.4, 2.6)          # hlava je shora placata
    x = half[:, None] * np.sign(q) * np.abs(q) ** (0.80 + 0.2 * smoothstep(s, 1.4, 2.6)[:, None])
    y = np.where(c > 0, top[:, None] * np.abs(c) ** squash[:, None], -low[:, None] * np.abs(c) ** 0.62)
    # nadocnicovy oblouk a ryha tlamy, vzadu zvednuta do usmevu
    ang = np.degrees(np.minimum(a, 2 * np.pi - a))
    brow = np.exp(-((s[:, None] - 0.82) / 0.24) ** 2 - ((ang[None] - 52) / 17) ** 2)
    x *= 1 + 0.10 * brow
    y += 0.035 * brow
    mouth = 119 - 13 * smoothstep(s, 0.7, MOUTH[1])
    on = smoothstep(s, *(MOUTH[0], 0.12)) * (1 - smoothstep(s, 1.25, MOUTH[1]))
    groove = np.exp(-((ang[None] - mouth[:, None]) / 3.6) ** 2) * on[:, None]
    x *= 1 - 0.13 * groove
    y = AXIS + y - np.where(s > 11, AXIS - low, 0)[:, None]     # tenky ocas lezi na zemi
    z = np.repeat((LENGTH / 2 - s)[:, None], cols, 1)
    v = np.stack([x, y, z], -1).reshape(-1, 3)
    n = len(v)
    v = np.vstack([v, [[0, AXIS - 0.02, LENGTH / 2 + 0.02], [0, y[-1].mean(), -LENGTH / 2 - 0.03]]])
    k = np.arange(cols)
    last = (len(s) - 1) * cols
    t = np.vstack([grid(len(s), cols, wrap=True), np.c_[np.full(cols, n), (k + 1) % cols, k],
                   np.c_[np.full(cols, n + 1), last + k, last + (k + 1) % cols]])
    at = np.r_[np.repeat(s, cols), 0, LENGTH]
    deg = np.r_[np.tile(ang, len(s)), 90, 180]
    line = np.interp(at, [0, 0.7, 1.42, 2.2, 3.0], [119, 119, 107, 104, 103.5])
    group = np.where((deg[t].mean(1) > line[t].mean(1)) & (at[t].mean(1) < 20.4), BELLY, BACK)
    b.add(v, t, group, weights(at))


def tongue(b: Builder):
    """Rozeklany jazyk; v klidu je cely schovany v hlave, klipy ho vystrkuji."""
    z = lambda d: LENGTH / 2 - d
    y = AXIS - 0.07
    stem = [(0, y, z(1.15)), (0, y, z(0.85)), (0, y, z(0.55))]
    b.add(*tube(stem, [0.035, 0.035, 0.032], 8), TONGUE, "Tongue")
    for sx in (1, -1):
        fork = [(0, y, z(0.57)), (sx * 0.03, y, z(0.45)), (sx * 0.075, y + 0.01, z(0.30))]
        b.add(*tube(fork, [0.03, 0.022, 0.008], 8), TONGUE, "Tongue")


# --- pozy --------------------------------------------------------------------

def crawl(t, head_up=1.0):
    """Natoceni clanku pri plazeni ve fazi t; hlava drzi smer a nese se nad zemi."""
    yaw = SWING * np.sin(2 * np.pi * (t - MID / WAVE))
    yaw *= 0.25 + 0.75 * smoothstep(MID, 1.0, 5.0)
    pitch = np.radians(30) * head_up * smoothfall(MID, 3.4, 5.0) * smoothstep(MID, 1.0, 2.2)
    return yaw, pitch


def smoothfall(x, a, b):
    return 1 - smoothstep(x, a, b)


def lifted(degrees, reach):
    """Zvednuta predni cast tela: krk stoupa, hlava zustava vodorovne."""
    return np.radians(degrees) * smoothfall(MID, reach - 3.0, reach) * smoothstep(MID, 1.0, 2.3)


def coil():
    """Stoceny had: Archimedova spirala, hlava uvnitr."""
    a, r0 = 0.185, 1.35
    arc = np.maximum(MID - 2.6, 0)
    psi = (-r0 + np.sqrt(r0 * r0 + 2 * a * arc)) / a
    return psi - 2.6, np.radians(9) * smoothfall(MID, 2.6, 4.2) * smoothstep(MID, 1.0, 2.2)


def sheet():
    """Pismeno S v rovine listu: tri rady nad sebou spojene oblouky."""
    r, head, middle = 1.32, 5.1, 4.3
    arc = np.pi * r
    th = np.pi * np.clip((MID - head) / arc, 0, 1)
    th -= np.pi * np.clip((MID - head - arc - middle) / arc, 0, 1)
    return np.zeros(SEGMENTS), th


def tangents(yaw, pitch):
    return np.stack([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)], 1)


def joints_of(yaw, pitch) -> np.ndarray:
    """Polohy hranic clanku (cenich prvni), koren retezu v pocatku."""
    step = tangents(yaw, pitch) * np.diff(BOUNDS)[:, None]
    p = np.vstack([[0, 0, 0], -np.cumsum(step, 0)])
    return p - p[ROOT_SEG]


def rotations(yaw, pitch) -> np.ndarray:
    X, Y = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    return np.array([qmul(quat(Y, y), quat(X, -p)) for y, p in zip(yaw, pitch)])


def path_advance() -> tuple:
    """Kolik had ujede dopredu za jednu vlnu a kde je bod serpentiny na delce `arc`."""
    u = np.linspace(0, 1, 4001)
    yaw = SWING * np.sin(2 * np.pi * u)
    x = np.r_[0, np.cumsum(np.sin((yaw[1:] + yaw[:-1]) / 2))] * WAVE / 4000
    z = np.r_[0, np.cumsum(np.cos((yaw[1:] + yaw[:-1]) / 2))] * WAVE / 4000
    x -= x.mean()

    def point(arc):
        turns, f = np.divmod(arc / WAVE, 1)
        return np.array([np.interp(f, u, x), z[-1] * turns + np.interp(f, u, z)])

    return z[-1], point


def make_clips() -> dict:
    stride, point = path_advance()
    out = {}

    def clip(name, dur, frames, pose, root, flicks=(), feet=False):
        times = np.linspace(0, dur, frames + 1)
        rot, pos = [], []
        for t in np.linspace(0, 1, frames + 1):
            yaw, pitch = pose(t)
            rot.append(rotations(yaw, pitch))
            pos.append(root(t, joints_of(yaw, pitch)))
        rot = np.array(rot)
        ch = {(0, "translation"): (times, np.array(pos))}
        for i in range(SEGMENTS):
            parent = None if i == ROOT_SEG else (i + 1 if i < ROOT_SEG else i - 1)
            q = rot[:, i]
            if parent is not None:
                inv = rot[:, parent] * [-1, -1, -1, 1]
                q = np.array([qmul(a, c) for a, c in zip(inv, q)])
            q[1:] *= np.where(np.cumprod(np.sign((q[1:] * q[:-1]).sum(1) + 1e-9)) < 0, -1, 1)[:, None]
            ch[INDEX[NAMES[i]]] = (times, q)
        tt = np.linspace(0, dur, 97 if flicks else 2)
        reach = np.zeros(len(tt))
        for at in flicks:                    # svizne vystrceni, dvoji zakmitani, zpet
            u = np.clip((tt - at) / 0.75, 0, 1)
            reach = np.maximum(reach, np.sin(np.pi * u) ** 0.6 * (0.86 + 0.14 * np.cos(4 * np.pi * u)))
        rest = np.array(SKELETON[INDEX["Tongue"]][2])
        ch[(INDEX["Tongue"], "translation")] = (tt, rest + np.c_[0 * reach, 0 * reach, 0.88 * reach])
        for foot, lag in (("FootA", 0.0), ("FootB", 0.5)):
            tf = np.linspace(0, 1, 65)
            z = stride * (0.5 - (tf + lag) % 1) if feet else 0 * tf
            ch[(INDEX[foot], "translation")] = (tf * dur, np.c_[0 * z, 0 * z, z])
        out[name] = ch

    # koren retezu vuci stredu tela: jede po serpentine, odecte se rovnomerny pohyb vpred
    s_root = BOUNDS[ROOT_SEG]
    centre = np.array([0, 0, LENGTH / 2 - s_root])

    def on_path(t):
        x, z = point(WAVE * t - s_root)
        return np.array([x, 0, z - stride * t])

    start = joints_of(*crawl(0.0))
    offset = -(on_path(0) + start.mean(0))[2]

    def walk_root(t, joints):
        return on_path(t) + [0, 0, offset] - centre

    def still_root(t, joints):               # koren stoji tam, kde ho nechal zacatek chuze
        return walk_root(0, joints)

    def centred(t, joints):
        return -joints.mean(0) * [1, 0, 1] - centre

    clip("Walk", 2.6, 52, lambda t: crawl(t), walk_root, flicks=(0.9,), feet=True)

    wave = lambda t, k=1: np.sin(2 * np.pi * k * t)

    def idle(t):
        yaw, pitch = crawl(0.0, 1.0 + 0.06 * wave(t))
        return yaw + np.radians(9) * wave(t) * smoothfall(MID, 2.0, 5.0), pitch

    clip("Idle", 5.0, 50, idle, still_root, flicks=(0.8, 1.9, 3.8))

    def look(t):
        up = smoothstep(t, 0, 0.2) * smoothfall(t, 0.8, 1)
        yaw, low = crawl(0.0)
        front = smoothfall(MID, 2.0, 6.5)
        return (yaw * (1 - 0.6 * up * front) + np.radians(34) * up * wave(t, 1.5) * front,
                low * (1 - up) + lifted(60, 7.6) * up)

    clip("LookAround", 4.4, 66, look, still_root, flicks=(1.2, 2.4))

    first, last = crawl(0.0), coil()

    def curl(t):
        f = smoothstep(t, 0, 1)
        return first[0] * (1 - f) + last[0] * f, first[1] * (1 - f) + last[1] * f

    def curl_root(t, joints):
        f = smoothstep(t, 0, 1)
        return still_root(0, joints) * (1 - f) + centred(t, joints) * f

    clip("LieDown", 3.2, 48, curl, curl_root)
    clip("Sleep", 5.0, 30, lambda t: (last[0], last[1] * (1 + 0.12 * wave(t))), centred)
    clip("Sheet", 1.0, 1, lambda t: sheet(), centred)
    return out


def build() -> Builder:
    b = Builder(SKELETON)
    body(b)
    tongue(b)
    return b


if __name__ == "__main__":
    build().write(DST, MATERIALS, make_clips())
