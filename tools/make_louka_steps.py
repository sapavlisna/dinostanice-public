"""Dopise mravenci a kobylce klip Steps: kroky, pri kterych noha opravdu stoji.

Klip Walk z tools/make_louka_bugs.py nohama jen kyva: nahoru i dolu po tehle
care, bez opory o zem, takze se z nej neda odecist krok a telo po zemi klouze.
Walk ale zustava, jak je — nese pozu, ze ktere vznikla vytistena sablona. Steps je
vedle nej a scena ho hraje pres `clip_for.move` ve scenes/louka/scene.json.

Trojnozkova chuze: tri nohy stoji a rovnomerne se sunou dozadu (tim telo dopredu),
tri se mezitim zvednou a prenesou. Noha je jedna kost bez kolena: miri za spickou, ktera
jde po primce, a co by ohnula v kolene, to se zkrati nebo protahne.

    python tools/make_louka_steps.py
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from dinostanice.glbexport import _accessor, write_glb  # noqa: E402
from dinostanice.gltf import Model  # noqa: E402

CLIP = "Steps"
Z = (0, 0, 1)
STANCE = 0.6             # podil cyklu, kdy noha stoji
PHASE = {"L0": 0.0, "R1": 0.0, "L2": 0.0, "R0": 0.5, "L1": 0.5, "R2": 0.5}
# perioda (s), draha nohy pri stani a zdvih v jednotkach modelu (telo ~ 1)
BUGS = {
    "ant": {"period": 0.6, "sweep": 0.16, "lift": 0.05},
    "grasshopper": {"period": 0.9, "sweep": 0.13, "lift": 0.045},
}


def quat(axis, angle):
    return np.array([*(np.asarray(axis, float) * math.sin(angle / 2)), math.cos(angle / 2)])


def mul(a, b):
    (ax, ay, az, aw), (bx, by, bz, bw) = a, b
    return np.array([aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw,
                     aw * bw - ax * bx - ay * by - az * bz])


def arc(a, b):
    """Nejkratsi otoceni smeru `a` do smeru `b`."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    q = np.array([*np.cross(a, b), 1 + a @ b])
    return q / np.linalg.norm(q)


def turned(q, v):
    return mul(mul(q, np.array([*v, 0.0])), q * [-1, -1, -1, 1])[:3]


def foot(phase, sweep, lift):
    """(posun nohy dozadu od stredu, vyska) ve fazi kroku."""
    p = phase % 1
    if p < STANCE:
        return sweep * (p / STANCE - 0.5), 0.0
    u = (p - STANCE) / (1 - STANCE)
    return sweep * (0.5 - (u - math.sin(2 * math.pi * u) / (2 * math.pi))), lift * math.sin(math.pi * u) ** 2


def add_steps(key, period, sweep, lift):
    path = ROOT / f"data/models_src/{key}.glb"
    model = Model(path)
    g, blob = json.loads(json.dumps(model.g)), bytearray(model.bin)
    if any(a["name"] == CLIP for a in g["animations"]):
        sys.exit(f"{key}: klip {CLIP} uz v modelu je; vrat puvodni soubor z gitu a pust znovu")
    nodes = {n.get("name"): i for i, n in enumerate(g["nodes"])}
    frames = 41
    times = np.linspace(0, period, frames, dtype=np.float32)
    t_acc = _accessor(g, blob, times, 5126, "SCALAR", minmax=True)
    samplers, channels = [], []

    def track(node, values, prop="rotation"):
        out = _accessor(g, blob, np.asarray(values, np.float32), 5126,
                        "VEC4" if prop == "rotation" else "VEC3")
        samplers.append({"input": t_acc, "output": out, "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": nodes[node], "path": prop}})

    # osy rodice (Body) jsou z Blenderu: x do strany, -y dopredu, z nahoru
    for leg, phase in PHASE.items():
        base = np.array(g["nodes"][nodes["Leg" + leg]]["rotation"], float)
        tip = turned(base, g["nodes"][nodes[f"Leg{leg}_end"]]["translation"])
        aim, size = [], []
        for t in times / period:
            back, up = foot(t + phase, sweep, lift)
            goal = tip + [0, back, up]
            aim.append(mul(arc(tip, goal), base))
            size.append([1, np.linalg.norm(goal) / np.linalg.norm(tip), 1])
        track("Leg" + leg, aim)
        track("Leg" + leg, size, "scale")
    head = np.array(g["nodes"][nodes["Head"]]["rotation"], float)
    track("Head", [mul(quat(Z, math.radians(3) * math.sin(2 * math.pi * t)), head)
                   for t in times / period])

    g["animations"].append({"name": CLIP, "samplers": samplers, "channels": channels})
    write_glb(path, g, blob)
    print(f"{key}: krok {sweep / STANCE:.2f} za {period} s")


if __name__ == "__main__":
    for bug, spec in BUGS.items():
        add_steps(bug, **spec)
