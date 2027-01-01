// LensForge - onglet Photos : galerie de la carte SD (Wi-Fi ou dossier), selection, visionneuse, import
"use strict";

const Photos = {
  src: "cam",
  items: [],
  shown: [],
  sel: new Set(),
  kind: "all",
  lastClick: -1,
  usedPlaymode: false,
};

const enc = encodeURIComponent;
function thumbUrl(it) {
  if (it.src === "local") return it.view ? `/api/media/local/thumb?p=${enc(it.view)}` : "";
  const u = it.thumb || it.view;
  return u ? `/api/media/cam?u=${enc(u)}` : "";
}
function viewUrl(it) {
  if (it.src === "local") return it.view ? `/api/media/local/file?p=${enc(it.view)}` : "";
  return it.view ? `/api/media/cam?u=${enc(it.view)}` : "";
}

// Fichier original pleine definition (pour l'empilement) : en Wi-Fi, "view" peut etre une version reduite
function originalUrl(it) {
  if (it.src === "cam" && it.file && /\.jpe?g$/i.test(new URL(it.file).pathname)) return `/api/media/cam?u=${enc(it.file)}`;
  return viewUrl(it);
}

// --- source ---
$$("#srcSeg button").forEach((b) => (b.onclick = () => {
  Photos.src = b.dataset.src;
  $$("#srcSeg button").forEach((x) => x.classList.toggle("on", x === b));
  $("#srcCam").classList.toggle("hidden", Photos.src !== "cam");
  $("#srcLocal").classList.toggle("hidden", Photos.src !== "local");
  if (Photos.src === "local") fillDrives();
}));

async function fillDrives() {
  const list = await api("/api/drives");
  const sel = $("#localDrive");
  const saved = store.get("photoFolder", "");
  sel.innerHTML = list.map((d) => `<option value="${esc(d.path)}">${esc(d.path)} ${esc(d.label)} (${esc(I18N.t(d.kind))})</option>`).join("");
  if (saved && !list.some((d) => d.path === saved)) sel.insertAdjacentHTML("afterbegin", `<option value="${esc(saved)}">${esc(saved)}</option>`);
  const removable = list.find((d) => d.removable);
  sel.value = saved || (removable ? removable.path : sel.value);
}
$("#btnPick").onclick = async () => {
  toast("Une fenêtre de choix de dossier s'ouvre (elle peut être derrière le navigateur).");
  const r = await api("/api/pick-folder", {});
  if (r.path) {
    const sel = $("#localDrive");
    sel.insertAdjacentHTML("afterbegin", `<option value="${esc(r.path)}">${esc(r.path)}</option>`);
    sel.value = r.path;
    loadLocal();
  }
};
$("#btnLocalList").onclick = () => loadLocal();
async function loadLocal() {
  const path = $("#localDrive").value;
  if (!path) { toast("Choisis un lecteur ou un dossier."); return; }
  $("#gallery").innerHTML = '<div class="empty muted">Lecture du dossier…</div>';
  const r = await api("/api/media/local/list", { path });
  if (!r.ok) { $("#gallery").innerHTML = `<div class="empty bad-t">${esc(r.error)}</div>`; return; }
  store.set("photoFolder", path);
  setItems(r.items);
  if (r.truncated) toast("Beaucoup de fichiers : seuls les 6000 premiers sont affichés.");
}
$("#btnCamList").onclick = async () => {
  if (!STATUS.connected) { toast("Connecte d'abord la caméra (page Connexion)."); return; }
  if (typeof live !== "undefined" && live.on) await stopLive();
  $("#gallery").innerHTML = '<div class="empty muted">Lecture de la carte de la caméra… (la caméra passe en mode lecture)</div>';
  const r = await api("/api/media/camera/list", {});
  Photos.usedPlaymode = true;
  if (!r.ok) {
    $("#gallery").innerHTML = `<div class="empty"><div class="bad-t">${esc(r.error)}</div>
      <div class="muted small mt">Solution sûre : branche la caméra en USB-C (choisis « PC (Stockage) » sur la caméra) ou mets la carte dans un lecteur, puis « Carte SD / dossier ».</div></div>`;
    return;
  }
  setItems(r.items);
};

// --- grille ---
function setItems(items) {
  Photos.items = items;
  Photos.sel.clear();
  renderGallery();
}
$$("#kindSeg button").forEach((b) => (b.onclick = () => {
  Photos.kind = b.dataset.k;
  $$("#kindSeg button").forEach((x) => x.classList.toggle("on", x === b));
  renderGallery();
}));
$("#gSize").oninput = (e) => { $("#gallery").style.setProperty("--tile", e.target.value + "px"); store.set("tile", +e.target.value); };

function renderGallery() {
  const g = $("#gallery");
  Photos.shown = Photos.items.filter((it) => Photos.kind === "all" || it.kind === Photos.kind);
  $("#gCount").textContent = I18N.t(Photos.shown.length > 1 ? "{0} éléments" : "{0} élément", Photos.shown.length);
  if (!Photos.shown.length) { g.innerHTML = '<div class="empty muted">Aucune photo ici.</div>'; updateSel(); return; }
  const frag = document.createDocumentFragment();
  Photos.shown.forEach((it, i) => {
    const t = document.createElement("div");
    t.className = "tile" + (Photos.sel.has(it.id) ? " sel" : "");
    t.dataset.i = i;
    const badges = [];
    if (it.src === "local" && it.jpg && it.raw) badges.push("RAW+JPG");
    else if (it.kind === "raw") badges.push("RAW");
    if (it.kind === "video") badges.push(I18N.t("VIDÉO"));
    const tu = thumbUrl(it);
    t.innerHTML = `${tu ? `<img loading="lazy" src="${tu}" alt="">` : ""}${it.kind === "video" ? '<div class="vid">▶</div>' : ""}
      <div class="ck"></div><div class="badges">${badges.map((b) => `<span>${b}</span>`).join("")}</div><div class="nm">${esc(it.name)}</div>`;
    const img = $("img", t);
    if (img) img.onerror = () => img.remove();
    frag.appendChild(t);
  });
  g.innerHTML = "";
  g.appendChild(frag);
  updateSel();
}

$("#gallery").addEventListener("click", (e) => {
  const t = e.target.closest(".tile");
  if (!t) return;
  const i = +t.dataset.i;
  const it = Photos.shown[i];
  if (e.shiftKey && Photos.lastClick >= 0) {
    const [a, b] = [Math.min(i, Photos.lastClick), Math.max(i, Photos.lastClick)];
    for (let k = a; k <= b; k++) Photos.sel.add(Photos.shown[k].id);
  } else if (e.target.classList.contains("ck") || e.ctrlKey || e.metaKey || Photos.sel.size) {
    Photos.sel.has(it.id) ? Photos.sel.delete(it.id) : Photos.sel.add(it.id);
  } else {
    openLightbox(i);
    return;
  }
  Photos.lastClick = i;
  $$("#gallery .tile").forEach((x) => x.classList.toggle("sel", Photos.sel.has(Photos.shown[+x.dataset.i].id)));
  updateSel();
});
$("#gallery").addEventListener("dblclick", (e) => {
  const t = e.target.closest(".tile");
  if (t) openLightbox(+t.dataset.i);
});
$("#gAll").onclick = () => { Photos.shown.forEach((it) => Photos.sel.add(it.id)); renderGallery(); };
$("#gNone").onclick = () => { Photos.sel.clear(); renderGallery(); };

function selectedItems() { return Photos.items.filter((it) => Photos.sel.has(it.id)); }
function updateSel() {
  const n = Photos.sel.size;
  $("#gActions").classList.toggle("show", n > 0);
  $("#gSelCount").textContent = I18N.t(n > 1 ? "{0} sélectionnées" : "{0} sélectionnée", n);
}

// --- actions ---
async function importItems(items) {
  if (!items.length) return;
  const job = await api("/api/media/import", { items });
  if (!job.id) { toast(job.error || "Import impossible."); return; }
  const bar = $("#gProgress");
  bar.classList.remove("hidden");
  const tick = async () => {
    const j = await api("/api/job?id=" + job.id);
    $("i", bar).style.width = (j.total ? (j.done / j.total) * 100 : 0) + "%";
    $("span", bar).textContent = j.finished ? `Terminé : ${j.done - j.errors.length}/${j.total} copiés dans ${j.dest}` : `Copie ${j.done}/${j.total}…`;
    if (!j.finished) return setTimeout(tick, 500);
    if (j.errors.length) toast(`${j.errors.length} erreur(s) : ${j.errors[0]}`);
    else toast("Photos copiées sur le PC.");
    if (window.Notify && j.total > 3) Notify.done("Import terminé", `${j.done - j.errors.length} photo(s) copiée(s) sur le PC.`);
    setTimeout(() => bar.classList.add("hidden"), 6000);
  };
  tick();
}
$("#gImport").onclick = () => importItems(selectedItems());
$("#gOpenDir").onclick = async () => { const r = await api("/api/open-folder", {}); if (!r.ok) toast("Dossier : Images\\LensForge"); };

$("#gRetouch").onclick = () => {
  const it = selectedItems().find((x) => x.kind !== "video");
  if (!it) { toast("Sélectionne une photo."); return; }
  Retouch.openUrl(originalUrl(it), it.name);
};
$("#gStack").onclick = () => {
  const items = selectedItems().filter((x) => x.kind !== "video");
  if (items.length < 2) { toast("Sélectionne au moins 2 photos de la même série."); return; }
  Focus.setSources(items.map((it) => ({ name: it.name, url: originalUrl(it), thumb: thumbUrl(it) })));
  showPage("focus");
};

// --- visionneuse ---
const lb = { i: 0, viewer: new ZoomViewer($("#lbStage")) };
function openLightbox(i) {
  lb.i = i;
  $("#lightbox").classList.remove("hidden");
  showLb();
}
function showLb() {
  const it = Photos.shown[lb.i];
  if (!it) return;
  $("#lbName").textContent = it.name;
  $("#lbInfo").textContent = [it.kind === "raw" ? "RAW (aperçu intégré)" : "", it.size ? I18N.t("{0} Mo", (it.size / 1048576).toFixed(1)) : "",
    `${lb.i + 1} / ${Photos.shown.length}`].filter(Boolean).join(" · ");
  if (it.kind === "video") { lb.viewer.clear(); $("#lbInfo").textContent += " · vidéo : copie-la sur le PC pour la lire"; return; }
  lb.viewer.setSrc(viewUrl(it));
}
const closeLb = () => $("#lightbox").classList.add("hidden");
$("#lbClose").onclick = closeLb;
$("#lbPrev").onclick = () => { if (lb.i > 0) { lb.i--; showLb(); } };
$("#lbNext").onclick = () => { if (lb.i < Photos.shown.length - 1) { lb.i++; showLb(); } };
$("#lbImport").onclick = () => importItems([Photos.shown[lb.i]]);
$("#lbRetouch").onclick = () => { const it = Photos.shown[lb.i]; closeLb(); Retouch.openUrl(originalUrl(it), it.name); };
document.addEventListener("keydown", (e) => {
  if ($("#lightbox").classList.contains("hidden")) return;
  if (e.key === "Escape") closeLb();
  if (e.key === "ArrowLeft") $("#lbPrev").click();
  if (e.key === "ArrowRight") $("#lbNext").click();
});

// retour au mode prise de vue quand on quitte les photos de la camera
const _showPage = showPage;
showPage = function (name) {
  if (Photos.usedPlaymode && name !== "photos") { Photos.usedPlaymode = false; api("/api/cmd", { mode: "camcmd", value: "recmode" }); }
  _showPage(name);
};
$("#gallery").style.setProperty("--tile", store.get("tile", 170) + "px");
$("#gSize").value = store.get("tile", 170);
