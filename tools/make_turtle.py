"""Postaví mořskou želvu pro akvárium.

    python tools/make_turtle.py

Kreslí se z boku, hlavou doprava. Pohled shora by sice ukázal celý krunýř, ale ve scéně
je želva vidět z boku a kresba by se na ní roztekla. V klidové póze (`Sheet`) proto ploutve
visí dolů a dozadu naplocho k divákovi, ať je na nich co vybarvovat; v klipech `Swim` a
`Fast` s nimi máchá nahoru a dolů jako křídly, zadní jen kormidlují.

Souřadnice i pomocníci jsou z tools/make_space.py: h dopředu, v nahoru, d k divákovi.
Oči přidá na model `refine.eyes` ze scene.json. Po vytištění listu tvar neměnit.
"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from make_space import NOD, ROLL, SKIN, STILL, YAW, W, Body, ball, limb, relax, sm, surface  # noqa: E402
from make_bird import axis_quat, qmul  # noqa: E402


def carapace(p):
    """Krunýř: vysoký vpředu, vzadu se zužuje do špičky; dole useknutý."""
    top = sm(ball(p, (0.10, 0.02, 0), (0.82, 0.62, 0.72)), ball(p, (-0.50, 0.00, 0), (0.62, 0.36, 0.46)), 0.18)
    top = np.maximum(top, -(p[..., 1] + 0.02))
    rim = sm(ball(p, (0.06, -0.02, 0), (0.90, 0.075, 0.79)), ball(p, (-0.52, -0.02, 0), (0.62, 0.070, 0.50)), 0.10)
    return sm(top, rim, 0.035)


def trunk(p):
    belly = sm(ball(p, (0.10, -0.08, 0), (0.78, 0.20, 0.58)), ball(p, (-0.48, -0.06, 0), (0.55, 0.15, 0.38)), 0.10)
    f = sm(belly, limb(p, (0.70, -0.02, 0), (1.12, 0.14, 0), 0.205, 0.170), 0.07)
    head = sm(ball(p, (1.33, 0.245, 0), (0.320, 0.262, 0.235)), ball(p, (1.560, 0.165, 0), (0.150, 0.130, 0.125)), 0.08)
    head = sm(head, limb(p, (1.60, 0.15, 0), (1.70, 0.07, 0), 0.075, 0.028), 0.05)                   # zobák
    f = sm(f, head, 0.06)
    f = sm(f, limb(p, (-0.95, -0.06, 0), (-1.36, -0.17, 0), 0.080, 0.028), 0.05)
    return np.minimum(f, carapace(p))


def blade(root, way, chord, size, sweep):
    """Ploutev: plochý list od `root` směrem `way`, náběžná hrana míří po `chord` a stáčí se dozadu."""
    way = np.array(way, float) / np.linalg.norm(way)
    chord = np.array(chord, float) - way * np.dot(way, chord)
    chord /= np.linalg.norm(chord)
    flat = np.cross(way, chord)
    long, wide, thick = size

    def field(p):
        q = p - np.array(root)
        a, c, n = q @ way, q @ chord, q @ flat
        u = np.clip(a / long, -0.2, 1.15)
        c = c + sweep * np.clip(u, 0, 2) ** 2                       # špička uhýbá dozadu
        half = wide * (0.80 + 0.62 * u - 1.30 * np.clip(u - 0.12, 0, 2) ** 1.5) * np.sqrt(np.clip(1 - np.clip(u, 0, 1) ** 7, 0, 1))
        half = np.maximum(half, 0.012)
        s = np.sqrt((c / half) ** 2 + (n / (thick * (1.25 - 0.75 * np.clip(u, 0, 1)))) ** 2 + 1e-9)
        ends = np.maximum(-a - 0.10, a - long)
        return np.maximum((s - 1) * np.minimum(half, thick) * 0.8, ends)
    return field


def twist(period, parts, frames=33):
    """Složí několik natočení kosti: [(osa, funkce fáze ve stupních)]."""
    t = np.linspace(0, period, frames)
    out = []
    for x in t:
        q = np.array([0.0, 0, 0, 1])
        for axis, fn in parts:
            q = qmul(q, axis_quat(axis, np.radians(fn(x / period))))
        out.append(q)
    return t, np.array(out)


LONG = (1, 0, 0)          # podélná osa těla


def main():
    front, back = (0.52, -0.10, 0.50), (-0.62, -0.08, 0.36)
    k = Body([("Body", -1, (0, 0, 0)), ("Neck", 0, (0.78, 0.0, 0)), ("Head", 1, (1.12, 0.14, 0)), ("Tail", 0, (-0.92, -0.05, 0)),
              ("FlipL", 0, front), ("TipL", 4, (0.24, -0.68, 0.71)), ("FlipR", 0, (*front[:2], -front[2])), ("TipR", 6, (0.24, -0.68, -0.71)),
              ("BackL", 0, back), ("BackR", 0, (*back[:2], -back[2]))])
    seg = {0: ((-0.6, 0, 0), (0.45, 0, 0), 0.60), 1: ((0.90, 0.05, 0), (1.05, 0.11, 0), 0.17), 2: ((1.25, 0.2, 0), (1.55, 0.18, 0), 0.22),
           3: ((-1.05, -0.08, 0), (-1.22, -0.11, 0), 0.06)}
    k.add(relax(surface(trunk, (-1.50, -0.42, -0.90), (1.85, 0.80, 0.90), 0.034), 3), SKIN, k.soft(seg, 6))
    for s, flip, tail in ((1, 4, 8), (-1, 6, 9)):
        def bend(v, root=flip, y=-0.68):
            w = np.zeros((len(v), len(k.bones)))
            u = np.clip((-v[:, 1] + y + 0.18) / 0.36, 0, 1)
            w[:, root + 1] = u * u * (3 - 2 * u)
            w[:, root] = 1 - w[:, root + 1]
            return w
        f = blade((front[0], front[1], s * front[2]), (-0.40, -0.84, s * 0.30), (0.88, -0.40, 0), (1.20, 0.270, 0.066), 0.30)
        k.add(relax(surface(f, (-0.85, -1.45, min(0.3 * s, 1.1 * s)), (1.10, 0.15, max(0.3 * s, 1.1 * s)), 0.026), 6), SKIN, bend)
        b = blade((back[0], back[1], s * back[2]), (-0.42, -0.86, s * 0.22), (0.86, -0.42, 0), (0.62, 0.185, 0.050), 0.12)
        k.add(relax(surface(b, (-1.45, -0.85, min(0.15 * s, 0.75 * s)), (-0.40, 0.12, max(0.15 * s, 0.75 * s)), 0.024), 6), SKIN, tail)

    def stroke(period, amp, mid):
        c = {0: twist(period, [(ROLL, lambda u: 2.5 * np.sin(W * (u + 0.30)))]),
             (0, "translation"): (np.linspace(0, period, 33), np.stack([np.zeros(33), 0.030 * np.sin(W * (np.linspace(0, 1, 33) + 0.05)), np.zeros(33)], 1)),
             1: twist(period, [(ROLL, lambda u: 4 * np.sin(W * (u + 0.62)))]), 2: twist(period, [(ROLL, lambda u: 5 * np.sin(W * (u + 0.55)))]),
             3: twist(period, [(YAW, lambda u: 14 * np.sin(W * u))])}
        for s, flip, tail in ((1, 4, 8), (-1, 6, 9)):
            # záběr: ploutev jde dolů rychleji než nahoru, list se přitom natáčí a špička zaostává
            beat = lambda u: np.sin(W * u + 0.45 * np.sin(W * u))
            c[flip] = twist(period, [(LONG, lambda u, s=s: -s * (mid + amp * beat(u))), (ROLL, lambda u: 9 * np.cos(W * u))])
            c[flip + 1] = twist(period, [(LONG, lambda u, s=s: -s * 0.62 * amp * beat(u - 0.17))])
            c[tail] = twist(period, [(LONG, lambda u, s=s: -s * (12 + 9 * np.sin(W * (u + 0.5)))), (ROLL, lambda u: 10 * np.sin(W * (u + 0.2)))])
        return c
    k.write("turtle", {"Sheet": STILL, "Swim": stroke(2.6, 40, 40), "Fast": stroke(1.2, 48, 38)})


if __name__ == "__main__":
    main()
