// LensForge - « Mes appareils » : chaque caméra déjà connectée, avec sa dernière connexion
"use strict";

const DEV_COLORS = ["#e8b931", "#ff6b3d", "#ef4f7a", "#9b7bff", "#3d9bff", "#2fd1c5", "#4fd16b", "#d9dde2"];

function relTime(iso) {
  if (!iso) return t("jamais");
  const when = new Date(iso), sec = (Date.now() - when.getTime()) / 1000, loc = I18N.locale;
  const hm = when.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  if (sec < 60) return t("à l'instant");
  if (sec < 3600) return t("il y a {0} min", Math.round(sec / 60));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(when); day.setHours(0, 0, 0, 0);
  const days = Math.round((today - day) / 86400000);
  if (days === 0) return t("aujourd'hui à {0}", hm);
  if (days === 1) return t("hier à {0}", hm);
  if (days < 7) return t("il y a {0} jours", days);
  return t("le {0}", when.toLocaleDateString(loc, { day: "numeric", month: "long", year: when.getFullYear() === today.getFullYear() ? undefined : "numeric" }));
}

const Devices = {
  list: [],
  current: null,      // id de l'appareil connecté
  editing: null,

  async refresh() {
    try { this.list = await api("/api/devices"); } catch (e) { this.list = []; }
    if (STATUS.connected && STATUS.device) {
      this.current = STATUS.device;
      const d = this.list.find((x) => x.id === this.current);
      if (d && d.model && window.CamAdapt) CamAdapt.detected(d.model);
    }
    this.showBrand();
    this.render();
  },

  render() {
    const box = $("#devList");
    $("#devCount").textContent = this.list.length ? I18N.t(this.list.length > 1 ? "{0} appareils" : "{0} appareil", this.list.length) : "";
    if (!this.list.length) {
      box.innerHTML = `<div class="dev-empty"><div class="big">📷</div><div><b>Aucun appareil pour l'instant</b><br><span class="muted small">Connecte ta caméra avec les étapes 1 et 2 ci-dessous : elle sera mémorisée ici avec son nom et sa date de connexion. Tu pourras ensuite t'y reconnecter en un clic.</span></div></div>`;
      return;
    }
    box.innerHTML = "";
    for (const d of this.list) {
      const on = STATUS.connected && this.current === d.id;
      const el = document.createElement("div");
      el.className = "dev" + (on ? " on" : "");
      el.style.setProperty("--dc", d.color || DEV_COLORS[0]);
      const cm = window.Cameras && Cameras.detect(d.model);
      const sub = [cm ? cm.name : d.model, d.camera_name && d.camera_name !== d.label ? I18N.t(d.camera_name) : "", d.demo ? I18N.t("démo") : d.host].filter(Boolean).join(" · ");
      el.innerHTML = `
        <div class="dev-top"><span class="dev-dot"></span><div class="grow"><div class="dev-name">${esc(d.label)}</div><div class="muted small">${esc(sub)}</div></div>
          ${on ? '<span class="dev-badge">Connectée</span>' : ""}</div>
        <div class="dev-meta"><span>🕑 Dernière connexion : <b>${esc(relTime(d.last_seen))}</b></span><span>${esc(I18N.t((d.connections || 0) > 1 ? "{0} connexions" : "{0} connexion", d.connections || 0))}</span></div>
        ${d.liveLut ? `<div class="dev-meta"><span>🎨 Look du direct : <b>${esc(d.liveLut)}</b></span></div>` : ""}
        ${d.notes ? `<div class="dev-notes">${esc(d.notes)}</div>` : ""}
        <div class="row dev-actions">
          <button class="primary small" data-a="connect">${on ? "Reconnecter" : "Se connecter"}</button>
          <button class="small" data-a="edit">Modifier</button>
          <div class="grow"></div>
          <button class="small ghost" data-a="forget" title="Oublier cet appareil">Oublier</button>
        </div>
        <div class="dev-edit hidden">
          <label class="lbl">Nom</label><input data-f="label" maxlength="60" value="${esc(d.label)}">
          <label class="lbl">Couleur</label><div class="row wrap">${DEV_COLORS.map((c) => `<span class="swatch${c === d.color ? " sel" : ""}" data-c="${c}" style="background:${c}"></span>`).join("")}</div>
          <label class="lbl">Notes (objectif, réglages habituels, à qui il est…)</label><textarea data-f="notes" rows="3" maxlength="2000">${esc(d.notes || "")}</textarea>
          <div class="row mt"><button class="primary small" data-a="save">Enregistrer</button><button class="small" data-a="cancel">Annuler</button></div>
        </div>`;
      let color = d.color;
      $$(".dev-edit .swatch", el).forEach((s) => (s.onclick = () => { color = s.dataset.c; $$(".dev-edit .swatch", el).forEach((x) => x.classList.toggle("sel", x === s)); }));
      el.querySelector('[data-a="connect"]').onclick = () => this.connect(d);
      el.querySelector('[data-a="edit"]').onclick = () => { $(".dev-edit", el).classList.toggle("hidden"); $('[data-f="label"]', el).focus(); };
      el.querySelector('[data-a="cancel"]').onclick = () => $(".dev-edit", el).classList.add("hidden");
      el.querySelector('[data-a="save"]').onclick = async () => {
        const r = await api("/api/devices", { id: d.id, action: "set", label: $('[data-f="label"]', el).value.trim() || d.label, notes: $('[data-f="notes"]', el).value, color });
        if (r.ok) { this.list = r.devices; this.render(); this.showBrand(); toast("Appareil enregistré."); }
      };
      const fg = el.querySelector('[data-a="forget"]');
      fg.onclick = async () => {
        if (!fg.dataset.sure) { fg.dataset.sure = "1"; fg.textContent = "Sûr ?"; setTimeout(() => { delete fg.dataset.sure; fg.textContent = "Oublier"; }, 3500); return; }
        const r = await api("/api/devices", { id: d.id, action: "delete" });
        if (r.ok) { this.list = r.devices; this.render(); toast("Appareil oublié (tu pourras le reconnecter quand tu veux)."); }
      };
      box.appendChild(el);
    }
  },

  async connect(d) {
    const m = $("#connectMsg");
    if (!d.demo || !STATUS.demo) {
      if (d.demo && !STATUS.demo) { toast("C'est la caméra de démonstration : lance LensForge en mode démo pour l'utiliser."); return; }
      if (d.host && d.host !== STATUS.host) { $("#hostInput").value = d.host; await api("/api/host", { host: d.host }); }
    }
    msg(m, `Connexion à ${d.label}… (accepte la demande sur la caméra si elle apparaît)`);
    $("#btnConnect").click();
  },

  connected(dev) {
    if (!dev) return;
    this.current = dev.id;
    store.set("lastDevice", dev.id);
    if (dev.model && window.CamAdapt) CamAdapt.detected(dev.model);
    this.refresh().then(() => this.showBrand());
  },

  rememberLut(name) {
    if (!this.current || !STATUS.connected) return;
    const d = this.list.find((x) => x.id === this.current);
    if (d && d.liveLut === name) return;
    if (d) d.liveLut = name;
    api("/api/devices", { id: this.current, action: "set", liveLut: name }).catch(() => {});
  },

  showBrand() {
    const d = this.list.find((x) => x.id === this.current);
    $("#brandSub").textContent = d && STATUS.connected ? d.label : window.CamAdapt ? CamAdapt.brandText() : "";
  },

  async autoReconnect(goControl) {
    await this.refresh();
    const d = this.list[0];
    if (!d || (d.demo && !STATUS.demo) || (!d.demo && STATUS.demo)) return;
    const chip = $("#connText");
    chip.textContent = I18N.t("Reconnexion à {0}…", d.label);
    if (!d.demo && d.host && d.host !== STATUS.host) { try { await api("/api/host", { host: d.host }); } catch (e) { return; } }
    let r;
    try { r = await api("/api/connect", {}); } catch (e) { return; }
    await refreshStatus();
    if (!r.connected) return;
    await afterConnect(r);
    toast(I18N.t("Reconnecté à {0}.", d.label));
    if (goControl) showPage("control");
    probe();
  },
};

setInterval(() => { if (currentPage === "connect" && Devices.list.length) Devices.render(); }, 60000);   // « il y a 5 min » à jour
document.addEventListener("pagechange", (e) => { if (e.detail === "connect") Devices.refresh(); });
Devices.refresh();
document.addEventListener("lumix-ready", () => Devices.refresh());
window.Devices = Devices;
