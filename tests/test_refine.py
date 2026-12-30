"""Zjemneni modelu nesmi hnout siluetou ani klipy: sablona uz je vytistena."""
from pathlib import Path

import numpy as np
import pytest

from dinostanice import modelsheet as ms, refine
from dinostanice.gltf import Model

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/models_src/wolf.glb"


@pytest.fixture(scope="module")
def shape():
    return ms.load(ROOT / "data/shapes3d/wolf.json")


@pytest.fixture(scope="module")
def smooth(tmp_path_factory):
    return refine.smooth_glb(SRC, tmp_path_factory.mktemp("refine") / "wolf.glb")


def test_smooth_keeps_outline_and_clips(smooth, shape):
    old, new = Model(SRC), Model(smooth)
    assert len(new.indices) == 16 * len(old.indices)
    a, b = (shape.placement.to_mm(m.posed(shape.anim or None, shape.time)[0]) for m in (old, new))
    assert np.abs(a.min(0) - b.min(0)).max() < 1.5
    assert np.abs(a.max(0) - b.max(0)).max() < 1.5
    assert list(old.animations) == list(new.animations)
    np.testing.assert_allclose(new.weights.sum(1), 1, atol=1e-5)
    np.testing.assert_allclose(old.global_matrices("Walk", 0.4), new.global_matrices("Walk", 0.4))


@pytest.mark.parametrize("clip", ["Walk", "Eating"])
def test_eyes_ride_on_the_head(smooth, shape, tmp_path, clip):
    path = tmp_path / "wolf.glb"
    path.write_bytes(Path(smooth).read_bytes())
    assert refine.add_eyes(path, shape) == 2
    m = Model(path)
    eye = m.primitives[-1]
    assert eye.material == refine.EYE_MATERIAL
    pts = slice(eye.first_vertex, eye.first_vertex + eye.vertex_count)
    sheet = shape.placement.to_mm(m.posed(shape.anim or None, shape.time)[0])[pts]
    assert np.hypot(*(sheet.mean(0) - shape.eye[:2])) < shape.eye[2]
    pos, _ = m.posed(clip, 0.5)
    body = np.delete(pos, np.r_[pts], axis=0)
    for half in np.split(pos[pts], 2):
        r = np.ptp(half, 0).max() / 2
        assert np.linalg.norm(body - half.mean(0), axis=1).min() < 1.5 * r


def test_eyes_look_out(smooth, shape, tmp_path):
    path = tmp_path / "wolf.glb"
    path.write_bytes(Path(smooth).read_bytes())
    refine.add_eyes(path, shape)
    m = Model(path)
    eye = m.primitives[-1]
    tri = m.indices[eye.first_index // 3:][: eye.index_count // 3]
    n = np.cross(m.positions[tri[:, 1]] - m.positions[tri[:, 0]],
                 m.positions[tri[:, 2]] - m.positions[tri[:, 0]])
    big = np.linalg.norm(n, axis=1) > 1e-9
    assert ((n * m.normals[tri[:, 0]]).sum(1)[big] > 0).all()


def test_eye_pair_lands_where_asked_on_the_reader_side(tmp_path):
    """Tvor kresleny shora ma obe oci nahore na hlave, kazde na svem miste listu."""
    at = [[246, 90], [246, 120.5]]
    sh = ms.load(ROOT / "data/shapes3d/axolotl.json")
    path = refine.smooth_glb(ROOT / "data/models_src/axolotl.glb", tmp_path / "axolotl.glb", 0)
    body = Model(path).posed(sh.anim or None, sh.time)[0]
    assert refine.add_eyes(path, sh, at=at) == 2
    m = Model(path)
    eye = m.primitives[-1]
    pts = m.posed(sh.anim or None, sh.time)[0][eye.first_vertex:][: eye.vertex_count]
    for half, spot in zip(np.split(pts, 2), at):
        assert np.hypot(*(sh.placement.to_mm(half).mean(0) - spot)) < sh.eye[2]
        near = np.linalg.norm(body - half.mean(0), axis=1) < np.ptp(half, 0).max() * 3
        assert half[:, 1].mean() > np.median(body[near][:, 1])


def test_smooth_leaves_no_dead_data(smooth):
    """Puvodni sit a obrazky v souboru nesmi zustat, televize je tahne pres wifi."""
    g = Model(smooth).g
    used = {i for m in g["meshes"] for p in m["primitives"]
            for i in [*p["attributes"].values(), p["indices"]]}
    used |= {s["inverseBindMatrices"] for s in g["skins"]}
    used |= {s[k] for a in g["animations"] for s in a["samplers"] for k in ("input", "output")}
    assert used == set(range(len(g["accessors"])))
    assert {a["bufferView"] for a in g["accessors"]} == set(range(len(g["bufferViews"])))
    assert "images" not in g


def test_catalogue_refine_matches_exported_models():
    """Kdo ma v scene.json oci, musi je mit i ve vyexportovanem modelu (a naopak)."""
    from dinostanice.creatures3d import CATALOGUE
    for spec in CATALOGUE:
        names = Model(ROOT / f"data/models3d/{spec.key}.glb").materials
        assert (refine.EYE_MATERIAL in names) == ("eyes" in spec.refine), spec.key


def refined():
    from dinostanice.creatures3d import CATALOGUE
    return [pytest.param(s, id=s.key) for s in CATALOGUE if s.refine]


@pytest.mark.parametrize("spec", refined())
def test_exported_model_still_fits_the_printed_sheet(spec):
    """Vyhlazeny model lezi na sablone jako puvodni a barvu bere jen zevnitr obrysu."""
    import cv2
    from dinostanice.shapes import SHEET_H_MM, SHEET_W_MM
    sh = ms.load(ROOT / f"data/shapes3d/{spec.key}.json")
    old, new = Model(ROOT / "data/models_src" / spec.glb), Model(ROOT / f"data/models3d/{spec.key}.glb")
    a, b = (sh.placement.to_mm(m.posed(sh.anim or None, sh.time)[0]) for m in (old, new))
    limit = 3.0 if spec.refine.get("keep", 1) == 1 else 5.0
    assert np.abs(a.min(0) - b.min(0)).max() < limit
    assert np.abs(a.max(0) - b.max(0)).max() < limit
    assert list(old.animations) == list(new.animations)

    ppm = 4
    body = np.zeros((int(SHEET_H_MM * ppm) + 1, int(SHEET_W_MM * ppm) + 1), np.uint8)
    for poly in sh.outline:
        cv2.fillPoly(body, [np.round(np.asarray(poly) * ppm).astype(np.int32)], 1)
    body = cv2.dilate(body, np.ones((3, 3), np.uint8))
    for mesh in new.g["meshes"]:
        for prim in mesh["primitives"]:
            if new.g["materials"][prim["material"]]["name"] == refine.EYE_MATERIAL:
                continue
            uv = new.accessor(prim["attributes"]["TEXCOORD_0"])
            px = np.round(uv * [SHEET_W_MM * ppm, SHEET_H_MM * ppm]).astype(int)
            assert body[px[:, 1], px[:, 0]].all()
