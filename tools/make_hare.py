"""Postaví zajíce pro les.

    python tools/make_hare.py

Tvar je spočítaný (vzdálenostní pole + marching cubes), bez cizí předlohy. Kostru a klipy má
z lišky (Quaternius, CC0): skript spočítá, kde klouby lišky u zajíce skončí (kratší nohy,
zvednutý krk, uši nahoru), postaví tvar kolem nich, zapíše je jako landmarks do
`tools/bindmaps/zajic.json` a nechá `tools/blender_bind.py` tvar na kostru navléknout.

Souřadnice jsou jednotky lišky: x do strany, y nahoru, z k hlavě. Po vytištění listu tvar neměnit.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(Path(__file__).resolve().parent)]

from dinostanice.gltf import Model  # noqa: E402
from make_space import ball, chain, limb, relax, rot, sm, surface  # noqa: E402
from scena import DEFAULT_BLENDER, read_env  # noqa: E402

MAP = ROOT / "tools/bindmaps/zajic.json"
OBJ = ROOT / "out/zajic_tvar.obj"
DROP = 0.62                  # o kolik je hřbet níž než u lišky
NECK, NECK_LEN = 34, 0.62    # zvednutí krku (°) a jeho délka vůči lišce
EAR, EAR_TIP = 0.80, (0.26, 1.34, -0.34)
TAIL = 1.9


def skeleton():
    """Klouby zajíce: stejný výpočet, jaký s landmarks udělá blender_bind."""
    fox = Model(ROOT / "data/models_src/fox.glb")
    W = fox.global_matrices(None, 0.0)
    f = {n: W[i][:3, 3] for i, n in enumerate(fox.node_names)}
    j = {n: f[n] - [0, DROP, 0] for n in ("Back", "Torso", "Torso2", "Torso3", "Neck1",
                                          "FrontUpperLeg.L", "BackLeg.L")}
    k = np.mean([1 - DROP / f[n][1] for n in ("FrontUpperLeg.L", "BackLeg.L")])
    for root, names in (("FrontUpperLeg.L", ("FrontLowerLeg.L", "IKFrontLeg.L", "FF.L", "FF.L_end")),
                        ("BackLeg.L", ("BackUpperLeg.L", "BackLowerLeg.L", "IKBackLeg.L", "FFB.L", "FFB.L_end"))):
        for n in names:
            j[n] = j[root] + k * (f[n] - f[root])
    up = rot((1, 0, 0), -NECK)
    for a, b in (("Neck1", "Neck2"), ("Neck2", "Neck3"), ("Neck3", "Head")):
        j[b] = j[a] + NECK_LEN * up @ (f[b] - f[a])
    j["Head_end"] = j["Head"] + rot((1, 0, 0), -4) @ (f["Head_end"] - f["Head"]) * 1.15
    j["Ear1.L"] = j["Neck3"] + EAR * up @ (f["Ear1.L"] - f["Neck3"])
    j["Ear4.L_end"] = j["Ear1.L"] + EAR_TIP
    j["Tail1"] = j["Back"] + (f["Tail1"] - f["Back"])
    j["Tail2"] = j["Tail1"] + TAIL * (f["Tail2"] - f["Tail1"])
    return j


def tilted(p, c, r, deg):
    """Elipsoid otočený v bokorysu; + zvedá přední konec."""
    return ball((p - np.asarray(c, float)) @ rot((1, 0, 0), -deg), (0, 0, 0), r)


def frame(a, b, side):
    y = (b - a) / np.linalg.norm(b - a)
    x = side - y * (side @ y)
    x /= np.linalg.norm(x)
    return np.stack([x, y, np.cross(x, y)], 1)


def body(j):
    fu, fl, fk, ff = (j[n] for n in ("FrontUpperLeg.L", "FrontLowerLeg.L", "IKFrontLeg.L", "FF.L"))
    bu, bl, bk, bf = (j[n] for n in ("BackUpperLeg.L", "BackLowerLeg.L", "IKBackLeg.L", "FFB.L"))
    head, nose = j["Head"], j["Head_end"]
    ear0, ear1 = j["Ear1.L"], j["Ear4.L_end"]

    def field(p):
        q = p.copy()
        q[..., 0] = np.abs(q[..., 0])
        # trup: hluboký hrudník, vtažené břicho, vysoko klenutá záď
        f = tilted(p, (0, 1.12, 0.88), (0.365, 0.440, 0.62), 4)
        f = sm(f, tilted(p, (0, 1.29, 0.22), (0.360, 0.410, 0.76), -7), 0.14)
        f = sm(f, tilted(p, (0, 1.27, -0.38), (0.420, 0.570, 0.62), -8), 0.16)
        # krk a hlava
        f = sm(f, limb(p, (0, 1.30, 1.10), head - [0, 0.10, 0.06], 0.370, 0.270), 0.14)
        skull = tilted(p, head + [0, 0.05, 0.17], (0.300, 0.345, 0.420), -16)
        muzzle = tilted(p, head + 0.84 * (nose - head) + [0, 0.03, 0], (0.205, 0.225, 0.270), -14)
        cheek = tilted(q, head + [0.130, -0.085, 0.32], (0.160, 0.215, 0.270), -12)
        h = sm(sm(skull, muzzle, 0.14), cheek, 0.08)
        f = sm(f, h, 0.08)
        # zadní noha: mohutné stehno, tenké lýtko, dlouhá tlapa
        thigh = tilted(q, (0.285, 0.98, -0.300), (0.190, 0.470, 0.440), -25)
        leg = chain(q, [(bu + [0, 0.02, 0.02], 0.185), ((bu + bl) / 2 + [0, 0.02, 0], 0.150), (bl, 0.112),
                        ((bl + bk) / 2, 0.098), (bk + [0, -0.02, 0], 0.104)], 0.05)
        paw = sm(limb(q, (bk[0], 0.098, bk[2] - 0.02), (bf[0], 0.092, bf[2] + 0.24), 0.098, 0.092),
                 ball(q, (bf[0], 0.098, bf[2] + 0.26), (0.122, 0.098, 0.155)), 0.03)
        f = sm(f, sm(sm(thigh, leg, 0.09), paw, 0.05), 0.09)
        # přední noha
        shoulder = tilted(q, (0.250, 1.00, 1.06), (0.160, 0.350, 0.260), 16)
        leg = chain(q, [(fu + [-0.04, 0.02, -0.02], 0.165), (fl, 0.128), ((fl + fk) / 2, 0.102),
                        (fk, 0.098)], 0.05)
        paw = sm(limb(q, (fk[0], 0.096, fk[2]), (ff[0], 0.092, ff[2] + 0.04), 0.096, 0.092),
                 ball(q, (ff[0], 0.098, ff[2] + 0.06), (0.116, 0.098, 0.135)), 0.03)
        f = sm(f, sm(sm(shoulder, leg, 0.08), paw, 0.05), 0.08)
        f = sm(f, tilted(p, j["Tail2"] + [0, 0.05, -0.02], (0.150, 0.175, 0.250), -48), 0.05)
        # uši: lžíce prohnutá ven, dole stažená do trubky
        F = frame(ear0, ear1, np.array([1.0, 0, 0.25]))
        L = np.linalg.norm(ear1 - ear0)
        e = (q - ear0) @ F
        e = np.stack([e[..., 0], e[..., 1] / L, e[..., 2]], -1)
        t = np.clip(e[..., 1], 0, 1)
        half = 0.080 + 0.142 * np.sin(np.pi * np.clip(t, 0, 1) ** 0.85) ** 0.9 * (1 - 0.18 * t)
        bend = 0.55 * (e[..., 2] ** 2) / half
        flat = np.stack([(e[..., 0] - bend + 0.03) / 0.062, (e[..., 1] - 0.50) / 0.545, e[..., 2] / half], -1)
        n = np.linalg.norm(flat, axis=-1)
        f = sm(f, (n - 1) * 0.055, 0.035)
        return f

    return field


def main():
    j = skeleton()
    v, _, t = relax(surface(body(j), (-0.75, -0.06, -1.45), (0.75, 3.60, 2.85), 0.026), 2)
    lo, hi = v.min(0), v.max(0)
    size = hi[2] - lo[2]
    off = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    print(f"TVAR {len(t)} trojúhelníků, délka {size:.2f}, výška {hi[1] - lo[1]:.2f}, podrážky {lo[1]:+.3f}")
    OBJ.parent.mkdir(exist_ok=True)
    with OBJ.open("w", encoding="ascii") as f:
        f.writelines("v %.5f %.5f %.5f\n" % tuple(p) for p in v)
        f.writelines("f %d %d %d\n" % tuple(q) for q in t + 1)
    cfg = json.loads(MAP.read_text(encoding="utf-8"))
    cfg["landmarks"] = {n: {"at": [round(float(x), 4) for x in (p - off) / size]} for n, p in j.items()}
    MAP.write_text(json.dumps(cfg, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    blender = read_env("BLENDER") or DEFAULT_BLENDER
    r = subprocess.run([blender, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
                        str(ROOT / "tools/blender_bind.py"), "--", str(MAP),
                        str(ROOT / "data/models_src/zajic.glb")],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    print("\n".join(x for x in (r.stdout + r.stderr).splitlines() if x[:1].isupper()))
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
