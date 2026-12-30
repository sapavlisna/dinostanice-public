"""Pohyby z editoru (tools/editor): kontrola a zapis do exportovaneho GLB.

Jeden pohyb je `data/motions/<tvor>/<Jmeno>.json`. Pozy v nem jsou zdroj pro
editor, `baked` jsou z nich spocitane stopy vsech kosti — sem uz jde jen je
pripsat jako dalsi animaci. Existujicich klipu se zapis nedotyka: jeden z nich
nese pozu, ve ktere vznikla vytistena sablona.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np

from .glbexport import _accessor, write_glb
from .gltf import Model

ROOT = Path(__file__).resolve().parent.parent
MOTIONS = ROOT / "data/motions"
FORMAT = "dino-pohyb/1"

# Role, kterou smi pohyb ve scene hrat, a prubeh, ktery k ni patri. Jednorazovy
# klip planovac (web/scenelogic.js) dohraje a vrati se do stani, takze musi koncit
# v klidu; sednuti a lehnuti podrzi posledni pozu a vstava pozpatku; jidlo je smycka.
ROLE_MODE = {"look": "zpet", "jump": "zpet", "play": "zpet",
             "sit": "drz", "lie": "drz", "eat": "smycka"}
MODES = {"zpet", "drz", "smycka"}
WIDTH = {"rotation": 4, "translation": 3, "scale": 3}


class MotionError(ValueError):
    pass


def validate(motion: dict, nodes) -> None:
    """Vyhodi MotionError, kdyz by pohyb v modelu s uzly `nodes` nefungoval."""
    name = motion.get("name")
    if motion.get("format") != FORMAT:
        raise MotionError(f"{name}: neznámý formát {motion.get('format')!r}")
    mode, role = motion.get("mode"), motion.get("role")
    if mode not in MODES:
        raise MotionError(f"{name}: neznámý průběh {mode!r}")
    if role is not None and ROLE_MODE.get(role) != mode:
        raise MotionError(f"{name}: činnost {role!r} nejde s průběhem {mode!r}")
    baked = motion.get("baked") or {}
    frames, tracks = baked.get("frames", 0), baked.get("tracks")
    if not (baked.get("duration", 0) > 0 and frames >= 2 and tracks):
        raise MotionError(f"{name}: pohyb je prázdný")
    gone = sorted(set(tracks) - set(nodes))
    if gone:
        raise MotionError(f"{name}: model nemá kosti {', '.join(gone)} — "
                          "otevři pohyb v editoru a ulož ho znovu")
    for node, paths in tracks.items():
        for path, values in paths.items():
            try:
                v = np.asarray(values, np.float32)
            except (TypeError, ValueError) as e:
                raise MotionError(f"{name}: {node}.{path} nejsou čísla") from e
            if (path not in WIDTH or v.ndim != 2 or v.shape[1] != WIDTH[path]
                    or len(v) not in (1, frames) or not np.isfinite(v).all()):
                raise MotionError(f"{name}: {node}.{path} má špatná data")


def load(key: str, root: Path | None = None) -> list:
    """Pohyby jednoho tvora podle jmena."""
    out = []
    for p in sorted(((root or MOTIONS) / key).glob("*.json")):
        m = json.loads(p.read_text(encoding="utf-8"))
        if (m.get("creature"), m.get("name")) != (key, p.stem):
            raise MotionError(f"{p}: jméno nebo tvor uvnitř nesedí s cestou")
        out.append(m)
    return out


def roles(motions: list) -> dict:
    """{role: kratke jmeno klipu} k prepsani `clip_for` tvora."""
    out = {}
    for m in motions:
        role = m.get("role")
        if role in out:
            raise MotionError(f"činnost {role!r} mají dva pohyby: {out[role]} a {m['name']}")
        if role:
            out[role] = m["name"]
    # klip Sleep navazuje na konec puvodniho LieDown; po jinem lehnuti by se tvor prevalil
    return {**out, "sleep": None} if "lie" in out else out


def full_name(model: Model, motion: dict) -> str:
    """Jmeno klipu s prefixem armatury, stejnym jako ma v modelu Idle."""
    idle = model.clip("Idle")
    if idle is None:
        raise MotionError(f"{motion['name']}: model nemá klip Idle")
    return idle[: -len("Idle")] + motion["name"]


def digest(motion: dict) -> str:
    text = json.dumps(motion, sort_keys=True, ensure_ascii=False)
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]


def digests(glb: Path) -> set:
    """Otisky pohybu, ktere uz v exportovanem GLB jsou."""
    return {a["extras"]["motion"] for a in Model(glb).g.get("animations", [])
            if "motion" in a.get("extras", {})}


def add_clips(glb: Path, motions: list) -> None:
    """Pripise pohyby do GLB na miste."""
    model = Model(glb)
    g, blob = json.loads(json.dumps(model.g)), bytearray(model.bin)
    size = float(np.ptp(model.posed(None, 0)[0], axis=0).max())
    for m in motions:
        validate(m, model.node_names)
        if model.clip(m["name"]):
            raise MotionError(f"{m['name']}: klip toho jména už model má")
        baked = m["baked"]
        times = np.linspace(0, baked["duration"], baked["frames"], dtype=np.float32)
        t_all = _accessor(g, blob, times, 5126, "SCALAR", minmax=True)
        t_one = _accessor(g, blob, times[:1], 5126, "SCALAR", minmax=True)
        samplers, channels = [], []
        for node, paths in baked["tracks"].items():
            for path, values in paths.items():
                v = np.asarray(values, np.float32)
                out = _accessor(g, blob, v, 5126, "VEC4" if path == "rotation" else "VEC3")
                samplers.append({"input": t_all if len(v) > 1 else t_one, "output": out,
                                 "interpolation": "LINEAR"})
                channels.append({"sampler": len(samplers) - 1,
                                 "target": {"node": model.node_names.index(node), "path": path}})
        g["animations"].append({"name": full_name(model, m), "samplers": samplers,
                                "channels": channels, "extras": {"motion": digest(m)}})
    write_glb(glb, g, blob)

    # model se mohl od ulozeni pohybu zmenit; bez navaznosti na Idle by tvor ve scene poskocil
    idle = model.posed(model.clip("Idle"), 0)[0]
    done = Model(glb)
    for m in motions:
        if m["mode"] == "smycka":
            continue
        gap = np.abs(done.posed(full_name(model, m), 0)[0] - idle).max() / size
        if gap > 1e-3:
            raise MotionError(f"{m['name']}: nezačíná v klidové póze modelu — "
                              "otevři pohyb v editoru a ulož ho znovu")


def stale(root: Path | None = None, models: Path | None = None) -> list:
    """Tvorove, jejichz exportovany model nema prave ty pohyby, co jsou ulozene."""
    root, models = root or MOTIONS, models or ROOT / "data/models3d"
    return [p.stem for p in sorted(models.glob("*.glb"))
            if digests(p) != {digest(m) for m in load(p.stem, root)}]
