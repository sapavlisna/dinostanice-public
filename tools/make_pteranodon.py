"""Postavi letajiciho ptakojestera z modelu, ktery prisel bez kostry.

Animovany pterosaur se pod otevrenou licenci sehnat neda (viz CREDITS.md), zato
staticky ano. Tenhle nastroj z nej vyrobi tvora, ktery mava kridly: vytahne
jednoho ze tri v puvodni scene, narovna ho do kanonicke polohy vcetne hlavy
natocene do strany, odvodi kostru z geometrie a dopise animaci letu a pozu
"Sheet" pro predlohu.

    python tools/make_pteranodon.py
"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dinostanice.glbexport import write_skinned
from dinostanice.gltf import Model
from make_axolotl import shells

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/models_src/pterosaurs_scene.glb"
DST = ROOT / "data/models_src/pteranodon.glb"

SHOULDER = 0.12          # podil rozpeti, kde kridlo zacina (uvnitr = trup)
ELBOW = 0.45             # kde se kridlo lame na vnejsi cast
FLAP_DEG = 26.0          # rozkmit vnitrniho kridla
TIP_DEG = 20.0           # pridavek vnejsi casti
LAG = 0.16               # zpozdeni spicky za ramenem, v podilu cyklu
PERIOD = 1.4
FRAMES = 24
HEAD_PITCH = 38.0        # sklon zobaku; s mensim splyne hreben s krkem
HEAD_NOD_DEG = 3.0       # hlava pri mavnuti jen lehce kyvne
# Scena letce sklani cumakem dolu, zobak by pak mirel k zemi: v letu se proto
# trup i hlava zvednou. Predlohy se to netyka.
FLY_BODY_UP = 12.0
FLY_HEAD_UP = 26.0

# Poza pro predlohu: telo shora, hlava otocena z profilu, aby na listu byl zobak,
# oko i hreben. Kridla drzi uhel, ve kterem se kreslily uz prvni listy.
SHEET_ROLL = 90.0
SHEET_WING = 24.7
SHEET_TIP = 15.4


def split_bodies(model: Model, verts: np.ndarray) -> list[np.ndarray]:
    """Rozdeli scenu na jednotlive tvory podle prekryvu obalek primitiv.

    Kridla maji teziste daleko od tela, takze shlukovat podle stredu primitiv
    nestaci — spojuji se az protinajici se obalky.
    """
    boxes = [(verts[p.first_vertex:p.first_vertex + p.vertex_count].min(0),
              verts[p.first_vertex:p.first_vertex + p.vertex_count].max(0))
             for p in model.primitives]
    parent = list(range(len(boxes)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for i in range(len(boxes)):
        for k in range(i + 1, len(boxes)):
            lo = np.maximum(boxes[i][0], boxes[k][0])
            hi = np.minimum(boxes[i][1], boxes[k][1])
            if np.all(hi - lo > -0.02):
                a, b = find(i), find(k)
                if a != b:
                    parent[b] = a

    groups: dict[int, list[int]] = {}
    for i in range(len(boxes)):
        groups.setdefault(find(i), []).append(i)
    masks = []
    for prims in groups.values():
        keep = np.zeros(len(model.indices), bool)
        for i in prims:
            p = model.primitives[i]
            keep[p.first_index // 3: p.first_index // 3 + p.index_count // 3] = True
        masks.append(keep)
    return sorted(masks, key=lambda m: -int(m.sum()))


def _occupancy(points: np.ndarray, grid: int = 28) -> np.ndarray:
    """Hruba voxelova maska mraku, znormovana na jednotkovou krychli."""
    lo, hi = points.min(0), points.max(0)
    idx = np.clip(((points - lo) / np.maximum(hi - lo, 1e-9) * (grid - 1)).astype(int),
                  0, grid - 1)
    vox = np.zeros((grid,) * 3, bool)
    vox[idx[:, 0], idx[:, 1], idx[:, 2]] = True
    return vox


def symmetry_axis(verts: np.ndarray, steps: int = 40) -> np.ndarray:
    """Normala roviny, podle ktere je tvor nejlepe zrcadlovy.

    Osy z PCA nestaci: tvor je zachyceny uprostred mavnuti, jedno kridlo vys
    nez druhe, takze rozptyl miri sikmo. Symetrii ale mavnuti neporusi — levy
    a pravy bok tvora jsou porad zrcadlove.
    """
    centred = verts - verts.mean(0)
    best, score = np.array([1.0, 0.0, 0.0]), -1.0
    for theta in np.linspace(0, np.pi, steps, endpoint=False):
        for phi in np.linspace(0, np.pi, steps, endpoint=False):
            n = np.array([np.sin(theta) * np.cos(phi), np.sin(theta) * np.sin(phi),
                          np.cos(theta)])
            mirrored = centred - 2 * np.outer(centred @ n, n)
            a, b = _occupancy(centred), _occupancy(mirrored)
            overlap = float((a & b).sum()) / max(float((a | b).sum()), 1.0)
            if overlap > score:
                best, score = n, overlap
    return best


def canonicalise(verts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Otoci tvora do os: x rozpeti kridel, y vyska, z delka tela.

    Vraci otocene vrcholy a bazi, aby slo stejne otocit i normaly.
    """
    centre = verts.mean(0)
    n = symmetry_axis(verts)
    centred = verts - centre

    # v rovine symetrie je delka tela smer s nejvetsim rozptylem, vyska zbytek
    plane = centred - np.outer(centred @ n, n)
    _, _, vh = np.linalg.svd(plane, full_matrices=False)
    length, up = vh[0], np.cross(n, vh[0])
    basis = np.stack([n, up / np.linalg.norm(up), length])
    if np.linalg.det(basis) < 0:
        basis[1] *= -1
    return centred @ basis.T, basis


def split_head(verts: np.ndarray, tris: np.ndarray, group: np.ndarray):
    """Masky vrcholu (krk, lebka) a stredy obou oci.

    Hlava i krk maji spolecny material, ale kazde je vlastni skorapka: krk je ta,
    ktera zacina uvnitr trupu, lebka vsechno pred nim.
    """
    _, weld = np.unique((verts * 1e4).round().astype(int), axis=0, return_inverse=True)
    weld = weld.ravel()
    middle = np.zeros(int(weld.max()) + 1, bool)
    limit = 0.15 * np.abs(verts[:, 0]).max()
    for k in np.unique(group):                   # jen dily u osy tela, kridla a nohy ne
        used = np.unique(tris[group == k])
        if np.abs(verts[used, 0]).max() < limit and verts[used, 2].min() > 0.25:
            middle[weld[used]] = True
    neck, skull = np.zeros(len(verts), bool), np.zeros(len(verts), bool)
    ids = np.flatnonzero(middle)
    local = np.full(len(middle), -1)
    local[ids] = np.arange(len(ids))
    inside = weld[tris][middle[weld[tris]].all(1)]
    pieces = [np.isin(weld, ids[p]) for p in shells(local[inside], len(ids))]
    first = min(range(len(pieces)), key=lambda i: verts[pieces[i], 2].min())
    for i, p in enumerate(pieces):
        (neck if i == first else skull)[p] = True

    # panenky: jediny dil hlavy, ktery tvori prave dve stejne skorapky
    for k in np.unique(group[skull[tris].all(1)]):
        used = np.unique(tris[group == k])
        parts = [p for p in pieces if p[used].any()]
        if len(parts) == 2:
            return neck, skull, [verts[p].mean(0) for p in parts]
    raise ValueError("na hlave se nenasly oci")


def straighten_head(verts: np.ndarray, normals: np.ndarray, neck: np.ndarray,
                    skull: np.ndarray, eyes: list):
    """Natoci hlavu do osy tela; bez toho by z ni zrcadleni udelalo dva zobaky.

    Predloha ma tvora, ktery kouka do strany. Lebka se otoci vcelku tak, aby jeji
    vlastni rovina soumernosti splynula s rovinou tela, krk se k ni plynule dohne.
    """
    out, out_n = verts.copy(), normals.copy()
    skull_v = verts[skull]
    beak = skull_v[skull_v[:, 2].argmax()]
    crest = skull_v[np.linalg.norm(skull_v - beak, axis=1).argmax()]

    side = eyes[1] - eyes[0]
    side *= np.sign(side[0]) / np.linalg.norm(side)
    ahead = beak - crest
    ahead -= side * (ahead @ side)
    ahead /= np.linalg.norm(ahead)
    pitch = np.radians(HEAD_PITCH)
    goal_ahead = np.array([0.0, -np.sin(pitch), np.cos(pitch)])
    frame = np.stack([side, np.cross(ahead, side), ahead])
    goal = np.stack([[1.0, 0, 0], np.cross(goal_ahead, [1.0, 0, 0]), goal_ahead])
    turn = goal.T @ frame

    z = verts[neck, 2]
    lo, hi = np.quantile(z, 0.35), z.max()
    end = verts[neck][z > hi - 0.15 * (hi - lo)].mean(0)
    centre = (eyes[0] + eyes[1]) / 2
    onto = end - side * ((end - centre) @ side)          # konec krku v rovine soumernosti hlavy
    pivot = np.array([0.0, end[1], end[2]])

    out[skull] = (verts[skull] - onto) @ turn.T + pivot
    out_n[skull] = normals[skull] @ turn.T
    t = np.clip((z - lo) / (hi - lo), 0, 1)
    t = (t * t * (3 - 2 * t))[:, None]
    out[neck] = (1 - t) * verts[neck] + t * ((verts[neck] - end) @ turn.T + pivot)
    bent = (1 - t) * normals[neck] + t * (normals[neck] @ turn.T)
    out_n[neck] = bent / np.maximum(np.linalg.norm(bent, axis=1, keepdims=True), 1e-9)
    return out, out_n, pivot


def mirror_half(verts: np.ndarray, normals: np.ndarray, tris: np.ndarray,
                group: np.ndarray, sign: float, *labels: np.ndarray):
    """Nahradi jednu polovinu tvora zrcadlem te druhe.

    Predloha se kresli shora, takze musi byt soumerna — jinak dite dostane
    zvire s jednim kridlem nahoru a druhym dolu. Zrcadli se polovina na strane
    `sign`. Trojuhelniky pres rovinu se do ni
    pritahnou, jinak by mezi pulkami zustala skvira.
    """
    keep = (verts[tris][:, :, 0] * sign > 1e-6).any(axis=1)

    half_tris = tris[keep]
    half_group = group[keep]
    used = np.unique(half_tris)
    remap = np.full(len(verts), -1, np.int64)
    remap[used] = np.arange(len(used))

    v = verts[used].copy()
    n = normals[used].copy()
    seam = v[:, 0] * sign <= 1e-6
    v[seam, 0] = 0.0
    n[seam, 0] = 0.0
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    t = remap[half_tris]

    flip = np.array([-1.0, 1.0, 1.0])
    v2 = v * flip
    n2 = n * flip
    t2 = t[:, ::-1] + len(v)                     # zrcadleni obraci orientaci sten

    return (np.vstack([v, v2]), np.vstack([n, n2]), np.vstack([t, t2]),
            np.concatenate([half_group, half_group]),
            *(np.concatenate([lab[used], lab[used]]) for lab in labels))


def head_direction(verts: np.ndarray) -> float:
    """Znamenko osy z, na kterem lezi hlava.

    Porovnava se objem obalky obou koncu, ne pocet vrcholu: hlava s hrebenem je
    mohutna, ale nohy s roztazenymi prsty maji vic geometrie a podle poctu
    vrcholu by vyhraly (namereno 10642 prstovych proti 6816 hlavovym).
    """
    z = verts[:, 2]
    edge = 0.6 * np.abs(z).max()

    def bulk(sel):
        q = verts[sel]
        return float(np.prod(q.max(0) - q.min(0))) if len(q) else 0.0

    return 1.0 if bulk(z > edge) > bulk(z < -edge) else -1.0


def build_rig(verts: np.ndarray, neck: np.ndarray, skull: np.ndarray, pivot: np.ndarray):
    """Kostra ze symetrie: trup, krk, hlava a dve dvoudilna kridla."""
    span = float(np.abs(verts[:, 0]).max())
    shoulder, elbow = SHOULDER * span, ELBOW * span
    root = np.array([0.0, float(np.median(verts[neck, 1])), float(verts[neck, 2].min())])

    names = [("Body", -1, (0.0, 0.0, 0.0)),
             ("Neck", 0, tuple(float(c) for c in root)),
             ("Head", 1, tuple(float(c) for c in pivot - root))]
    for side, sign in (("L", 1.0), ("R", -1.0)):
        names.append((f"Wing{side}", 0, (sign * shoulder, 0.0, 0.0)))
        names.append((f"WingTip{side}", len(names) - 1, (sign * (elbow - shoulder), 0.0, 0.0)))

    x = verts[:, 0]
    inner = np.clip((np.abs(x) - shoulder) / max(elbow - shoulder, 1e-6), 0, 1)
    outer = np.clip((np.abs(x) - elbow) / max(span - elbow, 1e-6), 0, 1)
    inner[neck | skull] = 0.0

    weights = np.zeros((len(verts), len(names)), np.float32)
    left = x >= 0
    weights[:, 0] = 1.0 - inner
    for side, wing in ((left, 3), (~left, 5)):
        weights[side, wing] = (inner * (1.0 - outer))[side]
        weights[side, wing + 1] = (inner * outer)[side]
    # krk preleva vahu trup -> krk -> hlava, lebka jede s hlavou vcelku
    t = np.clip((verts[neck, 2] - root[2]) / max(pivot[2] - root[2], 1e-6), 0, 1)
    weights[neck] = 0.0
    weights[neck, 0] = np.clip(1 - 2 * t, 0, 1)
    weights[neck, 2] = np.clip(2 * t - 1, 0, 1)
    weights[neck, 1] = 1 - weights[neck, 0] - weights[neck, 2]
    weights[skull] = 0.0
    weights[skull, 2] = 1.0

    joints = np.argsort(-weights, axis=1, kind="stable")[:, :4]
    return names, joints.astype(np.uint8), np.take_along_axis(weights, joints, axis=1)


def _quats(axis: int, angle: np.ndarray) -> np.ndarray:
    q = np.zeros((len(angle), 4), np.float32)
    q[:, axis] = np.sin(angle / 2)
    q[:, 3] = np.cos(angle / 2)
    return q


def flap(index: dict) -> dict:
    """Klip letu: kridla rotuji kolem podelne osy, spicka se opozduje."""
    times = np.linspace(0.0, PERIOD, FRAMES + 1)
    phase = 2 * np.pi * times / PERIOD
    channels = {}
    for side, sign in (("L", 1.0), ("R", -1.0)):
        channels[index[f"Wing{side}"]] = (
            times, _quats(2, sign * np.radians(FLAP_DEG) * np.sin(phase)))
        channels[index[f"WingTip{side}"]] = (
            times, _quats(2, sign * np.radians(TIP_DEG) * np.sin(phase - 2 * np.pi * LAG)))
    channels[index["Body"]] = (times, _quats(0, np.full(len(times), -np.radians(FLY_BODY_UP))))
    channels[index["Neck"]] = (times, _quats(0, np.full(len(times), -np.radians(FLY_HEAD_UP / 2))))
    channels[index["Head"]] = (
        times, _quats(0, np.radians(HEAD_NOD_DEG * np.sin(phase) - FLY_HEAD_UP / 2)))
    return {"Flying": channels}


def sheet(index: dict) -> dict:
    """Klip pro predlohu: jediny drzeny snimek, ne pohyb."""
    times = np.array([0.0, 1.0])

    def hold(axis, deg):
        return times, _quats(axis, np.full(2, np.radians(deg)))

    channels = {index[b]: hold(2, SHEET_ROLL / 2) for b in ("Neck", "Head")}
    for side, sign in (("L", 1.0), ("R", -1.0)):
        channels[index[f"Wing{side}"]] = hold(2, sign * SHEET_WING)
        channels[index[f"WingTip{side}"]] = hold(2, sign * SHEET_TIP)
    return {"Sheet": channels}


def main() -> None:
    model = Model(SRC)
    verts, normals = model.posed(None, 0.0)
    mask = split_bodies(model, verts)[2]         # nejsymetrictejsi z te trojice

    tris = model.indices[mask]
    used = np.unique(tris)
    remap = np.full(len(verts), -1, np.int64)
    remap[used] = np.arange(len(used))

    v, basis = canonicalise(verts[used])
    n = normals[used] @ basis.T

    palette = {m.get("name"): m.get("pbrMetallicRoughness", {})
               .get("baseColorFactor", [0.5, 0.55, 0.45, 1])[:3]
               for m in model.g.get("materials", [])}
    group = model.tri_material[mask]
    order = {g: i for i, g in enumerate(sorted(set(group.tolist())))}
    colours = [palette.get(model.primitives[g].material, [0.5, 0.55, 0.45])
               for g in sorted(order)]
    group = np.array([order[g] for g in group], np.int32)

    tris = remap[tris]
    if head_direction(v) < 0:
        v, n = v * [-1, 1, -1], n * [-1, 1, -1]
    neck, skull, eyes = split_head(v, tris, group)
    if v[skull][v[skull, 2].argmax(), 1] > v[neck, 1].mean():      # zobak miri k brichu
        turn = np.array([-1.0, -1.0, 1.0])
        v, n, eyes = v * turn, n * turn, [e * turn for e in eyes]
    # polovina i vyska kloubu se berou jeste s hlavou na stranu: kridla tak zustanou
    # presne tam, kde byla na listech vytistenych pred narovnanim hlavy
    sign = 1.0 if np.median(v[tris].mean(axis=1)[:, 0]) >= 0 else -1.0
    level = v[v[:, 0] * sign >= 0, 1].mean()
    v, n, pivot = straighten_head(v, n, neck, skull, eyes)
    v, n, tris, group, neck, skull = mirror_half(v, n, tris, group, sign, neck, skull)
    shift = np.array([0.0, level, v[:, 2].mean()])
    v, pivot = v - shift, pivot - shift

    names, joints, weights = build_rig(v, neck, skull, pivot)
    index = {name: i for i, (name, _, _) in enumerate(names)}
    write_skinned(
        DST, verts=v, normals=n, tris=tris, tri_group=group, colours=colours,
        joints=joints, weights=weights, skeleton=names, clips={**flap(index), **sheet(index)},
    )
    print(f"{DST} ({DST.stat().st_size // 1024} kB)")
    print(f"{len(v)} vrcholu, {len(tris)} trojuhelniku, rozpeti "
          f"{np.ptp(v[:, 0]):.2f}, delka {np.ptp(v[:, 2]):.2f}")


if __name__ == "__main__":
    main()
