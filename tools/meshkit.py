"""Stavebnice pro modely, ktere si tools/make_*.py pocitaji sami (bez Blenderu)."""
import numpy as np

from dinostanice.glbexport import write_skinned
from dinostanice.refine import top4, vertex_normals


def quat(axis, angle) -> np.ndarray:
    a = np.asarray(axis, float)
    return np.r_[a / np.linalg.norm(a) * np.sin(angle / 2), np.cos(angle / 2)]


def qmul(a, b) -> np.ndarray:
    (ax, ay, az, aw), (bx, by, bz, bw) = a, b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])


def grid(rows: int, cols: int, wrap: bool = False) -> np.ndarray:
    """Trojuhelniky site rows x cols vrcholu; `wrap` spoji posledni sloupec s prvnim."""
    r, c = np.meshgrid(np.arange(rows - 1), np.arange(cols if wrap else cols - 1), indexing="ij")
    r, c = r.ravel(), c.ravel()
    a, b = r * cols + c, r * cols + (c + 1) % cols
    return np.concatenate([np.stack([a, b, a + cols], 1), np.stack([b, b + cols, a + cols], 1)])


def tube(path, radius, sides: int = 10) -> tuple:
    """Trubka podel lomene cary s uzavrenymi konci; `radius` na kazdy bod."""
    p = np.asarray(path, float)
    r = np.broadcast_to(np.asarray(radius, float), len(p))
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    up = np.eye(3)[np.argmin(np.abs(t).max(0))]
    rings = []
    for k in range(len(p)):
        up = up - t[k] * (up @ t[k])
        up /= np.linalg.norm(up)
        side = np.cross(t[k], up)
        a = np.linspace(0, 2 * np.pi, sides, endpoint=False)[:, None]
        rings.append(p[k] + r[k] * (np.cos(a) * up + np.sin(a) * side))
    v = np.vstack([*rings, p[:1] - t[:1] * r[0] * 0.6, p[-1:] + t[-1:] * r[-1] * 0.6])
    n, last = len(p) * sides, (len(p) - 1) * sides
    k = np.arange(sides)
    caps = [np.stack([np.full(sides, n), (k + 1) % sides, k], 1),
            np.stack([np.full(sides, n + 1), last + k, last + (k + 1) % sides], 1)]
    return v, np.concatenate([grid(len(p), sides, wrap=True), *caps])


def smooth_path(points, n: int) -> np.ndarray:
    """Catmull-Rom pres zadane body."""
    p = np.asarray(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for u in np.linspace(0, len(p) - 3 - 1e-9, n):
        i, f = int(u) + 1, u % 1
        a, b, c, d = p[i - 1:i + 3]
        out.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2
                          + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out)


def cut_circle(xy, tris, centre, radius) -> tuple:
    """Rozrizne trojuhelniky presne po kruznici; vrati (body, trojuhelniky, ktere jsou uvnitr)."""
    d = np.hypot(*(xy - centre).T) - radius
    inside, points, out, flag, made = d < 0, list(xy), [], [], {}

    def crossing(a, b):
        k = (min(a, b), max(a, b))
        if k not in made:
            lo, hi = (xy[a], xy[b]) if inside[a] else (xy[b], xy[a])
            f0, f1 = 0.0, 1.0
            for _ in range(24):
                f = (f0 + f1) / 2
                if np.hypot(*(lo + (hi - lo) * f - centre)) < radius:
                    f0 = f
                else:
                    f1 = f
            made[k] = len(points)
            points.append(lo + (hi - lo) * f0)
        return made[k]

    for t in tris:
        s = inside[t]
        if s.all() or not s.any():
            out.append(t)
            flag.append(s[0])
            continue
        lone = s if s.sum() == 1 else ~s
        i = int(np.argmax(lone))
        a, b, c = t[i], t[(i + 1) % 3], t[(i + 2) % 3]
        p, q = crossing(a, b), crossing(a, c)
        out += [[a, p, q], [p, b, c], [p, c, q]]
        flag += [inside[a], not inside[a], not inside[a]]
    return np.array(points), np.array(out), np.array(flag)


def ellipsoid(centre, radii, rows: int = 14, cols: int = 24) -> tuple:
    th = np.linspace(0, np.pi, rows)[1:-1]
    ph = np.linspace(0, 2 * np.pi, cols, endpoint=False)
    ring = np.array([[np.sin(t) * np.cos(p), np.cos(t), np.sin(t) * np.sin(p)] for t in th for p in ph])
    v = np.vstack([ring, [[0, 1, 0], [0, -1, 0]]]) * radii + centre
    n, last, k = len(ring), len(ring) - cols, np.arange(cols)
    caps = [np.stack([np.full(cols, n), (k + 1) % cols, k], 1),
            np.stack([np.full(cols, n + 1), last + k, last + (k + 1) % cols], 1)]
    return v, np.concatenate([grid(rows - 2, cols, wrap=True), *caps])


class Builder:
    """Sbira dily (vrcholy, trojuhelniky, skupina materialu, vahy) do jednoho meshe."""

    def __init__(self, skeleton: list):
        self.skeleton = skeleton             # [(jmeno, rodic, translace)]
        self.index = {s[0]: i for i, s in enumerate(skeleton)}
        self.v, self.t, self.g, self.w = [], [], [], []
        self.count = 0

    def add(self, verts, tris, group, weight, closed: bool = True) -> None:
        """`weight` je jmeno kosti, nebo hotova matice vah (vrcholy x kosti)."""
        verts, tris = np.asarray(verts, float), np.asarray(tris, int)
        if closed:                           # normaly ven podle znamenka objemu
            e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
            assert len(np.unique(e, axis=0)) == len(e), "plochy dilu nejsou stejne orientovane"
            a, b, c = (verts[tris[:, k]] - verts.mean(0) for k in range(3))
            if (np.cross(a, b) * c).sum() < 0:
                tris = tris[:, ::-1]
        if isinstance(weight, str):
            m = np.zeros((len(verts), len(self.skeleton)))
            m[:, self.index[weight]] = 1
            weight = m
        self.v.append(verts)
        self.t.append(tris + self.count)
        self.g.append(np.broadcast_to(group, len(tris)))
        self.w.append(weight)
        self.count += len(verts)

    def write(self, dst, materials: list, clips: dict) -> None:
        """`materials` = [(jmeno, barva)] podle cisla skupiny."""
        v, t = np.vstack(self.v), np.vstack(self.t)
        j, w = top4(np.vstack(self.w))
        write_skinned(dst, verts=v, normals=vertex_normals(v, t), tris=t,
                      tri_group=np.concatenate(self.g), colours=[m[1] for m in materials],
                      names=[m[0] for m in materials], joints=j, weights=w,
                      skeleton=self.skeleton, clips=clips)
        print(f"{dst.name}: {len(v)} vrcholu, {len(t)} trojuhelniku, "
              f"{dst.stat().st_size // 1024} kB, klipy {', '.join(clips)}")
