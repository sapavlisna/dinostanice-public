"""Dostane uložené pohyby na televizi: export změněných tvorů a přestavba kontejneru.

    python tools/editor/nasad.py
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from dinostanice import motions  # noqa: E402


def main() -> None:
    keys = motions.stale()
    if not keys:
        print("Všechny uložené pohyby už v modelech jsou.", flush=True)
    else:
        print("Exportuju:", ", ".join(keys), flush=True)
        subprocess.run([sys.executable, "-X", "utf8", "tools/model_export3d.py", *keys],
                       cwd=ROOT, check=True)
    subprocess.run(["docker", "compose", "up", "-d", "--build"], cwd=ROOT, check=True)
    print("Hotovo. Na televizi dej tvrdý reload (Ctrl+F5).")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as e:
        sys.exit(f"Nepovedlo se: {' '.join(map(str, e.cmd))}")
    except motions.MotionError as e:
        sys.exit(f"Nepovedlo se: {e}")
