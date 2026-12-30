"""Zjemneni low-poly modelu: vyhlazeny povrch a skutecne oci.

Kostra a klipy zustavaji bajtove stejne, meni se jen mesh. Zjemneni je Loopova
subdivision, ktera se predem kompenzuje tak, aby puvodni vrcholy zustaly na
miste — jinak by zvireti zhubly nohy a silueta by nesedela na vytistenou sablonu.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from .glbexport import _accessor, _pad, write_glb
from .gltf import Model

EYE_MATERIAL = "Oko"


def weld(model: Model) -> tuple:
    """Sluci vrcholy zdvojene kvuli plochym normalam. Vraci (pos, vahy, tris, material)."""
    pos = model.positions
    q = np.round(pos / (np.ptp(pos, 0).max() * 1e-5)).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    dense = np.zeros((len(pos), len(model.skin_joints)))
    np.add.at(dense, (np.arange(len(pos))[:, None], model.joints), model.weights)
    tris = inv[model.indices]
    ok = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    return pos[first], dense[first], tris[ok], model.tri_material[ok]


def _loop_step(tris: np.ndarray, n: int):
    """Jeden krok Loopova schematu: (fce na data vrcholu, nove trojuhelniky, novy pocet)."""
    corner = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    opposite = np.concatenate([tris[:, 2], tris[:, 0], tris[:, 1]])
    edges, inv, count = np.unique(np.sort(corner, 1), axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    inner = (count == 2)[:, None]
    border = edges[count != 2]               # i hrany, kde se potkavaji tri plochy a vic
    around = np.maximum(np.bincount(border.reshape(-1), minlength=n), 1)[:, None]
    valence = np.bincount(edges.reshape(-1), minlength=n)
    c = 3 / 8 + np.cos(2 * np.pi / np.maximum(valence, 1)) / 4
    beta = np.where(valence > 0, (5 / 8 - c * c) / np.maximum(valence, 1), 0.0)[:, None]

    def step(x: np.ndarray) -> np.ndarray:
        opp = np.zeros((len(edges), x.shape[1]))
        np.add.at(opp, inv, x[opposite])
        ends = x[edges[:, 0]] + x[edges[:, 1]]
        mid = np.where(inner, ends * 3 / 8 + opp / 8, ends / 2)
        ring = np.zeros_like(x)
        np.add.at(ring, edges[:, 0], x[edges[:, 1]])
        np.add.at(ring, edges[:, 1], x[edges[:, 0]])
        old = x * (1 - valence[:, None] * beta) + beta * ring
        if len(border):
            side = np.zeros_like(x)
            np.add.at(side, border[:, 0], x[border[:, 1]])
            np.add.at(side, border[:, 1], x[border[:, 0]])
            b = np.unique(border)
            old[b] = x[b] * 0.75 + side[b] / around[b] / 4
        return np.vstack([old, mid])

    m = inv.reshape(3, -1).T + n
    new = np.concatenate([
        np.stack([tris[:, 0], m[:, 0], m[:, 2]], 1), np.stack([tris[:, 1], m[:, 1], m[:, 0]], 1),
        np.stack([tris[:, 2], m[:, 2], m[:, 1]], 1), m])
    return step, new, n + len(edges), edges


OVERSHOOT = 0.05   # o kolik (podil velikosti okoli) smi oblouk pretect puvodni vrcholy


def subdivide(pos, weights, tris, material, levels: int = 2, keep: float = 1.0) -> tuple:
    """`keep` 1 = puvodni vrcholy zustanou presne na miste, 0 = cisty Loop (hubne).

    Kompenzace na tenkych hrotech (mec, ploutev) prestreli pres puvodni spicku, proto
    se kazdy novy vrchol drzi v rozsahu sveho okoli v puvodni siti."""
    n0, steps, n = len(pos), [], len(pos)
    lo, hi = pos.copy(), pos.copy()
    for a, b in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
        np.minimum.at(lo, tris[:, a], pos[tris[:, b]])
        np.maximum.at(hi, tris[:, a], pos[tris[:, b]])
    for _ in range(levels):
        step, tris, n, edges = _loop_step(tris, n)
        steps.append(step)
        lo = np.vstack([lo, lo[edges].min(1)])
        hi = np.vstack([hi, hi[edges].max(1)])
        material = np.tile(material, 4)

    def run(x):
        for s in steps:
            x = s(x)
        return x

    control = pos.copy()
    for _ in range(12):
        control += keep * 0.7 * (pos - run(control)[:n0])
    spare = OVERSHOOT * (hi - lo)
    smooth = np.clip(run(control), lo - spare, hi + spare)
    return smooth, np.clip(run(weights), 0, None), tris, material


def vertex_normals(pos, tris) -> np.ndarray:
    n = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    out = np.zeros_like(pos)
    for k in range(3):
        np.add.at(out, tris[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def top4(dense) -> tuple:
    j = np.argsort(-dense, axis=1)[:, :4]
    w = np.take_along_axis(dense, j, 1)
    return j, w / np.maximum(w.sum(1, keepdims=True), 1e-12)


def _drop_unused(g: dict, blob) -> tuple:
    """Vyhodi data, na ktera uz nic neodkazuje (puvodni mesh po zjemneni)."""
    used = {}

    def keep(owner, key):
        owner[key] = used.setdefault(owner[key], len(used))

    for m in g["meshes"]:
        for p in m["primitives"]:
            for key in p["attributes"]:
                keep(p["attributes"], key)
            keep(p, "indices")
    for s in g.get("skins", []):
        keep(s, "inverseBindMatrices")
    for a in g.get("animations", []):
        for s in a["samplers"]:
            keep(s, "input")
            keep(s, "output")
    for key in ("images", "textures", "samplers"):
        g.pop(key, None)                    # texturu dodava kresba, ne model
    for m in g.get("materials", []):
        for key in [k for k in m if k.endswith("Texture")]:
            del m[key]
        pbr = m.get("pbrMetallicRoughness", {})
        for key in [k for k in pbr if k.endswith("Texture")]:
            del pbr[key]
    views, out = {}, bytearray()
    new_views = []
    accessors = [None] * len(used)
    for old, new in used.items():
        acc = dict(g["accessors"][old])
        v = acc["bufferView"]
        if v not in views:
            src = g["bufferViews"][v]
            start = src.get("byteOffset", 0)
            _pad(out)
            views[v] = len(new_views)
            new_views.append(dict(src, byteOffset=len(out)))
            out.extend(blob[start:start + src["byteLength"]])
        acc["bufferView"] = views[v]
        accessors[new] = acc
    g["accessors"], g["bufferViews"] = accessors, new_views
    return g, out


def _primitive(g, blob, pos, nrm, j, w, tris, material: int, colour=None) -> dict:
    # nejmensi typ, do ktereho se indexy vejdou: modely tahne televize pres wifi
    jt, jc = (np.uint8, 5121) if j.max() < 256 else (np.uint16, 5123)
    it, ic = (np.uint16, 5123) if len(pos) < 65535 else (np.uint32, 5125)
    attributes = {
        "POSITION": _accessor(g, blob, pos.astype(np.float32), 5126, "VEC3", 34962, minmax=True),
        "NORMAL": _accessor(g, blob, nrm.astype(np.float32), 5126, "VEC3", 34962),
        "JOINTS_0": _accessor(g, blob, j.astype(jt), jc, "VEC4", 34962),
        "WEIGHTS_0": _accessor(g, blob, w.astype(np.float32), 5126, "VEC4", 34962)}
    if colour is not None:
        attributes["COLOR_0"] = _accessor(g, blob, colour.astype(np.float32), 5126, "VEC3", 34962)
    return {"attributes": attributes, "material": material,
            "indices": _accessor(g, blob, tris.reshape(-1).astype(it), ic, "SCALAR", 34963)}


def smooth_glb(src: str | Path, dst: str | Path, levels: int = 2, keep: float = 1.0) -> Path:
    model = Model(src)
    pos, dense, tris, mat = subdivide(*weld(model), levels, keep)
    nrm = vertex_normals(pos, tris)
    j, w = top4(dense)
    g, blob = json.loads(json.dumps(model.g)), bytearray(model.bin)
    prims = [p for m in g["meshes"] for p in m["primitives"]]
    for i, prim in enumerate(prims):
        used, local = np.unique(tris[mat == i], return_inverse=True)
        new = _primitive(g, blob, pos[used], nrm[used], j[used], w[used],
                         local.reshape(-1, 3), prim["material"])
        prim.clear()
        prim.update(new)
    return write_glb(dst, *_drop_unused(g, blob))


def pull_inside(mm: np.ndarray, outline: list, margin: float = 0.6) -> np.ndarray:
    """Body listu, ktere po vyhlazeni vykoukly za vytisteny obrys, vrati tesne dovnitr.

    Oblouk mezi vrcholy je vypuklejsi nez puvodni hrana; za obrysem uz je na fotce
    bily papir a na okraji zvirete by svitil."""
    ppm = 4.0
    lo = mm.min(0) - 5
    size = np.ceil((mm.max(0) + 5 - lo) * ppm).astype(int)
    body = np.zeros((size[1], size[0]), np.uint8)
    for poly in outline:
        cv2.fillPoly(body, [np.round((np.asarray(poly) - lo) * ppm).astype(np.int32)], 255)
    r = int(2 * margin * ppm) | 1
    core = cv2.erode(body, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (r, r)))
    px = np.round((mm - lo) * ppm).astype(int)
    out = np.where(body[px[:, 1], px[:, 0]] == 0)[0]
    if not len(out):
        return mm
    _, label = cv2.distanceTransformWithLabels(255 - core, cv2.DIST_L2, 5,
                                               labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.where(core > 0)
    where = np.zeros((label.max() + 1, 2))
    where[label[ys, xs]] = np.stack([xs, ys], 1)
    res = mm.copy()
    res[out] = where[label[px[out, 1], px[out, 0]]] / ppm + lo
    return res


# --- oci ---------------------------------------------------------------------

def _hits(posed, tris, uv, axes) -> list:
    """Pruseciky paprsku (kolmo na list) s povrchem: [(hloubka, trojuhelnik, barycentricky)]."""
    a, b, c = (posed[tris[:, k]][:, axes[:2]] for k in range(3))
    d = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    d = np.where(np.abs(d) < 1e-14, np.nan, d)
    w1 = ((uv[0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (uv[1] - a[:, 1])) / d
    w2 = ((b[:, 0] - a[:, 0]) * (uv[1] - a[:, 1]) - (uv[0] - a[:, 0]) * (b[:, 1] - a[:, 1])) / d
    bary = np.stack([1 - w1 - w2, w1, w2], 1)
    hit = np.where(np.nanmin(np.where(np.isnan(bary), -1, bary), 1) >= -1e-6)[0]
    depth = (posed[tris[hit]][:, :, axes[2]] * bary[hit]).sum(1)
    return [(float(z), int(t), bary[t]) for z, t in zip(depth, hit)]


def _ball(outward, up, radius, iris, rings=16, sectors=24) -> tuple:
    """Koule s pupilou, duhovkou a tmavym okrajem kolem osy `outward`."""
    up = up - outward * (up @ outward)
    up /= np.linalg.norm(up)
    side = np.cross(up, outward)
    # hustsi prstence kolem osy, at je hrana pupily ostra
    th = np.pi * np.linspace(0, 1, rings + 1) ** 1.5
    ph = np.linspace(0, 2 * np.pi, sectors, endpoint=False)
    dirs = np.array([np.cos(t) * outward + np.sin(t) * (np.cos(p) * side + np.sin(p) * up)
                     for t in th for p in ph])
    deg = np.degrees(np.repeat(th, sectors))[:, None]
    iris = np.asarray(iris, float)
    colour = np.where(deg < 27, 0.004, np.where(deg < 58, iris * (1.25 - deg / 130), 0.012))
    tris = []
    for r in range(rings):
        for s in range(sectors):
            a, b = r * sectors + s, r * sectors + (s + 1) % sectors
            tris += [[a, a + sectors, b], [b, a + sectors, b + sectors]]
    return dirs * radius, dirs, colour, np.array(tris)


def add_eyes(path: str | Path, shape, *, iris=(0.45, 0.2, 0.04), size: float = 1.0,
             bulge: float = 0.45, at=None) -> int:
    """Prida do hotoveho GLB oci tam, kde je ma sablona. Sedi na povrchu a jede s nim.

    `at` [x, y] v mm listu je posune: krouzek na sablone se klade odhadem z obalky
    hlavy a ocni dulek modelu byva o kus vedle. Dva body [[x, y], [x, y]] jsou pro
    tvory kreslene shora nebo zepredu: obe oci jsou na strane ke ctenari listu.
    `bulge` je podil polomeru, o ktery bulva vystupuje z kuze. Vraci pocet oci."""
    if not shape.eye:
        return 0
    model = Model(path)
    place = shape.placement
    x, y, r_mm = shape.eye
    pair = at is not None and np.ndim(at) == 2
    posed, posed_n = model.posed(shape.anim or None, shape.time)
    a0, a1, a2 = place.axes
    ends = []
    for px, py in (at if pair else [at or (x, y)]):
        uv = np.array([((px - place.offset_x_mm) / place.mm_per_unit + place.origin_u) * place.flip[0],
                       ((py - place.offset_y_mm) / place.mm_per_unit + place.origin_v) * place.flip[1]])
        hits = _hits(posed, model.indices, uv, list(place.axes))
        if not hits:
            raise ValueError(f"{shape.key}: oko {px}, {py} neleží na modelu")
        near, far = min(hits, key=lambda h: h[0]), max(hits, key=lambda h: h[0])
        if pair:
            right, top = np.eye(3)[a0] * place.flip[0], -np.eye(3)[a1] * place.flip[1]
            ends.append((far, 1.0) if np.cross(right, top)[a2] > 0 else (near, -1.0))
        else:
            ends += [(near, -1.0), (far, 1.0)]
    dense = np.zeros((len(model.positions), len(model.skin_joints)))
    np.add.at(dense, (np.arange(len(dense))[:, None], model.joints), model.weights)
    world = model.global_matrices(shape.anim or None, shape.time)
    skin = world[model.skin_joints] @ model.inverse_bind

    g, blob = json.loads(json.dumps(model.g)), bytearray(model.bin)
    parts, base = [], 0
    for (_, t, bary), sign in ends:
        corner = model.indices[t]
        j, w = top4((dense[corner] * bary[:, None]).sum(0)[None])
        inv = np.linalg.inv(np.einsum("k,kij->ij", w[0], skin[j[0]]))
        n = (posed_n[corner] * bary[:, None]).sum(0)
        # napul z normaly, napul ze smeru od osy tela: jinak u zvirete s uzkym
        # celem koukaji oci do nebe
        side = np.zeros(3)
        side[a2] = sign
        n = n / np.linalg.norm(n) + side * (0.3 if pair else 1.0)
        n /= np.linalg.norm(n)
        up = np.zeros(3)
        up[place.axes[1]] = -place.flip[1]
        radius = r_mm / place.mm_per_unit * size
        surface = (posed[corner] * bary[:, None]).sum(0)
        p, d, c, tris = _ball(n, up, radius, iris)
        p = (p + surface - n * radius * (1 - bulge)) @ inv[:3, :3].T + inv[:3, 3]
        d = d @ inv[:3, :3].T
        parts.append((p, d / np.linalg.norm(d, axis=1, keepdims=True), np.repeat(j, len(p), 0),
                      np.repeat(w, len(p), 0), np.broadcast_to(c, (len(p), 3)), tris + base))
        base += len(p)
    pos, nrm, j, w, colour, tris = (np.concatenate(x) for x in zip(*parts))
    g.setdefault("materials", []).append({"name": EYE_MATERIAL, "pbrMetallicRoughness": {
        "baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": 0.12}})
    mesh = next(n["mesh"] for n in g["nodes"] if "skin" in n and "mesh" in n)
    g["meshes"][mesh]["primitives"].append(
        _primitive(g, blob, pos, nrm, j, w, tris, len(g["materials"]) - 1, colour))
    write_glb(path, g, blob)
    return len(ends)
