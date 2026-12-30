"""Pohyby z editoru: zapis do GLB nesmi zmenit nic, na cem stoji vytistene sablony."""

import importlib.util
import json
import shutil
from pathlib import Path

import numpy as np
import pytest

from dinostanice import motions
from dinostanice.creatures3d import BY_KEY
from dinostanice.gltf import Model

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "data/models3d"
EDITOR = ROOT / "tools/editor"
CREATURES = json.loads((EDITOR / "tvorove.json").read_text(encoding="utf-8"))


def load_script(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def make_motion(key, name="Zkouska", mode="drz", role=None, start=0.0):
    """Hlava se z klidu (posunuteho o `start`) otoci o ctvrt radianu."""
    model = Model(MODELS / f"{key}.glb")
    ch = model.animations[model.clip("Idle")].channels
    tracks = {}
    for node, paths in ch.items():
        node = node if isinstance(node, str) else model.node_names[node]
        tracks[node] = {p: [np.asarray(v[1][0], float).tolist()] for p, v in paths.items()
                        if p in motions.WIDTH}
    head = tracks.setdefault("Head", {})     # T-rex hlavou v Idle nehýbe, platí její klid
    rest = model.g["nodes"][model.node_names.index("Head")]["rotation"]
    x, y, z, w = head.get("rotation", [rest])[0]
    quats = []
    for a in np.linspace(start, start + 0.25, 5) / 2:
        s, c = np.sin(a), np.cos(a)
        quats.append([x * c + w * s, y * c + z * s, z * c - y * s, w * c - x * s])
    head["rotation"] = quats
    return {"format": motions.FORMAT, "creature": key, "name": name, "mode": mode, "role": role,
            "poses": [], "baked": {"duration": 0.5, "frames": 5, "tracks": tracks}}


def uv(model):
    return np.concatenate([model.accessor(p["attributes"]["TEXCOORD_0"])
                           for mesh in model.g["meshes"] for p in mesh["primitives"]
                           if "TEXCOORD_0" in p["attributes"]])


@pytest.mark.parametrize("key,full", [("fox", "Zkouska"), ("trex3d", "Armature|TRex_Zkouska")])
def test_adding_a_clip_keeps_everything_else(key, full, tmp_path):
    glb = tmp_path / f"{key}.glb"
    shutil.copy(MODELS / f"{key}.glb", glb)
    motion = make_motion(key)
    motions.add_clips(glb, [motion])
    old, new = Model(MODELS / f"{key}.glb"), Model(glb)

    assert set(new.animations) == set(old.animations) | {full}
    assert new.animations[full].duration == pytest.approx(0.5)
    for name, clip in old.animations.items():
        for node, paths in clip.channels.items():
            for path, data in paths.items():
                other = new.animations[name].channels[node][path]
                assert np.array_equal(data[0], other[0]) and np.array_equal(data[1], other[1])
    shape = json.loads((ROOT / f"data/shapes3d/{key}.json").read_text(encoding="utf-8"))
    assert np.array_equal(old.posed(shape["anim"], shape["time"])[0],
                          new.posed(shape["anim"], shape["time"])[0])
    assert np.array_equal(uv(old), uv(new))
    moved = np.abs(new.posed(full, 0.5)[0] - new.posed(full, 0)[0]).max()
    assert moved > 0.01
    assert motions.digests(glb) == {motions.digest(motion)}


def test_clip_that_does_not_start_at_rest_is_refused(tmp_path):
    glb = tmp_path / "fox.glb"
    shutil.copy(MODELS / "fox.glb", glb)
    with pytest.raises(motions.MotionError, match="klidové póze"):
        motions.add_clips(glb, [make_motion("fox", start=0.5)])


@pytest.mark.parametrize("change,text", [
    ({"format": "x"}, "formát"),
    ({"mode": "x"}, "průběh"),
    ({"role": "eat"}, "nejde s průběhem"),
    ({"baked": {}}, "prázdný"),
])
def test_broken_motion_is_refused(change, text):
    motion = {**make_motion("fox"), **change}
    with pytest.raises(motions.MotionError, match=text):
        motions.validate(motion, Model(MODELS / "fox.glb").node_names)


def test_bad_tracks_are_refused():
    nodes = Model(MODELS / "fox.glb").node_names
    motion = make_motion("fox")
    motion["baked"]["tracks"]["Krovka"] = {"rotation": [[0, 0, 0, 1]]}
    with pytest.raises(motions.MotionError, match="Krovka"):
        motions.validate(motion, nodes)
    motion = make_motion("fox")
    motion["baked"]["tracks"]["Head"]["rotation"][2][0] = None
    with pytest.raises(motions.MotionError, match="Head.rotation"):
        motions.validate(motion, nodes)


def test_roles():
    a, b = {"name": "A", "role": "sit"}, {"name": "B", "role": "lie"}
    assert motions.roles([a, {"name": "C", "role": None}]) == {"sit": "A"}
    assert motions.roles([a, b]) == {"sit": "A", "lie": "B", "sleep": None}
    with pytest.raises(motions.MotionError, match="dva pohyby"):
        motions.roles([a, {"name": "D", "role": "sit"}])


def test_catalogue_offers_only_motions_that_are_in_the_model(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    export = load_script("model_export3d_test", ROOT / "tools/model_export3d.py")
    shutil.copy(MODELS / "fox.glb", tmp_path / "fox.glb")
    monkeypatch.setattr(export, "OUT", tmp_path)
    monkeypatch.setattr(motions, "MOTIONS", tmp_path / "motions")
    motion = make_motion("fox", "Sedni", role="sit")
    (tmp_path / "motions/fox").mkdir(parents=True)
    (tmp_path / "motions/fox/Sedni.json").write_text(json.dumps(motion), encoding="utf-8")

    assert motions.stale(models=tmp_path, root=tmp_path / "motions") == ["fox"]
    assert "sit" not in export.export(BY_KEY["fox"], index_only=True)["clipFor"]
    motions.add_clips(tmp_path / "fox.glb", [motion])
    entry = export.export(BY_KEY["fox"], index_only=True)
    assert entry["clipFor"]["sit"] == "Sedni" and entry["clips"]["Sedni"] == "Sedni"
    assert motions.stale(models=tmp_path, root=tmp_path / "motions") == []


@pytest.mark.parametrize("key", list(CREATURES))
def test_editor_knows_the_skeleton(key):
    m = json.loads((ROOT / f"tools/clipmaps/{CREATURES[key]}.json").read_text(encoding="utf-8"))
    model = Model(MODELS / f"{key}.glb")
    bones = {m["body"], m["head"], *(b for leg in m["legs"].values()
                                     for b in (leg["upper"], leg["lower"], leg["foot"]))}
    assert bones <= set(model.node_names)
    assert model.clip("Idle") and BY_KEY[key].motion == "walk"


@pytest.fixture()
def server(tmp_path, monkeypatch):
    mod = load_script("editor_server_test", EDITOR / "server.py")
    monkeypatch.setattr(motions, "MOTIONS", tmp_path)
    return mod


def test_save_and_role_handover(server, tmp_path):
    assert server.save(make_motion("fox", "Sedni", role="sit"), False)["replaced"] is None
    assert server.save(make_motion("fox", "Bobek", role="sit"), False)["replaced"] == "Sedni"
    assert motions.roles(motions.load("fox")) == {"sit": "Bobek"}
    assert [m["name"] for m in server.listing()] == ["Bobek", "Sedni"]


def test_save_refusals(server, tmp_path):
    server.save(make_motion("fox", "Sedni"), False)
    for name, code in [("Sedni", 409), ("SEDNI", 400), ("Walk", 400), ("../Zle", 400),
                       ("S mezerou", 400), ("Čau", 400)]:
        with pytest.raises(server.Refused) as e:
            server.save(make_motion("fox", name), False)
        assert e.value.code == code, name
    server.save(make_motion("fox", "Sedni"), True)
    with pytest.raises(server.Refused):
        server.save({**make_motion("fox"), "creature": "../fox"}, False)
    assert [p.name for p in tmp_path.rglob("*.*")] == ["Sedni.json"]


def test_stored_motions_fit_their_models():
    for folder in motions.MOTIONS.glob("*"):
        found = motions.load(folder.name)
        motions.roles(found)
        nodes = Model(ROOT / "data/models_src" / BY_KEY[folder.name].glb).node_names
        for m in found:
            motions.validate(m, nodes)
