"""Projde editor pohybů skutečnou myší v Chromu; ukládá do dočasné složky, ne do data/.

    python tools/editor/over.py [slozka_na_snimky]     # výchozí out/editor/
"""
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

import server
from server import motions

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else server.ROOT / "out/editor"
problems = []


def expect(ok, text):
    print(("  ok    " if ok else "  CHYBA ") + text)
    if not ok:
        problems.append(text)


def drag(page, hid, dx, dy):
    x, y = page.evaluate("""id => { const b = EDITOR.balls.find(b => b.userData.h.id === id);
      const r = document.getElementById('view').getBoundingClientRect(), v = b.position.clone().project(EDITOR.cam);
      return [r.left + (v.x+1)/2*r.width, r.top + (1-v.y)/2*r.height]; }""", hid)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy, steps=8)
    page.mouse.up()
    page.wait_for_timeout(80)


def shot(page, name):
    page.wait_for_timeout(150)
    page.screenshot(path=str(OUT / f"{name}.png"))


def goto(page, key):
    page.evaluate("k => { EDITOR.dirty = false; window.READY = ''; location.hash = k; }", key)
    page.wait_for_function(f"window.READY === '{key}'", timeout=30000)
    page.wait_for_timeout(200)


def save(page, name):
    page.fill("#name", name)
    page.click("#save")
    page.wait_for_function("document.getElementById('msg').textContent !== ''")
    page.wait_for_timeout(300)
    return page.inner_text("#msg")


FEET = """async () => {
  const m = await import('./pohyb.js'), r = EDITOR.rig, line = m.timeline(EDITOR.motion);
  let gap = 0;
  for (let i = 0; i <= 60; i++) {
    r.apply(m.sample(line, line.duration * i / 60));
    for (const l of Object.values(r.legs)) gap = Math.max(gap,
      r.bone(l.foot).getWorldPosition(l.foot0.clone()).distanceTo(r.bone(l.lower).localToWorld(l.ankleLocal.clone())));
  }
  return gap / r.unit; }"""

# nejvetsi odchylka prevzate pozy od klipu, po klipech, v nasobcich vysky kycli
CAPTURE = """async () => {
  const THREE = await import('three'), r = EDITOR.rig, out = {};
  const names = [...Object.keys(r.groupOf), ...Object.values(r.legs).flatMap(l => [l.lower, l.foot])];
  const at = () => names.map(n => r.bone(n).getWorldPosition(new THREE.Vector3()));
  for (const c of r.animations) {
    let worst = 0, bone = '';
    for (const u of [0, 0.3, 0.6, 0.99]) {
      const pose = r.capture(c, u * c.duration);
      const mixer = new THREE.AnimationMixer(r.model);
      mixer.clipAction(c).play(); mixer.setTime(u * c.duration); r.model.updateMatrixWorld(true);
      const want = at(); mixer.stopAllAction(); mixer.uncacheRoot(r.model); r.reset();
      r.apply(pose, false);
      at().forEach((p, i) => { const d = p.distanceTo(want[i]) / r.unit; if (d > worst) { worst = d; bone = names[i] + '@' + u; } });
    }
    out[c.name.split('|').pop()] = [+worst.toFixed(3), bone];
  }
  r.apply(EDITOR.pose);
  return out; }"""


def run(page, url):
    page.goto(url + "#fox")
    page.wait_for_function("window.READY === 'fox'", timeout=30000)
    page.wait_for_timeout(300)

    print("sednutí lišky")
    drag(page, "body", 0, 30)
    drag(page, "head", -10, -20)
    page.select_option("#role", "sit")
    expect(page.input_value("#mode") == "drz", "činnost nastaví průběh")
    page.click("#settle")
    page.wait_for_timeout(100)
    low = page.evaluate("(EDITOR.rig.lowest(EDITOR.rig.trunk) - EDITOR.rig.ground) / EDITOR.rig.unit")
    expect(abs(low) < 0.02, f"posazené tělo leží na zemi (odchylka {low:.4f})")
    shot(page, "1_posazeni")
    expect(page.evaluate(FEET) < 1e-4, "tlapy drží na nohách")
    n = page.evaluate("JSON.stringify(EDITOR.motion.poses[0].pose)")
    page.click("#undo")
    page.click("#redo")
    expect(page.evaluate("JSON.stringify(EDITOR.motion.poses[0].pose)") == n, "zpět a znovu")
    expect(save(page, "Sedni").startswith("Uloženo"), "uložení")
    expect("Sedni" in page.inner_text("#role"), "nabídka ukazuje, kdo činnost hraje")

    page.click("#new")
    page.select_option("#clip", label="žraní")
    page.evaluate("const t = document.getElementById('cliptime'); t.value = 0.5; t.dispatchEvent(new Event('input'))")
    expect(page.evaluate("EDITOR.motion.poses.length") == 0, "náhled klipu nic nezaloží")
    page.click("#take")
    expect(page.evaluate("EDITOR.motion.poses.length") == 1, "póza z klipu založí pózu")
    shot(page, "2_poza_z_klipu")
    page.select_option("#role", "sit")
    text = save(page, "Sedni")
    expect("už existuje" in text, "cizí pohyb se nepřepíše napoprvé")
    text = save(page, "Sedni2")
    expect("Sedni už tuhle činnost nehraje" in text, "činnost se přesune na nový pohyb")
    expect(motions.roles(motions.load("fox")) == {"sit": "Sedni2"}, "soubory mají činnost jednou")
    expect("původní klip" in save(page, "Walk"), "jméno původního klipu neprojde")
    page.select_option("#mode", "zpet")
    expect(page.input_value("#role") == "", "nesedící průběh činnost zruší")

    page.select_option("#open", "fox/Sedni")
    page.wait_for_timeout(400)
    expect(page.evaluate("JSON.stringify(EDITOR.motion.poses[0].pose)") == n, "znovuotevření vrátí stejnou pózu")
    page.click("#play")
    page.wait_for_timeout(500)
    expect(page.evaluate("EDITOR.playing"), "přehrávání běží")
    page.click("#play")

    print("přenos na jiné tvory")
    for key in ("wolf", "trex3d", "triceratops3d"):
        goto(page, key)
        page.select_option("#open", "fox/Sedni")
        page.wait_for_timeout(400)
        page.click("#settle")
        expect(page.evaluate(FEET) < 1e-4, f"{key}: tlapy drží, varování: {page.inner_text('#warn') or 'žádné'}")
        shot(page, f"3_prenos_{key}")

    print("převzetí póz z klipů (největší odchylka kosti v násobcích výšky kyčlí)")
    for key in server.CREATURES:
        goto(page, key)
        got = page.evaluate(CAPTURE)
        print("   ", key, " ".join(f"{k}={v}({b})" for k, (v, b) in got.items() if v > 0.1))
        idle = next(v for k, (v, _) in got.items() if k.split("_")[-1] == "Idle")
        expect(idle < 0.15, f"{key}: Idle sedí ({idle})")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT) as tmp, sync_playwright() as pw:
        motions.MOTIONS = Path(tmp)
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: problems.append(f"stránka: {e}"))
        page.on("console", lambda m: problems.append(f"konzole: {m.text}")
                if m.type == "error" and "409" not in m.text and "400" not in m.text else None)
        page.on("dialog", lambda d: d.accept())
        try:
            run(page, f"http://127.0.0.1:{httpd.server_port}/")
        finally:
            browser.close()
            httpd.shutdown()
    print("problémy:", problems or "žádné")
    sys.exit(bool(problems))


if __name__ == "__main__":
    main()
