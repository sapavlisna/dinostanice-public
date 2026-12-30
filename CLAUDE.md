# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DinoStanice: dítě vybarví vytištěnou šablonu, vyfotí ji mobilem a jeho tvor obživne ve 3D scéně na televizi.
Uživatelský popis je v `README.md`, kontrakty mezi částmi v `ARCHITECTURE.md` (místy zastaralý, viz níž).

## Příkazy

```powershell
docker compose up -d --build              # nasazení — http://localhost:8100/ (výsledek se kontroluje TADY)
docker compose logs -f
.\start.ps1 -NoBrowser                    # lokálně bez Dockeru (změny ve web/ vidět po reloadu)
python -m pytest -q                       # celá sada (~90 s), spustí i JS testy v Node
python -m pytest -q -m "not slow"         # bez těžkých sweepů
python -m pytest tests/test_server.py -k upload   # jeden test / skupina
node --test "tests/js/*.test.js"          # jen plánovač činností (web/scenelogic.js)
python tools/gait_report.py               # regresní brána chůze (Playwright, potřebuje běžící server)
python tools/shot_scene.py [--demo]       # snímky scény bez TV do out/
python tools/model_sheet.py               # přegenerovat šablony data/templates/*.svg
python tools/model_sheet.py --lines-only  # jen překreslit čáry z data/linework (UV beze změny)
python tools/model_export3d.py            # přegenerovat modely pro scénu data/models3d/
python tools/scena.py nova|import|kontrola <key>   # nová scéna / import modelů přes Blender
powershell -File tools\build_exe.ps1      # PyInstaller balík dist\DinoStanice\ + ZIP
```

- **Po každé úpravě nasadit do kontejneru** (`docker compose up -d --build`) — `web/`, `scenes/`, `data/`
  i `server.py` jsou zapečené v image. Ověřit `curl -s http://127.0.0.1:8100/web/<soubor> | md5sum`
  proti souboru na disku a připomenout tvrdý reload (Chrome cachuje ES moduly).
- Python 3.13 globální, bez venv. Frontend jsou čisté ES moduly bez build kroku a bez CDN
  (three.js je ve `web/vendor/`), musí běžet offline.
- Scéna musí běžet v **Chromiu 79** (televize LG, webOS 6): bez import map, `?.`, `??`, `replaceChildren`, `inset`;
  `gap` ve flexboxu jen s náhradou. Hlídá `tests/test_tv_compat.py`. Televize se v UA vydává za Chrome 87.
- Blender (headless) pro `tools/scena.py` a `tools/*_blender.py`: cesta v `.env` jako `BLENDER=…`.

## Druhá stanice na domácím serveru (volitelné)

Vedle Dockeru může stanice běžet na Proxmoxu v kontejneru (Debian, bez Dockeru) a rovnou vysílat video pro slabé televize.
Adresy v gitu nejsou: `deploy_nuc.sh` čte `DINO_NUC_HOST` (ssh cíl Proxmoxu) a `DINO_NUC_CT` (číslo kontejneru) z `.env`,
ostatní místní údaje patří do `CLAUDE.local.md`.

- V kontejneru: kód `/opt/dinostanice`, venv `/opt/dinostanice-venv`, systemd služba `dinostanice` pod uživatelem `dino`,
  port 8100, kód správce v `/etc/dinostanice.env`. Ven přes Tailscale Funnel (`tailscale funnel --bg 8100`).
- **Stream pro televizi, která scénu sama neutáhne:** `http://<adresa>/stream`. Chromium v neviditelném `sway`
  (`dino-scena`) kreslí jednu stanici na grafice serveru, `wf-recorder` + `ffmpeg` (`dino-video`) z toho dělají HLS v `/run/stream/live`,
  nginx na portu 80 ho podává a zbytek předává stanici. Soubory ve `stream/`; kterou stanici kreslí, určuje `SCENE_URL`
  v `/etc/dino-stream.env` (tajný odkaz, nepatří do gitu). QR na streamu ukáže tlačítko OK na ovladači.
- Veřejnou adresu pro QR ve streamu zjistí `stream/token.sh` z Tailscale, nebo ji určí `PUBLIC_HOST` v `/etc/dino-stream.env`.
- **Stream zvenku** jede jen s tajným odkazem televize: `https://…/stream/<token>` (`tailscale funnel --bg --set-path=/stream
  http://127.0.0.1:8182/stream`; token do nginx píše `stream/token.sh`). Televizní prohlížeč na něj ze scény `/tv/<token>` přejde sám
  (`streamed()` ve `web/scene.js`; ostatní prohlížeče jen s volbou stanice `stream` „Vždycky pouštět stream“), takže zvenku stačí `/tv` a spárovat kódem. Bez tokenu 404.
- Nasazení: `sh deploy_nuc.sh` (vymění kód, `data/{catch,trash,rejected,config}` nechá být).
- Data obou stanic jsou oddělená, nesynchronizují se.
- **Stanice dostupná z internetu se nesmí jmenovat `tv`** — `tv` (a prázdné `?s=`) uhodne každý, dej jí náhodné id.
  Když se `data/config/stations.json` ztratí, server si `tv` založí znovu.
- `X-Forwarded-*` se věří jen od `127.0.0.1` (tailscaled); podle nich se dělá `https` v QR, `Secure` cookie a limit přihlášení.

## Architektura

**Klíčová myšlenka:** šablona se z fotky nehádá — vzniká ortogonální projekcí hotového rigovaného
3D modelu na list A4. Kde na papíře leží bod, tam má model UV (`u = x/297`, `v = 1 - y/210`),
takže vybarvená fotka sedne na kůži jednou planární transformací a drží ve všech pózách.
Z fotky se čte jen poloha listu (ArUco značky v rozích) a barvy.

Tok: `data/models_src/*.glb` → `modelsheet.py` (projekce, polygony v mm, `Placement` mm↔model)
+ ruční kresba `data/linework/<key>.json` (`linework.py`)
→ `data/shapes3d/<key>.json` + `data/templates/<key>.svg` → tisk → foto → `POST /api/upload`
→ `capture.detect_sheet()` (ArUco → homografie, min. 2 značky) → `capture3d.save_catch()`
→ `data/catch/<id>/` → WebSocket broadcast → scéna přidá tvora.

- `dinostanice/` — pipeline (Python, numpy, vlastní GLB loader + skinning v `gltf.py`, z-buffer
  v `orthoview.py`). Moduly vyjmenované v `ARCHITECTURE.md` jako „hotové" needitovat bez důvodu.
  `creatures3d.py` je katalog tvorů; `paths.py` odděluje `resource_root()` (read-only balená data)
  od `data_root()` (zapisovatelná data vedle exe) kvůli PyInstalleru.
- `server.py` — FastAPI: stanice (`stations.py`), správci a kódy (`auth.py`), sessions v `Hub`
  s uspáváním, WebSocket `/ws`, upload s limity a semaforem, mazání přes koš `data/trash/`.
- **Scény jsou data:** `scenes/<key>/scene.json` (texty, tvorové, pózy, výjimky) +
  `scenes/<key>/render.js` (krajina, světla, pásy, pohyb, krmení), registr `dinostanice/scenes.py`.
  Server servíruje `/scenes/<key>/render.js`, `web/scene.js` je generický stroj, který ho dynamicky
  importuje (`ARCHITECTURE.md` ještě píše starou cestu `web/scenes/<key>.js` — kontrakt objektu platí).
  Scéna s `"catalogue": "<vlastník>"` sdílí cizí sadu tvorů a dědí texty. Pozadí je ve `web/backdrops/`;
  všechny krajiny mají 3D překážky (`kit3d.js`, `kit-dino.js`, `kit-sea.js`, `kit-farm.js`, `kit-space.js`), rozmístění v `*.layout.js` — po jeho změně `tests/js/obstacles.test.js`.
- `web/scene3d.js` — WebGL vrstva tvorů nad 2D plátnem krajiny, ortokamera v pixelech obrazovky,
  rychlost chůze fázově vázaná na klip (prokluz chodidel ~1 %). `web/scenelogic.js` je čistý JS
  plánovač činností (testovatelný v Node). Rakety kosmodromu řídí `web/rockets.js`, plameny a kouř `web/plume.js`,
  vesmír `web/cosmos.js`, hostinu u překvapení z mobilu `web/feast.js`.
- **`scenes/markers.json` — indexy ArUco značek jen přibývají, nikdy se nerecyklují** (jsou
  vytištěné na listech). Přiděluje je `tools/scena.py`.
- `tools/` — generátory modelů (`make_*.py` dopisují kostru/klipy), Blender skripty (`blender_*.py`),
  bindmapy/clipmapy pro navázání meshů na šablonovou kostru.
- `dinostanice/synth.py` vybarví a „vyfotí" list simulovaným mobilem — celá pipeline se vyvíjí
  a testuje bez tiskárny.

## Testy — na co pozor

- `tests/test_server.py` jede přes FastAPI TestClient a **musí** monkeypatchovat `store.*_ROOT`,
  `server.STATE_PATH`, `server.STATIONS_PATH`, `server.registry`, `server.admins` na `tmp_path` —
  jinak čte živá data v `data/` a padá podle toho, jaká scéna zrovna běží. Vzor je ve fixture na začátku souboru.
- Drahé kroky (syntetické vybarvení, fotka) cachuje `tests/conftest.py` per (tvor, seed).
- `test_catalogue.py` drží katalog a role klipů v souladu s GLB — po změně modelu nebo `scene.json` ho pustit.
- Odmítnuté fotky v `data/rejected/` jsou nejcennější testovací data.

## Konvence

- Kód a identifikátory anglicky, texty pro uživatele česky s diakritikou.
- Pracovní výstupy a náhledy do `out/` nebo `tmp/` (obojí v `.gitignore`).
- `data/catch`, `data/trash`, `data/config` jsou v Dockeru bind mounty — přestavbu image přežijí; v gitu nejsou.
- Rozměry v milimetrech drží pipeline pohromadě (tisk na 100 %); `opencv` je připnuté na 4.x.
