// Lumix Studio v2 - interface
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-Lumix-Studio": "1" }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok && data.error) throw new Error(data.error);
  return data;
}
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 3000);
}
function msg(el, text, ok) { el.textContent = text; el.className = "msg " + (ok === true ? "ok" : ok === false ? "bad" : ""); }
// Préférences : gardées par le logiciel (fichier preferences.json), avec une copie dans le navigateur.
// Chargées tout de suite au démarrage pour que chaque page retrouve ses réglages.
const SERVER_PREFS = (() => {
  try { const x = new XMLHttpRequest(); x.open("GET", "/api/prefs", false); x.send(); return JSON.parse(x.responseText); }
  catch (e) { return { prefs: {} }; }
})();
const store = {
  data: SERVER_PREFS.prefs || {},
  pending: {},
  timer: null,
  get(k, d) {
    if (Object.prototype.hasOwnProperty.call(this.data, k)) return this.data[k];
    try {   // ancienne version : réglage encore dans le navigateur -> on le reprend
      const v = localStorage.getItem("ls_" + k);
      if (v !== null) { const val = JSON.parse(v); this.set(k, val); return val; }
    } catch (e) { /* indisponible */ }
    return d;
  },
  set(k, v) {
    if (v === null || v === undefined) delete this.data[k]; else this.data[k] = v;
    try { if (v === null || v === undefined) localStorage.removeItem("ls_" + k); else localStorage.setItem("ls_" + k, JSON.stringify(v)); } catch (e) { /* indisponible */ }
    this.pending[k] = v === undefined ? null : v;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 350);
  },
  flush(keepalive = false) {
    const set = this.pending;
    if (!Object.keys(set).length) return;
    this.pending = {};
    fetch("/api/prefs", { method: "POST", keepalive, headers: { "Content-Type": "application/json", "X-Lumix-Studio": "1" }, body: JSON.stringify({ set }) })
      .then(() => { const el = $("#prefSaved"); if (el) { el.textContent = "✓ Enregistré"; clearTimeout(this._t); this._t = setTimeout(() => (el.textContent = ""), 1500); } })
      .catch(() => {});
  },
};
window.addEventListener("beforeunload", () => store.flush(true));

let LUTS = [];
const lutCache = {};
async function loadLut(name) {
  if (!name) return null;
  if (!lutCache[name]) lutCache[name] = LutMath.parseCube(await (await fetch(`/luts/${encodeURIComponent(name)}.cube`)).text());
  return lutCache[name];
}

// ---------------------------------------------------------------------------
// Navigation + statut
// ---------------------------------------------------------------------------
let currentPage = "connect";
function showPage(name) {
  if (!$("#page-" + name)) name = "connect";
  currentPage = name;
  if (name !== "help") store.set("lastPage", name);
  $$("nav button").forEach((b) => b.classList.toggle("active", b.dataset.page === name));
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + name));
  if (name === "sd") refreshSd();
  if (name === "editor") editor.view.render();
  if (name === "control" || name === "settings") refreshValues();
  document.dispatchEvent(new CustomEvent("pagechange", { detail: name }));
}
$$("nav button").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.page)));
const lnkAbout = $("#lnkAbout"); if (lnkAbout) lnkAbout.addEventListener("click", (e) => { e.preventDefault(); showPage("about"); });

let STATUS = {};
async function refreshStatus() {
  try {
    STATUS = await api("/api/status");
  } catch (e) {
    $("#connText").textContent = "Lumix Studio arrêté";
    $("#chipConn").classList.remove("on");
    return;
  }
  $("#chipConn").classList.toggle("on", STATUS.connected);
  $("#connText").textContent = STATUS.connected ? "Caméra connectée" : "Non connectée";
  $("#chipHost").textContent = STATUS.host + (STATUS.demo ? " · démo" : "");
  if (STATUS.version) { $("#aboutVer").textContent = STATUS.version; $("#sideFoot").textContent = "version " + STATUS.version; }
  $("#demoBanner").classList.toggle("hidden", !STATUS.demo);
  if (!$("#hostInput").value) $("#hostInput").value = STATUS.host;
  const st = STATUS.state || {};
  const showSt = STATUS.connected && Object.keys(st).length;
  $("#chipBatt").classList.toggle("hidden", !showSt || !st.batt);
  $("#chipCard").classList.toggle("hidden", !showSt || !st.remaincapacity);
  $("span", $("#chipBatt")).textContent = st.batt ? batteryText(st.batt) : "";
  $("span", $("#chipCard")).textContent = st.remaincapacity ? st.remaincapacity + " restants" : "";
  const rec = st.rec === "on";
  $("#chipRec").classList.toggle("hidden", !rec);
  $("#btnRec").classList.toggle("on", rec);
  $("#btnRec").textContent = rec ? "■ Stop" : "● REC";
  $("#kvCam").textContent = STATUS.streaming ? `${STATUS.camera_fps} images/s` : "—";
}
function batteryText(b) {
  const m = /^(\d+)\/(\d+)$/.exec(b);
  return m ? Math.round((+m[1] / +m[2]) * 100) + " %" : b;
}
setInterval(refreshStatus, 2000);

// ---------------------------------------------------------------------------
// Molettes de reglage
// ---------------------------------------------------------------------------
const Hub = {
  values: {},     // type -> valeur camera
  dials: [],
  update(type, value) {
    if (value === undefined || value === null) return;
    this.values[type] = value;
    this.dials.filter((d) => d.type === type).forEach((d) => d.render());
  },
};

class Dial {
  constructor(type, compact = false) {
    this.type = type;
    this.compact = compact;
    this.busy = false;
    this.pending = 0;
    const def = Catalog.def(type);
    const el = document.createElement("div");
    el.className = "dial";
    el.title = def.note || "Molette de la souris pour changer";
    el.innerHTML = `<div class="dl"><span>${esc(def.short)}</span><span class="st"></span></div>
      <div class="dv"><button class="prev" aria-label="Précédent">‹</button><select></select><button class="next" aria-label="Suivant">›</button></div>
      <div class="dots"><i></i></div>`;
    this.el = el;
    this.sel = $("select", el);
    $(".prev", el).onclick = () => this.step(-1);
    $(".next", el).onclick = () => this.step(1);
    this.sel.onchange = () => this.choose(+this.sel.value, 0);
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (Math.abs(e.deltaY) < 1) return;
      this.step(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    Hub.dials.push(this);
    this.render();
  }
  get value() { return Hub.values[this.type]; }
  render() {
    this.opts = Catalog.options(this.type, this.value);
    this.idx = Catalog.indexOf(this.type, this.value, this.opts);
    this.sel.innerHTML = this.opts.map((o, i) => `<option value="${i}">${esc(this.compact && o.s ? o.s : o.label)}</option>`).join("");
    this.el.title = (this.opts[this.idx] || {}).label || "";
    this.sel.value = this.idx >= 0 ? String(this.idx) : "";
    if (this.idx < 0) this.sel.innerHTML += `<option selected>${esc(Catalog.format(this.type, this.value))}</option>`;
    $(".dots i", this.el).style.width = this.opts.length > 1 && this.idx >= 0 ? ((this.idx / (this.opts.length - 1)) * 100) + "%" : "0";
  }
  step(dir) {
    if (this.busy) { this.pending = Math.max(-3, Math.min(3, this.pending + dir)); return; }
    const base = this.idx >= 0 ? this.idx : 0;
    const next = base + dir;
    if (next < 0 || next >= this.opts.length) return;
    this.choose(next, dir);
  }
  async choose(i, dir, tries = 0) {
    const opt = this.opts[i];
    if (!opt) return;
    this.busy = true;
    this.el.classList.add("busy");
    this.sel.value = String(i);
    let res;
    try { res = await api("/api/setting", { type: this.type, values: opt.variants || [opt.v] }); } catch (e) { res = { ok: false, error: e.message }; }
    if (res.ok) {
      Hub.update(this.type, res.current ?? opt.v);
    } else if (dir && tries < 4 && i + dir >= 0 && i + dir < this.opts.length) {
      return this.choose(i + dir, dir, tries + 1); // valeur refusee : on essaie la suivante
    } else {
      this.el.classList.add("flash-bad");
      setTimeout(() => this.el.classList.remove("flash-bad"), 700);
      toast(`${Catalog.def(this.type).label} : « ${opt.label} » refusé par la caméra${res.error ? " (" + res.error + ")" : ""}.`);
      if (res.current) Hub.update(this.type, res.current); else this.render();
    }
    this.busy = false;
    this.el.classList.remove("busy");
    if (this.pending) { const p = Math.sign(this.pending); this.pending -= p; this.step(p); }
  }
}

const BAR_ORDER = ["iso", "shtrspeed", "focal", "whitebalance", "exposure", "focusmode", "photostyle"];
let SUPPORTED = store.get("supported", []);   // types acceptes par la camera

function buildDials() {
  Hub.dials = [];
  const bar = $("#dialBar"), grid = $("#dialGrid");
  bar.innerHTML = ""; grid.innerHTML = "";
  if (!SUPPORTED.length) {
    bar.innerHTML = '<div class="muted small">Connecte la caméra puis « Détecter les réglages » (page Connexion) pour afficher les molettes ici.</div>';
    grid.innerHTML = '<div class="muted">Clique sur « Détecter les réglages ».</div>';
    return;
  }
  for (const t of BAR_ORDER.filter((t) => SUPPORTED.includes(t))) bar.appendChild(new Dial(t, true).el);
  for (const t of SUPPORTED.filter((t) => t !== "liveviewsize")) grid.appendChild(new Dial(t).el);
}

async function probe() {
  toast("Détection des réglages de la caméra…");
  const r = await api("/api/probe", {});
  const ok = r.settings.filter((s) => s.ok);
  SUPPORTED = ok.map((s) => s.type);
  store.set("supported", SUPPORTED);
  ok.forEach((s) => (Hub.values[s.type] = s.value));
  buildDials();
  const ko = r.settings.filter((s) => !s.ok).map((s) => s.type);
  $("#notRemote").textContent = ko.length ? "Non réglables en Wi-Fi sur ta caméra : " + ko.join(", ") : "";
  toast(ok.length ? `${ok.length} réglages disponibles.` : "Aucun réglage lisible : la caméra est-elle connectée ?");
  return ok.length;
}

let refreshing = false;
async function refreshValues() {
  if (refreshing || !STATUS.connected || !SUPPORTED.length) return;
  if (Hub.dials.some((d) => d.busy)) return;
  refreshing = true;
  try {
    const vals = await api("/api/settings/read", { types: SUPPORTED });
    for (const [k, v] of Object.entries(vals)) if (Hub.values[k] !== v) Hub.update(k, v);
  } catch (e) { /* ignore */ }
  refreshing = false;
}
setInterval(() => { if (currentPage === "control" || currentPage === "settings") refreshValues(); }, 5000);

$("#btnProbe2").onclick = probe;
$("#btnRefresh").onclick = refreshValues;
$("#btnCmd").onclick = async () => {
  const r = await api("/api/cmd", { mode: $("#cMode").value.trim(), type: $("#cType").value.trim(), value: $("#cValue").value.trim(), value2: $("#cValue2").value.trim() });
  $("#cOut").textContent = (r.url || "") + "\n\n" + (r.text || r.error || JSON.stringify(r));
};

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------
$("#btnDiscover").onclick = async () => {
  const box = $("#discoverList");
  box.innerHTML = '<div class="muted small">Recherche sur tout le réseau (environ 5 secondes)…</div>';
  const list = await api("/api/discover", {});
  if (!list.length) {
    const ips = (STATUS.pc_ips || []).join(", ") || "aucune";
    box.innerHTML = `<div class="small bad-t">Aucune caméra trouvée.</div>
      <ol class="small">
        <li>Téléphone : coupe le Bluetooth et ferme Lumix Sync.</li>
        <li>Caméra : <b>Prise de vue et affichage à distance</b> (elle affiche un nom de réseau).</li>
        <li>PC : connecte-toi à <b>ce réseau Wi-Fi de la caméra</b>.</li>
        <li>Relance la recherche, ou entre 192.168.54.1 puis « Utiliser ».</li>
      </ol>
      <div class="muted small">Adresse(s) du PC : ${esc(ips)} (sur le Wi-Fi de la caméra : 192.168.54.x).</div>`;
    return;
  }
  box.innerHTML = "";
  for (const c of list) {
    const d = document.createElement("div");
    d.className = "item";
    d.innerHTML = `<span class="grow"><b>${esc(c.model)}</b> <span class="muted small">${esc(c.name)}</span></span><span class="muted">${esc(c.ip)}</span>`;
    d.onclick = async () => { $("#hostInput").value = c.ip; await setHost(c.ip); };
    box.appendChild(d);
  }
  if (list.length === 1) { $("#hostInput").value = list[0].ip; await setHost(list[0].ip); }
};
async function afterConnect(r) {
  if (window.Devices) Devices.connected(r.device);
  const lv = store.get("liveSize", "");
  if (lv) api("/api/setting", { type: "liveviewsize", values: [lv] }).catch(() => {});
  if (r.device && r.device.liveLut !== undefined && r.device.liveLut !== "") setLiveLut(r.device.liveLut);
  if (store.get("autoLive", false) && !live.on) setTimeout(() => { if (!live.on) startLive(); }, 400);
}
async function setHost(h) {
  try { await api("/api/host", { host: h }); toast("Adresse enregistrée : " + h); refreshStatus(); } catch (e) { toast(e.message); }
}
$("#btnHost").onclick = () => setHost($("#hostInput").value.trim());
$("#btnProbe").onclick = probe;
$("#btnConnect").onclick = async () => {
  const m = $("#connectMsg");
  msg(m, "Connexion… (accepte la demande sur la caméra si elle apparaît)");
  const r = await api("/api/connect", {});
  await refreshStatus();
  if (r.connected) {
    msg(m, "Connectée.", true);
    await afterConnect(r);
    if (await probe()) showPage("control");
  } else {
    const d = r.details || {};
    msg(m, "La caméra ne répond pas (" + ((d.state && (d.state.error || d.state.result)) || "pas de réponse") + ").\n• Vérifie le Wi-Fi et l'adresse.\n• Accepte la demande sur la caméra puis réessaie.\n• Ferme Lumix Sync sur le téléphone.", false);
  }
};

// ---------------------------------------------------------------------------
// Controle : direct
// ---------------------------------------------------------------------------
const live = { view: new LutView($("#liveCanvas")), on: false, ctrl: null, latest: null, decoding: false, dirty: false,
               shown: 0, t0: performance.now(), frameNo: 0, bitmap: null };

function setLiveUi(on) {
  live.on = on;
  $("#btnLiveToggle").textContent = on ? "■ Arrêter" : "▶ Démarrer";
  $("#liveEmpty").classList.toggle("hidden", on && live.bitmap);
}

async function startLive() {
  if (!live.view.ok) { toast("WebGL2 indisponible : utilise Chrome ou Edge à jour."); return; }
  const r = await api("/api/stream/start", {});
  if (!r.ok) { toast("Direct impossible : " + r.error); return; }
  setLiveUi(true);
  $("#ovFps").textContent = "connexion…";
  readLive();
}
async function stopLive() {
  if (live.ctrl) live.ctrl.abort();
  await api("/api/stream/stop", {});
  setLiveUi(false);
  live.bitmap = null;
  $("#liveEmpty").classList.remove("hidden");
  $("#ovFps").textContent = "—";
}
$("#btnLiveToggle").onclick = () => (live.on ? stopLive() : startLive());
$("#btnLiveStart2").onclick = startLive;

// Lecture du flux continu : [4 octets taille][JPEG]...
async function readLive() {
  live.ctrl = new AbortController();
  try {
    const resp = await fetch("/api/live", { signal: live.ctrl.signal, cache: "no-store" });
    const reader = resp.body.getReader();
    let buf = new Uint8Array(0);
    while (live.on) {
      const { value, done } = await reader.read();
      if (done) break;
      const nb = new Uint8Array(buf.length + value.length);
      nb.set(buf); nb.set(value, buf.length); buf = nb;
      let off = 0;
      while (buf.length - off >= 4) {
        const len = (buf[off] << 24 | buf[off + 1] << 16 | buf[off + 2] << 8 | buf[off + 3]) >>> 0;
        if (buf.length - off - 4 < len) break;
        if (len) live.latest = buf.slice(off + 4, off + 4 + len);
        off += 4 + len;
      }
      buf = buf.slice(off);
      decodeLatest();
    }
  } catch (e) { /* arret ou coupure */ }
  if (live.on) setTimeout(readLive, 800); // reconnexion auto
}

async function decodeLatest() {
  if (live.decoding || !live.latest) return;
  live.decoding = true;
  const data = live.latest; live.latest = null;
  try {
    const bmp = await createImageBitmap(new Blob([data], { type: "image/jpeg" }));
    if (live.bitmap) live.bitmap.close();
    live.bitmap = bmp;
    live.dirty = true;
  } catch (e) { /* image corrompue : on saute */ }
  live.decoding = false;
  if (live.latest) decodeLatest();
}

function renderLoop() {
  if (live.dirty && live.bitmap) {
    live.dirty = false;
    live.view.setImage(live.bitmap);
    live.shown++; live.frameNo++;
    $("#liveEmpty").classList.add("hidden");
    if ($("#optHisto").checked && live.frameNo % 4 === 0) drawHisto();
  }
  const dt = (performance.now() - live.t0) / 1000;
  if (dt >= 1) {
    const fps = live.shown / dt;
    if (live.on) {
      $("#ovFps").textContent = live.shown ? `${fps.toFixed(0)} i/s · ${live.view.canvas.width}×${live.view.canvas.height}` : "en attente d'images…";
      $("#kvShow").textContent = `${fps.toFixed(0)} images/s`;
      $("#kvSize").textContent = `${live.view.canvas.width} × ${live.view.canvas.height}`;
    }
    live.shown = 0; live.t0 = performance.now();
  }
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function drawHisto() {
  const gl = live.view.gl, w = live.view.canvas.width, h = live.view.canvas.height;
  if (!gl || !w) return;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const bins = 64, R = new Float32Array(bins), G = new Float32Array(bins), B = new Float32Array(bins), L = new Float32Array(bins);
  for (let i = 0; i < px.length; i += 16) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    R[r >> 2]++; G[g >> 2]++; B[b >> 2]++; L[(0.2126 * r + 0.7152 * g + 0.0722 * b) >> 2]++;
  }
  const c = $("#histo"), x = c.getContext("2d");
  x.clearRect(0, 0, c.width, c.height);
  const max = Math.max(...L, ...R, ...G, ...B) || 1;
  const draw = (arr, col) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(0, c.height);
    for (let i = 0; i < bins; i++) x.lineTo((i / (bins - 1)) * c.width, c.height - (Math.sqrt(arr[i] / max)) * (c.height - 4));
    x.lineTo(c.width, c.height); x.fill();
  };
  x.globalCompositeOperation = "lighter";
  draw(R, "rgba(255,60,60,.55)"); draw(G, "rgba(60,255,90,.5)"); draw(B, "rgba(70,120,255,.6)");
  x.globalCompositeOperation = "source-over";
  draw(L, "rgba(255,255,255,.22)");
}

function fillLutSelect(sel, current) {
  sel.innerHTML = '<option value="">Aucune (V-Log brut)</option>' + LUTS.map((l) => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join("");
  sel.value = current || "";
}
async function setLiveLut(name) {
  $("#liveLut").value = name || "";
  live.view.setLut(name ? await loadLut(name) : null);
  $("#ovLut").textContent = name ? "LUT " + name : "V-Log brut";
  store.set("liveLut", name || "");
  if (window.Devices) Devices.rememberLut(name || "");
}
$("#liveLut").onchange = (e) => setLiveLut(e.target.value);
$("#liveSplit").oninput = (e) => { live.view.split = e.target.value / 100; $("#splitVal").textContent = e.target.value > 0 ? e.target.value + " %" : ""; live.view.render(); };
$("#optZebra").onchange = (e) => { live.view.zebra = e.target.checked; live.view.render(); store.set("zebra", e.target.checked); };
$("#zebraLevel").oninput = (e) => { live.view.zebraLevel = e.target.value / 100; live.view.render(); };
$("#optGrid").onchange = (e) => { $("#gridOverlay").classList.toggle("hidden", !e.target.checked); store.set("grid", e.target.checked); };
$("#optHisto").onchange = (e) => { $("#histo").classList.toggle("hidden", !e.target.checked); store.set("histo", e.target.checked); };

$("#lvSize").onchange = async (e) => {
  const v = e.target.value;
  if (!v) return;
  const r = await api("/api/setting", { type: "liveviewsize", values: [v] });
  if (r.ok) {
    toast("Qualité du direct changée. Redémarrage du direct…");
    if (live.on) { await stopLive(); await startLive(); }
  } else {
    toast("Ta caméra n'accepte pas de changer la qualité du direct par Wi-Fi.");
    e.target.value = "";
  }
};

$("#btnRec").onclick = async () => {
  const on = (STATUS.state || {}).rec === "on";
  const r = await api("/api/cmd", { mode: "camcmd", value: on ? "video_recstop" : "video_recstart" });
  toast(r.result === "ok" ? (on ? "Enregistrement arrêté." : "Enregistrement lancé.") : "La caméra a refusé (" + (r.result || r.error) + ").");
  setTimeout(refreshStatus, 400);
};
$("#btnPhoto").onclick = async () => {
  const r = await api("/api/cmd", { mode: "camcmd", value: "capture" });
  toast(r.result === "ok" ? "Photo prise." : "La caméra a refusé (" + (r.result || r.error) + ").");
};
$("#btnSnap").onclick = async () => {
  if (!live.bitmap) { toast("Démarre le direct d'abord."); return; }
  const c = document.createElement("canvas");
  c.width = live.bitmap.width; c.height = live.bitmap.height;
  c.getContext("2d").drawImage(live.bitmap, 0, 0);
  editor.view.setImage(await createImageBitmap(c));
  showPage("editor");
  toast("Image envoyée à l'éditeur.");
};

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------
let PRESETS = [];
let saveTimer = null;
function savePresets() {
  clearTimeout(saveTimer);
  $("#presetSaved").textContent = "…";
  saveTimer = setTimeout(async () => { await api("/api/presets/save", { presets: PRESETS }); $("#presetSaved").textContent = "Enregistré"; }, 400);
}
function renderPresets() {
  const box = $("#presetList");
  box.innerHTML = "";
  for (const p of PRESETS) {
    const card = document.createElement("div");
    card.className = "card preset";
    const chips = Object.entries(p.values || {}).map(([k, v]) =>
      `<span class="vchip" data-k="${esc(k)}">${esc(Catalog.def(k).short)} <b>${esc(Catalog.format(k, v))}</b><button title="Retirer">×</button></span>`).join("")
      || '<span class="muted small">Aucune valeur : règle la caméra puis « Capturer ».</span>';
    card.innerHTML = `
      <input class="pname" value="${esc(p.name)}">
      <label class="lbl">LUT</label><select class="plut"></select>
      <label class="lbl">Envoyé à la caméra</label><div class="chips">${chips}</div>
      <label class="lbl">À régler à la main</label><textarea class="pmanual" placeholder="ex : 4K/25p/422/10-L, V-Log">${esc(p.manual || "")}</textarea>
      <div class="pbtns"><button class="primary papply">Appliquer</button><button class="pcapture">Capturer</button><button class="danger pdel" title="Supprimer">🗑</button></div>`;
    fillLutSelect($(".plut", card), p.lut);
    $(".pname", card).oninput = (e) => { p.name = e.target.value; savePresets(); };
    $(".plut", card).onchange = (e) => { p.lut = e.target.value; savePresets(); };
    $(".pmanual", card).oninput = (e) => { p.manual = e.target.value; savePresets(); };
    $$(".vchip button", card).forEach((b) => (b.onclick = () => { delete p.values[b.parentElement.dataset.k]; savePresets(); renderPresets(); }));
    $(".pdel", card).onclick = () => { if (confirm(`Supprimer « ${p.name} » ?`)) { PRESETS = PRESETS.filter((x) => x !== p); savePresets(); renderPresets(); } };
    $(".pcapture", card).onclick = async () => {
      const r = await api("/api/presets/capture", { types: SUPPORTED.length ? SUPPORTED.filter((t) => t !== "liveviewsize") : undefined });
      if (!r.ok) { toast("Rien à capturer : connecte la caméra d'abord."); return; }
      p.values = r.values; savePresets(); renderPresets();
      toast(`${Object.keys(r.values).length} réglages capturés.`);
    };
    $(".papply", card).onclick = async () => {
      let text = "";
      if (Object.keys(p.values || {}).length) {
        const r = await api("/api/presets/apply", { values: p.values });
        r.results.forEach((x) => x.ok && Hub.update(x.type, x.value));
        const bad = r.results.filter((x) => !x.ok).map((x) => Catalog.def(x.type).short);
        text = r.ok ? "Réglages envoyés." : "Refusés : " + bad.join(", ") + ".";
      }
      await setLiveLut(p.lut);
      toast(`« ${p.name} » — ${text} LUT : ${p.lut || "aucune"}.${p.manual ? " À la main : " + p.manual : ""}`);
    };
    box.appendChild(card);
  }
}
$("#btnNewPreset").onclick = () => { PRESETS.push({ id: "p" + Date.now(), name: "Nouveau preset", lut: "", values: {}, manual: "" }); savePresets(); renderPresets(); };

// ---------------------------------------------------------------------------
// Editeur de LUT
// ---------------------------------------------------------------------------
const SLIDERS = [
  ["exposure", "Exposition", -2, 2, 0.05], ["contrast", "Contraste", 0.6, 1.6, 0.01], ["saturation", "Saturation", 0, 1.8, 0.01],
  ["temperature", "Température", -1, 1, 0.01], ["tint", "Teinte", -1, 1, 0.01], ["shadowsTeal", "Ombres bleu-vert", 0, 2, 0.01],
  ["highlightsWarm", "Hautes lumières chaudes", 0, 2, 0.01], ["fade", "Noirs délavés", 0, 0.15, 0.001], ["whites", "Niveau des blancs", 0.8, 1, 0.001],
];
const editor = { view: new LutView($("#edCanvas")), params: Object.assign({}, LutMath.DEFAULTS), current: null, timer: null };
function buildSliders() {
  const box = $("#sliders");
  box.innerHTML = "";
  for (const [k, label, min, max, step] of SLIDERS) {
    const d = document.createElement("div");
    d.className = "slider";
    d.innerHTML = `<div class="top"><span>${label}</span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}">`;
    const inp = $("input", d), v = $(".v", d);
    inp.value = editor.params[k];
    v.textContent = (+inp.value).toFixed(2);
    inp.oninput = () => { editor.params[k] = +inp.value; v.textContent = (+inp.value).toFixed(2); scheduleEditor(); };
    inp.ondblclick = () => { inp.value = LutMath.DEFAULTS[k]; inp.oninput(); };
    box.appendChild(d);
  }
}
function scheduleEditor() {
  clearTimeout(editor.timer);
  editor.timer = setTimeout(() => { editor.current = LutMath.generate(editor.params, 33); editor.view.setLut(editor.current); }, 30);
}
$("#edTemplate").innerHTML = Object.keys(LutMath.TEMPLATES).map((t) => `<option>${esc(t)}</option>`).join("");
$("#edTemplate").onchange = (e) => { editor.params = Object.assign({}, LutMath.DEFAULTS, LutMath.TEMPLATES[e.target.value]); buildSliders(); scheduleEditor(); };
$("#edCompare").onchange = (e) => { editor.view.split = e.target.checked ? 0.5 : 0; editor.view.render(); };
const loadImageUrl = async (url) => createImageBitmap(await (await fetch(url)).blob());
$("#edImgDemo").onclick = async () => editor.view.setImage(await loadImageUrl("/web/demo_vlog.jpg"));
$("#edImgFile").onchange = async (e) => { const f = e.target.files[0]; if (f) editor.view.setImage(await createImageBitmap(f)); };
$("#edSave").onclick = async () => {
  const name = $("#edName").value.trim().toUpperCase(), m = $("#edMsg");
  if (!/^[A-Z0-9]{1,8}$/.test(name)) { msg(m, "Nom : 1 à 8 lettres ou chiffres, sans espace ni accent.", false); return; }
  if (LUTS.some((l) => l.name === name) && !confirm(`Remplacer ${name} ?`)) return;
  const lut = editor.current || LutMath.generate(editor.params, 33);
  try {
    await api("/api/luts/save", { name, cube: LutMath.toCube(name, lut), vlt: LutMath.toVlt(lut), params: editor.params });
    delete lutCache[name];
    msg(m, `${name} enregistrée (.cube montage + .vlt caméra).`, true);
    await refreshLuts();
  } catch (e) { msg(m, e.message, false); }
};
$("#edImport").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  try {
    const lut = LutMath.parseCube(await f.text());
    let name = f.name.replace(/\.cube$/i, "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "IMPORT";
    name = (prompt("Nom pour la caméra (8 lettres/chiffres max) :", name) || "").toUpperCase().trim();
    if (!/^[A-Z0-9]{1,8}$/.test(name)) { toast("Nom invalide, import annulé."); return; }
    const l = lut.n > 65 ? LutMath.resample(lut, 65) : lut;
    await api("/api/luts/save", { name, cube: LutMath.toCube(name, l), vlt: LutMath.toVlt(lut) });
    delete lutCache[name];
    await refreshLuts();
    editor.view.setLut(l);
    toast(`${name} importée et convertie pour la caméra.`);
  } catch (err) { toast("Import impossible : " + err.message); }
};
function renderLutList() {
  const box = $("#lutList");
  box.innerHTML = "";
  for (const l of LUTS) {
    const d = document.createElement("div");
    d.className = "lut";
    d.innerHTML = `<div class="n">${esc(l.name)}</div><div class="muted small">${l.vlt ? "prête pour la caméra" : "pas de .vlt"}</div>
      <div class="acts"><button class="small ed">${l.params ? "Modifier" : "Voir"}</button><button class="small danger del">Suppr.</button></div>`;
    $(".ed", d).onclick = async () => {
      $$(".lut").forEach((x) => x.classList.remove("sel")); d.classList.add("sel");
      if (l.params) {
        editor.params = Object.assign({}, LutMath.DEFAULTS, await (await fetch(`/luts/${l.name}.json`)).json());
        $("#edName").value = l.name; buildSliders(); scheduleEditor();
      } else { editor.view.setLut(await loadLut(l.name)); toast(`${l.name} affichée (LUT fixe).`); }
    };
    $(".del", d).onclick = async () => {
      if (!confirm(`Supprimer définitivement ${l.name} (.cube et .vlt) ?`)) return;
      await api("/api/luts/delete", { name: l.name }); delete lutCache[l.name]; refreshLuts();
    };
    box.appendChild(d);
  }
}
async function refreshLuts() {
  LUTS = await api("/api/luts");
  renderLutList();
  fillLutSelect($("#liveLut"), store.get("liveLut", ""));
  renderPresets();
}

// ---------------------------------------------------------------------------
// Carte SD
// ---------------------------------------------------------------------------
const sdSel = new Set();
function refreshSd() {
  const box = $("#sdLuts");
  box.innerHTML = "";
  for (const l of LUTS.filter((x) => x.vlt)) {
    const d = document.createElement("label");
    d.className = "item";
    d.innerHTML = `<input type="checkbox" style="width:auto" ${sdSel.has(l.name) ? "checked" : ""}><span class="grow">${esc(l.name)}.vlt</span>`;
    $("input", d).onchange = (e) => {
      if (e.target.checked && sdSel.size >= 4) { e.target.checked = false; toast("4 LUT maximum sur la S5D."); return; }
      e.target.checked ? sdSel.add(l.name) : sdSel.delete(l.name);
    };
    box.appendChild(d);
  }
  refreshDrives();
}
async function refreshDrives() {
  const list = await api("/api/drives"), box = $("#drives");
  box.innerHTML = list.length ? "" : '<div class="muted small">Aucun lecteur détecté : entre le chemin.</div>';
  for (const dr of list) {
    const d = document.createElement("div");
    d.className = "item";
    d.innerHTML = `<span class="grow"><b>${esc(dr.path)}</b> ${esc(dr.label)}</span><span class="muted small">${esc(dr.kind)}</span>`;
    d.onclick = () => { $$("#drives .item").forEach((x) => x.classList.remove("sel")); d.classList.add("sel"); $("#sdPath").value = dr.path; };
    box.appendChild(d);
  }
}
$("#btnDrives").onclick = refreshDrives;
$("#btnCopy").onclick = async () => {
  const m = $("#sdMsg");
  if (!sdSel.size) { msg(m, "Coche au moins une LUT.", false); return; }
  const dest = $("#sdPath").value.trim();
  if (!dest) { msg(m, "Choisis la carte SD.", false); return; }
  const r = await api("/api/sdcard/copy", { dest, luts: [...sdSel] });
  msg(m, r.ok ? `Copié à la racine de ${r.dest} : ${r.copied.join(", ")}. Éjecte la carte proprement.` : r.error, r.ok);
};

// ---------------------------------------------------------------------------
// Apparence
// ---------------------------------------------------------------------------
const ACCENTS = ["#e8b931", "#ff6b3d", "#ef4f7a", "#9b7bff", "#3d9bff", "#2fd1c5", "#4fd16b", "#d9dde2"];
const darkMq = window.matchMedia ? matchMedia("(prefers-color-scheme: light)") : null;
function applyLook() {
  const accent = store.get("accent", ACCENTS[0]);
  let th = store.get("theme", "dark");
  const sel = th;
  if (th === "auto") th = darkMq && darkMq.matches ? "light" : "dark";
  document.documentElement.style.setProperty("--accent", accent);
  document.documentElement.style.setProperty("--fs", store.get("fs", 14) + "px");
  document.body.classList.remove("oled", "light");
  if (th !== "dark") document.body.classList.add(th);
  document.body.classList.toggle("compact", !!store.get("compactNav", false));
  document.body.classList.toggle("noanim", !!store.get("noAnim", false));
  $$(".swatch").forEach((s) => s.classList.toggle("sel", s.dataset.c === accent));
  $("#accentCustom").value = accent; $("#themeSel").value = sel; $("#fontSize").value = store.get("fs", 14);
  const fv = $("#fsVal"); if (fv) fv.textContent = store.get("fs", 14) + " px";
}
if (darkMq) darkMq.addEventListener("change", () => { if (store.get("theme") === "auto") applyLook(); });
$("#accents").innerHTML = ACCENTS.map((c) => `<span class="swatch" data-c="${c}" style="background:${c}"></span>`).join("");
$$(".swatch").forEach((s) => (s.onclick = () => { store.set("accent", s.dataset.c); applyLook(); }));
$("#accentCustom").oninput = (e) => { store.set("accent", e.target.value); applyLook(); };
$("#themeSel").onchange = (e) => { store.set("theme", e.target.value); applyLook(); };
$("#fontSize").oninput = (e) => { store.set("fs", +e.target.value); applyLook(); };

// ---------------------------------------------------------------------------
// Demarrage
// ---------------------------------------------------------------------------
(async function init() {
  applyLook();
  for (const [id, key] of [["optZebra", "zebra"], ["optGrid", "grid"], ["optHisto", "histo"]]) {
    $("#" + id).checked = store.get(key, key === "histo");
    $("#" + id).dispatchEvent(new Event("change"));
  }
  PRESETS = await api("/api/presets");
  await refreshStatus();
  await refreshLuts();
  buildDials();
  buildSliders();
  editor.view.setImage(await loadImageUrl("/web/demo_vlog.jpg"));
  scheduleEditor();
  const ll = store.get("liveLut", "");
  if (ll) setLiveLut(ll);
  const lvs = store.get("liveSize", ""); if (lvs) $("#lvSize").value = lvs;
  const sp = store.get("startPage", "auto");
  const cam = window.Cameras && Cameras.current();
  const page = sp === "auto" ? (STATUS.connected ? "control" : cam && !Cameras.controllable(cam) ? "photos" : "connect") : sp === "last" ? store.get("lastPage", "connect") : sp;
  showPage(page);
  if (STATUS.connected) refreshValues();
  else if (store.get("autoReconnect", true) && window.Devices) Devices.autoReconnect(sp === "auto");
  document.dispatchEvent(new Event("lumix-ready"));
})();

// ---- lancement au démarrage de Windows (version installée) ----
(async function autoStartSetup() {
  const box = $("#autoStart"), note = $("#autoStartNote");
  if (!box) return;
  const show = (r) => {
    box.checked = !!r.on; box.disabled = !r.available;
    note.textContent = !r.available ? "Disponible dans la version installée (LumixStudio_Setup.exe)." : r.error ? "Impossible : " + r.error : r.on ? "Lumix Studio s'ouvrira tout seul à l'ouverture de ta session Windows." : "";
  };
  try { show(await api("/api/autostart", {})); } catch (e) { show({ available: false }); }
  box.onchange = async () => show(await api("/api/autostart", { on: box.checked }));
})();
$$("nav button").forEach((b) => { if (!b.title) b.title = b.textContent.trim(); });   // bulle en barre compacte
