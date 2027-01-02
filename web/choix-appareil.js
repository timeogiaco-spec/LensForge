// LensForge - choix de l'appareil photo (marque → modèle) et adaptation du logiciel
"use strict";

const CHEV = '<svg class="cdd-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
const FEAT_ICON = { yes: ["✓", "ok"], app: ["✓", "ok"], warn: ["!", "warn"], soon: ["⏳", "soon"], no: ["✕", "no"] };
const FEAT_WORD = { yes: "Oui", app: "Avec logiciel", warn: "À vérifier", soon: "Pas encore", no: "Non" };

function brandSummary(id) {
  const ms = Cameras.models(id);
  const n = ms.filter((m) => Cameras.controllable(m)).length;
  if (id === "other") return ["Photos, éditeur, LensFocus", "no"];
  if (n) return [I18N.t(n > 1 ? "{0} modèles pilotables" : "{0} modèle pilotable", n), "ok"];
  if (ms.some((m) => m.status === "possible")) return ["Pas encore géré", "soon"];
  return ["Appli de la marque seulement", "no"];
}

// texte de recherche : minuscules, sans accents, « α7 » = « a7 »
const norm = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/α/g, "a").replace(/_/g, " ");

// Un menu déroulant stylé, avec recherche et navigation au clavier.
function Dropdown(root, { placeholder, searchPh, items, onPick }) {
  root.classList.add("cdd");
  root.innerHTML = `<button type="button" class="cdd-btn"><span class="cdd-dot"></span><span class="cdd-val"></span>${CHEV}</button>
    <div class="cdd-pop hidden"><div class="cdd-search"><input type="text" spellcheck="false"></div><div class="cdd-list" role="listbox"></div></div>`;
  const btn = root.querySelector(".cdd-btn"), pop = root.querySelector(".cdd-pop"), list = root.querySelector(".cdd-list"), q = root.querySelector("input");
  q.placeholder = searchPh;
  let data = [], sel = null, hi = -1;
  const api_ = {
    set(items2) { data = items2; this.draw(); },
    value(v) { sel = v; const it = data.find((x) => x.value === v); root.querySelector(".cdd-val").innerHTML = it ? it.label : `<span class="muted">${placeholder}</span>`; root.querySelector(".cdd-dot").style.background = it && it.color ? it.color : "transparent"; root.classList.toggle("has-dot", !!(it && it.color)); root.classList.toggle("filled", !!it); },
    enable(on) { btn.disabled = !on; root.classList.toggle("off", !on); },
    draw() {
      const f = norm(q.value.trim()), toks = f.split(/\s+/).filter(Boolean);
      list.innerHTML = "";
      let lastGroup = null, k = 0;
      for (const it of data) {
        if (f && !toks.every((t) => it.search.includes(t) || it.search.replace(/\s+/g, "").includes(t))) continue;
        if (it.group && it.group !== lastGroup) { lastGroup = it.group; list.insertAdjacentHTML("beforeend", `<div class="cdd-group">${esc(it.group)}</div>`); }
        const el = document.createElement("div");
        el.className = "cdd-item" + (it.value === sel ? " sel" : "");
        el.dataset.i = k++;
        el.innerHTML = `${it.color ? `<span class="cdd-dot" style="background:${it.color}"></span>` : ""}<span class="cdd-main">${it.label}${it.sub ? `<small>${it.sub}</small>` : ""}</span>${it.right || ""}`;
        el.onmousedown = (e) => { e.preventDefault(); pick(it); };
        el._it = it;
        list.appendChild(el);
      }
      if (!list.children.length) { list.innerHTML = `<div class="cdd-none muted small">${esc(q.value.trim() ? I18N.t("Aucun résultat pour « {0} »", q.value.trim()) : I18N.t("Aucun résultat"))}</div>`; hi = -1; return; }
      hi = -1;
      if (f) {   // met en avant le meilleur résultat : un mot qui commence par la recherche
        const a = items_(), words = (x) => x._it.search.split(/[\s/·()\-]+/);
        const nm = (x) => (x._it.key || "");
        const fc = f.replace(/\s+/g, "");
        let best = a.findIndex((x) => nm(x) === f || nm(x).replace(/\s+/g, "") === fc || nm(x).endsWith(" " + f));
        if (best < 0) best = a.findIndex((x) => x._it.search.startsWith(f));
        if (best < 0) best = a.findIndex((x) => words(x).some((w) => w.startsWith(f)));
        if (best < 0) best = a.findIndex((x) => nm(x).includes(f) || nm(x).replace(/\s+/g, "").includes(fc));
        light(best < 0 ? 0 : best);
      }
    },
  };
  const items_ = () => [...list.querySelectorAll(".cdd-item")];
  // fait défiler la liste seule (jamais la page ni la fenêtre)
  const reveal = (el, center) => {
    const top = el.offsetTop, h = el.offsetHeight;   // la liste est « position: relative »
    if (center) list.scrollTop = top - list.clientHeight / 2 + h / 2;
    else if (top < list.scrollTop + 28) list.scrollTop = top - 28;
    else if (top + h > list.scrollTop + list.clientHeight) list.scrollTop = top + h - list.clientHeight;
  };
  const light = (n) => { const a = items_(); if (!a.length) return; hi = (n + a.length) % a.length; a.forEach((x, i) => x.classList.toggle("hi", i === hi)); reveal(a[hi]); };
  // la liste tient toujours dans la fenêtre : elle s'ouvre vers le haut s'il manque de place en bas
  const fit = () => {
    const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom - 14, above = r.top - 14;
    const up = below < 300 && above > below;
    pop.classList.toggle("up", up);
    list.style.maxHeight = Math.max(140, Math.min(360, (up ? above : below) - 70)) + "px";
  };
  const open = () => {
    document.querySelectorAll(".cdd.open").forEach((o) => o !== root && o._close && o._close());
    root.classList.add("open"); pop.classList.remove("hidden"); q.value = ""; fit(); api_.draw();
    const s = list.querySelector(".sel"); if (s) reveal(s, true); else list.scrollTop = 0;
    setTimeout(() => q.focus(), 0);
  };
  const close = () => { root.classList.remove("open"); pop.classList.add("hidden"); };
  root._close = close;
  const pick = (it) => { close(); api_.value(it.value); onPick(it.value); btn.focus(); };
  btn.onclick = () => (root.classList.contains("open") ? close() : open());
  q.oninput = () => api_.draw();
  q.onkeydown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); light(hi + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); light(hi - 1); }
    else if (e.key === "Enter") { e.preventDefault(); const a = items_(); const el = a[hi >= 0 ? hi : 0]; if (el) pick(el._it); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
    else if (e.key === "Tab") close();
  };
  document.addEventListener("mousedown", (e) => { if (!root.contains(e.target)) close(); });
  api_.set(items);
  api_.value(null);
  return api_;
}

function statusPill(st, long) {
  const s = CAM_STATUS[st];
  return `<span class="cpill ${s.cls}">${esc(long ? s.label : s.label)}</span>`;
}

// Carte de compatibilité d'un modèle (utilisée par le sélecteur et la fenêtre de bienvenue).
function compatHtml(m) {
  if (!m) return `<div class="cres-empty"><div class="cres-icon">📷</div><div><b>Choisis la marque puis le modèle</b><div class="muted small">LensForge te dira tout de suite ce qu'il peut faire avec ton appareil.</div></div></div>`;
  const b = Cameras.brand(m.brand), s = CAM_STATUS[m.status];
  const feats = Cameras.features(m).map(([t, v]) => `<div class="cfeat ${FEAT_ICON[v][1]}"><span class="cfi">${FEAT_ICON[v][0]}</span><span>${esc(t)}</span><span class="cfw">${FEAT_WORD[v]}</span></div>`).join("");
  const isOther = m.brand === "other";
  return `<div class="cres ${s.cls}" style="--bc:${b.color}">
    <div class="cres-head">
      <div class="cres-badge">${m.status === "ok" || m.status === "likely" ? "✓" : m.status === "check" ? "?" : m.status === "possible" ? "⏳" : "✕"}</div>
      <div class="grow"><div class="muted small">${esc(isOther ? "Autre marque" : b.name)}${m.year ? " · " + m.year : ""}${m.code && !isOther ? " · " + esc(m.code) : ""}</div>
        <div class="cres-name">${esc(isOther ? "Un autre appareil" : m.name)}</div></div>
      <div class="cres-st"><div class="cres-st1">${esc(s.label)}</div><div class="muted small">${esc(s.short)}</div></div>
    </div>
    <p class="cres-text">${esc(s.text)}${m.note ? ` <span class="muted">${esc(m.note)}</span>` : ""}</p>
    <div class="cfeats">${feats}</div>
    ${!isOther ? `<details class="cres-more"><summary>${esc(I18N.t("Et chez {0} ?", b.name))}</summary><p class="small">${esc(b.about)}</p>${b.app !== "—" ? `<p class="small muted">Appli officielle : ${esc(b.app)}</p>` : ""}</details>` : `<p class="small muted">${esc(b.about)}</p>`}
  </div>`;
}

// Sélecteur complet : marque → modèle → carte de compatibilité.
// opts.save : enregistre le choix comme appareil de l'utilisateur ; sinon simple consultation.
function CameraPicker(el, opts = {}) {
  el.classList.add("cpick");
  el.innerHTML = `<div class="cpick-row"><div><label class="lbl">Marque</label><div class="cp-brand"></div></div><div><label class="lbl">Modèle</label><div class="cp-model"></div></div></div><div class="cp-res"></div>`;
  let brand = null, model = null;
  const res = el.querySelector(".cp-res");
  const brandItems = CAM_BRANDS.map((b) => {
    const [txt, cls] = brandSummary(b.id);
    return { value: b.id, key: b.name.toLowerCase(), label: esc(b.name), color: b.color, search: norm(b.name + " " + b.id), right: `<span class="cdd-right ${cls}">${txt}</span>` };
  });
  const modelItems = (id) => Cameras.models(id).map((m) => ({
    value: m.name, label: esc(m.name), group: m.series, key: norm(m.name),
    sub: [m.year || "", m.code && id !== "other" ? m.code : ""].filter(Boolean).join(" · "),
    search: norm(m.name + " " + m.code + " " + m.series + " " + Cameras.brand(id).name),
    right: statusPill(m.status),
  }));
  const show = () => {
    const m = brand && model ? Cameras.find(brand, model) : null;
    res.innerHTML = compatHtml(m);
    if (opts.save && m) { store.set("camera", { brand: m.brand, name: m.name }); CamAdapt._fromPicker = true; CamAdapt.apply(); CamAdapt._fromPicker = false; }
    if (opts.onChange) opts.onChange(m);
  };
  const dm = Dropdown(el.querySelector(".cp-model"), { placeholder: "Choisis d'abord la marque", searchPh: "Rechercher un modèle (ex. S5, α7, R6)…", items: [], onPick: (v) => { model = v; show(); } });
  const db = Dropdown(el.querySelector(".cp-brand"), {
    placeholder: "Choisir une marque", searchPh: "Rechercher une marque…", items: brandItems,
    onPick: (v) => {
      if (v === brand) return;
      brand = v; model = null;
      dm.set(modelItems(v)); dm.enable(true);
      const only = Cameras.models(v);
      if (only.length === 1) { model = only[0].name; dm.value(model); show(); return; }
      dm.value(null); el.querySelector(".cp-model .cdd-val").innerHTML = `<span class="muted">Choisir un modèle (${only.length})</span>`;
      show();
      setTimeout(() => el.querySelector(".cp-model .cdd-btn").click(), 60);
    },
  });
  dm.enable(false);
  const api_ = {
    set(c) {
      brand = c ? c.brand : null; model = c ? c.name : null;
      db.value(brand);
      if (brand) { dm.set(modelItems(brand)); dm.enable(true); dm.value(model); } else { dm.enable(false); dm.value(null); }
      res.innerHTML = compatHtml(brand && model ? Cameras.find(brand, model) : null);
    },
    get() { return brand && model ? Cameras.find(brand, model) : null; },
  };
  api_.set(opts.value || null);
  return api_;
}

// ---- adaptation du logiciel à l'appareil choisi ----
const PILOT_PAGES = ["control", "settings", "presets", "sd"];
const CamAdapt = {
  apply() {
    const m = Cameras.current();
    const nopilot = !!m && !Cameras.controllable(m);
    document.body.classList.toggle("cam-nopilot", nopilot);
    PILOT_PAGES.forEach((p) => { const b = $(`nav button[data-page="${p}"]`); if (b) b.classList.toggle("locked", nopilot); });
    for (const p of PILOT_PAGES) {
      const page = $("#page-" + p);
      if (!page) continue;
      let ban = page.querySelector(".cam-lock");
      if (!ban) {
        ban = document.createElement("div");
        ban.className = "cam-lock";
        const f = page.firstElementChild;
        if (f && (f.tagName === "H1" || f.classList.contains("head-row"))) f.after(ban); else page.prepend(ban);
      }
      ban.classList.toggle("hidden", !nopilot);
      if (nopilot) ban.innerHTML = `<div class="cam-lock-ic">🔒</div><div class="grow"><b>${esc(I18N.t(m.status === "possible" ? "{0} ne peut pas être piloté par LensForge pour l'instant." : "{0} ne peut pas être piloté par LensForge.", m.brand === "other" ? I18N.t("Ton appareil") : m.name))}</b>
        <div class="small muted">${esc(CAM_STATUS[m.status].text)}</div></div>
        <div class="row"><button class="small" data-go="photos">Aller aux Photos</button><button class="small ghost" data-go="pick">Changer d'appareil</button></div>`;
      ban.querySelectorAll("[data-go]").forEach((x) => (x.onclick = () => (x.dataset.go === "pick" ? CamWelcome.open() : showPage("photos"))));
    }
    this.renderBar();
    if (window.Devices) Devices.showBrand();
    if (typeof PrefsCam !== "undefined" && PrefsCam.picker && !this._fromPicker) PrefsCam.picker.set(store.get("camera", null));
  },
  brandText() {
    const m = Cameras.current();
    if (!m) return "Choisis ton appareil";
    if (m.brand === "other") return "Autre appareil";
    if (m.brand === "panasonic") return m.name.replace(/^LUMIX /, "Lumix ");
    return Cameras.brand(m.brand).name.split(" ")[0] + " " + m.name;
  },
  renderBar() {
    const bar = $("#camBar");
    if (!bar) return;
    const m = Cameras.current();
    if (!m) {
      bar.className = "cambar empty";
      bar.innerHTML = `<div class="cambar-ic">📷</div><div class="grow"><b>Quel appareil photo utilises-tu ?</b><div class="small muted">Choisis-le pour voir tout de suite ce que LensForge peut faire avec.</div></div><button class="primary small" id="camBarBtn">Choisir mon appareil</button>`;
    } else {
      const b = Cameras.brand(m.brand), s = CAM_STATUS[m.status];
      bar.className = "cambar " + s.cls;
      bar.style.setProperty("--bc", b.color);
      bar.innerHTML = `<div class="cambar-ic"><svg><use href="#i-cam"/></svg></div><div class="grow"><div class="small muted">${esc(I18N.t(store.get("cameraAuto", false) ? "Mon appareil · reconnu automatiquement" : "Mon appareil"))}</div><b>${esc(m.brand === "other" ? "Autre appareil" : (m.brand === "panasonic" ? "" : b.name + " ") + m.name)}</b></div>
        ${statusPill(m.status)}<button class="small" id="camBarBtn">Changer</button>`;
    }
    $("#camBarBtn").onclick = () => CamWelcome.open();
  },
  // appelée à la connexion avec le code modèle renvoyé par la caméra (ex. DC-S5D)
  detected(code) {
    const m = Cameras.detect(code);
    if (!m) return;
    const c = store.get("camera", null);
    if (c && c.brand === m.brand && c.name === m.name) return;
    store.set("camera", { brand: m.brand, name: m.name });
    store.set("cameraAuto", true);
    this.apply();
    if (c) toast(`Appareil reconnu : ${m.name}. LensForge s'est adapté.`);
  },
};

// ---- fenêtre « Quel appareil photo utilises-tu ? » ----
const CamWelcome = {
  open(then, intro) {
    document.querySelectorAll(".cdd.open").forEach((o) => o._close && o._close());
    const cur = store.get("camera", null);
    Modal.open(`<div class="cw">
      <div class="news-head"><img src="/web/icon.png" alt=""><div><div class="muted small">${intro ? esc(intro) : "Mon appareil photo"}</div><h2 style="margin:0">Quel appareil photo utilises-tu ?</h2></div></div>
      <p class="muted small" style="margin-top:4px">LensForge adapte ses pages à ton appareil. Tu pourras le changer quand tu veux (Connexion ou Paramètres).</p>
      <div id="cwPick"></div>
      <div class="row mt"><label class="small muted cw-ask"><input type="checkbox" id="cwAsk"> Me le demander à chaque lancement</label><div class="grow"></div>
        ${then ? '<button class="small ghost" id="cwLater">Plus tard</button>' : ""}<button class="primary" id="cwOk" disabled>C'est mon appareil</button></div>
    </div>`);
    $("#modal").classList.add("wide");
    let chosen = null;
    const p = CameraPicker($("#cwPick"), { value: cur, onChange: (m) => { chosen = m; $("#cwOk").disabled = !m; } });
    chosen = p.get(); $("#cwOk").disabled = !chosen;
    $("#cwAsk").checked = store.get("askCamera", false);
    $("#cwAsk").onchange = (e) => { store.set("askCamera", e.target.checked); const x = $("#pAskCamera"); if (x) x.checked = e.target.checked; };
    const done = () => { $("#modal").classList.remove("wide"); Modal.close(); if (then) then(); };
    $("#cwOk").onclick = () => {
      if (chosen) { store.set("camera", { brand: chosen.brand, name: chosen.name }); store.set("cameraAuto", false); CamAdapt.apply(); }
      toast(chosen && Cameras.controllable(chosen) ? I18N.t("C'est noté ! LensForge est prêt pour ton {0}.", chosen.name) : "C'est noté. Les pages de pilotage sont signalées, tout le reste marche.");
      done();
    };
    if (then) $("#cwLater").onclick = done;
  },
};
$("#modalX").addEventListener("click", () => $("#modal").classList.remove("wide"));

// ---- Paramètres > Mon appareil photo, et À propos > « Ton appareil est-il compatible ? » ----
const PrefsCam = {
  picker: null,
  init() {
    const el = $("#camPickPrefs");
    if (el) this.picker = CameraPicker(el, { value: store.get("camera", null), save: true, onChange: () => store.set("cameraAuto", false) });
    const ask = $("#pAskCamera");
    if (ask) { ask.checked = store.get("askCamera", false); ask.onchange = () => store.set("askCamera", ask.checked); }
    const ab = $("#camPickAbout");
    if (ab) CameraPicker(ab, {});
    const cnt = $("#camCount");
    if (cnt) {
      let n = 0, p = 0; CAM_BRANDS.forEach((b) => Cameras.models(b.id).forEach((m) => { if (b.id !== "other") { n++; if (Cameras.controllable(m)) p++; } }));
      cnt.textContent = `${n} appareils de ${CAM_BRANDS.length - 1} marques recensés, dont ${p} pilotables.`;
    }
  },
};

PrefsCam.init();
CamAdapt.apply();
window.CamAdapt = CamAdapt; window.CamWelcome = CamWelcome; window.CameraPicker = CameraPicker;
