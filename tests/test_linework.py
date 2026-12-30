"""Rucni kresba predloh (data/linework) a jeji shoda s vygenerovanymi listy."""
import json
from pathlib import Path

import cv2
import numpy as np
import pytest

from dinostanice import linework, modelsheet as ms
from dinostanice.creatures3d import CATALOGUE
from dinostanice.gltf import Model
from dinostanice.shapes import SHEET_H_MM, SHEET_W_MM

ROOT = Path(__file__).resolve().parent.parent
SIZE = (SHEET_W_MM, SHEET_H_MM)
DRAWN = [c for c in CATALOGUE if (ROOT / f"data/linework/{c.key}.json").exists()]
BLOB = [np.array([[100.0, 60], [200, 60], [200, 150], [100, 150]])]


@pytest.fixture(scope="module", params=DRAWN, ids=[c.key for c in DRAWN])
def creature(request):
    spec = request.param
    return spec, ms.load(ROOT / f"data/shapes3d/{spec.key}.json")


def test_sheet_matches_its_linework(creature):
    spec, shape = creature
    fresh = linework.draw(linework.load(ROOT / f"data/linework/{spec.key}.json"), shape.outline, SIZE)
    assert shape.drawing == json.loads(json.dumps(fresh)), (
        f"{spec.key}: kresba se změnila, pusť python tools/model_sheet.py --lines-only {spec.key}")


def test_printed_outline_covers_the_model(creature):
    spec, shape = creature
    verts, _ = Model(ROOT / "data/models_src" / spec.glb).posed(shape.anim, shape.time)
    inside = np.zeros((int(SHEET_H_MM * 5), int(SHEET_W_MM * 5)), np.uint8)
    cv2.fillPoly(inside, [np.round(np.array(shape.drawing["outline"][0]) * 5).astype(np.int32)], 1)
    away = cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5) / 5
    mm = np.round(shape.placement.to_mm(verts) * 5).astype(int)
    assert away[mm[:, 1], mm[:, 0]].max() < 1.5, f"{spec.key}: model leze z tištěného obrysu"


def test_printed_eye_sits_on_the_model_eye(creature):
    spec, shape = creature
    if spec.eye_joint is None:
        pytest.skip("oko nemá")
    pupils = [np.array(s["p"])[:, :2].mean(0) for s in shape.drawing["strokes"] if s["f"] == "k"]
    at = (spec.refine.get("eyes") or {}).get("at") or shape.eye[:2]
    # pteranodon ma na listu hlavu z profilu, vytistene ma jen jedno oko
    for eye in np.atleast_2d(at)[:1 if spec.key == "pteranodon3d" else None]:
        gap = min(np.linalg.norm(p - eye) for p in pupils)
        assert gap < 5.0, f"{spec.key}: oko je {gap:.1f} mm vedle"


def test_line_is_clipped_and_reaches_the_outline():
    d = linework.draw({"contour": ["150,80 150,200"], "detail": ["120,100 130,100"]}, BLOB, SIZE)
    contour, detail = (np.array(s["p"]) for s in d["strokes"])
    assert abs(contour[:, 1].max() - 150) < 0.4
    assert detail[0, 2] < detail[len(detail) // 2, 2], "volny konec se ma zuzovat"
    assert abs(detail[0, 0] - 120) < 0.1 and abs(detail[-1, 0] - 130) < 0.1


def test_pair_is_mirrored():
    d = linework.draw({"mirror": ["x", 150], "pair": {"eye": [[120, 90, 3]]}}, BLOB, SIZE)
    xs = {round(float(np.array(s["p"])[:, 0].mean())) for s in d["strokes"] if s["f"] == "k"}
    assert xs in ({120, 180}, {119, 181}, {121, 179})


@pytest.mark.parametrize("spec", [{"contur": ["1,1 2,2"]}, {"contour": ["1,1 2;2"]},
                                  {"contour": ["1,1"]}, {"limb": ["1,1 2,2"]},
                                  {"pair": {"contour": ["1,1 2,2"]}}])
def test_bad_notation_is_reported(spec):
    with pytest.raises(linework.LineworkError):
        linework.draw(spec, BLOB, SIZE)


def test_ink_disappears_from_the_texture():
    shape = ms.load(ROOT / "data/shapes3d/caterpillar.json")
    ppm = 6.0
    sheet = ms.rasterise(shape, ppm=ppm).astype(np.float32) / 255
    crayon = np.array([90, 200, 240], np.float32)
    photo = cv2.GaussianBlur((sheet * crayon).astype(np.uint8), (0, 0), 1.2)
    tex = ms.to_texture(photo, shape, ppm).astype(np.float32)
    body = np.zeros(tex.shape[:2], np.uint8)
    cv2.fillPoly(body, [np.round(shape.outline[0] * ppm).astype(np.int32)], 1)
    body = cv2.erode(body, np.ones((13, 13), np.uint8)) > 0
    left = np.abs(tex - crayon).max(axis=2)[body]
    assert (left > 30).mean() < 2e-4, "po linkách zůstaly na kůži stopy"
