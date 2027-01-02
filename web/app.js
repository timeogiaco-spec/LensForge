// LensForge v2 - interface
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
    if (k === "camera" && (this.data.camera || {}).brand !== (v || {}).brand) {
      try { STATUS.connected = false; STATUS.device = null; } catch (e) { /* pas encore prêt */ }   // autre marque : le serveur change de pilote
    }
    if (v === null || v === undefined) delete this.data[k]; else this.data[k] = v;
    if (k === "camera") setTimeout(() => { this.flush(); if (typeof refreshStatus === "function") setTimeout(refreshStatus, 300); }, 0);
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
    $("#connText").textContent = "LensForge arrêté";
    $("#chipConn").classList.remove("on");
    return;
  }
  $("#chipConn").classList.toggle("on", STATUS.connected);
  $("#connText").textContent = STATUS.connected ? "Caméra connectée" : STATUS.streaming ? "Direct sans connexion" : "Non connectée";
  $("#chipConn").classList.toggle("link", !STATUS.connected);
  $("#chipConn").title = STATUS.connected ? "" : "Aller à la page Connexion";
  $("#chipHost").textContent = STATUS.host + (STATUS.demo ? " · " + I18N.t("démo") : "");
  if (STATUS.version) { $("#aboutVer").textContent = STATUS.version; $("#sideFoot").textContent = "version " + STATUS.version; }
  $("#demoBanner").classList.toggle("hidden", !STATUS.demo);
  if (!$("#hostInput").value) $("#hostInput").value = STATUS.host;
  const st = STATUS.state || {};
  const showSt = STATUS.connected && Object.keys(st).length;
  $("#chipBatt").classList.toggle("hidden", !showSt || !st.batt);
  $("#chipCard").classList.toggle("hidden", !showSt || !st.remaincapacity);
  $("span", $("#chipBatt")).textContent = st.batt ? batteryText(st.batt) : "";
  $("span", $("#chipCard")).textContent = st.remaincapacity ? I18N.t("{0} restants", st.remaincapacity) : "";
  const rec = st.rec === "on";
  $("#chipRec").classList.toggle("hidden", !rec);
  $("#btnRec").classList.toggle("on", rec);
  $("#btnRec").textContent = rec ? "■ Stop" : "● REC";
  if (usb.stream) { usbInfo(); return; }
  $("#kvCam").textContent = STATUS.streaming ? I18N.t("{0} images/s", STATUS.camera_fps) : "—";
  const li = STATUS.live || {};
  $("#kvRate").textContent = STATUS.streaming && li.kbps ? (li.kbps >= 1024 ? I18N.t("{0} Mo/s", (li.kbps / 1024).toFixed(1)) : I18N.t("{0} ko/s", li.kbps)) : "—";
  const note = $("#lvNote");
  if (note) {
    note.classList.toggle("warn-t", li.note === "wifi_weak");
    note.textContent = li.note === "wifi_weak"
      ? "Le Wi-Fi n'arrivait plus à suivre : direct passé en 320 × 184. Nouvel essai en 640 × 360 dans un moment."
      : "En Wi-Fi, les Lumix envoient le direct en 640 × 360 au maximum.";
  }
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
      toast(res.error ? I18N.t("{0} : « {1} » refusé par la caméra ({2}).", I18N.t(Catalog.def(this.type).label), I18N.t(opt.label), res.error)
                      : I18N.t("{0} : « {1} » refusé par la caméra.", I18N.t(Catalog.def(this.type).label), I18N.t(opt.label)));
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
    bar.innerHTML = window.CamUi && CamUi.lumix === false ? "" : '<div class="muted small">Connecte la caméra puis « Détecter les réglages » (page Connexion) pour afficher les molettes ici.</div>';
    grid.innerHTML = '<div class="muted">Clique sur « Détecter les réglages ».</div>';
    return;
  }
  for (const t of BAR_ORDER.filter((t) => SUPPORTED.includes(t))) bar.appendChild(new Dial(t, true).el);
  for (const t of SUPPORTED.filter((t) => t !== "liveviewsize")) grid.appendChild(new Dial(t).el);
}

async function probe(quiet) {
  quiet = quiet === true;      // probe(true) : sans messages (appelé aussi par les boutons, avec un événement)
  if (!quiet) toast("Détection des réglages de la caméra…");
  const r = await api("/api/probe", {});
  const ok = r.settings.filter((s) => s.ok);
  SUPPORTED = ok.map((s) => s.type);
  store.set("supported", SUPPORTED);
  ok.forEach((s) => (Hub.values[s.type] = s.value));
  buildDials();
  const ko = r.settings.filter((s) => !s.ok).map((s) => s.type);
  $("#notRemote").textContent = ko.length ? "Non réglables en Wi-Fi sur ta caméra : " + ko.join(", ") : "";
  if (!quiet) toast(ok.length ? `${ok.length} réglages disponibles.` : "Aucun réglage lisible : la caméra est-elle connectée ?");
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
// Relecture des réglages : toutes les 5 s, mais seulement toutes les 20 s pendant le direct
// (chaque question posée à la caméra ralentit un peu l'envoi des images).
let lastValuesRead = 0;
setInterval(() => {
  if (currentPage !== "control" && currentPage !== "settings") return;
  if (live.on && Date.now() - lastValuesRead < 20000) return;
  lastValuesRead = Date.now();
  refreshValues();
}, 5000);

$("#btnProbe2").onclick = probe;
$("#btnRefresh").onclick = refreshValues;
$("#btnCmd").onclick = async () => {
  const r = await api("/api/cmd", { mode: $("#cMode").value.trim(), type: $("#cType").value.trim(), value: $("#cValue").value.trim(), value2: $("#cValue2").value.trim() });
  $("#cOut").textContent = (r.url || "") + "\n\n" + (r.text || r.error || JSON.stringify(r));
};

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------
// Nom lisible d'une caméra trouvée : « LUMIX S5D » plutôt que « DC-S5D »
function camLabel(c) {
  const m = c.model && window.Cameras ? Cameras.detect(c.model) : null;
  return m ? m.name : c.model || "Lumix";
}
const FOUND_HOW = { camera_wifi: "Wi-Fi de la caméra", network: "Trouvée sur le réseau", demo: "Caméra de démonstration" };

$("#btnDiscover").onclick = async () => {
  const box = $("#discoverList"), btn = $("#btnDiscover");
  btn.disabled = true;
  box.innerHTML = '<div class="muted small searching"><span class="spin"></span>Recherche sur tout le réseau (environ 5 secondes)…</div>';
  let list = [];
  try { list = await api("/api/discover", {}); } catch (e) { list = []; }
  btn.disabled = false;
  if (!list.length && STATUS.driver) {
    const h = (CAM_DRIVER_CAPS[STATUS.driver.brand] || {}).host;
    box.innerHTML = `<div class="small bad-t">${esc(I18N.t("Aucun appareil trouvé."))}</div>
      <ol class="small">
        <li>${esc(I18N.t("Allume le Wi-Fi de l'appareil (voir ci-dessus)."))}</li>
        <li>${esc(I18N.t("Connecte le PC à ce Wi-Fi."))}</li>
        <li>${esc(h ? I18N.t("Relance la recherche, ou entre {0} puis « Utiliser ».", h) : I18N.t("Entre l'adresse IP affichée par l'appareil puis « Utiliser »."))}</li>
      </ol>`;
    return;
  }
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
  Notify.play("camera");
  box.innerHTML = "";
  for (const c of list) {
    const d = document.createElement("div");
    d.className = "item cam-found";
    d.innerHTML = `<span class="cf-ic"><svg><use href="#i-cam"/></svg></span>
      <span class="grow"><b>${esc(camLabel(c))}</b><span class="muted small cf-sub">${esc(I18N.t(FOUND_HOW[c.how] || FOUND_HOW.network))} · ${esc(c.ip)}</span></span>
      <button class="primary small" data-a="connect">Connecter</button>`;
    d.querySelector('[data-a="connect"]').onclick = async (ev) => { ev.stopPropagation(); await connectTo(c.ip); };
    box.appendChild(d);
  }
  if (list.length === 1) {   // une seule caméra : on s'y connecte tout de suite
    msg($("#connectMsg"), "Caméra trouvée : connexion automatique…");
    await connectTo(list[0].ip);
  }
};

async function connectTo(ip) {
  $("#hostInput").value = ip;
  if (ip !== STATUS.host) { try { await api("/api/host", { host: ip }); } catch (e) { toast(e.message); return; } }
  await doConnect();
}

// Connexion (appairage) : la caméra peut afficher une demande à accepter.
let connecting = false;
async function doConnect(quiet = false) {
  if (connecting) return false;
  connecting = true;
  const m = $("#connectMsg");
  if (!quiet) msg(m, "Connexion… (accepte la demande sur la caméra si elle apparaît)");
  let r = {};
  try { r = await api("/api/connect", {}); } catch (e) { r = {}; }
  connecting = false;
  await refreshStatus();
  if (r.connected) {
    msg(m, "Connectée.", true);
    Notify.play("camera");
    await afterConnect(r);
    if (r.driver) { if (!quiet) showPage("control"); CamUi.loadSettings(); }
    else if (quiet) { toast("Caméra connectée : réglages, batterie et carte disponibles."); probe(true); }
    else if (await probe()) showPage("control");
    return true;
  }
  if (!quiet && STATUS.driver) {
    const d = r.details || {};
    msg(m, I18N.t("L'appareil ne répond pas ({0}).\n• Vérifie le Wi-Fi et l'adresse.\n• Ferme l'appli de la marque sur le téléphone.",
      (d.state && (d.state.error || d.state.result)) || I18N.t("pas de réponse")), false);
  } else if (!quiet) {
    const d = r.details || {};
    msg(m, I18N.t("La caméra ne répond pas ({0}).\n• Vérifie le Wi-Fi et l'adresse.\n• Accepte la demande sur la caméra puis réessaie.\n• Ferme Lumix Sync sur le téléphone.",
      (d.state && (d.state.error || d.state.result)) || I18N.t("pas de réponse")), false);
  }
  return false;
}
function quietConnect() { return doConnect(true); }

async function afterConnect(r) {
  if (window.Devices) Devices.connected(r.device);
  if (r.device && r.device.liveLut !== undefined && r.device.liveLut !== "") setLiveLut(r.device.liveLut);
  if (store.get("autoLive", false) && !live.on) setTimeout(() => { if (!live.on) startLive(); }, 400);
}
async function setHost(h) {
  try { await api("/api/host", { host: h }); toast(I18N.t("Adresse enregistrée : {0}", h)); refreshStatus(); } catch (e) { toast(e.message); }
}
// la puce « Non connectée » en haut mène à la page Connexion
$("#chipConn").onclick = () => { if (!STATUS.connected) showPage("connect"); };
$("#btnHost").onclick = () => setHost($("#hostInput").value.trim());
$("#btnProbe").onclick = probe;
$("#btnConnect").onclick = () => doConnect();

// ---------------------------------------------------------------------------
// Controle : direct
// ---------------------------------------------------------------------------
const live = { view: new LutView($("#liveCanvas")), on: false, ctrl: null, latest: null, decoding: false, dirty: false,
               shown: 0, t0: performance.now(), frameNo: 0, bitmap: null, worker: null, histoT: 0, stats: null };

// Le flux est lu et décodé dans un fil à part (live-worker.js) ; l'interface ne fait qu'afficher.
function liveWorker() {
  if (live.worker !== null) return live.worker;
  try {
    live.worker = new Worker("/web/live-worker.js");
    live.worker.onmessage = (e) => {
      const d = e.data || {};
      if (d.bmp) {
        if (!live.on) { d.bmp.close(); return; }
        if (live.bitmap && live.dirty) live.bitmap.close();      // pas encore affichée : remplacée par la plus récente
        live.bitmap = d.bmp;
        live.dirty = true;
      } else if (d.stats) live.stats = d.stats;
    };
    live.worker.onerror = () => { live.worker = false; };
  } catch (e) { live.worker = false; }
  return live.worker;
}

function setLiveUi(on) {
  live.on = on;
  $("#btnLiveToggle").textContent = on ? "■ Arrêter" : "▶ Démarrer";
  $("#liveEmpty").classList.toggle("hidden", on && !!live.hasImage);
}

// ---- direct par USB (mode webcam) ou carte de capture HDMI : n'importe quel appareil, délai très faible ----
const usb = { stream: null, video: null, fps: 0, n: 0, t0: 0 };
const liveSrc = () => store.get("liveSrc", "wifi");
async function listUsbDevices(keep) {
  const sel = $("#usbDev");
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    const cur = keep || store.get("usbDev", "");
    sel.innerHTML = `<option value="">${esc(I18N.t("Choisi par Windows"))}</option>` +
      devs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || I18N.t("Appareil vidéo {0}", i + 1))}</option>`).join("");
    if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
    return devs;
  } catch (e) { return []; }
}
async function startUsb() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast("Le direct USB n'est pas disponible dans cette fenêtre."); return false; }
  const h = +store.get("usbRes", "1080"), w = Math.round(h * 16 / 9), dev = store.get("usbDev", "");
  try {
    usb.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      deviceId: dev ? { exact: dev } : undefined, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 60 } } });
  } catch (e) {
    toast(e && e.name === "NotAllowedError" ? I18N.t("Accès à la caméra refusé : autorise LensForge à utiliser les caméras (Paramètres Windows → Confidentialité → Caméra).")
      : e && (e.name === "NotFoundError" || e.name === "OverconstrainedError") ? I18N.t("Aucun appareil vidéo trouvé : branche l'appareil en mode webcam USB, ou la carte de capture HDMI.")
      : I18N.t("Direct impossible : {0}", (e && e.message) || e));
    return false;
  }
  listUsbDevices(usb.stream.getVideoTracks()[0].getSettings().deviceId);
  const v = usb.video || (usb.video = Object.assign(document.createElement("video"), { muted: true, playsInline: true }));
  v.srcObject = usb.stream;
  await v.play().catch(() => {});
  usb.n = 0; usb.t0 = performance.now();
  const onFrame = () => {
    if (!usb.stream) return;
    if (v.videoWidth) {
      live.view.setImage(v);
      live.hasImage = true; live.shown++; live.frameNo++; usb.n++;
      $("#liveEmpty").classList.add("hidden");
      const now = performance.now();
      if (now - usb.t0 >= 1000) { usb.fps = usb.n * 1000 / (now - usb.t0); usb.n = 0; usb.t0 = now; }
      if ($("#optHisto").checked && now - live.histoT > 200) { live.histoT = now; drawHisto(); }
    }
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onFrame);
  };
  onFrame();
  return true;
}
function stopUsb() {
  if (usb.stream) usb.stream.getTracks().forEach((t) => t.stop());
  usb.stream = null;
  if (usb.video) usb.video.srcObject = null;
}
function usbInfo() {
  const t = usb.stream && usb.stream.getVideoTracks()[0];
  const st = t ? t.getSettings() : {};
  $("#kvCam").textContent = t ? I18N.t("{0} images/s", Math.round(usb.fps || st.frameRate || 0)) : "—";
  $("#kvRate").textContent = t ? (t.label || "USB") : "—";
}
function applySrcUi() {
  const s = liveSrc();
  $("#liveSrc").value = s;
  $("#usbBox").classList.toggle("hidden", s !== "usb");
  $("#wifiQual").classList.toggle("hidden", s === "usb" || !!(window.CamUi && CamUi.caps && !CamUi.caps.lumix));
}
$("#liveSrc").onchange = async (e) => {
  const was = live.on;
  if (was) await stopLive();
  store.set("liveSrc", e.target.value);
  store.set("liveSrcAuto", false);
  applySrcUi();
  if (e.target.value === "usb") listUsbDevices();
  if (was) startLive();
};
$("#usbDev").onchange = async (e) => { store.set("usbDev", e.target.value); if (live.on && liveSrc() === "usb") { stopUsb(); await startUsb(); } };
$("#usbRes").onchange = async (e) => { store.set("usbRes", e.target.value); if (live.on && liveSrc() === "usb") { stopUsb(); await startUsb(); } };
$("#usbRefresh").onclick = () => listUsbDevices();
applySrcUi();
$("#usbRes").value = store.get("usbRes", "1080");
if (liveSrc() === "usb") listUsbDevices();

async function startLive() {
  if (!live.view.ok) { toast("WebGL2 indisponible : utilise Chrome ou Edge à jour."); return; }
  if (liveSrc() === "usb") {
    setLiveUi(true);
    $("#ovFps").textContent = I18N.t("connexion…");
    if (!(await startUsb())) setLiveUi(false);
    return;
  }
  const r = await api("/api/stream/start", {});
  if (!r.ok) {
    toast(r.error === "no_wifi_live" ? I18N.t("Cet appareil n'envoie pas de direct en Wi-Fi : choisis la source « USB ou carte de capture HDMI ».")
      : I18N.t("Direct impossible : {0}", r.error));
    return;
  }
  setLiveUi(true);
  $("#ovFps").textContent = "connexion…";
  const w = liveWorker();
  if (w) w.postMessage({ cmd: "start" }); else readLive();
  if (!STATUS.connected && !STATUS.demo) quietConnect();   // le direct marche sans appairage, mais pas les réglages
}
async function stopLive() {
  stopUsb();
  if (live.worker) live.worker.postMessage({ cmd: "stop" });
  if (live.ctrl) live.ctrl.abort();
  await api("/api/stream/stop", {});
  setLiveUi(false);
  if (live.bitmap) live.bitmap.close();
  live.bitmap = null;
  live.hasImage = false;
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
    live.bitmap.close();                 // l'image est dans la carte graphique : on libère la mémoire tout de suite
    live.bitmap = null;
    live.hasImage = true;
    live.shown++; live.frameNo++;
    $("#liveEmpty").classList.add("hidden");
    const now = performance.now();
    if ($("#optHisto").checked && now - live.histoT > 200) { live.histoT = now; drawHisto(); }
  }
  const dt = (performance.now() - live.t0) / 1000;
  if (dt >= 1) {
    const fps = live.shown / dt;
    if (live.on) {
      $("#ovFps").textContent = live.shown ? `${fps.toFixed(0)} i/s · ${live.view.canvas.width}×${live.view.canvas.height}` : "en attente d'images…";
      $("#kvShow").textContent = I18N.t("{0} images/s", fps.toFixed(0));
      $("#kvSize").textContent = live.hasImage ? `${live.view.canvas.width} × ${live.view.canvas.height}` : "—";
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
// outils de moniteur : focus peaking, fausses couleurs, noir et blanc, guides, plein écran
const monitor = {
  apply() {
    const v = live.view, peak = $("#optPeak").checked;
    v.peak = peak ? 1 : 0;
    v.peakThr = 0.24 - (+$("#peakSens").value) * 0.02;
    v.peakCol = $("#peakCol").value.split(",").map(Number);
    v.falseCol = $("#optFalse").checked;
    v.mono = $("#optMono").checked;
    v.guide = +$("#guideSel").value;
    v.safe = $("#optSafe").checked;
    $("#peakRow").classList.toggle("hidden", !peak);
    $("#fcLegend").classList.toggle("hidden", !v.falseCol);
    v.render();
  },
  save() {
    store.set("monitor", { peak: $("#optPeak").checked, peakCol: $("#peakCol").value, peakSens: $("#peakSens").value, falseCol: $("#optFalse").checked,
      mono: $("#optMono").checked, guide: $("#guideSel").value, safe: $("#optSafe").checked });
  },
  load() {
    const m = store.get("monitor", {}) || {};
    $("#optPeak").checked = !!m.peak; $("#optFalse").checked = !!m.falseCol; $("#optMono").checked = !!m.mono; $("#optSafe").checked = !!m.safe;
    if (m.peakCol) $("#peakCol").value = m.peakCol;
    if (m.peakSens) $("#peakSens").value = m.peakSens;
    if (m.guide) $("#guideSel").value = m.guide;
    this.apply();
  },
};
for (const id of ["optPeak", "peakCol", "optFalse", "optMono", "guideSel", "optSafe"]) $("#" + id).onchange = () => { monitor.apply(); monitor.save(); };
$("#peakSens").oninput = () => { monitor.apply(); monitor.save(); };
$("#btnFull").onclick = () => {
  const st = $("#stage");
  if (document.fullscreenElement) document.exitFullscreen();
  else if (st.requestFullscreen) st.requestFullscreen().catch(() => toast("Plein écran refusé par la fenêtre."));
};
$("#stage").ondblclick = () => $("#btnFull").click();
monitor.load();
$("#optHisto").onchange = (e) => { $("#histo").classList.toggle("hidden", !e.target.checked); store.set("histo", e.target.checked); };

async function setLiveQuality(q) {
  q = q || "auto";
  store.set("liveQuality", q);
  $("#lvSize").value = q;
  const p = $("#pLiveSize"); if (p) p.value = q;
  try { await api("/api/live/quality", { quality: q }); } catch (e) { /* le réglage sera appliqué au prochain direct */ }
}
$("#lvSize").onchange = (e) => setLiveQuality(e.target.value);

$("#btnRec").onclick = async () => {
  const on = (STATUS.state || {}).rec === "on";
  const r = await api("/api/cmd", { mode: "camcmd", value: on ? "video_recstop" : "video_recstart" });
  toast(r.result === "ok" ? (on ? "Enregistrement arrêté." : "Enregistrement lancé.") : I18N.t("La caméra a refusé ({0}).", r.result || r.error));
  setTimeout(refreshStatus, 400);
};
$("#btnPhoto").onclick = async () => {
  const r = await api("/api/cmd", { mode: "camcmd", value: "capture" });
  toast(r.result === "ok" ? "Photo prise." : I18N.t("La caméra a refusé ({0}).", r.result || r.error));
};
$("#btnSnap").onclick = async () => {
  if (!live.on || !live.hasImage) { toast("Démarre le direct d'abord."); return; }
  if (usb.stream && usb.video) {
    editor.view.setImage(await createImageBitmap(usb.video));
    showPage("editor");
    toast("Image envoyée à l'éditeur.");
    return;
  }
  const r = await fetch("/api/frame", { cache: "no-store" });
  if (r.status !== 200) { toast("Pas encore d'image du direct."); return; }
  editor.view.setImage(await createImageBitmap(await r.blob()));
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
      toast(I18N.t("« {0} » — {1} LUT : {2}.", p.name, I18N.t(text), p.lut || I18N.t("aucune")) + (p.manual ? " " + I18N.t("À la main : {0}", p.manual) : ""));
    };
    box.appendChild(card);
  }
}
$("#btnNewPreset").onclick = () => { PRESETS.push({ id: "p" + Date.now(), name: "Nouveau preset", lut: "", values: {}, manual: "" }); savePresets(); renderPresets(); };

// ---------------------------------------------------------------------------
// Editeur de LUT
// ---------------------------------------------------------------------------
// réglages de l'éditeur de LUT, rangés par sections [clé, libellé, min, max, pas]
const LUT_SECTIONS = [
  ["Base", true, [["exposure", "Exposition", -3, 3, 0.05], ["contrast", "Contraste", 0.5, 1.8, 0.01], ["pivot", "Point pivot du contraste", 0.3, 0.6, 0.005],
    ["saturation", "Saturation", 0, 2, 0.01], ["vibrance", "Vibrance", -1, 1, 0.01],
    ["temperature", "Température", -1, 1, 0.01], ["tint", "Teinte (vert ↔ magenta)", -1, 1, 0.01]]],
  ["Tons", false, [["highlights", "Hautes lumières", -1, 1, 0.01], ["shadows", "Ombres", -1, 1, 0.01], ["blacks", "Noirs", -1, 1, 0.01],
    ["whites", "Niveau des blancs", 0.7, 1, 0.001], ["fade", "Noirs délavés", 0, 0.2, 0.001]]],
  ["Roues de couleur", false, [["liftH", "Ombres : teinte", 0, 360, 1, "hue"], ["liftS", "Ombres : force", 0, 1, 0.01], ["liftL", "Ombres : luminosité", -1, 1, 0.01],
    ["gammaH", "Tons moyens : teinte", 0, 360, 1, "hue"], ["gammaS", "Tons moyens : force", 0, 1, 0.01], ["gammaL", "Tons moyens : luminosité", -1, 1, 0.01],
    ["gainH", "Hautes lumières : teinte", 0, 360, 1, "hue"], ["gainS", "Hautes lumières : force", 0, 1, 0.01], ["gainL", "Hautes lumières : luminosité", -1, 1, 0.01]]],
  ["Couleurs par teinte", false, "hsl"],
  ["Courbes", false, "curves"],
  ["Virage partiel", false, [["splitSH", "Ombres : teinte", 0, 360, 1, "hue"], ["splitSS", "Ombres : force", 0, 1, 0.01],
    ["splitHH", "Hautes lumières : teinte", 0, 360, 1, "hue"], ["splitHS", "Hautes lumières : force", 0, 1, 0.01], ["splitBal", "Équilibre", -1, 1, 0.01]]],
  ["Looks rapides", false, [["shadowsTeal", "Ombres bleu-vert", 0, 2, 0.01], ["highlightsWarm", "Hautes lumières chaudes", 0, 2, 0.01]]],
  ["Mélangeur de canaux", false, [["mixRR", "Rouge ← rouge", -1, 2, 0.01], ["mixRG", "Rouge ← vert", -1, 2, 0.01], ["mixRB", "Rouge ← bleu", -1, 2, 0.01],
    ["mixGR", "Vert ← rouge", -1, 2, 0.01], ["mixGG", "Vert ← vert", -1, 2, 0.01], ["mixGB", "Vert ← bleu", -1, 2, 0.01],
    ["mixBR", "Bleu ← rouge", -1, 2, 0.01], ["mixBG", "Bleu ← vert", -1, 2, 0.01], ["mixBB", "Bleu ← bleu", -1, 2, 0.01]]],
  ["Intensité", true, [["strength", "Intensité du look", 0, 1, 0.01]]],
];
const editor = { view: new LutView($("#edCanvas")), params: Object.assign({}, LutMath.DEFAULTS), current: null, timer: null, hslBand: "red", curveCh: "master", open: {} };
const fmtV = (v, step) => (step >= 1 ? String(Math.round(v)) : (+v).toFixed(2));
function sliderEl(label, min, max, step, get, set, def, kind) {
  const d = document.createElement("div");
  d.className = "slider" + (kind === "hue" ? " hue" : "");
  d.innerHTML = `<div class="top"><span>${esc(I18N.t(label))}</span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}">`;
  const inp = $("input", d), v = $(".v", d);
  inp.value = get(); v.textContent = fmtV(get(), step);
  inp.oninput = () => { set(+inp.value); v.textContent = fmtV(inp.value, step); scheduleEditor(); };
  inp.ondblclick = () => { inp.value = def; inp.oninput(); };
  return d;
}
function buildSliders() {
  const box = $("#sliders");
  box.innerHTML = "";
  const P = editor.params;
  for (const [title, openDef, items] of LUT_SECTIONS) {
    const det = document.createElement("details");
    det.className = "lut-sec";
    det.open = editor.open[title] !== undefined ? editor.open[title] : openDef;
    det.ontoggle = () => (editor.open[title] = det.open);
    det.innerHTML = `<summary>${esc(I18N.t(title))}</summary>`;
    const body = document.createElement("div");
    det.appendChild(body);
    if (items === "hsl") buildHsl(body);
    else if (items === "curves") buildCurves(body);
    else for (const [k, label, min, max, step, kind] of items)
      body.appendChild(sliderEl(label, min, max, step, () => P[k], (x) => (P[k] = x), LutMath.DEFAULTS[k], kind));
    box.appendChild(det);
  }
  $("#edInput").value = P.input || "vlog";
  inputNote();
}
function buildHsl(body) {
  const P = editor.params;
  const seg = document.createElement("div");
  seg.className = "seg small wrap hsl-seg";
  seg.innerHTML = LutMath.HSL_BANDS.map(([id, label, h]) => `<button data-b="${id}" class="${id === editor.hslBand ? "on" : ""}" style="--sw:hsl(${h},80%,55%)">${esc(I18N.t(label))}</button>`).join("");
  body.appendChild(seg);
  const sl = document.createElement("div");
  body.appendChild(sl);
  const draw = () => {
    sl.innerHTML = "";
    const b = editor.hslBand, cur = () => (P.hsl && P.hsl[b]) || [0, 0, 0];
    const put = (i, x) => { const v = cur().slice(); v[i] = x; P.hsl = Object.assign({}, P.hsl || {}, { [b]: v }); };
    sl.appendChild(sliderEl("Teinte", -40, 40, 1, () => cur()[0], (x) => put(0, x), 0));
    sl.appendChild(sliderEl("Saturation", -1, 1, 0.01, () => cur()[1], (x) => put(1, x), 0));
    sl.appendChild(sliderEl("Luminosité", -1, 1, 0.01, () => cur()[2], (x) => put(2, x), 0));
  };
  seg.querySelectorAll("button").forEach((btn) => (btn.onclick = () => {
    editor.hslBand = btn.dataset.b;
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === btn));
    draw();
  }));
  draw();
}
// éditeur de courbes : clic = ajouter un point, glisser = déplacer, double-clic = retirer
function buildCurves(body) {
  const P = editor.params, CH = [["master", "Global", "#e6e6e6"], ["r", "Rouge", "#ff5a5a"], ["g", "Vert", "#5ad46a"], ["b", "Bleu", "#5a8cff"]];
  const seg = document.createElement("div");
  seg.className = "seg small";
  seg.innerHTML = CH.map(([id, label]) => `<button data-c="${id}" class="${id === editor.curveCh ? "on" : ""}">${esc(I18N.t(label))}</button>`).join("");
  const cv = document.createElement("canvas");
  cv.width = 280; cv.height = 280; cv.className = "lut-curve";
  const foot = document.createElement("div");
  foot.className = "row mt";
  foot.innerHTML = `<span class="muted small grow">${esc(I18N.t("Clic : ajouter un point. Glisser : déplacer. Double-clic sur un point : le retirer."))}</span><button class="small">${esc(I18N.t("Réinitialiser"))}</button>`;
  body.append(seg, cv, foot);
  const pts = () => ((P.curves || {})[editor.curveCh]) || [[0, 0], [1, 1]];
  const setPts = (a) => { P.curves = Object.assign({}, P.curves || {}, { [editor.curveCh]: a }); scheduleEditor(); draw(); };
  const W = cv.width, H = cv.height, toX = (x) => x * (W - 1), toY = (y) => (1 - y) * (H - 1);
  function draw() {
    const x = cv.getContext("2d");
    x.clearRect(0, 0, W, H);
    x.strokeStyle = "rgba(255,255,255,.08)"; x.lineWidth = 1;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(toX(i / 4), 0); x.lineTo(toX(i / 4), H); x.moveTo(0, toY(i / 4)); x.lineTo(W, toY(i / 4)); x.stroke(); }
    x.strokeStyle = "rgba(255,255,255,.18)"; x.beginPath(); x.moveTo(0, H); x.lineTo(W, 0); x.stroke();
    for (const [id, , col] of CH) {
      const T = LutMath.curveTable(((P.curves || {})[id]) || null);
      if (!T && id !== editor.curveCh) continue;
      x.strokeStyle = col; x.globalAlpha = id === editor.curveCh ? 1 : 0.35; x.lineWidth = id === editor.curveCh ? 2 : 1;
      x.beginPath();
      for (let i = 0; i <= 100; i++) { const u = i / 100, v = T ? T[Math.round(u * 1023)] : u; i ? x.lineTo(toX(u), toY(v)) : x.moveTo(toX(u), toY(v)); }
      x.stroke();
    }
    x.globalAlpha = 1;
    x.fillStyle = (CH.find((c) => c[0] === editor.curveCh) || CH[0])[2];
    for (const [a, b] of pts()) { x.beginPath(); x.arc(toX(a), toY(b), 5, 0, 7); x.fill(); }
  }
  let drag = -1;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))]; };
  const near = (p) => pts().findIndex(([a, b]) => Math.hypot((a - p[0]) * W, (b - p[1]) * H) < 10);
  cv.onpointerdown = (e) => {
    const p = pos(e); let i = near(p);
    const a = pts().map((q) => q.slice());
    if (i < 0) { a.push(p); a.sort((u, v) => u[0] - v[0]); i = a.findIndex((q) => q[0] === p[0] && q[1] === p[1]); setPts(a); }
    drag = i; cv.setPointerCapture(e.pointerId);
  };
  cv.onpointermove = (e) => {
    if (drag < 0) return;
    const a = pts().map((q) => q.slice()), p = pos(e);
    const lo = drag > 0 ? a[drag - 1][0] + 0.01 : 0, hi = drag < a.length - 1 ? a[drag + 1][0] - 0.01 : 1;
    a[drag] = [drag === 0 ? 0 : drag === a.length - 1 ? 1 : Math.min(hi, Math.max(lo, p[0])), p[1]];
    if (drag === 0 && a.length > 1) a[0][0] = Math.min(a[0][0], a[1][0] - 0.01);
    setPts(a);
  };
  cv.onpointerup = () => (drag = -1);
  cv.ondblclick = (e) => {
    const i = near(pos(e)), a = pts().map((q) => q.slice());
    if (i > 0 && i < a.length - 1) { a.splice(i, 1); setPts(a); }
  };
  seg.querySelectorAll("button").forEach((btn) => (btn.onclick = () => {
    editor.curveCh = btn.dataset.c;
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === btn));
    draw();
  }));
  $("button", foot).onclick = () => setPts([[0, 0], [1, 1]]);
  draw();
}
$("#edInput").innerHTML = Object.entries(LutMath.PROFILES).map(([id, p]) => `<option value="${id}">${esc(I18N.t(p.name))}</option>`).join("");
function inputNote() {
  const v = editor.params.input || "vlog";
  $("#edInputNote").textContent = v === "vlog" ? "" : I18N.t(v === "rec709"
    ? "Pour des photos ou une vidéo déjà « normales ». Le .vlt n'est utile que pour une caméra Lumix en V-Log."
    : "Pour la vidéo de cette marque en montage (.cube). Le .vlt, lui, ne sert que sur une Lumix en V-Log. Ouvre une image de ton appareil pour régler le look.");
}
$("#edInput").onchange = (e) => { editor.params.input = e.target.value; inputNote(); scheduleEditor(); };
function scheduleEditor() {
  clearTimeout(editor.timer);
  editor.timer = setTimeout(() => { editor.current = LutMath.generate(editor.params, 33); editor.view.setLut(editor.current); }, 30);
}
$("#edTemplate").innerHTML = Object.keys(LutMath.TEMPLATES).map((t) => `<option>${esc(t)}</option>`).join("");
$("#edTemplate").onchange = (e) => { editor.params = Object.assign({}, LutMath.DEFAULTS, LutMath.TEMPLATES[e.target.value], { input: editor.params.input || "vlog" }); buildSliders(); scheduleEditor(); };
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
    d.innerHTML = `<span class="grow"><b>${esc(dr.path)}</b> ${esc(dr.label)}</span><span class="muted small">${esc(I18N.t(dr.kind))}</span>`;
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
const ACCENTS = ["#ff7a0a", "#e8b931", "#ef4f7a", "#9b7bff", "#3d9bff", "#2fd1c5", "#4fd16b", "#d9dde2"];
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
  // ancien réglage (3.x) : « VGA » ou « HD » → automatique (la caméra ne fait pas de HD en Wi-Fi)
  if (store.get("liveSize", null) !== null) { if (store.get("liveSize") === "qvga") store.set("liveQuality", "qvga"); store.set("liveSize", null); }
  $("#lvSize").value = store.get("liveQuality", "auto");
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
    note.textContent = !r.available ? "Disponible dans la version installée (LensForge_Setup.exe)." : r.error ? "Impossible : " + r.error : r.on ? "LensForge s'ouvrira tout seul à l'ouverture de ta session Windows." : "";
  };
  try { show(await api("/api/autostart", {})); } catch (e) { show({ available: false }); }
  box.onchange = async () => show(await api("/api/autostart", { on: box.checked }));
})();
$$("nav button").forEach((b) => { if (!b.title) b.title = b.textContent.trim(); });   // bulle en barre compacte

// ---------------------------------------------------------------------------
// Adaptation du Contrôle à l'appareil choisi (Lumix, autre marque pilotée, ou pas de Wi-Fi)
// ---------------------------------------------------------------------------
const CamUi = {
  caps: null,
  lumix: undefined,
  apply(m, caps, lumix) {
    const was = this.lumix;
    this.caps = caps;
    this.lumix = lumix;
    if (was !== undefined && was !== lumix) {      // molettes : celles des Lumix seulement
      SUPPORTED = lumix ? store.get("supported", []) : [];
      buildDials();
      $("#drvList").innerHTML = "";
    }
    if (!lumix && SUPPORTED.length) { SUPPORTED = []; buildDials(); }
    const wifiLive = !!(caps && caps.live);
    const opt = $("#srcWifiOpt");
    opt.textContent = I18N.t(lumix ? "Wi-Fi de la Lumix" : "Wi-Fi de l'appareil");
    opt.disabled = !!m && !wifiLive;
    if (opt.disabled && liveSrc() === "wifi") { this.useUsb(true); store.set("liveSrcAuto", true); }
    else if (!opt.disabled && liveSrc() === "usb" && store.get("liveSrcAuto", false)) {   // retour à un appareil qui a le direct Wi-Fi
      store.set("liveSrc", "wifi"); store.set("liveSrcAuto", false); applySrcUi();
    }
    $("#wifiQual").classList.toggle("hidden", !lumix || liveSrc() === "usb");
    $("#btnPhoto").classList.toggle("hidden", !!m && !(caps && caps.photo));
    $("#btnRec").classList.toggle("hidden", !!m && !(caps && caps.video));
    $("#ivCard").classList.toggle("hidden", !!m && !(caps && caps.photo));
    $("#drvCard").classList.toggle("hidden", lumix || !(caps && caps.settings));
    const cf = $("#cfShoot"); if (cf) cf.classList.toggle("hidden", !!m && !(caps && caps.focus));
    $("#btnProbe").classList.toggle("hidden", !lumix);
    const h = !lumix && m ? (CAM_DRIVER_CAPS[m.brand] || {}).host : "192.168.54.1";
    $("#hostInput").placeholder = h || "192.168.1.20:8080";
    const camBtn = $('#srcSeg button[data-src="cam"]');
    if (camBtn) {
      camBtn.classList.toggle("hidden", !lumix);
      if (!lumix && camBtn.classList.contains("on")) $('#srcSeg button[data-src="local"]').click();
    }
  },
  // passe la source du direct sur USB / HDMI
  useUsb(silent) {
    if (liveSrc() !== "usb") {
      store.set("liveSrc", "usb");
      applySrcUi();
      listUsbDevices();
    }
    if (!silent) showPage("control");
  },
  async loadSettings() {
    const box = $("#drvList");
    if (!this.caps || !this.caps.settings || this.caps.lumix) return;
    if (!STATUS.connected) { box.innerHTML = `<div class="muted small">${esc(I18N.t("Connecte l'appareil pour voir ses réglages."))}</div>`; return; }
    box.innerHTML = `<div class="muted small"><span class="spin"></span>${esc(I18N.t("Lecture des réglages…"))}</div>`;
    let r = { settings: [] };
    try { r = await api("/api/drv/settings"); } catch (e) { /* vide */ }
    if (!r.settings.length) { box.innerHTML = `<div class="muted small">${esc(I18N.t("Aucun réglage lisible en ce moment (mode de l'appareil ?)."))}</div>`; return; }
    box.innerHTML = "";
    for (const st of r.settings) {
      const row = document.createElement("div");
      row.innerHTML = `<label class="lbl">${esc(I18N.t(st.label))}</label><select>${st.choices.map((c) => `<option${c === st.value ? " selected" : ""} translate="no">${esc(c)}</option>`).join("")}</select>`;
      const sel = row.querySelector("select");
      sel.onchange = async () => {
        const q = await api("/api/drv/setting", { id: st.id, value: sel.value });
        if (q.result === "ok") { st.value = sel.value; toast(I18N.t("{0} : {1}", I18N.t(st.label), sel.value)); }
        else { toast(I18N.t("La caméra a refusé ({0}).", q.result || q.error)); sel.value = st.value; }
      };
      box.appendChild(row);
    }
  },
};
window.CamUi = CamUi;
$("#drvRefresh").onclick = () => CamUi.loadSettings();
document.addEventListener("pagechange", (e) => { if (e.detail === "control" && CamUi.caps && CamUi.caps.settings && !CamUi.caps.lumix && !$("#drvList select")) CamUi.loadSettings(); });
if (window.CamAdapt) CamAdapt.apply();
