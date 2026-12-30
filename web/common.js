/* Společné pomocníky mobilních stránek. Klasický skript (ne modul), aby šel
   načíst jednoduše před inline skriptem stránky. */
"use strict";

const $ = (id) => document.getElementById(id);

// Stanice z `?s=`; prázdné = domácí "tv" (starý QR bez parametru)
const SID = (new URLSearchParams(location.search).get("s") || "").toLowerCase();
const withS = (path, sid = SID) =>
  sid ? path + (path.includes("?") ? "&" : "?") + "s=" + encodeURIComponent(sid) : path;

/* fetch + JSON v jednom; vrací {ok, status, data}. Síťová chyba = status 0. */
async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body !== undefined ? "POST" : "GET") };
  if (opts.body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(opts.body);
  }
  try {
    const res = await fetch(path, init);
    const data = await res.json().catch(() => null);
    return { ok: res.ok && !(data && data.ok === false), status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null };
  }
}

function errorText(r, fallback) {
  if (r.status === 0) return "Nepodařilo se spojit se stanicí.";
  return (r.data && r.data.error) || fallback;
}

// tvary slova pro 1 / 2–4 / 5+
function plural(n, forms) {
  return forms[n === 1 ? 0 : (n >= 2 && n <= 4 ? 1 : 2)];
}

function setStatus(el, text, kind) {
  el.textContent = text || "";
  el.classList.toggle("ok", kind === "ok");
  el.classList.toggle("bad", kind === "bad");
}

/* Předlohy tisknou na A4 na šířku bez okrajů. `@page` platí pro celý dokument,
   proto se zapíná jen pro ně — QR kód se ze stejné stránky tiskne na výšku. */
function setSheetPaper(on) {
  let st = $("sheetPaper");
  if (!st) {
    st = document.createElement("style");
    st.id = "sheetPaper";
    document.head.append(st);
  }
  st.textContent = on ? "@page { size: A4 landscape; margin: 0; }" : "";
}

/* Vytiskne předlohy rovnou z téhle stránky (potřebuje prvek #printPages). */
function printSheets(urls) {
  const pages = $("printPages");
  let left = urls.length;
  const go = () => {
    if (--left > 0) return;
    setSheetPaper(true);
    document.body.classList.add("sheets-print");
    window.print();
  };
  pages.replaceChildren(...urls.map((url) => {
    const img = document.createElement("img");
    img.onload = img.onerror = go;
    img.src = url;
    return img;
  }));
}

let _scenes = null;
async function loadScenes() {
  if (!_scenes) {
    const r = await api("/api/scenes");
    _scenes = r.ok ? r.data : [];
  }
  return _scenes;
}

/* Co na stanici běží: `now` = krajina, která je na televizi právě teď, `all` = všechny,
   které se střídají (jinak jen ta jedna), `one` = krajina, podle které se dá mluvit
   o jednom druhu zvířat („Přidat dinosaura"), nebo null, když se jich míchá víc. */
async function stationScenes(sid) {
  const r = await api("/api/scene/active?s=" + encodeURIComponent(sid));
  if (!r.ok) return { status: r.status, now: null, all: [], one: null };
  const list = await loadScenes();
  const now = list.find((s) => s.key === r.data.scene) || null;
  const mix = list.filter((s) => (r.data.playlist || []).includes(s.key));
  const all = mix.length > 1 ? mix : now ? [now] : [];
  const one = new Set(all.map((s) => s.catalogue)).size === 1 ? now : null;
  return { status: r.status, now, all, one };
}

/* Předlohy všech krajin `all`, po krajinách: [{label, items}]. Dvě krajiny se
   stejnými zvířaty (den a noc) jsou jedna skupina. */
async function sheetGroups(all) {
  const t = await api("/api/templates");
  const groups = new Map();
  for (const sc of all) {
    const g = groups.get(sc.catalogue);
    if (g) { g.label += " · " + sc.label; continue; }
    groups.set(sc.catalogue, { label: sc.label,
      items: (t.ok ? t.data : []).filter((x) => x.scene === sc.catalogue) });
  }
  return [...groups.values()].filter((g) => g.items.length);
}

/* „Louka, Les a Dvorek" */
function listText(names) {
  return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " a " + names[names.length - 1];
}

/* Kdy a kde se poslané zvíře ukáže — podle `show` z odpovědi serveru. */
function arrivalText(data, verb) {
  if (data.show === "later") return " čeká, až bude na televizi " + data.scene + ". Za chvilku přijde na řadu!";
  return " " + verb + " do krajiny" +
    (data.show === "switched" ? " " + data.scene + ", televize se kvůli němu přepíná" : "") +
    " — sleduj levý kraj televize!";
}

/* Náhodné id tohoto mobilu — podle něj smí dítě smazat svoje zvíře.
   Bez localStorage (anonymní okno) vydrží aspoň do zavření stránky. */
function deviceId() {
  const KEY = "dino.device";
  let id = null;
  try { id = localStorage.getItem(KEY); } catch (e) { /* bez úložiště */ }
  if (!id) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    id = "m" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem(KEY, id); } catch (e) { /* bez úložiště */ }
  }
  return id;
}

/* WebSocket s opakovaným připojením. `on(msg)` dostává zprávy, `state(live)`
   změny spojení. Vrací funkci, která spojení ukončí. */
function liveSocket(path, on, state) {
  let retry = 1000, stopped = false, ws = null;
  function connect() {
    ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") +
                       location.host + path);
    ws.onopen = () => { retry = 1000; if (state) state(true); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      on(msg);
    };
    ws.onclose = () => {
      if (state) state(false);
      if (stopped) return;
      setTimeout(connect, retry);
      retry = Math.min(retry * 2, 15000);
    };
  }
  connect();
  return () => { stopped = true; if (ws) ws.close(); };
}
