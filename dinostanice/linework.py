"""Kresba predlohy: rucne vedene linky nad promitnutym modelem.

Hranice, ktere jdou z modelu vycist samy (hloubkove skoky, materialy), davaji
nahodne utrzky car, ne obrazek. Anatomii (nohy pred telem, tlamu, oko, drapy)
proto nese `data/linework/<key>.json` v milimetrech na listu. UV, poloha na listu
ani `SheetShape.outline` se kresbou nemeni, takze sedi i drive vytistene listy.

Zapis cary je `"x,y x,y x,y"`, body se prolozi hladkou krivkou; `x,y!` je ostry roh.

    smooth   sigma vyhlazeni tisteneho obrysu v mm
    add/cut  uzavrene tvary pridane k tistenemu obrysu / z nej vykrojene
    patch    bila plocha bez obrysu (zakryje, co je pod ni)
    limb     noha nebo tykadlo z osy a polomeru: `"x,y,r x,y,r"`, bila s obrysem
    contour  hranice casti tela (blizsi noha, celist, kridlo)
    detail   jemne naznaky (srst, zily, zahyby); na miniature se vynechavaji
    ring     uzavrena obrysova cara bez vyplne
    shape    uzavreny tvar vyplneny bilou, prekryje cary nakreslene pred nim
    solid    uzavreny cerny tvar (nozdra, zornicka)
    dot      cerne tecky [x, y, polomer]
    spot     krouzky [x, y, polomer] kreslene jemnou carou
    nails    nehty na chodidle [x zacatku, x konce, y spodku, pocet]
    eye      [x, y, polomer] nebo {"at", "r", "look", "lid"}
    mirror   ["x"|"y", souradnice osy]; vse v `pair` se nakresli i zrcadlove
    front    tytez klice, kreslene az nakonec: co je pred telem (blizsi noha)

Cary se orezavaji tistenym obrysem, tvar tedy smi pres nej presahovat.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

CONTOUR_MM = 0.75
DETAIL_MM = 0.5
SMOOTH_MM = 1.2
STEP_MM = 0.8
PPM = 10.0               # rastr, ve kterem se upravuje obrys a hledaji konce car
REACH_MM = 6.0           # o kolik se konec cary smi protahnout k obrysu
JOIN_MM = 1.6            # konec cary takhle blizko jine care se k ni prichyti
KINDS = ("patch", "shape", "limb", "ring", "contour", "detail", "spot", "nails", "solid", "dot", "eye")


class LineworkError(ValueError):
    pass


def parse(text: str) -> tuple[np.ndarray, np.ndarray]:
    pts, corner = [], []
    for token in text.split():
        corner.append(token.endswith("!"))
        try:
            x, y = token.rstrip("!").split(",")
            pts.append((float(x), float(y)))
        except ValueError as e:
            raise LineworkError(f"spatny bod {token!r} v {text!r}") from e
    if len(pts) < 2:
        raise LineworkError(f"cara potrebuje aspon dva body: {text!r}")
    return np.array(pts), np.array(corner)


def _spline(pts: np.ndarray, closed: bool) -> np.ndarray:
    """Kubicky splajn body (spojita krivost); parametr podle odmocniny delky brani smyckam."""
    if closed:
        k = min(4, len(pts))
        pts = np.vstack([pts[-k:], pts, pts[:k + 1]])
    n = len(pts)
    if n == 2:
        steps = max(2, int(np.ceil(np.linalg.norm(pts[1] - pts[0]) / STEP_MM)))
        return pts[0] + (pts[1] - pts[0]) * np.linspace(0, 1, steps + 1)[:, None]
    h = np.maximum(np.sqrt(np.linalg.norm(np.diff(pts, axis=0), axis=1)), 1e-3)
    a = np.eye(n)
    rhs = np.zeros((n, 2))
    slope = np.diff(pts, axis=0) / h[:, None]
    for i in range(1, n - 1):
        a[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        rhs[i] = 6 * (slope[i] - slope[i - 1])
    m = np.linalg.solve(a, rhs)
    out = []
    for i in range(k, n - k - 1) if closed else range(n - 1):
        steps = max(2, int(np.ceil(np.linalg.norm(pts[i + 1] - pts[i]) / STEP_MM)))
        u = np.linspace(0, h[i], steps, endpoint=False)[:, None]
        out.append(m[i] * (h[i] - u) ** 3 / (6 * h[i]) + m[i + 1] * u ** 3 / (6 * h[i])
                   + (pts[i] / h[i] - m[i] * h[i] / 6) * (h[i] - u)
                   + (pts[i + 1] / h[i] - m[i + 1] * h[i] / 6) * u)
    if not closed:
        out.append(pts[-1:])
    return np.vstack(out)


def curve(pts: np.ndarray, corner: np.ndarray, closed: bool = False) -> np.ndarray:
    """Hladka krivka body; v rozich se lame."""
    pts = np.asarray(pts, float)
    if closed:
        if not corner.any():
            return _spline(pts, True)
        first = int(np.argmax(corner))
        pts, corner = np.roll(pts, -first, 0), np.roll(corner, -first)
        pts, corner = np.vstack([pts, pts[:1]]), np.append(corner, True)
    cuts = [0, *[i for i in range(1, len(pts) - 1) if corner[i]], len(pts) - 1]
    runs = [_spline(pts[i:j + 1], False) for i, j in zip(cuts, cuts[1:])]
    out = np.vstack([r[:-1] for r in runs] + ([] if closed else [runs[-1][-1:]]))
    return out


def limb(text: str) -> np.ndarray:
    """Koncetina nebo tykadlo z osy a polomeru: `"x,y,r x,y,r ..."` -> uzavreny tvar."""
    try:
        q = np.array([[float(v) for v in t.rstrip("!").split(",")] for t in text.split()])
        assert q.ndim == 2 and q.shape[1] == 3 and len(q) > 1
    except (ValueError, AssertionError) as e:
        raise LineworkError(f"koncetina chce body x,y,r: {text!r}") from e
    corner = np.array([t.endswith("!") for t in text.split()])
    axis = curve(q[:, :2], corner)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(axis, axis=0), axis=1))])
    at = [int(np.linalg.norm(axis - c, axis=1).argmin()) for c in q[:, :2]]
    r = np.interp(s, s[at], q[:, 2])
    m = np.zeros((int((axis[:, 1].max() + 12) * 20), int((axis[:, 0].max() + 12) * 20)), np.uint8)
    for (x0, y0), (x1, y1), w in zip(axis, axis[1:], r):
        cv2.line(m, (int(x0 * 20), int(y0 * 20)), (int(x1 * 20), int(y1 * 20)), 1, max(1, int(w * 40)))
    cv2.circle(m, tuple(int(v * 20) for v in axis[-1]), int(r[-1] * 20), 1, -1)
    c = max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)
    return _smooth_closed(c.reshape(-1, 2) / 20, 0.8)[::3]


def _mirror(pts: np.ndarray, mirror) -> np.ndarray:
    axis, at = mirror
    out = pts.copy()
    k = 0 if axis == "x" else 1
    out[:, k] = 2 * at - out[:, k]
    return out


def _smooth_closed(pts: np.ndarray, sigma: float) -> np.ndarray:
    """Vyhladi uzavrenou konturu podel delky; ostre spicky si nechava."""
    seg = np.linalg.norm(np.roll(pts, -1, 0) - pts, axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(16, int(s[-1] / 0.25))
    t = np.linspace(0, s[-1], n, endpoint=False)
    ring = np.vstack([pts, pts[:1]])
    p = np.stack([np.interp(t, s, ring[:, k]) for k in (0, 1)], 1)

    def gauss(a, mm):
        w = int(np.ceil(3 * mm / 0.25))
        k = np.exp(-0.5 * (np.arange(-w, w + 1) * 0.25 / mm) ** 2)
        k /= k.sum()
        wrapped = np.vstack([a[-w:], a, a[:w]]) if a.ndim == 2 else np.concatenate([a[-w:], a, a[:w]])
        if a.ndim == 1:
            return np.convolve(wrapped, k, "valid")
        return np.stack([np.convolve(wrapped[:, i], k, "valid") for i in range(a.shape[1])], 1)

    fine = gauss(p, 0.45)
    if sigma <= 0.45:
        return fine
    soft = gauss(p, sigma)
    # kde by vyhlazeni ujelo o vic nez zlomek milimetru, je spicka: tam mene
    off = np.linalg.norm(soft - fine, axis=1)
    keep = gauss(np.clip((off - 0.25) / 0.45, 0, 1), 1.0)[:, None]
    return soft * (1 - keep) + fine * keep


def _raster(polys: list, size: tuple, ppm: float) -> np.ndarray:
    m = np.zeros(size, np.uint8)
    for p in polys:
        cv2.fillPoly(m, [np.round(p * ppm).astype(np.int32)], 1)
    return m


def silhouette(spec: dict, outline: list, size_mm: tuple) -> list:
    """Tisteny obrys: automaticky obrys, doplnky a vykrojeni, vyhlazene."""
    size = (int(size_mm[1] * PPM), int(size_mm[0] * PPM))
    mask = _raster(outline, size, PPM)
    mirror = spec.get("mirror")
    pair = spec.get("pair", {})
    for kind, value in (("add", 1), ("cut", 0)):
        for text in [*spec.get(kind, []), *pair.get(kind, [])]:
            p = curve(*parse(text), closed=True)
            both = [p, _mirror(p, mirror)] if text in pair.get(kind, []) else [p]
            for q in both:
                cv2.fillPoly(mask, [np.round(q * PPM).astype(np.int32)], value)
    cnts, _ = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = [_smooth_closed(c.reshape(-1, 2) / PPM, spec.get("smooth", SMOOTH_MM))
           for c in cnts if cv2.contourArea(c) / PPM ** 2 >= 4.0]
    return sorted(out, key=lambda p: -cv2.contourArea(p.astype(np.float32)))


def _inside(p: np.ndarray, mask: np.ndarray) -> np.ndarray:
    c = np.round(p[:, 0] * PPM).astype(int)
    r = np.round(p[:, 1] * PPM).astype(int)
    ok = (r >= 0) & (r < mask.shape[0]) & (c >= 0) & (c < mask.shape[1])
    out = np.zeros(len(p), bool)
    out[ok] = mask[r[ok], c[ok]] > 0
    return out


def _cross(a: np.ndarray, b: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Kde usecka z vnitrniho bodu `a` ven do `b` protne obrys."""
    t = a + (b - a) * np.linspace(0, 1, 17)[:, None]
    return t[int(np.argmin(_inside(t, mask)))]


def _runs(p: np.ndarray, mask: np.ndarray, closed: bool) -> list:
    """Useky cary uvnitr tisteneho obrysu: (body, zacatek na obrysu, konec na obrysu)."""
    ok = _inside(p, mask)
    if ok.all():
        return [(p, False, False)]
    if closed:
        k = int(np.argmin(ok))
        p, ok = np.roll(p, -k, 0), np.roll(ok, -k)
    out, start = [], None
    for i, v in enumerate([*ok, False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            if i - start >= 3:
                q = p[start:i]
                if start > 0:
                    q = np.vstack([_cross(p[start], p[start - 1], mask), q])
                if i < len(p):
                    q = np.vstack([q, _cross(p[i - 1], p[i], mask)])
                out.append((q, start > 0, i < len(p)))
            start = None
    return out


def _extend(p: np.ndarray, mask: np.ndarray) -> tuple[np.ndarray, bool]:
    """Konec cary (p[-1]) dovede k obrysu, kdyz je blizko ve smeru cary."""
    d = p[-1] - p[max(0, len(p) - 4)]
    d = d / max(np.linalg.norm(d), 1e-9)
    ray = p[-1] + d * np.arange(0.0, REACH_MM, 0.1)[:, None]
    ok = _inside(ray, mask)
    if ok.all():
        return p, False
    return np.vstack([p, ray[int(np.argmin(ok))]]), True


def _join(p: np.ndarray, others: list) -> tuple[np.ndarray, bool]:
    """Konec cary prichyti k jine care, kdyz konci tesne vedle ni."""
    best, where = JOIN_MM, None
    for q in others:
        d = np.linalg.norm(q - p[-1], axis=1)
        i = int(d.argmin())
        if d[i] < best:
            best, where = d[i], q[i]
    if where is None:
        return p, False
    return (np.vstack([p, where]) if best > 0.05 else p), True


def _resample(p: np.ndarray, closed: bool) -> np.ndarray:
    ring = np.vstack([p, p[:1]]) if closed else p
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    n = max(3, int(np.ceil(s[-1] / STEP_MM)) + 1)
    # ostre rohy musi prezit prevzorkovani, proto se puvodni zlomy pridavaji
    t = np.linspace(0, s[-1], n)
    a, b = np.diff(ring[:-1], axis=0), np.diff(ring[1:], axis=0)
    turn = (a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-9)
    t = np.unique(np.concatenate([t, s[1:-1][turn < 0.8]]))
    out = np.stack([np.interp(t, s, ring[:, k]) for k in (0, 1)], 1)
    return out[:-1] if closed else out


def _widths(p: np.ndarray, w: float, taper: tuple) -> np.ndarray:
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    total = s[-1]
    out = np.full(len(p), w)
    for on, dist in ((taper[0], s), (taper[1], total - s)):
        if on:
            reach = min(9.0, total * 0.45)
            k = np.clip(dist / max(reach, 1e-6), 0, 1)
            out *= 0.3 + 0.7 * k * (2 - k)
    return out


def _disc(x, y, r) -> np.ndarray:
    a = np.linspace(0, 2 * np.pi, 24 + int(4 * r), endpoint=False)
    return np.stack([x + r * np.cos(a), y + r * np.sin(a)], 1)


def _nails(x0, x1, y, count) -> list:
    """Rada oblouku na spodku chodidla."""
    w = (x1 - x0) / count
    a = np.linspace(np.pi, 0, 14)
    return [np.stack([x0 + w * (i + 0.5) + 0.46 * w * np.cos(a), y - 0.62 * w * np.sin(a)], 1)
            for i in range(count)]


def _eye(e) -> list:
    """Bulva, zornicka, odlesk a pripadne vicko, v poradi kresleni."""
    if isinstance(e, (list, tuple)):
        e = {"at": e[:2], "r": e[2]}
    (x, y), r = e["at"], e["r"]
    look = np.array(e.get("look", [0.18, 0.0]), float) * r
    pupil = r * e.get("pupil", 0.62)
    px, py = x + look[0], y + look[1]
    w = min(CONTOUR_MM, 0.3 + 0.12 * r)
    out = []
    if pupil < r - w * 0.8:
        out.append(("w", w, _disc(x, y, r)))
    else:
        pupil, px, py = r, x, y
    out.append(("k", 0.0, _disc(px, py, pupil)))
    out.append(("w", 0.0, _disc(px + pupil * 0.3, py - pupil * 0.36, pupil * 0.34)))
    return out


def _items(spec: dict, layer: int = 0) -> list:
    """Prvky v poradi kresleni: nejdriv zaklad, pak vrstva `front` pred nim."""
    unknown = set(spec) - ({*KINDS, "pair", "front"} | ({"smooth", "add", "cut", "mirror"} if not layer else set()))
    if unknown:
        raise LineworkError(f"nezname klice {sorted(unknown)}")
    out = []
    for kind in KINDS:
        out += [(layer, kind, e, False) for e in spec.get(kind, [])]
        for e in spec.get("pair", {}).get(kind, []):
            out += [(layer, kind, e, False), (layer, kind, e, True)]
    if "front" in spec:
        out += _items(spec["front"], layer + 1)
    return out


def draw(spec: dict, outline: list, size_mm: tuple) -> dict:
    """Vyhodnoti zapis do tisknutelne kresby.

    `outline` jsou polygony tisteneho obrysu, `strokes` cary v poradi kresleni:
    `p` body [x, y, sirka], `c` uzavrena, `f` vypln ("w" bila, "k" cerna, None),
    `m` patri i na miniaturu."""
    items = _items(spec)
    mirror = spec.get("mirror")
    if any(flipped for *_, flipped in items) and not mirror:
        raise LineworkError("`pair` potrebuje osu `mirror`")
    sil = silhouette(spec, outline, size_mm)
    size = (int(size_mm[1] * PPM), int(size_mm[0] * PPM))
    mask = _raster(sil[:1], size, PPM)
    for hole in sil[1:]:
        cv2.fillPoly(mask, [np.round(hole * PPM).astype(np.int32)], 0)

    # geometrie vsech car predem: konce se prichytavaji i k tem, ktere prijdou pozdeji
    lines = []
    for layer, kind, e, flipped in items:
        p = None
        if kind == "limb":
            p = limb(e)
        elif kind in ("contour", "detail"):
            p = curve(*parse(e))
        elif kind in ("ring", "shape", "patch", "solid"):
            p = curve(*parse(e), closed=True)
        lines.append(p if p is None or not flipped else _mirror(p, mirror))

    strokes = []

    def add(p, w, closed, fill, mini):
        w = np.broadcast_to(w, (len(p),))
        strokes.append({"p": np.round(np.column_stack([p, w]), 2).tolist(),
                        "c": closed, "f": fill, "m": mini})

    for (layer, kind, e, flipped), p in zip(items, lines):
        if kind in ("contour", "detail"):
            others = [q for q, it in zip(lines, items) if q is not None and q is not p
                      and it[0] == layer and it[1] not in ("detail", "solid", "patch")]
            w = CONTOUR_MM if kind == "contour" else DETAIL_MM
            for q, at0, at1 in _runs(p, mask, False):
                tied = []
                for on_edge in (at1, at0):              # oba konce: cara se dvakrat otoci
                    ok = on_edge
                    if not ok:
                        q, ok = _join(q, others)
                    if not ok and kind == "contour":
                        q, ok = _extend(q, mask)
                    tied.append(ok)
                    q = q[::-1]
                q = _resample(q, False)
                add(q, _widths(q, w, (not tied[1], not tied[0])), False, None, kind == "contour")
        elif kind in ("ring", "shape", "limb", "patch"):
            if kind != "ring":
                add(_resample(p, True), 0.0, True, "w", True)
            if kind == "patch":
                continue
            runs = _runs(p, mask, True)
            if len(runs) == 1 and len(runs[0][0]) == len(p):
                add(_resample(p, True), CONTOUR_MM, True, None, True)
            else:
                for q, *_ in runs:
                    add(_resample(q, False), CONTOUR_MM, False, None, True)
        elif kind == "solid":
            add(_resample(p, True), 0.0, True, "k", True)
        elif kind in ("dot", "spot"):
            p = _disc(*e)
            p = _mirror(p, mirror) if flipped else p
            add(p, *((0.0, True, "k", False) if kind == "dot" else (DETAIL_MM, True, None, False)))
        elif kind == "nails":
            for q in _nails(*e):
                add(_mirror(q, mirror) if flipped else q, DETAIL_MM, False, None, False)
        elif kind == "eye":
            for fill, w, p in _eye(e):
                add(_mirror(p, mirror) if flipped else p, w, True, fill, True)
            lid = e.get("lid") if isinstance(e, dict) else None
            if lid:
                p = _resample(curve(*parse(lid)), False)
                add(_mirror(p, mirror) if flipped else p, _widths(p, CONTOUR_MM, (True, True)),
                    False, None, False)
    return {"outline": [np.round(p[::2], 2).tolist() for p in sil], "strokes": strokes}


def load(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def ribbon(p: np.ndarray, closed: bool) -> list:
    """Cara promenne sirky jako polygony: jeden, uzavrena vnejsi a vnitrni okraj."""
    xy, half = p[:, :2], p[:, 2:3] / 2
    if closed:
        d = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
    else:
        d = np.gradient(xy, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    a, b = xy + n * half, xy - n * half
    return [a, b[::-1]] if closed else [np.vstack([a, b[::-1]])]


def to_svg(drawing: dict, line_mm: float, scale: float = 1.0, offset=(0.0, 0.0),
           mini: bool = False, detail_mm: float = 0.4) -> list:
    """Prvky SVG; na miniature maji vsechny cary pevnou sirku a detaily chybi."""
    off = np.asarray(offset, float)

    def path(polys, attrs):
        d = "".join("M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in np.asarray(q)[:, :2] * scale + off) + "Z"
                    for q in polys)
        return f'<path d="{d}" {attrs}/>'

    out = []
    for s in drawing["strokes"]:
        if mini and not s["m"]:
            continue
        p = np.asarray(s["p"], float)
        if s["f"]:
            out.append(path([p], f'fill="{"#fff" if s["f"] == "w" else "#111"}"'))
        if p[:, 2].max() <= 0:
            continue
        if mini:
            d = "M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in p[:, :2] * scale + off)
            out.append(f'<path d="{d}{"Z" if s["c"] else ""}" fill="none" stroke="#111" '
                       f'stroke-width="{detail_mm}" stroke-linejoin="round" stroke-linecap="round"/>')
        elif s["c"]:
            out.append(path([p], f'fill="none" stroke="#111" stroke-width="{p[0, 2]:.2f}" '
                                 'stroke-linejoin="round"'))
        else:
            out.append(path(ribbon(p, False), 'fill="#111"'))
    out.append(path(drawing["outline"], f'fill="none" stroke="#111" stroke-width="{line_mm}" '
                                        'stroke-linejoin="round"'))
    return out


def rasterise(img: np.ndarray, drawing: dict, ppm: float, line_mm: float, scale: float = 1.0,
              offset=(0.0, 0.0), mini: bool = False, detail_mm: float = 0.4) -> None:
    """Tataz kresba do bitmapy (na miste)."""
    off = np.asarray(offset, float)
    ink, white = (17, 17, 17), (255, 255, 255)
    bits = 4

    def px(q):
        return np.round((np.asarray(q)[..., :2] * scale + off) * ppm * 2 ** bits).astype(np.int32)

    for s in drawing["strokes"]:
        if mini and not s["m"]:
            continue
        p = np.asarray(s["p"], float)
        if s["f"]:
            cv2.fillPoly(img, [px(p)], white if s["f"] == "w" else ink, cv2.LINE_AA, bits)
        if p[:, 2].max() <= 0:
            continue
        if mini or s["c"]:
            w = detail_mm if mini else p[0, 2]
            cv2.polylines(img, [px(p)], s["c"], ink, max(1, int(round(w * ppm))), cv2.LINE_AA, bits)
        else:
            a = ribbon(p, False)[0]
            n = len(p)
            for i in range(n - 1):
                quad = np.array([a[i], a[i + 1], a[2 * n - 2 - i], a[2 * n - 1 - i]])
                cv2.fillConvexPoly(img, px(quad), ink, cv2.LINE_AA, bits)
    for p in drawing["outline"]:
        cv2.polylines(img, [px(p)], True, ink, max(1, int(round(line_mm * ppm))), cv2.LINE_AA, bits)
