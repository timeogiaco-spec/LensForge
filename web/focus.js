// LensForge - LensFocus : interface de l'empilement de mise au point
"use strict";

const CF_PROFILES = {
  fast: { cfSize: "1600", cfMethod: "depth", cfTrans: 1, cfSmooth: 4, cfThr: 5, cfSharp: 0, cfAlign: "scale", cfPrec: "normal" },
  balanced: { cfSize: "4000", cfMethod: "depth", cfTrans: 1, cfSmooth: 5, cfThr: 5, cfSharp: 0.15, cfAlign: "full", cfPrec: "normal" },
  max: { cfSize: "0", cfMethod: "depth", cfTrans: 1, cfSmooth: 6, cfThr: 5, cfSharp: 0.25, cfAlign: "full", cfPrec: "high" },
};
const CF_HELP = {
  depth: "Repère l'image la plus nette en chaque point, lisse les zones sans détail et fond les images voisines : propre, sans halos ni taches.",
  pyramid: "Garde le détail le plus fort à chaque échelle : rendu le plus piqué, idéal pour poils, pollen, textures. Peut accentuer le bruit.",
  weighted: "Moyenne pondérée par la netteté : très doux, utile si les autres méthodes laissent des artefacts.",
};
const CF_FIELDS = ["cfSize", "cfMethod", "cfTrans", "cfSmooth", "cfThr", "cfSharp", "cfAlign", "cfPrec", "cfRef", "cfSort", "cfEq", "cfCrop", "cfThreads", "cfGhost"];
const CPU_THREADS = Math.max(1, navigator.hardwareConcurrency || 4);

const natural = new Intl.Collator(I18N.lang, { numeric: true, sensitivity: "base" });

const Focus = {
  sources: [],
  result: null,
  viewer: new ZoomViewer($("#cfStage"), { maxScale: 40 }),
  worker: null,
  view: "result",

  setSources(list) { this.sources = list.slice(); this.sortIfNeeded(); this.renderStrip(); },
  addFiles(files) {
    for (const f of files) this.sources.push({ name: f.name.replace(/\.[^.]+$/, ""), file: f, thumb: URL.createObjectURL(f) });
    this.sortIfNeeded(); this.renderStrip();
  },
  sortIfNeeded() { if ($("#cfSort").checked) this.sources.sort((a, b) => natural.compare(a.name, b.name)); },
  renderStrip() {
    const box = $("#cfStrip");
    $("#cfCount").textContent = this.sources.length ? `(${this.sources.length})` : "";
    if (!this.sources.length) {
      box.innerHTML = '<span class="muted small">Sélectionne des photos dans l\'onglet Photos puis « Empiler avec LensFocus », ou ajoute des fichiers.</span>';
      return;
    }
    box.innerHTML = "";
    this.sources.forEach((s, i) => {
      const d = document.createElement("div");
      d.className = "st";
      d.title = s.name;
      d.innerHTML = `${s.thumb ? `<img src="${s.thumb}" alt="">` : ""}<b>${i + 1}</b><button title="Retirer">×</button>`;
      $("button", d).onclick = () => { this.sources.splice(i, 1); this.renderStrip(); };
      box.appendChild(d);
    });
  },
  setProgress(p, text) {
    const bar = $("#cfProgress");
    bar.classList.remove("hidden");
    $("i", bar).style.width = Math.round(p * 100) + "%";
    $("span", bar).textContent = text;
  },
  showView() {
    if (!this.result) return;
    this.viewer.setSrc(this.view === "depth" && this.result.depthUrl ? this.result.depthUrl : this.result.url);
  },
  options() {
    return {
      maxSize: +$("#cfSize").value, method: $("#cfMethod").value, transition: +$("#cfTrans").value,
      smooth: +$("#cfSmooth").value, threshold: +$("#cfThr").value, sharpen: +$("#cfSharp").value,
      align: $("#cfAlign").value, precision: $("#cfPrec").value, refMode: $("#cfRef").value,
      equalize: $("#cfEq").checked, crop: $("#cfCrop").checked, threads: +$("#cfThreads").value, ghost: $("#cfGhost").value,
    };
  },
  finish() {
    $("#cfRun").disabled = false;
    $("#cfCancel").classList.add("hidden");
    if (this.worker) { this.worker.terminate(); this.worker = null; }
  },
  cancel() {
    this.finish();
    $("#cfProgress").classList.add("hidden");
    msg($("#cfMsg"), "Empilement annulé.");
  },

  run(over) {
    if (this.sources.length < 2) { toast("Ajoute au moins 2 images."); return; }
    this.sortIfNeeded(); this.renderStrip();
    if (this.worker) this.worker.terminate();
    const m = $("#cfMsg");
    msg(m, "");
    $("#cfRun").disabled = true;
    $("#cfCancel").classList.remove("hidden");
    const t0 = performance.now();
    const opts = Object.assign(this.options(), over || {});
    this.worker = new Worker("/web/focus-worker.js");
    this.worker.onmessage = async (e) => {
      const d = e.data;
      if (d.type === "progress") return this.setProgress(d.p, d.text);
      if (d.type === "info") {
        $("#cfRes").textContent = `Images : ${d.srcW} × ${d.srcH} px → travail : ${d.W} × ${d.H} px`;
        return;
      }
      if (d.type === "error") { this.finish(); msg(m, "Erreur : " + d.message, false); return; }
      const c = new OffscreenCanvas(d.width, d.height);
      c.getContext("2d").putImageData(new ImageData(d.rgba, d.width, d.height), 0, 0);
      const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.96 });
      let depthUrl = null;
      if (d.hasDepth) {
        const dc = new OffscreenCanvas(d.dw, d.dh);
        dc.getContext("2d").putImageData(new ImageData(d.depth, d.dw, d.dh), 0, 0);
        depthUrl = URL.createObjectURL(await dc.convertToBlob({ type: "image/png" }));
      }
      if (this.result) { URL.revokeObjectURL(this.result.url); if (this.result.depthUrl) URL.revokeObjectURL(this.result.depthUrl); }
      const base = String(this.sources[0].name || "pile").replace(/\.[^.]+$/, "");
      const name = (store.get("tfNamePattern", "") || "LensFocus_{nom}_{n}img").replace(/\{nom\}/g, base).replace(/\{n\}/g, this.sources.length)
        .replace(/\{date\}/g, new Date().toISOString().slice(0, 10)).replace(/[<>:"/\\|?*]/g, "_") || "LensFocus";
      this.result = { blob, canvas: c, url: URL.createObjectURL(blob), depthUrl, name };
      $("#cfEmpty").classList.add("hidden");
      this.view = "result";
      $$("#cfView button").forEach((b) => b.classList.toggle("on", b.dataset.v === "result"));
      $("#cfView button[data-v=depth]").disabled = !depthUrl;
      this.showView();
      $("#cfSave").disabled = false; $("#cfSaveAs").disabled = false; $("#cfRetouch").disabled = false;
      TfSave.showDest();
      this.lastTransforms = d.transforms;
      const r = d.report || {};
      const secs = (performance.now() - t0) / 1000;
      const lines = [I18N.t((r.threads || 1) > 1 ? "Terminé en {0} · {1} × {2} px · {3} cœurs" : "Terminé en {0} · {1} × {2} px · {3} cœur",
        secs < 90 ? secs.toFixed(1) + " s" : (secs / 60).toFixed(1) + " min", d.width, d.height, r.threads || 1)];
      if (opts.align !== "none") lines.push(I18N.t("Alignement : échelle jusqu'à {0} %, rotation {1}°", (r.maxScale * 100).toFixed(2), (r.maxRot || 0).toFixed(2)) +
        (r.fixed ? " · " + I18N.t("{0} recalage(s) corrigé(s)", r.fixed) : ""));
      if (r.maxShift > 0.03 || r.maxRot > 1.5) lines.push(I18N.t("Attention : les photos sont très décalées entre elles ({0} % de la largeur) — prise à main levée ? Les objets proches et lointains ne peuvent pas tous se superposer : utilise un trépied pour un empilement.", Math.round(r.maxShift * 100)));
      if (r.motion > 0.003) lines.push(I18N.t("Mouvement détecté sur {0} % de l'image (mer, nuages, personnes ou images décalées) : chaque zone qui bouge vient d'une seule photo, sans fantômes.", Math.max(1, Math.round(r.motion * 100))));
      msg(m, lines.join("\n"), true);
      this.finish();
      if (window.Notify) Notify.done("LensFocus terminé", `${this.sources.length} photos empilées en ${secs < 90 ? Math.round(secs) + " s" : (secs / 60).toFixed(1) + " min"}.`);
    };
    this.worker.onerror = (e) => { this.finish(); msg(m, "Erreur : " + (e.message || "le calcul s'est arrêté (mémoire ?)"), false); };
    this.worker.postMessage(Object.assign({ cmd: "stack", sources: this.sources.map((s) => s.file || new URL(s.url, location.href).href) }, opts));
  },
};

// ---- options : profils, aide, memorisation ----
function cfSync() {
  const method = $("#cfMethod").value;
  $("#cfMethodHelp").textContent = CF_HELP[method];
  $$(".cf-sec .slider[data-for=depth]").forEach((s) => s.classList.toggle("off", method !== "depth"));
  const tv = +$("#cfTrans").value;
  $("#cfTransV").textContent = tv <= 1 ? (tv === 1 ? "1 (recommandé)" : tv.toFixed(2) + " (plus net)") : tv.toFixed(2) + " (plus doux)";
  $("#cfSmoothV").textContent = $("#cfSmooth").value;
  $("#cfThrV").textContent = $("#cfThr").value;
  $("#cfSharpV").textContent = Math.round($("#cfSharp").value * 100) + " %";
  const th = +$("#cfThreads").value;
  $("#cfThreadsV").textContent = `${th} / ${CPU_THREADS}` + (th === CPU_THREADS ? " " + I18N.t("(tous)") : "");
  $("#cfCpu").textContent = I18N.t("Ton processeur : {0} cœurs logiques détectés", CPU_THREADS) +
    (CPU_THREADS >= 4 ? " " + I18N.t("(souvent {0} cœurs physiques × 2 threads).", CPU_THREADS / 2) : ".") +
    " " + I18N.t("Moins de cœurs = PC plus frais et plus réactif pendant le calcul, mais plus lent.") +
    (th > 8 && $("#cfSize").value === "0" ? " " + I18N.t("En taille Originale, beaucoup de cœurs demandent beaucoup de mémoire.") : "");
  const saved = {};
  for (const id of CF_FIELDS) { const el = $("#" + id); saved[id] = el.type === "checkbox" ? el.checked : el.value; }
  store.set("cfOpts2", saved);
}
function cfApply(values) {
  for (const [id, v] of Object.entries(values)) {
    const el = $("#" + id);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = !!v; else el.value = v;
  }
  cfSync();
}
$$("#cfProfile button").forEach((b) => (b.onclick = () => {
  $$("#cfProfile button").forEach((x) => x.classList.toggle("on", x === b));
  cfApply(CF_PROFILES[b.dataset.p]);
  store.set("cfProfile", b.dataset.p);
}));
for (const id of CF_FIELDS) {
  $("#" + id).addEventListener("input", () => { cfSync(); $$("#cfProfile button").forEach((x) => x.classList.remove("on")); });
  $("#" + id).addEventListener("change", cfSync);
}
$("#cfSort").addEventListener("change", () => { Focus.sortIfNeeded(); Focus.renderStrip(); });
$("#cfThreads").max = CPU_THREADS;
cfApply(Object.assign({}, CF_PROFILES.balanced, { cfThreads: CPU_THREADS }, store.get("cfOpts2", {})));
if (+$("#cfThreads").value > CPU_THREADS) { $("#cfThreads").value = CPU_THREADS; cfSync(); }
{
  const p = store.get("cfProfile", "balanced");
  $$("#cfProfile button").forEach((x) => x.classList.toggle("on", x.dataset.p === p && JSON.stringify(store.get("cfOpts2", {})).length > 0));
}

$("#cfRun").onclick = () => Focus.run();
$("#cfCancel").onclick = () => Focus.cancel();
$("#cfFiles").onchange = (e) => { Focus.addFiles(e.target.files); e.target.value = ""; };
$("#cfClear").onclick = () => Focus.setSources([]);
$$("#cfView button").forEach((b) => (b.onclick = () => {
  if (b.disabled) return;
  Focus.view = b.dataset.v;
  $$("#cfView button").forEach((x) => x.classList.toggle("on", x === b));
  Focus.showView();
}));
// ---- enregistrement : « Enregistrer » (dossier mémorisé) et « Enregistrer sous… » (explorateur) ----
const TfSave = {
  get dir() { return store.get("tfDir", ""); },
  set dir(v) { store.set("tfDir", v); },
  get format() { return store.get("tfFmt", store.get("exportFormat", "jpeg")); },
  set format(v) { store.set("tfFmt", v); },
  showDest() {
    const d = this.dir, r = Focus.result;
    $("#cfDest").textContent = r && r.savedPath ? "Enregistré : " + r.savedPath
      : d ? `« Enregistrer » range les résultats dans : ${d} (format ${this.format.toUpperCase()})` : "Premier enregistrement : tu choisiras le dossier et le nom du fichier.";
  },
  async exifOf(src) {   // infos de l'appareil de la photo de référence (pour les garder dans le résultat)
    try {
      const buf = src.file ? await src.file.slice(0, 1 << 20).arrayBuffer() : await (await fetch(src.url)).arrayBuffer();
      return Exif.segment(buf);
    } catch (e) { return null; }
  },
  async write(opt) {
    const r = Focus.result, m = $("#cfMsg");
    const ctx = r.canvas.getContext("2d");
    msg(m, "Enregistrement…");
    if (r.exif === undefined) r.exif = await this.exifOf(Focus.sources[Math.floor(Focus.sources.length / 2)]);
    const img = opt.format === "jpeg" && r.blob ? r.blob : await encodeCanvas(r.canvas, ctx, r.canvas.width, r.canvas.height, opt.format, 96);
    const res = await postExport(img, { format: opt.format, name: r.name, dest: opt.dest, path: opt.path, quality: 96, meta: "keep", width: r.canvas.width, height: r.canvas.height }, r.exif);
    if (res.ok) { r.savedPath = res.path; this.lastPath = res.path; }
    msg(m, res.ok ? `Enregistré : ${res.path} (${(res.size / 1048576).toFixed(1)} Mo)` : "Erreur : " + res.error, res.ok);
    this.showDest();
    return res;
  },
  async saveAs() {
    if (!Focus.result) return;
    const p = await askSavePath(Focus.result.name, this.dir || null, this.format, ["jpeg", "png", "tiff", "webp", "pdf", "heif"]);
    if (!p) return;
    this.dir = p.folder; this.format = p.format || "jpeg";
    return this.write({ format: this.format, path: p.path });
  },
  async save() {
    const r = Focus.result;
    if (!r) return;
    if (store.get("alwaysAsk", false)) return this.saveAs();
    if (r.savedPath) return this.write({ format: this.format, path: r.savedPath });   // déjà enregistré : on met à jour le même fichier
    if (!this.dir) return this.saveAs();                                              // jamais enregistré : on demande où
    const res = await this.write({ format: this.format, dest: this.dir });
    if (!res.ok && /autoris/.test(res.error || "")) { this.dir = ""; return this.saveAs(); }   // dossier plus accessible
    return res;
  },
};
$("#cfSave").onclick = () => TfSave.save();
$("#cfSaveAs").onclick = () => TfSave.saveAs();
document.addEventListener("keydown", (e) => {
  if (currentPage !== "focus" || !e.ctrlKey || e.key.toLowerCase() !== "s") return;
  e.preventDefault();
  e.shiftKey ? TfSave.saveAs() : TfSave.save();
});
TfSave.showDest();
$("#cfRetouch").onclick = () => { if (Focus.result) Retouch.open(Focus.result.blob, Focus.result.name); };
$("#cfOpenDir").onclick = async () => {
  const r = await api("/api/open-folder", { path: TfSave.lastPath || TfSave.dir || null });
  if (!r.ok) toast("Dossier : " + (TfSave.dir || "Images\\LensForge"));
};
