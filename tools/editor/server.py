"""Místní server editoru pohybů.

    python tools/editor/server.py          # http://127.0.0.1:8177/

Běží mimo kontejner, protože ukládá do zdrojových dat (`data/motions/`).
Poslouchá jen na 127.0.0.1 a z projektu čte jen vyjmenované složky.
"""
import json
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT))

from dinostanice import motions  # noqa: E402
from dinostanice.creatures3d import BY_KEY  # noqa: E402
from dinostanice.gltf import Model  # noqa: E402

PORT = 8177
CREATURES = json.loads((HERE / "tvorove.json").read_text(encoding="utf-8"))
MOUNTS = {
    "/web/": ROOT / "web",
    "/models3d/": ROOT / "data/models3d",
    "/clipmaps/": ROOT / "tools/clipmaps",
    "/": HERE,
}
NAME = re.compile(r"[A-Z][A-Za-z0-9]{1,30}")
TYPES = {".js": "text/javascript", ".glb": "model/gltf-binary"}
MAX_BYTES = 8_000_000


class Refused(ValueError):
    def __init__(self, code, text):
        super().__init__(text)
        self.code = code


def listing() -> list:
    return [{k: m.get(k) for k in ("creature", "name", "mode", "role")}
            for key in CREATURES for m in motions.load(key)]


def short(clip: str) -> str:
    return clip.split("|")[-1].split("_")[-1]


def save(motion: dict, overwrite: bool) -> dict:
    """Ulozi pohyb. Cinnost smi mit u tvora jediny pohyb, starsimu se odebere."""
    key, name = motion.get("creature"), str(motion.get("name"))
    if key not in CREATURES:
        raise Refused(400, "neznámý tvor")
    if not NAME.fullmatch(name):
        raise Refused(400, "Jméno musí začínat velkým písmenem a mít 2 až 31 písmen "
                           "bez háčků nebo číslic, bez mezer.")
    model = Model(ROOT / "data/models_src" / BY_KEY[key].glb)
    # Windows nerozlisuje velikost pismen, dve podobna jmena by se prepsala navzajem
    if name.lower() in {short(c).lower() for c in model.animations}:
        raise Refused(400, f"{name} je původní klip modelu, zvol jiné jméno.")
    motions.validate(motion, model.node_names)
    others = motions.load(key)
    twin = next((m["name"] for m in others if m["name"].lower() == name.lower()), None)
    if twin and twin != name:
        raise Refused(400, f"Pohyb {twin} už existuje, jméno se liší jen velikostí písmen.")
    if twin and not overwrite:
        raise Refused(409, f"Pohyb {name} už existuje.")
    folder = motions.MOTIONS / key
    folder.mkdir(parents=True, exist_ok=True)
    write(folder / f"{name}.json", motion)
    replaced = None
    for m in others:
        if motion.get("role") and m["name"] != name and m.get("role") == motion["role"]:
            write(folder / f"{m['name']}.json", {**m, "role": None})
            replaced = m["name"]
    return {"name": name, "replaced": replaced}


def write(dst: Path, motion: dict) -> None:
    tmp = dst.with_suffix(".tmp")
    tmp.write_text(json.dumps(motion, ensure_ascii=False), encoding="utf-8", newline="\n")
    tmp.replace(dst)


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = unquote(urlparse(path).path)
        prefix = next((p for p in MOUNTS if path.startswith(p)), "/")
        base = MOUNTS[prefix]
        full = (base / path[len(prefix):]).resolve()
        return str(full if full.is_relative_to(base) else base / "__nic__")

    def guess_type(self, path):
        return TYPES.get(Path(path).suffix) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/pohyby":
            return self.reply(200, listing())
        if path.startswith("/api/pohyby/"):
            key, _, name = path.removeprefix("/api/pohyby/").partition("/")
            if key in CREATURES and NAME.fullmatch(name):
                found = next((m for m in motions.load(key) if m["name"] == name), None)
                if found:
                    return self.reply(200, found)
            return self.reply(404, {"error": "takový pohyb není"})
        super().do_GET()

    def do_POST(self):
        # JSON z cizí stránky by prohlížeč bez CORS neposlal, prostý formulář ano
        if self.headers.get("Content-Type") != "application/json":
            return self.reply(415, {"error": "čekám JSON"})
        url = urlparse(self.path)
        if url.path != "/api/pohyby":
            return self.reply(404, {"error": "neznámá adresa"})
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size < MAX_BYTES:
            return self.reply(413, {"error": "Pohyb je moc dlouhý."})
        try:
            data = json.loads(self.rfile.read(size))
            self.reply(200, save(data, overwrite=url.query == "prepsat"))
        except Refused as e:
            self.reply(e.code, {"error": str(e)})
        except (motions.MotionError, json.JSONDecodeError, AttributeError) as e:
            self.reply(400, {"error": str(e)})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    print(f"http://127.0.0.1:{port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
