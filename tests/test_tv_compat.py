"""Scéna musí naběhnout v prohlížeči televizí LG (webOS 6 = Chromium 79).

Ten nezná import mapy ani novější syntaxi: jediné `??` shodí celý modul a na televizi
zůstane černá obrazovka. Hlídá se text souborů, starý prohlížeč na testy není.
"""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
FILES = sorted([
    *(ROOT / "web" / n for n in ("scene.html", "scene.js", "scene3d.js", "scenelogic.js",
                                 "roster.js", "obstacles.js", "tune.js", "rockets.js", "plume.js",
                                 "cosmos.js", "feast.js")),
    *(ROOT / "web" / "backdrops").glob("*.js"),
    *(ROOT / "web" / "vendor").glob("*.js"),
    *(ROOT / "scenes").glob("*/render.js"),
])
TOO_NEW = {
    "volitelné řetězení ?.": r"\?\.[A-Za-z_$(\[]",
    "operátor ??": r"\?\?",
    "logické přiřazení": r"(\|\||&&)=",
    "statický blok": r"\bstatic\s*\{",
    "replaceChildren": r"\.replaceChildren\(",
    "replaceAll": r"\.replaceAll\(",
    "at(-n)": r"\.at\(-",
    "structuredClone": r"\bstructuredClone\(",
    "Object.hasOwn": r"\bObject\.hasOwn\(",
    "findLast": r"\.findLast(Index)?\(",
    "Promise.any": r"\bPromise\.any\(",
    "import mapa": r"type=[\"']importmap",
    "import bez cesty": r"(from\s*|import\s*\(?\s*)[\"'](?![./])[\w@][\w@/.-]*[\"']\s*[;)]",
}


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.relative_to(ROOT).as_posix())
def test_runs_in_chromium_79(path):
    text = path.read_text(encoding="utf-8")
    found = {name: m.group(0) for name, rx in TOO_NEW.items() if (m := re.search(rx, text))}
    assert not found


def test_scene_page_has_no_inset():
    css = (ROOT / "web" / "scene.html").read_text(encoding="utf-8")
    assert not re.search(r"inset:\s*0\s*;", css)
