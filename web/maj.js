// LensForge - mises à jour : message quand une nouvelle version existe, et installation en un clic
"use strict";

// Notes de version GitHub (markdown simple) → HTML, sans la partie « Installer » ni le lien technique
function notesHtml(md) {
  const out = [];
  let list = false, skip = false;
  for (const raw of String(md || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (/^#{1,3}\s/.test(line)) {
      skip = /installer|install|instalar|installieren|installare/i.test(line);
      if (list) { out.push("</ul>"); list = false; }
      if (!skip) out.push(`<h4>${md2(line.replace(/^#+\s*/, ""))}</h4>`);
      continue;
    }
    if (skip || !line || /full changelog/i.test(line)) continue;
    if (/^[-*]\s/.test(line)) {
      if (!list) { out.push('<ul class="news">'); list = true; }
      out.push(`<li>${md2(line.slice(2))}</li>`);
    } else {
      if (list) { out.push("</ul>"); list = false; }
      out.push(`<p class="small">${md2(line)}</p>`);
    }
  }
  if (list) out.push("</ul>");
  return out.join("");
}
function md2(t) { return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>"); }

const Update = {
  info: null,
  async load(force) {
    try { this.info = force ? await api("/api/update/check", {}) : await api("/api/update"); } catch (e) { this.info = null; }
    this.render();
    return this.info;
  },
  render() {
    const i = this.info || {};
    const bar = $("#updBar");
    const show = i.available && store.get("updateSkip", "") !== i.latest;
    bar.classList.toggle("hidden", !show);
    if (show) {
      $("#updBarText").innerHTML = `<b>LensForge ${esc(i.latest)}</b> ${esc(I18N.t("est disponible"))} <span class="muted">${esc(I18N.t("(tu as la {0})", i.current))}</span>`;
      if (store.get("updateNotified", "") !== i.latest) {   // son et message une seule fois par version
        store.set("updateNotified", i.latest);
        if (window.Notify) Notify.play("update");
        setTimeout(() => this.open(), 900);
      }
    }
    const st = $("#pUpdStatus");
    if (st) st.textContent = this.statusText();
    const ab = $("#aboutUpd");
    if (ab) ab.textContent = this.statusText();
  },
  statusText() {
    const i = this.info;
    if (!i || !i.checked) return "Pas encore vérifié.";
    const when = new Date(i.checked * 1000).toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" });
    if (i.error === "offline") return `Pas de connexion à Internet (vérifié à ${when}).`;
    if (i.error) return `Vérification impossible pour l'instant (${i.error}).`;
    if (i.available) return `Nouvelle version ${i.latest} disponible (vérifié à ${when}).`;
    return `Tu as la dernière version, ${i.current} (vérifié à ${when}).`;
  },
  open() {
    const i = this.info || {};
    if (!i.available) return;
    const mb = i.size ? " " + I18N.t("({0} Mo)", (i.size / 1048576).toFixed(0)) : "";
    Modal.open(`<div class="news-head"><img src="/web/icon.png" alt=""><div><div class="muted small">Mise à jour disponible</div><h2 style="margin:0">LensForge ${esc(i.latest)}</h2></div></div>
      <div class="upd-notes">${notesHtml(i.notes) || '<p class="muted">Améliorations et corrections.</p>'}</div>
      <div id="updProg" class="hidden"><div class="prog"><div id="updProgBar"></div></div><div class="muted small" id="updProgText"></div></div>
      <p class="muted small" id="updHint">${i.can_install ? esc(I18N.t("LensForge télécharge la nouvelle version{0}, se ferme, l'installe et se rouvre tout seul. Tes réglages sont conservés.", mb))
        : "La page de la nouvelle version va s'ouvrir dans ton navigateur : télécharge LensForge_Setup.exe et lance-le."}</p>
      <div class="row mt"><button class="small ghost" id="updSkip">Ignorer cette version</button><div class="grow"></div>
        <button class="small" id="updLater">Plus tard</button><button class="primary" id="updGo">${i.can_install ? "Mettre à jour maintenant" : "Ouvrir la page de téléchargement"}</button></div>`);
    $("#updLater").onclick = () => Modal.close();
    $("#updSkip").onclick = () => { store.set("updateSkip", i.latest); Modal.close(); this.render(); };
    $("#updGo").onclick = () => this.install();
  },
  async install() {
    const i = this.info || {};
    const r = await api("/api/update/install", {});
    if (r.manual || !i.can_install) { await api("/api/open-url", { url: r.url || i.url }); Modal.close(); return; }
    if (!r.ok) { toast("Mise à jour impossible : " + (r.error || "erreur")); return; }
    $("#updGo").disabled = true; $("#updLater").disabled = true; $("#updSkip").classList.add("hidden");
    $("#updProg").classList.remove("hidden");
    $("#updHint").textContent = "Téléchargement de la nouvelle version…";
    for (;;) {
      await new Promise((res) => setTimeout(res, 400));
      let p;
      try { p = (await api("/api/update")).download; } catch (e) { p = { status: "done" }; }   // LensForge s'est fermé : normal
      $("#updProgBar").style.width = (p.pct || 0).toFixed(0) + "%";
      $("#updProgText").textContent = p.total ? I18N.t("{0} / {1} Mo", (p.done / 1048576).toFixed(1), (p.total / 1048576).toFixed(1)) : "";
      if (p.status === "error") {
        $("#updHint").textContent = "Le téléchargement a échoué : " + p.error;
        $("#updGo").disabled = false; $("#updLater").disabled = false;
        $("#updGo").textContent = "Ouvrir la page de téléchargement";
        $("#updGo").onclick = () => api("/api/open-url", { url: i.url });
        return;
      }
      if (p.status === "starting" || p.status === "done") {
        $("#updHint").textContent = "Installation… LensForge va se fermer puis se rouvrir tout seul.";
        return;
      }
    }
  },
};

$("#updBarOpen").onclick = () => Update.open();
$("#updBarClose").onclick = () => { $("#updBar").classList.add("hidden"); };

// Paramètres → Démarrage et connexion
(function () {
  const sw = $("#pCheckUpdates");
  if (sw) {
    sw.checked = store.get("checkUpdates", true) !== false;
    sw.onchange = () => { store.set("checkUpdates", sw.checked); if (sw.checked) Update.load(true); };
  }
  const b = $("#pCheckNow");
  if (b) b.onclick = async () => { b.disabled = true; $("#pUpdStatus").textContent = "Vérification…"; const i = await Update.load(true); b.disabled = false; if (i && !i.available && !i.error) toast("Tu as déjà la dernière version."); };
})();

document.addEventListener("lumix-ready", () => {
  setTimeout(() => Update.load(false), 6000);                 // le serveur vérifie peu après le lancement
  setTimeout(() => Update.load(false), 20000);
  setInterval(() => Update.load(false), 30 * 60 * 1000);
});
window.Update = Update;
