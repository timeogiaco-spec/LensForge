// LensForge - page Paramètres et notifications de fin de calcul
"use strict";

// ---- son et notification Windows à la fin d'un long calcul ----
// Trois petits sons différents, chacun désactivable dans Paramètres → Sons et confort.
const SOUNDS = {
  done: [[880, 0], [1318.5, 0.12]],                       // fin d'un calcul : deux notes qui montent
  camera: [[659.3, 0], [987.8, 0.09], [1318.5, 0.18]],    // caméra trouvée / connectée : trois notes
  update: [[1046.5, 0], [783.99, 0.14], [1046.5, 0.28]],  // nouvelle version : petit appel
};
const SOUND_PREF = { done: "sound", camera: "soundCamera", update: "soundUpdate" };
const Notify = {
  play(kind) {
    if (!store.get(SOUND_PREF[kind] || "sound", true)) return;
    this.chime(SOUNDS[kind] || SOUNDS.done);
  },
  chime(notes = SOUNDS.done) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      notes.forEach(([f, t]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + t);
        g.gain.exponentialRampToValueAtTime(0.18, now + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.55);
        o.connect(g).connect(ctx.destination);
        o.start(now + t); o.stop(now + t + 0.6);
      });
      setTimeout(() => ctx.close(), 1200);
    } catch (e) { /* pas de son disponible */ }
  },
  done(title, text) {
    this.play("done");
    if (store.get("notify", false) && "Notification" in window && Notification.permission === "granted" && document.hidden) {
      try { new Notification(title, { body: text, icon: "/web/icon.png" }); } catch (e) { /* ignore */ }
    }
  },
};

// ---- page Paramètres ----
const PrefsPage = {
  bindSwitch(id, key, def, after) {
    const el = $("#" + id);
    el.checked = !!store.get(key, def);
    el.onchange = () => { store.set(key, el.checked); if (after) after(el.checked); };
  },
  bindValue(id, key, def, after, evt = "change") {
    const el = $("#" + id);
    el.value = store.get(key, def);
    el.addEventListener(evt, () => { const v = el.type === "range" ? +el.value : el.value; store.set(key, v); if (after) after(v); });
    return el;
  },

  init() {
    // navigation des sections
    $$("#prefsNav button").forEach((b) => (b.onclick = () => {
      $$("#prefsNav button").forEach((x) => x.classList.toggle("on", x === b));
      const sec = $(`.pref-sec[data-s="${b.dataset.s}"]`);
      if (sec) sec.scrollIntoView({ behavior: store.get("noAnim", false) ? "auto" : "smooth", block: "start" });
    }));

    // démarrage et connexion
    this.bindValue("pStartPage", "startPage", "auto");
    this.bindSwitch("pAutoReconnect", "autoReconnect", true);
    this.bindSwitch("pAutoLive", "autoLive", false);
    this.bindValue("pDeviceName", "deviceName", "LensForge", null, "change");

    // apparence (thème, accent et taille sont gérés par applyLook dans app.js)
    this.bindSwitch("pCompact", "compactNav", false, applyLook);
    this.bindSwitch("pNoAnim", "noAnim", false, applyLook);

    // dossiers et fichiers
    this.showPhotosDir(SERVER_PREFS.photosDir);
    $("#pPickPhotos").onclick = async () => {
      toast("Choisis le dossier (la fenêtre peut s'ouvrir derrière).");
      const r = await api("/api/pick-photos-dir", {});
      if (r.path) { this.showPhotosDir(r.photosDir); toast("Dossier des photos changé."); }
    };
    $("#pResetPhotos").onclick = async () => {
      await api("/api/prefs", { set: { photosDir: null } });
      delete store.data.photosDir;
      this.showPhotosDir(SERVER_PREFS.defaultPhotosDir);
      toast("Dossier des photos : par défaut.");
    };
    const syncExport = () => {   // l'éditeur et LensFocus repartent sur ces réglages
      const e = store.get("edExport", {});
      store.set("edExport", Object.assign({}, e, { format: store.get("exportFormat", "jpeg"), quality: store.get("exportQuality", 92), meta: store.get("exportMeta", "keep") }));
      store.set("tfFmt", store.get("exportFormat", "jpeg"));
    };
    this.bindValue("pExportFormat", "exportFormat", "jpeg", syncExport);
    const qv = () => ($("#pQualityVal").textContent = store.get("exportQuality", 92) + " %");
    this.bindValue("pQuality", "exportQuality", 92, () => { qv(); syncExport(); }, "input"); qv();
    this.bindValue("pMeta", "exportMeta", "keep", syncExport);
    this.bindSwitch("pAlwaysAsk", "alwaysAsk", false);
    const tfp = store.get("tfNamePattern", "");   // nom choisi avant la 4.0 : TimFocus s'appelle maintenant LensFocus
    if (typeof tfp === "string" && tfp.startsWith("TimFocus")) store.set("tfNamePattern", tfp.replace(/^TimFocus/, "LensFocus"));
    this.bindValue("pTfName", "tfNamePattern", "", null, "change");

    // performances
    const cpu = navigator.hardwareConcurrency || SERVER_PREFS.cpu || 4;
    const th = $("#pThreads");
    th.max = cpu;
    th.value = Math.min(cpu, +$("#cfThreads").value || cpu);
    const tv = () => ($("#pThreadsVal").textContent = I18N.t("{0} sur {1} cœurs logiques", th.value, cpu) + " " + I18N.t(+th.value === cpu ? "(tous)" : "— PC plus frais, calcul plus long"));
    th.oninput = () => { tv(); $("#cfThreads").value = th.value; $("#cfThreads").dispatchEvent(new Event("input")); $("#cfThreads").dispatchEvent(new Event("change")); };
    tv();
    document.addEventListener("pagechange", (e) => { if (e.detail === "prefs") { th.value = +$("#cfThreads").value || cpu; tv(); } });
    this.bindValue("pTfProfile", "cfProfile", "balanced", (v) => { const b = $(`#cfProfile button[data-p="${v}"]`); if (b) b.click(); });
    this.bindValue("pLiveSize", "liveQuality", "auto", (v) => setLiveQuality(v));
    this.bindSwitch("pPauseHidden", "pauseHidden", true);

    // sons et confort
    this.bindSwitch("pSound", "sound", true);
    this.bindSwitch("pSoundCamera", "soundCamera", true);
    this.bindSwitch("pSoundUpdate", "soundUpdate", true);
    $$("[data-test]").forEach((b) => (b.onclick = () => Notify.chime(SOUNDS[b.dataset.test])));
    this.bindSwitch("pNotify", "notify", false, async (on) => {
      if (on && "Notification" in window && Notification.permission === "default") {
        const p = await Notification.requestPermission();
        if (p !== "granted") { toast("Notifications refusées par Windows."); $("#pNotify").checked = false; store.set("notify", false); }
      }
    });
    this.bindSwitch("pTips", "tips", true, () => window.Help && Help.renderTip(currentPage));
    $("#pTour").onclick = () => window.Tour && Tour.start();

    // sauvegarde et données
    $("#pDataDir").textContent = SERVER_PREFS.dataDir || "";
    $("#pBackup").onclick = async () => {
      const m = $("#pDataMsg");
      toast("Choisis où enregistrer la sauvegarde (la fenêtre peut s'ouvrir derrière).");
      const r = await api("/api/backup-save", {});
      if (r.cancelled) return;
      msg(m, r.ok ? `Sauvegarde enregistrée : ${r.path} (${(r.size / 1048576).toFixed(1)} Mo)` : "Erreur : " + r.error, r.ok);
    };
    $("#pRestore").onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      const m = $("#pDataMsg");
      const r = await (await fetch("/api/restore", { method: "POST", headers: { "X-Lumix-Studio": "1" }, body: f })).json();
      msg(m, r.ok ? `Sauvegarde restaurée (${r.files} fichiers). Redémarrage de l'interface…` : "Erreur : " + r.error, r.ok);
      if (r.ok) { try { localStorage.clear(); } catch (err) { /* ignore */ } setTimeout(() => location.reload(), 1200); }
    };
    $("#pOpenData").onclick = async () => { const r = await api("/api/data-folder", {}); if (!r.ok) toast("Dossier : " + (SERVER_PREFS.dataDir || "")); };
    $("#pReset").onclick = () => {
      const b = $("#pReset");
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Confirmer ?"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Réinitialiser"; }, 4000); return; }
      for (const k of ["startPage", "autoReconnect", "autoLive", "deviceName", "theme", "accent", "fs", "compactNav", "noAnim", "exportFormat",
        "exportQuality", "exportMeta", "alwaysAsk", "tfNamePattern", "cfProfile", "liveQuality", "pauseHidden", "sound", "soundCamera", "soundUpdate", "notify", "tips", "edExport", "tfFmt"]) store.set(k, null);
      try { localStorage.clear(); } catch (err) { /* ignore */ }
      store.flush();
      msg($("#pDataMsg"), "Paramètres réinitialisés. Redémarrage de l'interface…", true);
      setTimeout(() => location.reload(), 900);
    };

    // économie d'énergie : direct coupé quand la fenêtre est cachée
    let resume = false;
    document.addEventListener("visibilitychange", () => {
      if (!store.get("pauseHidden", true)) return;
      if (document.hidden && live.on) { resume = true; stopLive(); }
      else if (!document.hidden && resume) { resume = false; startLive(); }
    });
  },
  showPhotosDir(d) { $("#pPhotosDir").textContent = d || ""; },
};
PrefsPage.init();
window.Notify = Notify; window.PrefsPage = PrefsPage;

// ---- langue de l'interface ----
(function () {
  const sel = $("#pLang");
  if (!sel) return;
  const chosen = store.get("lang", null);
  sel.value = chosen && I18N.langs.some((l) => l.id === chosen) ? chosen : "auto";
  sel.onchange = async () => {
    const v = sel.value === "auto" ? null : sel.value;
    store.data.lang = v;
    if (v === null) delete store.data.lang;
    store.flush();
    await api("/api/prefs", { set: { lang: v } });
    location.reload();
  };
})();
