"""Z 3D modelu vyrobi predlohu k vybarveni: SVG k tisku, PNG nahled, JSON s mapovanim.

    python tools/model_sheet.py                       # cely katalog
    python tools/model_sheet.py trex3d                # jen vybrane
    python tools/model_sheet.py trex3d --anim Attack --time 0.75
    python tools/model_sheet.py --lines-only          # jen kresba z data/linework, UV beze zmeny
"""
import argparse
import sys
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dinostanice import linework, modelsheet as ms
from dinostanice.creatures3d import BY_KEY, CATALOGUE, Model3D
from dinostanice.gltf import Model
from dinostanice.markers import CORNER_ORIGINS, MARKER_MM, marker_bits, marker_ids
from dinostanice.modelsheet import DETAIL_MM
from dinostanice.shapes import LINE_MM, SHEET_H_MM, SHEET_W_MM

ROOT = Path(__file__).resolve().parent.parent


def to_svg(shape: ms.SheetShape, marker_index: int, extras_shapes: dict | None = None,
           eye_pair: list | None = None) -> str:
    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SHEET_W_MM}mm" '
        f'height="{SHEET_H_MM}mm" viewBox="0 0 {SHEET_W_MM} {SHEET_H_MM}">',
        '<rect width="100%" height="100%" fill="#fff"/>',
    ]
    if shape.drawing is not None:
        out += linework.to_svg(shape.drawing, LINE_MM)
    for poly, w in [] if shape.drawing is not None else [(p, DETAIL_MM) for p in shape.regions] + [(p, LINE_MM) for p in shape.outline]:
        pts = " ".join(f"{x:.2f},{y:.2f}" for x, y in poly)
        out.append(f'<polygon points="{pts}" fill="none" stroke="#111" '
                   f'stroke-width="{w}" stroke-linejoin="round"/>')
    # tvor kresleny shora ma oci dve (refine.eyes.at), ostatni jedno z bokorysu
    r = shape.eye[2] if shape.eye else 0
    for x, y in (eye_pair or [shape.eye[:2]]) if shape.eye and shape.drawing is None else []:
        out.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.2f}" fill="none" '
                   f'stroke="#111" stroke-width="{LINE_MM}"/>')
    for slot in shape.extras:
        ex = (extras_shapes or {}).get(slot["key"])
        x, y, bw, bh = slot["rect"]
        out.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{bw:.2f}" height="{bh:.2f}" rx="3" '
                   f'fill="none" stroke="#999" stroke-width="0.4" stroke-dasharray="2 1.6"/>')
        label = ex.label if ex else slot["key"]
        out.append(f'<text x="{x + bw / 2:.2f}" y="{y + 3.4:.2f}" font-family="Verdana,sans-serif" '
                   f'font-size="3" fill="#888" text-anchor="middle">+ {label}</text>')
        if ex is not None and ex.drawing is not None:
            out += linework.to_svg(ex.drawing, ms.EXTRA_LINE_MM, slot["scale"], slot["offset"],
                                   mini=True, detail_mm=ms.EXTRA_DETAIL_MM)
        elif ex is not None:
            outline, regions = ms.extra_polys(ex, slot)
            for poly, w in ([(p, ms.EXTRA_DETAIL_MM) for p in regions]
                            + [(p, ms.EXTRA_LINE_MM) for p in outline]):
                pts = " ".join(f"{px:.2f},{py:.2f}" for px, py in poly)
                out.append(f'<polygon points="{pts}" fill="none" stroke="#111" '
                           f'stroke-width="{w}" stroke-linejoin="round"/>')
            if ex.eye:
                f, off = slot["scale"], slot["offset"]
                ex_x, ex_y, ex_r = ex.eye
                out.append(f'<circle cx="{ex_x * f + off[0]:.2f}" cy="{ex_y * f + off[1]:.2f}" '
                           f'r="{ex_r * f:.2f}" fill="none" stroke="#111" '
                           f'stroke-width="{ms.EXTRA_DETAIL_MM}"/>')
    for corner, mid in enumerate(marker_ids(marker_index)):
        ox, oy = CORNER_ORIGINS[corner]
        bits = marker_bits(mid)
        cell = MARKER_MM / bits.shape[0]
        for r in range(bits.shape[0]):
            for c in range(bits.shape[1]):
                if bits[r, c]:
                    out.append(f'<rect x="{ox + c * cell:.3f}" y="{oy + r * cell:.3f}" '
                               f'width="{cell:.3f}" height="{cell:.3f}" fill="#000"/>')
    hint = ""
    if shape.extras:
        names = " / ".join((extras_shapes or {}).get(e["key"]).label.lower()
                           if (extras_shapes or {}).get(e["key"]) else e["key"] for e in shape.extras)
        hint = f" &#183; vybarvené okénko přidá i: {names}"
    out.append(f'<text x="{SHEET_W_MM / 2:.1f}" y="{SHEET_H_MM - 6:.1f}" '
               f'font-family="Verdana,sans-serif" font-size="{6 if not hint else 4.6}" fill="#999" '
               f'text-anchor="middle">{shape.label} &#183; vybarvi mě a vyfoť{hint}</text>')
    out.append("</svg>")
    return "\n".join(out)


def _extras_for(spec: Model3D) -> dict:
    """Doplnky sceny (ptacek, motylek): dostanou okenko v rohu kazdeho jineho listu."""
    out = {}
    for e in [] if spec.extra else CATALOGUE:
        path = ROOT / f"data/shapes3d/{e.key}.json"
        if e.extra and e.scene == spec.scene and path.exists():
            out[e.key] = ms.load(path)
    return out


def _write(spec: Model3D, shape: ms.SheetShape, extras: dict) -> ms.SheetShape:
    art = ROOT / f"data/linework/{spec.key}.json"
    shape.drawing = None
    if art.exists():
        ms.draw(shape, art)
    else:
        print(f"  ! {spec.key}: chybi {art.relative_to(ROOT)}, kresli se jen automaticke linky")

    at = (spec.refine.get("eyes") or {}).get("at") or []
    pair = at if len(at) == 2 and isinstance(at[0], (list, tuple)) else None

    (ROOT / "data/shapes3d").mkdir(exist_ok=True)
    (ROOT / "out").mkdir(exist_ok=True)
    ms.save(shape, ROOT / f"data/shapes3d/{spec.key}.json")
    (ROOT / f"data/templates/{spec.key}.svg").write_text(
        to_svg(shape, spec.marker_index, extras, pair), encoding="utf-8")
    cv2.imwrite(str(ROOT / f"out/{spec.key}_sheet.png"),
                ms.rasterise(shape, extras_shapes=extras))
    return shape


def redraw(spec: Model3D) -> ms.SheetShape:
    """Prekresli list podle `data/linework`; poloha, UV i okenka zustanou, jak jsou."""
    return _write(spec, ms.load(ROOT / f"data/shapes3d/{spec.key}.json"), _extras_for(spec))


def build_one(spec: Model3D, anim: str | None = None, time: float | None = None) -> ms.SheetShape:
    model = Model(ROOT / "data/models_src" / spec.glb)
    if anim:
        clip = model.clip(anim)
        t = time if time is not None else (spec.time or 0.0)
    elif spec.anim and spec.time is not None:
        clip, t = model.clip(spec.anim), spec.time
    else:
        clip, t = ms.best_pose(model, spec.candidates(model), axes=spec.axes, flip=spec.flip)
        t = time if time is not None else t
    shape = ms.build(model, key=spec.key, label=spec.label, anim=clip, time=t, ppm=14.0,
                     axes=spec.axes, flip=spec.flip, eye_joint=spec.eye_joint,
                     eye_bias=spec.eye_bias, nudge_mm=spec.nudge_mm)

    extras = _extras_for(spec)
    if extras:
        shape.extras = ms.place_extras(shape, list(extras.values()))
        for k in extras.keys() - {x["key"] for x in shape.extras}:
            print(f"  ! {spec.key}: okenko pro {k} se na list nevejde")
    # kresli se az z ulozeneho (zaokrouhleneho) obrysu, at --lines-only vyjde stejne
    ms.save(shape, ROOT / f"data/shapes3d/{spec.key}.json")
    return redraw(spec)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("keys", nargs="*", help="klice z katalogu; prazdne = vsechny")
    ap.add_argument("--anim", default=None, help="jmeno animace, napr. Attack")
    ap.add_argument("--time", type=float, default=None)
    ap.add_argument("--lines-only", action="store_true",
                    help="jen znovu nakreslit data/linework, pozu a UV nepocitat")
    args = ap.parse_args()

    specs = [BY_KEY[k] for k in args.keys] if args.keys else CATALOGUE
    specs = sorted(specs, key=lambda m: not m.extra)       # doplnky prvni: hostitele z nich cerpaji
    for spec in specs:
        shape = redraw(spec) if args.lines_only else build_one(spec, args.anim, args.time)
        eye = "oko ano" if shape.eye else "OKO SE NENASLO"
        pose = shape.anim.split("_")[-1]
        print(f"{spec.key:20} {pose:8} t={shape.time:.2f}  "
              f"{len(ms.printed_lines(shape)):>2} car  {eye}")


if __name__ == "__main__":
    main()
