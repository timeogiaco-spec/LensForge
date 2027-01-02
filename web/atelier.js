// LensForge - atelier : série LensFocus et intervallomètre pilotés (Lumix en Wi-Fi), HDR, panorama,
// time-lapse, retouche par lot et import automatique de la carte SD.
"use strict";

// ---------------------------------------------------------------- séquences pilotées
const Seq = {
  timer: null, onDone: null,
  async start(url, body, onDone) {
    const r = await api(url, body);
    if (!r.ok) { toast(I18N.t(r.error || "Impossible.")); return false; }
    this.onDone = onDone;
    this.poll();
    return true;
  },
  async poll() {
    clearTimeout(this.timer);
    let s;
    try { s = await api("/api/seq"); } catch (e) { s = null; }
    if (!s) { this.timer = setTimeout(() => this.poll(), 1500); return; }
    this.render(s);
    if (s.running) this.timer = setTimeout(() => this.poll(), 600);
    else if (this.onDone) { const f = this.onDone; this.onDone = null; f(s); }
  },
  render(s) {
    const focus = s.kind === "focus", busy = s.running;
    $("#cfsGo").classList.toggle("hidden", busy && focus);
    $("#cfsStop").classList.toggle("hidden", !(busy && focus));
    $("#ivGo").classList.toggle("hidden", busy && !focus);
    $("#ivStop").classList.toggle("hidden", !(busy && !focus));
    $("#cfsGo").disabled = busy && !focus; $("#ivGo").disabled = busy && focus;
    const err = s.error ? (s.error.includes("|") ? I18N.t(s.error.split("|")[0], s.error.split("|")[1]) : I18N.t(s.error)) : "";
    const txt = err ? I18N.t("Erreur : {0}", err) : s.msg ? I18N.t(s.msg, ...(s.args || [])) +
      (s.total ? " " + I18N.t("({0} sur {1})", s.done, s.total) : s.done ? " " + I18N.t("({0} prises)", s.done) : "") +
      (busy && s.next_in > 0.3 && !focus ? " · " + I18N.t("prochaine dans {0} s", Math.ceil(s.next_in)) : "") : "";
    $(focus ? "#cfsMsg" : "#ivMsg").textContent = txt;
  },
};

function needCamera() {
  if (STATUS.connected || STATUS.demo) return true;
  toast("Connecte d'abord la caméra (page Connexion).");
  return false;
}

// série LensFocus : prise de vue pilotée, puis import de la série dans la pile
$("#cfsGo").onclick = async () => {
  if (!needCamera()) return;
  const count = Math.max(2, Math.min(200, +$("#cfsCount").value || 15));
  store.set("cfShoot", { count, step: $("#cfsStep").value, dir: $("#cfsDir").value, delay: $("#cfsDelay").value });
  await Seq.start("/api/seq/focus", { count, step: $("#cfsStep").value, direction: $("#cfsDir").value, delay: +$("#cfsDelay").value || 1.5 },
    async (s) => {
      if (s.error || !s.done) return;
      if (STATUS.driver) {       // autres marques : pas de lecture de la carte en Wi-Fi
        $("#cfsMsg").textContent = I18N.t("{0} photos prises. Copie-les depuis la carte SD (Photos → Carte SD / dossier), puis ajoute-les à la pile.", s.done);
        Notify.play("done");
        return;
      }
      $("#cfsMsg").textContent = I18N.t("Lecture de la carte de la caméra…");
      try {
        const list = await api("/api/media/camera/list", {});
        const items = (list.items || []).filter((x) => x.kind !== "video").sort((a, b) => (a.name < b.name ? -1 : 1)).slice(-s.done);
        if (items.length < 2) { $("#cfsMsg").textContent = I18N.t("Photos prises : importe-les depuis Photos → Caméra (Wi-Fi)."); return; }
        Focus.setSources(items.map((it) => ({ name: it.name, url: originalUrl(it), thumb: thumbUrl(it) })));
        $("#cfsMsg").textContent = I18N.t("{0} photos ajoutées à la pile : lance l'empilement.", items.length);
        Notify.play("done");
      } catch (e) { $("#cfsMsg").textContent = I18N.t("Photos prises : importe-les depuis Photos → Caméra (Wi-Fi)."); }
    });
};
$("#cfsStop").onclick = () => api("/api/seq/stop", {});
(function () {
  const c = store.get("cfShoot", null);
  if (!c) return;
  $("#cfsCount").value = c.count; $("#cfsStep").value = c.step; $("#cfsDir").value = c.dir; $("#cfsDelay").value = c.delay;
})();

// intervallomètre
function ivInfo() {
  const every = +$("#ivEvery").value || 5, n = +$("#ivCount").value || 0;
  $("#ivInfo").textContent = n ? I18N.t("Durée : {0} · vidéo de {1} s à 25 images/s", fmtDur(every * n), (n / 25).toFixed(1)) : I18N.t("Jusqu'à ce que tu cliques sur Arrêter.");
}
function fmtDur(s) { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + " h " : "") + (h || m ? m + " min " : "") + (x ? x + " s" : "").trim(); }
$("#ivEvery").oninput = ivInfo; $("#ivCount").oninput = ivInfo; ivInfo();
$("#ivGo").onclick = async () => {
  if (!needCamera()) return;
  if (live.on) await stopLive();       // la caméra ne peut pas filmer le direct et déclencher en même temps de façon fiable
  await Seq.start("/api/seq/interval", { every: +$("#ivEvery").value || 5, count: +$("#ivCount").value || 0 }, (s) => {
    if (!s.error && s.done) { Notify.done(I18N.t("Intervallomètre terminé"), I18N.t("{0} photos prises. Fais-en un time-lapse depuis Photos.", s.done)); }
  });
};
$("#ivStop").onclick = () => api("/api/seq/stop", {});
document.addEventListener("lumix-ready", () => Seq.poll());

// ---------------------------------------------------------------- outils partagés
const selPhotos = () => selectedItems().filter((x) => x.kind !== "video");
function atelierModal(title, body, goLabel) {
  $("#modal").classList.add("wide");
  Modal.open(`<h2 style="margin-top:0">${esc(I18N.t(title))}</h2>${body}
    <div id="atProg" class="hidden mt"><div class="prog"><div id="atBar"></div></div><div class="muted small" id="atText"></div></div>
    <div class="row mt"><div class="grow muted small" id="atMsg"></div><button id="atCancel">${esc(I18N.t("Fermer"))}</button><button id="atGo" class="primary">${esc(I18N.t(goLabel))}</button></div>`);
  $("#atCancel").onclick = () => { $("#modal").classList.remove("wide"); Modal.close(); };
}
const atProgress = (p, text) => { $("#atProg").classList.remove("hidden"); $("#atBar").style.width = Math.round(p * 100) + "%"; $("#atText").textContent = I18N.t(text || ""); };
async function rgbaToEditor(rgba, w, h, name) {
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d").putImageData(new ImageData(rgba, w, h), 0, 0);
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.95 });
  $("#modal").classList.remove("wide");
  Modal.close();
  await Editor.open(blob, name);
}

// ---------------------------------------------------------------- HDR et panorama
function runFusion(mode, opts, name) {
  const items = selPhotos();
  const w = new Worker("/web/fusion-worker.js");
  $("#atGo").disabled = true;
  atProgress(0, "Chargement des images…");
  w.onmessage = async (e) => {
    const d = e.data;
    if (d.type === "progress") atProgress(d.p, d.text);
    else if (d.type === "error") { w.terminate(); $("#atGo").disabled = false; $("#atMsg").textContent = I18N.t("Erreur : {0}", I18N.t(d.message)); }
    else if (d.type === "done") {
      w.terminate();
      Notify.play("done");
      if (d.weak) toast(I18N.t("Certains raccords sont incertains : vérifie le résultat (les photos doivent bien se recouvrir)."));
      await rgbaToEditor(d.rgba, d.width, d.height, name);
    }
  };
  w.postMessage(Object.assign({ mode, sources: items.map((it) => new URL(originalUrl(it), location.href).href) }, opts));
}
$("#gHdr").onclick = () => {
  const items = selPhotos();
  if (items.length < 2) { toast("Sélectionne au moins 2 photos prises à des expositions différentes (bracketing)."); return; }
  atelierModal("Fusion HDR", `<p class="muted small">${esc(I18N.t("Mélange les photos d'une série en bracketing (−2, 0, +2 IL…) : ombres et hautes lumières détaillées, rendu naturel. Trépied conseillé ; les petits décalages sont corrigés."))}</p>
    <div class="row wrap">
      <label class="lbl">${esc(I18N.t("Taille de travail"))} <select id="hdrSize"><option value="2000">2000 px</option><option value="3000" selected>3000 px</option><option value="6000">${esc(I18N.t("Originale (jusqu'à 6000 px)"))}</option></select></label>
      <label class="lbl">${esc(I18N.t("Détails"))} <input type="range" id="hdrC" min="0" max="2" step="0.1" value="1"></label>
      <label class="lbl">${esc(I18N.t("Couleurs"))} <input type="range" id="hdrS" min="0" max="2" step="0.1" value="1"></label>
      <label class="lbl">${esc(I18N.t("Tons moyens"))} <input type="range" id="hdrE" min="0" max="2" step="0.1" value="1"></label>
      <label class="switch"><input type="checkbox" id="hdrAlign" checked><span></span>${esc(I18N.t("Recaler les photos"))}</label>
    </div>
    <p class="muted small">${esc(I18N.t("{0} photos sélectionnées.", items.length))}</p>`, "Fusionner");
  $("#atGo").onclick = () => runFusion("hdr", { maxSize: +$("#hdrSize").value, contrastW: +$("#hdrC").value, saturation: +$("#hdrS").value,
    exposureW: +$("#hdrE").value, align: $("#hdrAlign").checked }, "HDR_" + items[0].name.replace(/\.[^.]+$/, ""));
};
$("#gPano").onclick = () => {
  const items = selPhotos();
  if (items.length < 2) { toast("Sélectionne au moins 2 photos qui se recouvrent (environ un tiers)."); return; }
  atelierModal("Panorama", `<p class="muted small">${esc(I18N.t("Assemble des photos prises en tournant l'appareil, dans l'ordre, avec environ un tiers de recouvrement. Idéal au trépied ; pas de correction de perspective (panorama simple)."))}</p>
    <div class="row wrap">
      <label class="lbl">${esc(I18N.t("Sens"))} <select id="panoDir"><option value="h">${esc(I18N.t("Horizontal (gauche → droite)"))}</option><option value="v">${esc(I18N.t("Vertical (bas → haut)"))}</option></select></label>
      <label class="lbl">${esc(I18N.t("Taille de travail"))} <select id="panoSize"><option value="1600">1600 px</option><option value="2400" selected>2400 px</option><option value="4000">4000 px</option></select></label>
      <label class="switch"><input type="checkbox" id="panoCrop" checked><span></span>${esc(I18N.t("Recadrer les bords vides"))}</label>
    </div>
    <p class="muted small">${esc(I18N.t("{0} photos sélectionnées, assemblées dans l'ordre de la galerie.", items.length))}</p>`, "Assembler");
  $("#atGo").onclick = () => runFusion("pano", { direction: $("#panoDir").value, maxSize: +$("#panoSize").value, crop: $("#panoCrop").checked },
    "Panorama_" + items[0].name.replace(/\.[^.]+$/, ""));
};

// ---------------------------------------------------------------- time-lapse
function videoType(fmt) {
  const MR = window.MediaRecorder;
  if (!MR) return null;
  const cands = fmt === "mp4" ? ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4"] : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return cands.find((t) => MR.isTypeSupported(t)) || null;
}
$("#gTimelapse").onclick = () => {
  const items = selPhotos();
  if (items.length < 2) { toast("Sélectionne les photos de la série (au moins 2)."); return; }
  const mp4 = !!videoType("mp4");
  atelierModal("Time-lapse", `<p class="muted small">${esc(I18N.t("Fait une vidéo avec les photos sélectionnées, dans l'ordre de la galerie."))}</p>
    <div class="row wrap">
      <label class="lbl">${esc(I18N.t("Images par seconde"))} <select id="tlFps"><option>12</option><option>24</option><option selected>25</option><option>30</option><option>60</option></select></label>
      <label class="lbl">${esc(I18N.t("Taille"))} <select id="tlSize"><option value="720">HD 1280 × 720</option><option value="1080" selected>Full HD 1920 × 1080</option><option value="2160">4K 3840 × 2160</option></select></label>
      <label class="lbl">${esc(I18N.t("Format"))} <select id="tlFmt">${mp4 ? '<option value="mp4" selected>MP4</option>' : ""}<option value="webm"${mp4 ? "" : " selected"}>WebM</option></select></label>
      <label class="switch"><input type="checkbox" id="tlSmooth" checked><span></span>${esc(I18N.t("Fondu entre les images"))}</label>
    </div>
    <p class="muted small" id="tlInfo"></p>`, "Créer la vidéo");
  const info = () => ($("#tlInfo").textContent = I18N.t("{0} photos → vidéo de {1} s.", items.length, (items.length / +$("#tlFps").value).toFixed(1)));
  $("#tlFps").onchange = info; info();
  $("#atGo").onclick = () => buildTimelapse(items, +$("#tlFps").value, +$("#tlSize").value, $("#tlFmt").value, $("#tlSmooth").checked);
};
async function buildTimelapse(items, fps, size, fmt, smooth) {
  const type = videoType(fmt);
  if (!type) { $("#atMsg").textContent = I18N.t("Ce format vidéo n'est pas disponible ici : choisis WebM."); return; }
  $("#atGo").disabled = true;
  const first = await createImageBitmap(await (await fetch(originalUrl(items[0]))).blob());
  const ar = first.width / first.height, H = size, W = Math.round(H * ar / 2) * 2;
  first.close();
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const cx = cv.getContext("2d");
  cx.imageSmoothingQuality = "high";
  const stream = cv.captureStream(fps), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(W * H * fps * 0.15) });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  const draw = (bmp, a = 1) => {
    cx.globalAlpha = a;
    const k = Math.max(W / bmp.width, H / bmp.height), dw = bmp.width * k, dh = bmp.height * k;
    cx.drawImage(bmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
    cx.globalAlpha = 1;
  };
  const frameMs = 1000 / fps, load = async (it) => createImageBitmap(await (await fetch(originalUrl(it))).blob(), { resizeHeight: H, resizeQuality: "high" });
  let next = load(items[0]), prev = null;
  rec.start(1000);
  const t0 = performance.now();
  for (let i = 0; i < items.length; i++) {
    const bmp = await next;
    next = i + 1 < items.length ? load(items[i + 1]) : null;
    if (smooth && prev) { draw(prev); draw(bmp, 0.5); } else draw(bmp);
    // chaque image reste affichée exactement 1/fps seconde de la vidéo
    const due = t0 + (i + 1) * frameMs;
    while (performance.now() < due) await new Promise((r) => setTimeout(r, Math.max(1, due - performance.now() - 2)));
    if (smooth) { draw(bmp); }
    if (prev) prev.close();
    prev = bmp;
    atProgress((i + 1) / items.length, I18N.t("Image {0} / {1}", i + 1, items.length));
  }
  await new Promise((r) => setTimeout(r, frameMs * 2));
  rec.stop();
  await stopped;
  if (prev) prev.close();
  const blob = new Blob(chunks, { type: type.split(";")[0] });
  const ext = type.startsWith("video/mp4") ? "mp4" : "webm";
  const pick = await askSavePath("Timelapse_" + items[0].name.replace(/\.[^.]+$/, ""), null, ext, [ext]);
  $("#atGo").disabled = false;
  if (!pick) { $("#atMsg").textContent = I18N.t("Vidéo prête, mais pas enregistrée (annulé)."); return; }
  const r = await (await fetch(`/api/save-video?format=${ext}&path=${encodeURIComponent(pick.path)}`, { method: "POST", headers: { "X-Lumix-Studio": "1" }, body: blob })).json();
  if (r.ok) { Notify.play("done"); $("#atMsg").textContent = I18N.t("Enregistré : {0} ({1} Mo)", r.path, (r.size / 1048576).toFixed(1)); }
  else $("#atMsg").textContent = I18N.t("Erreur : {0}", I18N.t(r.error || ""));
}

// ---------------------------------------------------------------- retouche par lot
function composeLut(base, adj) {   // LUT finale = réglages(LUT de base(couleur))
  if (!base) return adj;
  const n = 33, out = new Float32Array(n * n * n * 3);
  let k = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const c = LutMath.sample(base, r / (n - 1), g / (n - 1), b / (n - 1)), d = adj ? LutMath.sample(adj, c[0], c[1], c[2]) : c;
    out[k++] = d[0]; out[k++] = d[1]; out[k++] = d[2];
  }
  return { n, data: out };
}
$("#gBatch").onclick = () => {
  const items = selPhotos();
  if (!items.length) { toast("Sélectionne une photo."); return; }
  atelierModal("Retouche par lot", `<p class="muted small">${esc(I18N.t("Applique le même look à toutes les photos sélectionnées, puis les enregistre dans un dossier (les originaux ne sont pas modifiés)."))}</p>
    <div class="row wrap">
      <label class="lbl">LUT <select id="btLut"><option value="">${esc(I18N.t("Aucune"))}</option>${LUTS.map((l) => `<option>${esc(l.name)}</option>`).join("")}</select></label>
      <label class="lbl">${esc(I18N.t("Intensité"))} <input type="range" id="btMix" min="0" max="1" step="0.05" value="1"></label>
    </div>
    <div class="row wrap">
      <label class="lbl">${esc(I18N.t("Exposition"))} <input type="range" id="btExp" min="-2" max="2" step="0.05" value="0"></label>
      <label class="lbl">${esc(I18N.t("Contraste"))} <input type="range" id="btCon" min="0.6" max="1.6" step="0.01" value="1"></label>
      <label class="lbl">${esc(I18N.t("Saturation"))} <input type="range" id="btSat" min="0" max="2" step="0.01" value="1"></label>
      <label class="lbl">${esc(I18N.t("Température"))} <input type="range" id="btTmp" min="-1" max="1" step="0.01" value="0"></label>
    </div>
    <div class="row wrap">
      <label class="lbl">${esc(I18N.t("Format"))} <select id="btFmt"><option value="jpeg">JPEG</option><option value="png">PNG</option><option value="webp">WebP</option></select></label>
      <label class="lbl">${esc(I18N.t("Qualité"))} <input type="number" id="btQ" min="50" max="100" value="92" style="width:70px"></label>
      <label class="lbl">${esc(I18N.t("Taille max (px, 0 = originale)"))} <input type="number" id="btMax" min="0" max="12000" value="0" style="width:90px"></label>
      <label class="lbl">${esc(I18N.t("Suffixe du nom"))} <input id="btSuf" value="_lot" maxlength="20" style="width:90px"></label>
    </div>
    <p class="muted small">${esc(I18N.t("{0} photos. Enregistrées dans Images\\LensForge\\Lot.", items.length))} ${esc(I18N.t("Les LUT « V-Log » donnent un rendu délavé sur des photos normales : utilise plutôt une LUT faite pour des photos."))}</p>`, "Lancer");
  $("#atGo").onclick = () => runBatch(items);
};
async function runBatch(items) {
  $("#atGo").disabled = true;
  const name = $("#btLut").value, mix = +$("#btMix").value, fmt = $("#btFmt").value, q = +$("#btQ").value || 92, maxPx = +$("#btMax").value || 0, suf = $("#btSuf").value || "";
  let base = null;
  if (name) {
    try { base = LutMath.parseCube(await (await fetch(`/luts/${name}.cube`)).text()); } catch (e) { $("#atMsg").textContent = I18N.t("LUT invalide : {0}", e.message); $("#atGo").disabled = false; return; }
    if (mix < 1) {
      const n = base.n, d = base.data.slice();
      for (let b = 0, k = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, k += 3) {
        const id = [r / (n - 1), g / (n - 1), b / (n - 1)];
        for (let c = 0; c < 3; c++) d[k + c] = id[c] + (d[k + c] - id[c]) * mix;
      }
      base = { n, data: d };
    }
  }
  const p = { input: "rec709", exposure: +$("#btExp").value, contrast: +$("#btCon").value, saturation: +$("#btSat").value, temperature: +$("#btTmp").value };
  const neutral = !p.exposure && p.contrast === 1 && p.saturation === 1 && !p.temperature;
  const lut = composeLut(base, neutral ? null : LutMath.generate(p, 33));
  const cv = document.createElement("canvas"), view = new LutView(cv);
  if (!view.ok) { $("#atMsg").textContent = I18N.t("WebGL2 indisponible : utilise Chrome ou Edge à jour."); return; }
  view.setLut(lut && lut.n ? lut : null);
  let ok = 0, errs = 0;
  for (let i = 0; i < items.length; i++) {
    atProgress(i / items.length, I18N.t("Photo {0} / {1}", i + 1, items.length));
    try {
      const buf = await (await fetch(originalUrl(items[i]))).arrayBuffer();
      let bmp = await createImageBitmap(new Blob([buf]));
      if (maxPx && Math.max(bmp.width, bmp.height) > maxPx) {
        const k = maxPx / Math.max(bmp.width, bmp.height), b2 = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: "high" });
        bmp.close(); bmp = b2;
      }
      view.setImage(bmp);
      const W = cv.width, H = cv.height;
      bmp.close();
      let img;
      const type = fmt === "png" ? "image/png" : fmt === "webp" ? "image/webp" : "image/jpeg";
      img = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, type, q / 100))).arrayBuffer());
      const exifT = window.Exif ? Exif.segment(buf) : null;
      const r = await postExport(img, { format: fmt, name: items[i].name.replace(/\.[^.]+$/, "") + suf, dest: "Lot", quality: q, meta: "keep", width: W, height: H }, exifT);
      if (r.ok) ok++; else errs++;
    } catch (e) { errs++; }
  }
  atProgress(1, "");
  Notify.play("done");
  $("#atGo").disabled = false;
  $("#atMsg").textContent = I18N.t("Terminé : {0} photo(s) enregistrée(s) dans Images\\LensForge\\Lot.", ok) + (errs ? " " + I18N.t("{0} erreur(s).", errs) : "");
}

// ---------------------------------------------------------------- import automatique de la carte SD
const AutoImport = {
  known: null, timer: null, asking: false,
  on() { return !!store.get("autoImport", false); },
  async tick() {
    clearTimeout(this.timer);
    if (!this.on()) return;
    try {
      const drives = (await api("/api/drives")).filter((d) => d.removable);
      const paths = drives.map((d) => d.path);
      if (this.known === null) this.known = new Set(paths);          // cartes déjà là au lancement : on ne dérange pas
      for (const p of paths) if (!this.known.has(p) && !this.asking) { this.known.add(p); await this.offer(p); }
      for (const p of [...this.known]) if (!paths.includes(p)) this.known.delete(p);   // carte retirée
    } catch (e) { /* on réessaie */ }
    this.timer = setTimeout(() => this.tick(), 5000);
  },
  async offer(path) {
    const r = await api("/api/media/new-on-card", { path });
    if (!r.ok || !r.dcim || !r.count) return;
    this.asking = true;
    Notify.play("camera");
    Modal.open(`<h2 style="margin-top:0">${esc(I18N.t("Carte SD détectée"))}</h2>
      <p>${esc(I18N.t("{0} : {1} fichier(s) jamais importé(s).", path, r.count))}</p>
      <div class="row mt"><div class="grow"></div><button id="aiNo">${esc(I18N.t("Plus tard"))}</button><button id="aiYes" class="primary">${esc(I18N.t("Importer"))}</button></div>`);
    $("#aiNo").onclick = () => { this.asking = false; Modal.close(); };
    $("#aiYes").onclick = async () => {
      Modal.close();
      this.asking = false;
      const j = await api("/api/media/import-new", { path });
      if (!j.job) { toast(I18N.t(j.error || "Import impossible.")); return; }
      toast(I18N.t("Import de {0} fichier(s)…", j.count));
      const poll = async () => {
        const s = await api("/api/job?id=" + j.job.id);
        if (!s.finished) { setTimeout(poll, 800); return; }
        Notify.done(I18N.t("Import terminé"), I18N.t("{0} photo(s) copiée(s) sur le PC.", s.done - (s.errors || []).length));
        toast(I18N.t("Terminé : {0}/{1} copiés dans {2}", s.done - (s.errors || []).length, s.total, s.dest));
      };
      poll();
    };
  },
};
$("#optAutoImport").checked = AutoImport.on();
$("#optAutoImport").onchange = (e) => { store.set("autoImport", e.target.checked); AutoImport.known = null; AutoImport.tick(); };
document.addEventListener("lumix-ready", () => AutoImport.tick());
window.Seq = Seq; window.AutoImport = AutoImport;
